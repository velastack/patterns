import type { PageLoadEvent } from './$types';
import { definePageMetaTags } from 'svelte-meta-tags';

export const load = async ({ parent, data }: PageLoadEvent) => {
	await parent();

	const { pageMetaTags } = definePageMetaTags({
		title: 'Invite to team'
	});

	return { ...data, pageMetaTags };
};
