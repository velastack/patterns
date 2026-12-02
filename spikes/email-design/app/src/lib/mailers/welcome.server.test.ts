import { describe, expect, it } from 'vitest';
import { emails } from '../../../test/mail';
import { welcome } from './welcome';

describe('welcome', () => {
	// Nothing is sent under `vela test:server`: the email is kept, and read here.
	it('reaches the user', async (context) => {
		const result = await welcome.deliver({ userId: context.user.id });
		expect(result.status).toBe('captured');

		const [email] = await emails(context.admin, { to: context.user.email, mailer: 'welcome' });
		expect(email.subject).toBe('Welcome');
		expect(email.links[0]).toMatch(/\/dashboard$/);
	});

	it('sends nothing to a user who is gone', async () => {
		expect((await welcome.deliver({ userId: 'nobody000000000' })).status).toBe('skipped');
	});
});
