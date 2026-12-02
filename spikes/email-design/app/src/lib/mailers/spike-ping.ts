import { z } from 'zod';
import { mail } from '#lib/server/mail.js';
import Welcome from '#lib/emails/welcome.svelte';

// SPIKE: a mailer with nothing behind it, for the site runs.
export const spikePing = mail.defineMailer({
	name: 'spike-ping',
	schema: z.object({ to: z.string() }),
	prepare: async ({ input, url }) => ({ to: input.to, props: { name: 'there', url: url('/somewhere') } }),
	subject: () => 'Ping',
	component: Welcome
});
