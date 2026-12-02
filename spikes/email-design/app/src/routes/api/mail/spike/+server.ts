import { error, json } from '@sveltejs/kit';
import { dev } from '$app/env';
import { TEST } from '$app/env/private';
import { mailers } from '#lib/server/mail.js';

// SPIKE: drives a mailer directly. Development and tests only.
export const POST = async ({ request }) => {
	if (!dev && TEST !== 'true') error(404);
	const { mailer: name, to, key, origin, times = 1, later = false } = await request.json();
	const mailer = (await mailers()).get(name);
	const started = performance.now();
	const results = await Promise.all(
		Array.from({ length: times }, () =>
			(later ? mailer.deliverLater({ to }, { key, origin }) : mailer.deliver({ to }, { key, origin })).then(
				(value: any) => value.status ?? 'queued',
				(reason: any) => `threw ${reason?.constructor?.name}`
			)
		)
	);
	return json({ results, ms: Math.round(performance.now() - started) });
};
