import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { mail } from '#lib/server/mail.js';
import TeamInvite from '#lib/emails/team-invite.svelte';

export const INVITE_DAYS = 7;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const teamInvite = mail.defineMailer({
	name: 'team-invite',
	schema: z.object({ inviteId: z.string(), locale: z.string().optional() }),
	async prepare({ input, admin, url }) {
		const invite = await admin
			.collection('team_invites')
			.getOne(input.inviteId, { expand: 'team,invited_by' })
			.catch(() => null);
		// Cancelled between the click and the send.
		if (!invite) return null;

		// The link's secret is made here, as the email is sent, and only its hash
		// is stored: it is in no queue, no log and no API response.
		const token = randomBytes(32).toString('base64url');
		await admin.collection('team_invites').update(invite.id, {
			token: hashToken(token),
			expires: new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString()
		});

		const inviter = invite.expand?.invited_by;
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
