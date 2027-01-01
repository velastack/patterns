import type { LayoutServerLoadEvent } from './$types';

export const load = async ({ locals }: LayoutServerLoadEvent) => {
	const apiKeys = await locals.pb.collection('api_keys').getFullList();
	return { apiKeys };
};
