import { timingSafeEqual } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { redirect } from 'sveltekit-flash-message/server';
import { requireUser } from '@velastack/pocketbase/auth';
import { hashToken } from '#lib/mailers/team-invite.js';

type Locals = App.Locals;

/**
 * The invite, and whether this user may accept it. An invitation belongs to
 * an address: the signed-in account must have it, and must have shown it owns
 * the mailbox, either by verifying the address or by arriving with the secret
 * from the invitation email.
 */
async function findInvite(locals: Locals, id: string, token: string | null) {
	const user = requireUser();
	// As superuser: the rules cannot see the token, and the answers below must
	// not depend on what the visitor is allowed to list.
	const invite = await locals.admin
		.collection('team_invites')
		.getOne(id, { expand: 'team' })
		.catch(() => null);
	if (!invite) error(404, 'Invite not found');

	const stored = Buffer.from(invite.token || '', 'hex');
	const given = Buffer.from(token ? hashToken(token) : '', 'hex');
	const hasToken = stored.length === 32 && given.length === 32 && timingSafeEqual(stored, given);

	const sameAddress = (user.email ?? '').toLowerCase() === invite.email.toLowerCase();
	const expired = !!invite.expires && new Date(invite.expires).getTime() < Date.now();

	const state = !sameAddress
		? ('other_address' as const)
		: expired
			? ('expired' as const)
			: user.verified || hasToken
				? ('ok' as const)
				: ('unverified' as const);
	return { user, invite, hasToken, state };
}

export const load = async ({ params, locals, url }) => {
	const { invite, state } = await findInvite(locals, params.id, url.searchParams.get('token'));
	return {
		state,
		// Only what the page shows: never the record, which holds the token's hash.
		invite: { id: invite.id, email: invite.email, teamName: invite.expand?.team?.name as string }
	};
};

export const actions = {
	default: async ({ locals, params, cookies, url }) => {
		const { user, invite, hasToken, state } = await findInvite(
			locals,
			params.id,
			url.searchParams.get('token')
		);
		if (state !== 'ok') error(403, state);

		// The unique index on (team, user) makes a second submit a no-op.
		await locals.admin
			.collection('team_memberships')
			.create({ user: user.id, team: invite.team, role: 'member' })
			.catch((err) => {
				if (err?.response?.data?.team?.code !== 'validation_not_unique') throw err;
			});
		await locals.admin.collection('team_invites').delete(invite.id).catch(() => {});

		// The token only ever went to that mailbox, so the address is theirs.
		if (hasToken && !user.verified) {
			await locals.admin.collection('users').update(user.id, { verified: true });
		}

		redirect(303, `/dashboard`, { type: 'toast', message: 'Joined team' }, cookies);
	}
};
