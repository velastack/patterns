import type { Component } from 'svelte';
import PasswordReset from '#lib/emails/auth/password-reset.svelte';
import Verification from '#lib/emails/auth/verification.svelte';
import { render } from './render';

/**
 * The emails PocketBase sends itself, written with the app's own templates.
 *
 * PocketBase keeps a subject and a body for each of them on the users
 * collection, and fills in `{APP_URL}`, `{TOKEN}` and the like as it sends.
 * `syncAuthEmails` renders each template once, with those placeholders where
 * the links go, and saves the result there. Nothing runs when an email is
 * sent: PocketBase has the finished HTML.
 */
const emails: Record<string, { subject: string; component: Component<any>; props: Record<string, string> }> = {
	resetPasswordTemplate: {
		subject: 'Reset your password',
		component: PasswordReset,
		props: { resetUrl: '{APP_URL}/confirm-reset/{TOKEN}' }
	},
	verificationTemplate: {
		subject: 'Confirm your email address',
		component: Verification,
		props: { verifyUrl: '{APP_URL}/confirm-verification/{TOKEN}' }
	}
};

type Admin = { collections: { getOne(name: string): Promise<any>; update(name: string, body: any): Promise<any> } };

export async function syncAuthEmails(
	admin: Admin,
	context: { site: { name: string; origin: string }; locale?: string }
) {
	const users = await admin.collections.getOne('users');
	const changed: Record<string, { subject: string; body: string }> = {};
	for (const [setting, email] of Object.entries(emails)) {
		const { html } = await render(email.component, email.props, context);
		// PocketBase wraps the body in a page of its own, so it gets ours without one.
		const body = html.slice(html.indexOf('>', html.indexOf('<body')) + 1, html.lastIndexOf('</body>'));
		const current = users[setting] ?? {};
		if (current.subject !== email.subject || current.body !== body) {
			changed[setting] = { subject: email.subject, body };
		}
	}
	if (Object.keys(changed).length > 0) await admin.collections.update('users', changed);
	return Object.keys(changed);
}
