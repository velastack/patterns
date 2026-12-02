import { fail, superValidate, setError } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { teamInviteSchema } from '#lib/schemas/teamInvite.js';
import { redirect } from 'sveltekit-flash-message/server';
import { setPocketbaseErrors } from '@velastack/pocketbase/form';
import { requireUser } from '@velastack/pocketbase/auth';
import { mail } from '#lib/server/mail.js';
import { INVITE_DAYS, teamInvite } from '#lib/mailers/team-invite.js';

export const load = async () => {
	const form = await superValidate(zod4(teamInviteSchema));
	return { form };
};

export const actions = {
	default: async ({ locals, params, request, cookies, url }) => {
		const user = requireUser();
		const form = await superValidate(request, zod4(teamInviteSchema));

		if (!form.valid) {
			return fail(400, { form });
		}

		// One spelling per address: PocketBase compares emails by case.
		const email = form.data.email.trim().toLowerCase();

		const member = await locals.pb
			.collection('team_users')
			.getFirstListItem(
				locals.pb.filter('team = {:team} && email:lower = {:email}', { team: params.id, email })
			)
			.catch(() => null);
		if (member) {
			return setError(form, 'email', 'Already a member of this team.');
		}

		// An inviter may not send more than 20 invitations an hour.
		const since = new Date(Date.now() - 3_600_000).toISOString().replace('T', ' ');
		const recent = await locals.admin.collection('team_invites').getList(1, 1, {
			filter: locals.admin.filter('invited_by = {:user} && created >= {:since}', {
				user: user.id,
				since
			})
		});
		if (recent.totalItems >= 20) {
			return setError(form, 'email', 'Too many invitations in the last hour. Try again later.');
		}

		const now = new Date();
		let invite;
		try {
			// The collection's create rule is what allows only owners and admins.
			invite = await locals.pb.collection('team_invites').create({
				email,
				team: params.id,
				invited_by: user.id,
				sends: 1,
				last_sent: now.toISOString(),
				expires: new Date(now.getTime() + INVITE_DAYS * 86_400_000).toISOString()
			});
		} catch (error) {
			setPocketbaseErrors(form, error);
			return fail(400, { form });
		}

		await teamInvite.deliverLater(
			{ inviteId: invite.id, locale: locals.locale },
			{ origin: url.origin }
		);

		redirect(
			`/teams/${params.id}`,
			{
				type: 'toast',
				message: mail.configured
					? `Invitation on its way to ${email}`
					: `Invitation created. Email is not set up, so nothing was sent: copy the link and share it.`
			},
			cookies
		);
	}
};
