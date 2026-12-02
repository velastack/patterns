import {
	PB_SMTP_HOST,
	PB_SMTP_PORT,
	PB_SMTP_TLS,
	PB_SMTP_USERNAME,
	PB_SMTP_PASSWORD,
	PB_SENDER_ADDRESS,
	PB_SENDER_NAME,
	APP_SECRET,
	MAIL_LEASE_MS,
	TEST
} from '$app/env/private';
import { dev } from '$app/env';
import { runWithLocale } from 'wuchale/load-utils/server';
import { site } from '#lib/site.js';
import { getAdmin } from '#lib/server/workflows.js';
import { createMail } from './mail/core';
import { capture, smtp } from './mail/transports';

/**
 * Outgoing email. Mailers live in src/lib/mailers, their templates in
 * src/lib/emails. The SMTP settings are the ones `vela enable email` writes
 * for PocketBase.
 *
 * Under `vela test:server` nothing is ever sent, whatever .env holds: every
 * message is kept in the `emails` collection, where a test reads it. The same
 * happens in development until PB_SMTP_HOST is set, and the text of each
 * email is printed where `vela dev` runs.
 */
const sends = TEST !== 'true' && !!PB_SMTP_HOST;

export const mail = createMail({
	transport: sends
		? smtp({ PB_SMTP_HOST, PB_SMTP_PORT, PB_SMTP_TLS, PB_SMTP_USERNAME, PB_SMTP_PASSWORD })
		: capture(),
	// Which site an email is from decides its links, its sender and, when a
	// site has its own, its mail account. The first is the default.
	sites: [
		{
			origin: site.url,
			from: { name: PB_SENDER_NAME || site.name, address: PB_SENDER_ADDRESS || 'noreply@example.com' }
		},
		// SPIKE: a second site, to see the sender follow the origin.
		{
			origin: 'http://beta.localhost:5173',
			from: { name: 'Acme Beta', address: 'hello@beta.example.com' }
		}
	],
	admin: getAdmin as never,
	// Signs the links in emails. A test database has no need of a real one.
	secret: APP_SECRET || (dev || TEST === 'true' ? 'development-only' : ''),
	lease: Number(MAIL_LEASE_MS) || undefined,
	locale: (run, locale) => runWithLocale(locale ?? 'en', run),
	onCapture: (message) => {
		if (dev && TEST !== 'true') {
			console.log(`\n[mail] not sent, kept in emails\nTo: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n`);
		}
	},
	enqueue: async (job) => {
		const { deliverEmail } = await import('#lib/workflows/deliver-email.js');
		await deliverEmail.run(job, { idempotencyKey: job.key });
	}
});

const modules = import.meta.glob(['../mailers/*.ts', '!../mailers/*.test.ts']);

/** Every mailer in src/lib/mailers, by name. */
export async function mailers() {
	const found = new Map<string, any>();
	for (const load of Object.values(modules)) {
		for (const value of Object.values((await load()) as Record<string, any>)) {
			if (value && typeof value.deliver === 'function' && typeof value.name === 'string') {
				found.set(value.name, value);
			}
		}
	}
	return found;
}
