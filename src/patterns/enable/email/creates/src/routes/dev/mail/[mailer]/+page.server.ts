import type { PageServerLoadEvent } from './$types';

// @wc-ignore-file
import { error } from '@sveltejs/kit';
import { locales, previews } from '../previews';

export const load = async ({ params, url }: PageServerLoadEvent) => {
	const preview = (await previews()).find((candidate) => candidate.id === params.mailer);
	if (!preview) error(404, `No mailer named ${params.mailer}`);

	const sample = url.searchParams.get('preview') ?? preview.samples[0];
	if (!sample || !preview.samples.includes(sample)) {
		error(404, `${preview.name} has no preview named ${sample ?? 'default'}`);
	}
	const locale = url.searchParams.get('locale') ?? undefined;
	if (locale && !locales.includes(locale)) error(404, `No language ${locale}`);

	return {
		id: preview.id,
		name: preview.name,
		kind: preview.kind,
		samples: preview.samples,
		sample,
		locales,
		locale,
		part: url.searchParams.get('part') === 'text' ? ('text' as const) : ('html' as const),
		email: await preview.render(sample, { locale })
	};
};
