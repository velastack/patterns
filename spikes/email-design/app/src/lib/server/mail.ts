import {
	PB_SMTP_HOST,
	PB_SMTP_PORT,
	PB_SMTP_TLS,
	PB_SMTP_USERNAME,
	PB_SMTP_PASSWORD,
	PB_SENDER_ADDRESS,
	PB_SENDER_NAME,
	TEST
} from '$app/env/private';
import { dev } from '$app/env';
import { site } from '#lib/site.js';
import { getAdmin } from '#lib/server/workflows.js';
import { createMail } from './mail/core';
import { capture, smtp } from './mail/transports';
import { runWithLocale } from 'wuchale/load-utils/server';

/**
 * Outgoing email. Mailers live in src/lib/mailers, their templates in
 * src/lib/emails. The settings are the ones `vela enable email` writes for
 * PocketBase, so the app and PocketBase's own auth emails share one sender.
 *
 * Under `vela test:server` nothing is ever sent, whatever .env holds: every
 * message is kept in the `emails` collection, where a test reads it. The same
 * happens in development until PB_SMTP_HOST is set.
 */
const sends = TEST !== 'true' && !!PB_SMTP_HOST;

export const mail = createMail({
	transport: sends
		? smtp({ PB_SMTP_HOST, PB_SMTP_PORT, PB_SMTP_TLS, PB_SMTP_USERNAME, PB_SMTP_PASSWORD })
		: capture(),
	from: { name: PB_SENDER_NAME || site.name, address: PB_SENDER_ADDRESS || 'noreply@example.com' },
	// Where a link in an email may point. A request's own origin is used only
	// when it is listed here; anything else gets the first.
	origins: dev || TEST === 'true' ? [site.url, 'http://localhost:5173'] : [site.url],
	admin: getAdmin as never,
	// A workflow step has no request, so the language is set for the render alone.
	wrap: (run, locale) => runWithLocale(locale ?? 'en', run),
	enqueue: async (job, key) => {
		const { deliverEmail } = await import('#lib/workflows/deliver-email.js');
		await deliverEmail.run(job, { idempotencyKey: `${job.mailer}:${key}` });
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
