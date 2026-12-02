import { beforeEach, describe, expect, it } from 'vitest';
import { site } from '#lib/site.js';
import { authEmails, syncAuthEmails } from './auth';

describe('the emails PocketBase sends', () => {
	// The app saves them when it starts (`init` in src/hooks.server.ts), and
	// it has started once it has answered a request.
	beforeEach(async (context) => {
		await context.request.get('/');
	});

	it('are the templates in src/lib/emails/auth', async (context) => {
		const users = await context.admin.collections.getOne('users');

		const held = {
			verification: users.verificationTemplate,
			passwordReset: users.resetPasswordTemplate,
			emailChange: users.confirmEmailChangeTemplate,
			otp: users.otp.emailTemplate,
			loginAlert: users.authAlert.emailTemplate
		};
		for (const [name, email] of Object.entries(authEmails)) {
			const template = held[name as keyof typeof held];
			expect(template.subject, name).toBe(email.subject);
			// The layout, and the placeholder PocketBase fills in as it sends.
			expect(template.body, name).toContain(site.name);
			expect(template.body, name).toContain(Object.values(email.props)[0]);
		}
	});

	it('link to the pages of the app', async (context) => {
		const users = await context.admin.collections.getOne('users');
		expect(users.verificationTemplate.body).toContain(
			'href="{APP_URL}/confirm-verification/{TOKEN}"'
		);
		expect(users.resetPasswordTemplate.body).toContain('href="{APP_URL}/confirm-reset/{TOKEN}"');
		expect(users.confirmEmailChangeTemplate.body).toContain(
			'href="{APP_URL}/confirm-email-change/{TOKEN}"'
		);
	});

	it('are written once: a second sync changes nothing', async () => {
		await expect(syncAuthEmails()).resolves.toEqual([]);
	});
});
