import type { Attempt, AttemptLog } from './deliver';

type Admin = {
	collection(name: string): any;
	filter(expr: string, params: Record<string, unknown>): string;
};

/**
 * The attempts, in the `emails` collection. Its unique index on
 * (key, attempt) is what lets one caller, and only one, make an attempt.
 */
export function pocketbaseLog(admin: () => Promise<Admin>): AttemptLog {
	return {
		async list(key) {
			const pb = await admin();
			return pb
				.collection('emails')
				.getFullList({ filter: pb.filter('key = {:key}', { key }), sort: 'attempt' });
		},
		async create(row) {
			const pb = await admin();
			try {
				return (await pb.collection('emails').create({ ...row, status: 'claimed' })) as Attempt;
			} catch (error) {
				// Refused: was it because the number is taken? Ask, rather than
				// read the error.
				const taken = await pb
					.collection('emails')
					.getFirstListItem(pb.filter('key = {:key} && attempt = {:attempt}', row))
					.catch(() => null);
				if (taken) return null;
				throw error;
			}
		},
		async update(id, patch) {
			const pb = await admin();
			await pb.collection('emails').update(id, patch);
		}
	};
}
