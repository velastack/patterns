import { describe, expect, it } from 'vitest';

describe('/dev/mail', () => {
	// The server tests run the app in development mode, where the previews are on.
	it('lists the mailers', async (context) => {
		const response = await context.request.get('/dev/mail/__data.json');
		expect(response.status).toBe(200);
		expect(response.text).toContain('previews');
	});

	it('answers 404 for a mailer that does not exist', async (context) => {
		const response = await context.request.get('/dev/mail/no-such-mailer');
		expect(response.status).toBe(404);
	});
});
