import { error, fail } from '@sveltejs/kit';
import { redirect } from 'sveltekit-flash-message/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { superValidate } from 'sveltekit-superforms';
import { teamSchema } from '#lib/schemas/team.js';
import { setPocketbaseErrors } from '@velastack/pocketbase/form';
import { requireUser } from '@velastack/pocketbase/auth';
import { teamInvite } from '#lib/mailers/team-invite.js';

export const actions = {
	updateTeam: async ({ locals, params, request, cookies }) => {
		const form = await superValidate(request, zod4(teamSchema));

		if (!form.valid) {
			return fail(400, { form });
		}

		try {
			await locals.pb.collection('teams').update(params.id, { name: form.data.name });
		} catch (error) {
			setPocketbaseErrors(form, error);
			return fail(400, { form });
		}

		redirect(303, `/teams/${params.id}`, { type: 'toast', message: 'Team updated' }, cookies);
	},
	removeMember: async ({ locals, params, request, cookies }) => {
		const formData = await request.formData();
		const memberId = formData.get('member_id') as string;
		if (!memberId) {
			return error(400, 'Member ID is required');
		}

		try {
			await locals.pb.collection('team_memberships').delete(memberId);
		} catch {
			return error(400, 'Failed to remove member');
		}

		redirect(303, `/teams/${params.id}`, { type: 'toast', message: 'Member removed' }, cookies);
	},
	resendInvite: async ({ locals, params, request, cookies, url }) => {
		const user = requireUser();
		const inviteId = (await request.formData()).get('invite_id') as string;

		// Owners and admins only, the same people who may create one. Being able
		// to read the invite is not enough: the invitee can read it too.
		const role = await locals.pb
			.collection('team_users')
			.getFirstListItem(
				locals.pb.filter('team = {:team} && id = {:user} && (role = "owner" || role = "admin")', {
					team: params.id,
					user: user.id
				})
			)
			.catch(() => null);
		const invite = role
			? await locals.admin
					.collection('team_invites')
					.getFirstListItem(
						locals.admin.filter('id = {:id} && team = {:team}', { id: inviteId, team: params.id })
					)
					.catch(() => null)
			: null;
		if (!invite) return error(404, 'Invite not found');

		// At most one email per invite per minute, and five in all.
		const last = await locals.admin
			.collection('emails')
			.getFirstListItem(
				locals.admin.filter('key ~ {:prefix}', { prefix: `team-invite:${invite.id}:%` }),
				{ sort: '-created' }
			)
			.catch(() => null);
		const recent = last && Date.now() - new Date(last.created).getTime() < 60_000;
		if (recent || invite.sends >= 5) {
			redirect(
				303,
				`/teams/${params.id}`,
				{ type: 'toast', message: 'That invitation was sent a moment ago. Try again shortly.' },
				cookies
			);
		}

		const sends = invite.sends + 1;
		await locals.admin.collection('team_invites').update(invite.id, { sends });
		await teamInvite.deliverLater(
			{ inviteId: invite.id },
			{ key: `team-invite:${invite.id}:${sends}`, origin: url.origin }
		);

		redirect(
			303,
			`/teams/${params.id}`,
			{ type: 'toast', message: `Invitation sent again to ${invite.email}` },
			cookies
		);
	},
	cancelInvite: async ({ locals, params, request, cookies }) => {
		const formData = await request.formData();
		const inviteId = formData.get('invite_id') as string;
		if (!inviteId) {
			return error(400, 'Invite ID is required');
		}

		try {
			await locals.pb.collection('team_invites').delete(inviteId);
		} catch {
			return error(400, 'Failed to cancel invite');
		}

		redirect(303, `/teams/${params.id}`, { type: 'toast', message: 'Invite cancelled' }, cookies);
	},
	deleteTeam: async ({ locals, params, cookies }) => {
		try {
			await locals.pb.collection('teams').delete(params.id);
		} catch {
			return error(400, 'Failed to delete team');
		}

		const team = cookies.get('team');
		if (team === params.id) {
			cookies.delete('team', { path: '/' });
		}

		redirect(303, `/teams`, { type: 'toast', message: 'Team deleted successfully' }, cookies);
	}
};
