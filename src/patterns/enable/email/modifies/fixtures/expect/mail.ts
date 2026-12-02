import path from 'node:path';
import { dev } from '$app/env';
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
import { site } from '#lib/site.js';
import { getAdmin } from '#lib/server/workflows.js';
import { createMail, type Mailer } from './mail/mailer';
import { capture, smtp } from './mail/transport';
import { runWithLocale } from 'wuchale/load-utils/server';
import { locales } from '#locales/data.js';
import { defaultLocale } from '#lib/url.js';

/**
 * Outgoing email. Add a mailer with `vela generate mailer <name>`: it goes in
 * src/lib/mailers, its template in src/lib/emails, and code sends with
 * `<name>.deliverLater(input)`. See src/lib/mailers/README.md.
 *
 * The parts are in src/lib/server/mail and are yours to change: what a mailer
 * is (mailer.ts), how a template becomes HTML and text (render.ts), and how a
 * message leaves (transport.ts).
 *
 * Under `vela test:server` nothing is ever sent, whatever .env holds: each
 * message is written to a file a test reads (test/mail.ts). The same happens
 * in development until PB_SMTP_HOST is set, and there the email is also
 * printed where `vela dev` runs. Set it up with `vela enable email`.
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
				console.log(
					`\n[mail] not sent\nTo: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n`
				);
			}
		});

export const mail = createMail({
	// Which site an email is from decides its links and its sender. The origin a
	// call passes picks one; any other origin gets the first. A second site is a
	// second entry, with its own `transport` when it has its own mail account.
	sites: [
		{
			name: site.name,
			origin: site.url,
			from: `"${PB_SENDER_NAME || site.name}" <${PB_SENDER_ADDRESS || 'noreply@example.com'}>`
		}
	],
	transport,
	db: getAdmin,
	// The language an email is written in: the one its mailer's `prepare`
	// returns, or the default one.
	withLocale: (locale, fn) =>
		runWithLocale(locales.find((known) => known === locale) ?? defaultLocale, fn),
	enqueue: async (job, key) => {
		// Imported here: the workflow imports this file for `mailers`.
		const { deliverEmail } = await import('#lib/workflows/deliver-email.js');
		const handle = await deliverEmail.run(job, key ? { idempotencyKey: key } : undefined);
		return { runId: handle.workflowRun.id };
	}
});

const modules = import.meta.glob(['../mailers/*.ts', '!../mailers/*.test.ts']);

/** Every mailer in src/lib/mailers, by name. */
export async function mailers(): Promise<Map<string, Mailer>> {
	const found = new Map<string, Mailer>();
	for (const load of Object.values(modules)) {
		for (const value of Object.values((await load()) as Record<string, unknown>)) {
			const candidate = value as Partial<Mailer> | null;
			if (typeof candidate?.deliver === 'function' && typeof candidate.name === 'string') {
				found.set(candidate.name, candidate as Mailer);
			}
		}
	}
	return found;
}
