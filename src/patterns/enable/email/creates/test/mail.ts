import fs from 'node:fs';
import path from 'node:path';
import { inject } from 'vitest';

/**
 * The emails the app did not send. Under `vela test:server` that is all of
 * them: each is a file under the run's data directory, written by the capture
 * transport in src/lib/server/mail/transport.ts.
 *
 *   const [email] = emails({ to: user.email, mailer: 'welcome' });
 *   const email = await waitForEmail({ to: user.email }); // after deliverLater
 */
export interface Email {
	id: string;
	/** When it was written, as an ISO date. */
	at: string;
	mailer: string;
	from: string;
	to: string;
	subject: string;
	html: string;
	text: string;
	/** Every link in the HTML part, in order. */
	links: string[];
}

const dir = () => path.join(inject('vela').dataDir, 'mail');

/** Every captured email that matches, oldest first. */
export function emails(where: { to?: string; mailer?: string } = {}): Email[] {
	if (!fs.existsSync(dir())) return [];
	return fs
		.readdirSync(dir())
		.filter((name) => name.endsWith('.json'))
		.sort()
		.map((name) => JSON.parse(fs.readFileSync(path.join(dir(), name), 'utf8')))
		.filter(
			(email) =>
				(!where.to || email.to === where.to) && (!where.mailer || email.mailer === where.mailer)
		)
		.map((email) => ({
			...email,
			// From the HTML part: the text part's shape is the renderer's business.
			links: [...String(email.html).matchAll(/href="([^"]+)"/g)].map((match) =>
				match[1].replaceAll('&amp;', '&')
			)
		}));
}

/** The nth matching email, waiting for a queued delivery to run. */
export async function waitForEmail(
	where: { to?: string; mailer?: string },
	{ timeout = 10_000, count = 1 } = {}
): Promise<Email> {
	const until = Date.now() + timeout;
	for (;;) {
		const found = emails(where);
		if (found.length >= count) return found[count - 1];
		if (Date.now() > until) {
			throw new Error(`No email matching ${JSON.stringify(where)} after ${timeout}ms`);
		}
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}
