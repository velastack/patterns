import fs from 'node:fs';
import { z } from 'zod';
import { mail } from '#lib/server/mail.js';
import PasswordReset from '#lib/emails/password-reset.svelte';

// SPIKE: a mailer with nothing behind it, for the race, crash and site runs.
const spec = {
	schema: z.object({ to: z.string() }),
	async prepare({ input, url }: any) {
		// Stands in for a slow load: waits while the flag file is there.
		while (fs.existsSync('../hang-prepare')) await new Promise((r) => setTimeout(r, 200));
		return { to: input.to, props: { name: 'there', resetUrl: url('/somewhere') } };
	},
	subject: () => 'Ping',
	component: PasswordReset
};
export const spikePing = mail.defineMailer({ name: 'spike-ping', ...spec });
export const spikePingOnce = mail.defineMailer({ name: 'spike-ping-once', ...spec, duplicates: 'never' });
