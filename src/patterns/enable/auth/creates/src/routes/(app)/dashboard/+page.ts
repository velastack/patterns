import type { PageLoadEvent } from './$types';
import { definePageMetaTags } from 'svelte-meta-tags';

export const load = async ({ parent }: PageLoadEvent) => {
	await parent();

	const { pageMetaTags } = definePageMetaTags({
		title: 'Dashboard'
	});

	return { pageMetaTags };
};
