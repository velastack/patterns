import type { Component } from 'svelte';
import PasswordReset from '#lib/emails/auth/password-reset.svelte';
import Verification from '#lib/emails/auth/verification.svelte';
import EmailChange from '#lib/emails/auth/email-change.svelte';
import Otp from '#lib/emails/auth/otp.svelte';
import LoginAlert from '#lib/emails/auth/login-alert.svelte';
import { render } from './render';

/**
 * The emails PocketBase sends itself, written with the app's own templates.
 *
 * PocketBase keeps a subject and a body for each of them on the users
 * collection, and fills in `{APP_URL}`, `{TOKEN}`, `{OTP}` and
 * `{ALERT_INFO}` as it sends. `syncAuthEmails` renders each template once,
 * with those placeholders as its props, and saves the result there. Nothing
 * runs when an email is sent: PocketBase has the finished HTML.
 *
 * So these templates are written once for everyone: one language, and no
 * `{#if}` on who the email is for.
 */
interface AuthEmail {
	subject: string;
	component: Component<any>;
	props: Record<string, string>;
}

export const authEmails: Record<string, AuthEmail> = {
	verification: {
		subject: 'Confirm your email address',
		component: Verification,
		props: { verifyUrl: '{APP_URL}/confirm-verification/{TOKEN}' }
	},
	passwordReset: {
		subject: 'Reset your password',
		component: PasswordReset,
		props: { resetUrl: '{APP_URL}/confirm-reset/{TOKEN}' }
	},
	emailChange: {
		subject: 'Confirm your new email address',
		component: EmailChange,
		props: { confirmUrl: '{APP_URL}/confirm-email-change/{TOKEN}' }
	},
	otp: { subject: 'Your sign-in code', component: Otp, props: { code: '{OTP}' } },
	loginAlert: { subject: 'A new sign-in to your account', component: LoginAlert, props: { info: '{ALERT_INFO}' } }
};

type Admin = { collections: { getOne(name: string): Promise<any>; update(name: string, body: any): Promise<any> } };
type Template = { subject: string; body: string };

export async function syncAuthEmails(
	admin: Admin,
	context: { site: { name: string; origin: string }; locale?: string }
) {
	const made: Record<string, Template> = {};
	for (const [name, email] of Object.entries(authEmails)) {
		const { html } = await render(email.component, email.props, context);
		// PocketBase wraps the body in a page of its own, so it gets ours without one.
		const body = html.slice(html.indexOf('>', html.indexOf('<body')) + 1, html.lastIndexOf('</body>'));
		made[name] = { subject: email.subject, body };
	}

	const users = await admin.collections.getOne('users');
	const same = (a: Template | undefined, b: Template) => a?.subject === b.subject && a?.body === b.body;
	// Where PocketBase keeps each one. The last two sit inside a group of other
	// settings, which is sent back whole.
	const patch: Record<string, unknown> = {};
	if (!same(users.verificationTemplate, made.verification)) patch.verificationTemplate = made.verification;
	if (!same(users.resetPasswordTemplate, made.passwordReset)) patch.resetPasswordTemplate = made.passwordReset;
	if (!same(users.confirmEmailChangeTemplate, made.emailChange)) patch.confirmEmailChangeTemplate = made.emailChange;
	if (!same(users.otp?.emailTemplate, made.otp)) patch.otp = { ...users.otp, emailTemplate: made.otp };
	if (!same(users.authAlert?.emailTemplate, made.loginAlert)) {
		patch.authAlert = { ...users.authAlert, emailTemplate: made.loginAlert };
	}

	if (Object.keys(patch).length > 0) await admin.collections.update('users', patch);
	return Object.keys(patch);
}
