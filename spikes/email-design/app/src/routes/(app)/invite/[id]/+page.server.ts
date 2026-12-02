import { error } from '@sveltejs/kit';
import { redirect } from 'sveltekit-flash-message/server';
import { requireUser } from '@velastack/pocketbase/auth';
import { timingSafeEqual } from 'node:crypto';

type Locals = App.Locals;

/**
 * Whether someone who arrives with the link from the email may join with an
 * account under another address. Off: an invitation is for the address it was
 * sent to. On: whoever holds the email may accept it, after a confirmation.
 */
const ACCEPT_WITH_ANOTHER_ADDRESS = false;

/**
 * The invite, and whether this user may accept it. The signed-in account must
 * have the invited address and must have shown it owns the mailbox, either by
 * verifying the address or by arriving with the link from the email.
 */
async function findInvite(locals: Locals, id: string, token: string | null) {
	const user = requireUser();
	// As superuser: the answers below must not depend on what the visitor may list.
	const invite = await locals.admin
		.collection('team_invites')
		.getOne(id, { expand: 'team' })
		.catch(() => null);
	if (!invite) error(404, 'Invite not found');

	// Compared in constant time, and only when the lengths match.
	const given = Buffer.from(token ?? '');
	const secret = Buffer.from(invite.secret ?? '');
	const fromEmail = secret.length >= 40 && given.length === secret.length && timingSafeEqual(given, secret);
	const sameAddress = (user.email ?? '').toLowerCase() === invite.email.toLowerCase();
	const expired = !!invite.expires && new Date(invite.expires).getTime() < Date.now();

	const state = expired
		? ('expired' as const)
		: sameAddress
			? user.verified || fromEmail
				? ('ok' as const)
				: ('unverified' as const)
			: fromEmail && ACCEPT_WITH_ANOTHER_ADDRESS
				? ('ok_other_address' as const)
				: ('other_address' as const);
	return { user, invite, state };
}

export const load = async ({ params, locals, url }) => {
	const { invite, state } = await findInvite(locals, params.id, url.searchParams.get('token'));
	return {
		state,
		// Only what the page shows, never the record.
		invite: { id: invite.id, email: invite.email, teamName: invite.expand?.team?.name as string }
	};
};

export const actions = {
	default: async ({ locals, params, cookies, url }) => {
		const { user, invite, state } = await findInvite(
			locals,
			params.id,
			url.searchParams.get('token')
		);
		if (state !== 'ok' && state !== 'ok_other_address') error(403, state);

		// The unique index on (team, user) makes a second submit a no-op.
		await locals.admin
			.collection('team_memberships')
			.create({ user: user.id, team: invite.team, role: 'member' })
			.catch((err) => {
				if (!err?.response?.data?.team && !err?.response?.data?.user) throw err;
			});
		await locals.admin.collection('team_invites').delete(invite.id).catch(() => {});

		redirect(303, `/dashboard`, { type: 'toast', message: 'Joined team' }, cookies);
	}
};
