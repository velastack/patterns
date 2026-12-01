// SPIKE: what would ship as `@velastack/mail/testing`.
import type { TestContext } from '@velastack/pocketbase/testing';

export interface CapturedEmail {
	id: string;
	key: string;
	mailer: string;
	status: 'sending' | 'sent' | 'captured' | 'skipped' | 'failed' | 'unknown';
	to: string;
	subject: string;
	html: string;
	text: string;
	/** Every absolute link in the text part, in order. */
	links: string[];
}

const DONE = 'status != "sending"';

/** Every email that matches, oldest first. Under `vela test:server` nothing is sent; all of it is here. */
export async function emails(
	admin: TestContext['admin'],
	where: { to?: string; mailer?: string } = {}
): Promise<CapturedEmail[]> {
	const parts = [DONE];
	if (where.to) parts.push(admin.filter('to = {:to}', { to: where.to }));
	if (where.mailer) parts.push(admin.filter('mailer = {:mailer}', { mailer: where.mailer }));
	const rows = await (admin as any)
		.collection('emails')
		.getFullList({ filter: parts.join(' && '), sort: 'created' });
	return rows.map((row: any) => ({
		...row,
		links: [...String(row.text).matchAll(/https?:\/\/\S+/g)].map((match) => match[0])
	}));
}

/** The next matching email, waiting for a queued delivery to run. */
export async function waitForEmail(
	admin: TestContext['admin'],
	where: { to?: string; mailer?: string },
	{ timeout = 10_000, count = 1 } = {}
): Promise<CapturedEmail> {
	const until = Date.now() + timeout;
	for (;;) {
		const found = await emails(admin, where);
		if (found.length >= count) return found[count - 1];
		if (Date.now() > until) {
			throw new Error(`No email matching ${JSON.stringify(where)} after ${timeout}ms`);
		}
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}
