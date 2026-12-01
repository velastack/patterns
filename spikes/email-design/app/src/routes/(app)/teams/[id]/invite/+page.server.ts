import { fail, superValidate, setError } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { teamInviteSchema } from '#lib/schemas/teamInvite.js';
import { redirect } from 'sveltekit-flash-message/server';
import { setPocketbaseErrors } from '@velastack/pocketbase/form';
import { requireUser } from '@velastack/pocketbase/auth';
import { mail } from '#lib/server/mail.js';
import { teamInvite } from '#lib/mailers/team-invite.js';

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
			.getFirstListItem(locals.pb.filter('team = {:team} && email = {:email}', { team: params.id, email }))
			.catch(() => null);
		if (member) {
			return setError(form, 'email', 'Already a member of this team.');
		}

		let invite;
		try {
			// The collection's create rule is what allows only owners and admins.
			invite = await locals.pb.collection('team_invites').create({
				email,
				team: params.id,
				invited_by: user.id,
				sends: 1
			});
		} catch (error) {
			setPocketbaseErrors(form, error);
			return fail(400, { form });
		}

		await teamInvite.deliverLater(
			{ inviteId: invite.id, locale: locals.locale },
			{ key: `team-invite:${invite.id}:1`, origin: url.origin }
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
