import { error, json } from '@sveltejs/kit';
import { dev } from '$app/env';
import { mailers } from '#lib/server/mail.js';

// SPIKE: the data behind a preview page. Development only.
export const GET = async ({ params, url }) => {
	if (!dev) error(404);
	const mailer = (await mailers()).get(params.mailer);
	const name = url.searchParams.get('preview') ?? 'default';
	const props = mailer?.previews?.[name];
	if (!props) error(404);
	const rendered = await mailer.render(props, {
		locale: url.searchParams.get('locale') ?? undefined,
		origin: url.searchParams.get('origin') ?? undefined
	});
	if (url.searchParams.get('part') === 'html') {
		return new Response(rendered.html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
	}
	return json({ previews: Object.keys(mailer.previews), ...rendered });
};
