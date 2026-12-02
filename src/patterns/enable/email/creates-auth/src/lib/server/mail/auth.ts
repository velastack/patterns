import type { Component } from 'svelte';
import { building } from '$app/env';
import Verification from '#lib/emails/auth/verification.svelte';
import PasswordReset from '#lib/emails/auth/password-reset.svelte';
import EmailChange from '#lib/emails/auth/email-change.svelte';
import Otp from '#lib/emails/auth/otp.svelte';
import LoginAlert from '#lib/emails/auth/login-alert.svelte';
import { mail } from '#lib/server/mail.js';
import { getAdmin } from '#lib/server/workflows.js';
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
 * So these templates are written once for everyone: one language (the
 * default one), and no `{#if}` on who the email is for. PocketBase puts the
 * body inside a plain page of its own and derives the text version itself.
 */
export interface AuthEmail {
	subject: string;
	component: Component<any>;
	/** The template's props, with PocketBase's placeholders as their values. */
	props: Record<string, string>;
}

export const authEmails = {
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
	otp: {
		subject: 'Your sign-in code',
		component: Otp,
		props: { code: '{OTP}' }
	},
	loginAlert: {
		subject: 'A new sign-in to your account',
		component: LoginAlert,
		props: { info: '{ALERT_INFO}' }
	}
} satisfies Record<string, AuthEmail>;

export type AuthEmailName = keyof typeof authEmails;

interface Template {
	subject: string;
	body: string;
}

/**
 * One auth email as PocketBase will hold it: the subject, and the body without
 * the page around it. `html` and `text` are what /dev/mail shows.
 */
export async function renderAuthEmail(
	name: AuthEmailName
): Promise<Template & { html: string; text: string }> {
	const email: AuthEmail = authEmails[name];
	const site = mail.siteFor();
	// In the default language: PocketBase holds one version of each.
	return mail.withLocale(undefined, async () => {
		const { html, text } = await render(email.component, email.props, {
			site: { name: site.name, origin: site.origin }
		});
		// PocketBase wraps the body in a page of its own, so it gets ours without one.
		const body = html.slice(
			html.indexOf('>', html.indexOf('<body')) + 1,
			html.lastIndexOf('</body>')
		);
		return { subject: email.subject, body, html, text };
	});
}

const same = (held: Partial<Template> | undefined, made: Template) =>
	held?.subject === made.subject && held?.body === made.body;

/**
 * Saves the templates above as the users collection's email templates, and
 * returns the names of the ones that changed. `init` in src/hooks.server.ts
 * calls it when the server starts; only what differs is written.
 *
 * PocketBase records a change as a file in migrations/, under `vela dev` and
 * `vela test:server`. Run `npm run format` and commit it: that is how the
 * templates reach a deployed database before its first request.
 */
export async function syncAuthEmails(): Promise<AuthEmailName[]> {
	if (building) return [];
	try {
		const made = {} as Record<AuthEmailName, Template>;
		for (const name of Object.keys(authEmails) as AuthEmailName[]) {
			const { subject, body } = await renderAuthEmail(name);
			made[name] = { subject, body };
		}

		const admin = await getAdmin();
		const users = await admin.collections.getOne('users');
		// Where PocketBase keeps each one. The last two sit inside a group of
		// other settings (the code's length, whether alerts are on), which is
		// sent back whole.
		const patch: Record<string, unknown> = {};
		const changed: AuthEmailName[] = [];
		if (!same(users.verificationTemplate, made.verification)) {
			patch.verificationTemplate = made.verification;
			changed.push('verification');
		}
		if (!same(users.resetPasswordTemplate, made.passwordReset)) {
			patch.resetPasswordTemplate = made.passwordReset;
			changed.push('passwordReset');
		}
		if (!same(users.confirmEmailChangeTemplate, made.emailChange)) {
			patch.confirmEmailChangeTemplate = made.emailChange;
			changed.push('emailChange');
		}
		if (!same(users.otp?.emailTemplate, made.otp)) {
			patch.otp = { ...users.otp, emailTemplate: made.otp };
			changed.push('otp');
		}
		if (!same(users.authAlert?.emailTemplate, made.loginAlert)) {
			patch.authAlert = { ...users.authAlert, emailTemplate: made.loginAlert };
			changed.push('loginAlert');
		}

		if (changed.length > 0) {
			await admin.collections.update('users', patch);
			console.log(`[mail] auth emails updated in PocketBase: ${changed.join(', ')}`);
		}
		return changed;
	} catch (error) {
		// The server still starts: PocketBase keeps sending what it had.
		console.error('[mail] could not update the auth emails in PocketBase:', error);
		return [];
	}
}
