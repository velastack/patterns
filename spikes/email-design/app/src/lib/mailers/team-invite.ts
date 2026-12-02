import { z } from 'zod';
import { mail } from '#lib/server/mail.js';
import TeamInvite from '#lib/emails/team-invite.svelte';

export const INVITE_DAYS = 7;

export const teamInvite = mail.defineMailer({
	name: 'team-invite',
	schema: z.object({ inviteId: z.string(), locale: z.string().optional() }),
	async prepare({ input, db, url }) {
		const invite = await db
			.collection('team_invites')
			.getOne(input.inviteId, { expand: 'team,invited_by' })
			.catch(() => null);
		// Cancelled between the click and the send.
		if (!invite) return null;

		const inviter = invite.expand?.invited_by;
		// The link's secret is a signature of the invite's id. Nothing is stored
		// and nothing is queued, and every email for this invite carries the same link.
		const token = mail.sign('team-invite', invite.id);
		return {
			to: invite.email,
			locale: input.locale,
			props: {
				teamName: invite.expand?.team?.name ?? '',
				inviterName: inviter?.name || inviter?.email || 'Someone',
				acceptUrl: url(`/invite/${invite.id}?token=${token}`),
				expiresInDays: INVITE_DAYS
			}
		};
	},
	subject: ({ inviterName, teamName }) => `${inviterName} invited you to join ${teamName}`,
	component: TeamInvite,
	previews: {
		default: {
			teamName: 'Acme Design',
			inviterName: 'Ada Lovelace',
			acceptUrl: 'https://example.com/invite/abc?token=xyz',
			expiresInDays: INVITE_DAYS
		},
		'hostile team name': {
			teamName: '<img src=x onerror=alert(1)> "Free prize" https://evil.example',
			inviterName: 'Mallory\r\nBcc: victim@example.com',
			acceptUrl: 'https://example.com/invite/abc?token=xyz',
			expiresInDays: INVITE_DAYS
		}
	}
});
