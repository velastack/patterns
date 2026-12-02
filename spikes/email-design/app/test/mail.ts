// SPIKE: the test helper a project would have beside test/setup.ts.
import type { TestContext } from '@velastack/pocketbase/testing';

export interface Email {
	id: string;
	key: string;
	attempt: number;
	mailer: string;
	status: 'claimed' | 'sending' | 'accepted' | 'captured' | 'skipped' | 'failed' | 'unknown';
	to: string;
	subject: string;
	html: string;
	text: string;
	/** Every link in the HTML part, in order. */
	links: string[];
}

/**
 * Every email that got as far as a transport or was skipped, oldest first.
 * Under `vela test:server` nothing is sent; all of it is here.
 */
export async function emails(
	admin: TestContext['admin'],
	where: { to?: string; mailer?: string } = {}
): Promise<Email[]> {
	const parts = ['(status = "captured" || status = "accepted" || status = "skipped")'];
	if (where.to) parts.push(admin.filter('to = {:to}', { to: where.to }));
	if (where.mailer) parts.push(admin.filter('mailer = {:mailer}', { mailer: where.mailer }));
	const rows = await (admin as any)
		.collection('emails')
		.getFullList({ filter: parts.join(' && '), sort: 'created' });
	return rows.map((row: any) => ({
		...row,
		// From the HTML part: the text part's shape is the renderer's business.
		links: [...String(row.html).matchAll(/href="([^"]+)"/g)].map((match) =>
			match[1].replaceAll('&amp;', '&')
		)
	}));
}

/** The nth matching email, waiting for a queued delivery to run. */
export async function waitForEmail(
	admin: TestContext['admin'],
	where: { to?: string; mailer?: string },
	{ timeout = 10_000, count = 1 } = {}
): Promise<Email> {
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
