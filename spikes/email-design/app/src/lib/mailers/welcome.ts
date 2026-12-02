import { z } from 'zod';
import { mail } from '#lib/server/mail.js';
import Welcome from '#lib/emails/welcome.svelte';

/**
 * Send it from any server code:
 *
 *   await welcome.deliverLater({ userId: user.id }, { origin: url.origin });
 *
 * The template is src/lib/emails/welcome.svelte.
 */
export const welcome = mail.defineMailer({
	name: 'welcome',
	// What a call passes, and all that is queued. Ids, not records.
	schema: z.object({ userId: z.string() }),
	// Runs when the email is sent. Return null to send nothing.
	async prepare({ input, db, url }) {
		const user = await db.collection('users').getOne(input.userId).catch(() => null);
		if (!user?.email) return null;
		return { to: user.email, props: { name: user.name ?? '', url: url('/dashboard') } };
	},
	subject: () => 'Welcome',
	component: Welcome,
	// What /dev/mail/welcome shows.
	previews: { default: { name: 'Ada', url: 'https://example.com/dashboard' } }
});
