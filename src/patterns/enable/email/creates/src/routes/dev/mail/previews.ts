// @wc-ignore-file
import { error } from '@sveltejs/kit';
import { dev } from '$app/env';
import { mailers } from '#lib/server/mail.js';

/**
 * What /dev/mail lists: every mailer in src/lib/mailers with its `previews`,
 * and the emails PocketBase sends when the project has them. Development
 * only: anywhere else these pages answer 404.
 */
export interface Preview {
	/** The last part of the page's address. */
	id: string;
	name: string;
	/** `auth`: PocketBase sends it, from src/lib/server/mail/auth.ts. */
	kind: 'mailer' | 'auth';
	/** The names of its sample props. */
	samples: string[];
	render(
		sample: string,
		options: { locale?: string }
	): Promise<{ subject: string; html: string; text: string }>;
}

// Present in a project with `vela enable auth`, so not imported by name.
interface AuthEmails {
	authEmails: Record<string, unknown>;
	renderAuthEmail(name: string): Promise<{ subject: string; html: string; text: string }>;
}
const authModules = import.meta.glob<AuthEmails>('/src/lib/server/mail/auth.ts');

// The languages, in a project with `vela enable i18n`.
const localeModules = import.meta.glob<string[]>('/src/locales/data.js', {
	import: 'locales',
	eager: true
});
export const locales: string[] = Object.values(localeModules)[0] ?? [];

const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

export async function previews(): Promise<Preview[]> {
	if (!dev) error(404, 'Not found');

	const found: Preview[] = [];
	for (const mailer of (await mailers()).values()) {
		const samples = mailer.previews ?? {};
		found.push({
			id: mailer.name,
			name: mailer.name,
			kind: 'mailer',
			samples: Object.keys(samples),
			render: (sample, options) => mailer.render(samples[sample], options)
		});
	}

	for (const load of Object.values(authModules)) {
		const auth = await load();
		for (const name of Object.keys(auth.authEmails)) {
			found.push({
				id: `auth-${kebab(name)}`,
				name,
				kind: 'auth',
				// One version: PocketBase fills in the placeholders as it sends.
				samples: ['default'],
				render: () => auth.renderAuthEmail(name)
			});
		}
	}

	return found.sort((a, b) => a.id.localeCompare(b.id));
}
