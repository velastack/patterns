import path from 'node:path';
import {
	PB_SMTP_HOST,
	PB_SMTP_PORT,
	PB_SMTP_TLS,
	PB_SMTP_USERNAME,
	PB_SMTP_PASSWORD,
	PB_SENDER_ADDRESS,
	PB_SENDER_NAME,
	VELA_DATA_DIR,
	TEST
} from '$app/env/private';
import { dev } from '$app/env';
import { runWithLocale } from 'wuchale/load-utils/server';
import { site } from '#lib/site.js';
import { getAdmin } from '#lib/server/workflows.js';
import { createMail } from './mail/mailer';
import { capture, smtp } from './mail/transport';

/**
 * Outgoing email. Define a mailer in src/lib/mailers with `mail.defineMailer`,
 * write its template in src/lib/emails, and send with `deliverLater()`.
 *
 * The parts are in src/lib/server/mail and are yours to change: how a template
 * becomes HTML (render.ts), how a message leaves (transport.ts), what a mailer
 * is (mailer.ts), and the emails PocketBase sends itself (auth.ts).
 *
 * Under `vela test:server` nothing is ever sent, whatever .env holds: each
 * message is written to a file a test reads (test/mail.ts). The same happens
 * in development until PB_SMTP_HOST is set, and each email is also printed
 * where `vela dev` runs.
 */
const testing = TEST === 'true';
const sends = !testing && !!PB_SMTP_HOST;

/** Where an email that was not sent is kept. */
export const captureDir = path.join(VELA_DATA_DIR || 'data', 'mail');

const transport = sends
	? smtp({
			host: PB_SMTP_HOST,
			port: PB_SMTP_PORT,
			tls: PB_SMTP_TLS,
			username: PB_SMTP_USERNAME,
			password: PB_SMTP_PASSWORD
		})
	: capture(captureDir, (message) => {
			if (dev && !testing) {
				console.log(`\n[mail] not sent\nTo: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n`);
			}
		});

const sender = PB_SENDER_ADDRESS || 'noreply@example.com';

export const mail = createMail({
	// Which site an email is from decides its links and its sender. The origin a
	// call passes picks one; any other origin gets the first.
	sites: [
		{ name: site.name, origin: site.url, from: `"${PB_SENDER_NAME || site.name}" <${sender}>` },
		// SPIKE: a second site, to see the sender follow the origin.
		{ name: 'Acme Beta', origin: 'http://beta.localhost:5173', from: '"Acme Beta" <hello@beta.example.com>' }
	],
	transport,
	db: getAdmin as never,
	withLocale: (locale, fn) => runWithLocale(locale ?? 'en', fn),
	enqueue: async (job, key) => {
		const { deliverEmail } = await import('#lib/workflows/deliver-email.js');
		const handle = await deliverEmail.run(job, key ? { idempotencyKey: key } : undefined);
		return { runId: handle.workflowRun.id };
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
