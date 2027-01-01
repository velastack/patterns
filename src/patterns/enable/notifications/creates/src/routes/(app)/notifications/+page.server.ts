import type { PageServerLoadEvent, Actions } from './$types';
import { fail } from '@sveltejs/kit';
import { requireUser } from '@velastack/pocketbase/auth';

export const load = async ({ locals }: PageServerLoadEvent) => {
	const user = requireUser();
	const items = await locals.pb.collection('notifications').getFullList({
		filter: locals.pb.filter('user = {:user}', { user: user.id }),
		sort: '-created',
		requestKey: 'notifications'
	});
	const unread = items.filter((n) => !n.read).length;
	const breadcrumbs = [
		{ title: 'Home', url: '/dashboard' },
		{ title: 'Notifications', url: '/notifications' }
	];
	return { items, unread, breadcrumbs };
};

export const actions = {
	markRead: async ({ request, locals }) => {
		const form = await request.formData();
		const id = form.get('id');
		if (typeof id !== 'string' || !id) return fail(400, { error: 'missing id' });
		await locals.pb.collection('notifications').update(id, { read: true });
		return { success: true };
	},
	markAllRead: async ({ locals }) => {
		const user = requireUser();
		const unread = await locals.pb.collection('notifications').getFullList({
			filter: locals.pb.filter('user = {:user} && read = false', { user: user.id })
		});
		for (const n of unread) {
			await locals.pb.collection('notifications').update(n.id, { read: true });
		}
		return { success: true, count: unread.length };
	}
} satisfies Actions;
