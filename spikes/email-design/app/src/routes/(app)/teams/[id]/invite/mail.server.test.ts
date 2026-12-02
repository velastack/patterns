import { describe, it, expect, beforeEach, afterEach, inject } from 'vitest';
import supertest from 'supertest';
import PocketBase from 'pocketbase-sveltekit';
import { emails, waitForEmail } from '../../../../../../test/mail';

const servers = inject('vela');
const rand = () => Math.random().toString(36).slice(2);
let team: { id: string; name: string };

async function signedIn(email: string) {
	const client = new PocketBase(servers.pocketbaseUrl);
	await client.collection('users').authWithPassword(email, 'password');
	const agent = supertest.agent(servers.appUrl);
	agent.set('Cookie', client.authStore.exportToCookie().split(';')[0]);
	return agent;
}

const newUser = (context: any, email: string, verified = false) =>
	context.admin
		.collection('users')
		.create({ email, password: 'password', passwordConfirm: 'password', verified });

beforeEach(async (context) => {
	await context.agent.authenticateUser();
	await context.admin.collection('users').update(context.user.id, { name: 'Ada Lovelace' });
	team = await context.admin
		.collection('teams')
		.create({ name: 'Acme <b>Design</b>', owner: context.user.id });
	await context.admin
		.collection('team_memberships')
		.create({ team: team.id, user: context.user.id, role: 'owner' });
});

afterEach(async (context) => {
	await context.admin.collection('teams').delete(team.id).catch(() => {});
});

describe('inviting by email', () => {
	it('emails the invitee a link that joins the team', async (context) => {
		const to = `invitee-${rand()}@example.com`;
		await context.agent.post(`/teams/${team.id}/invite`).type('form').send({ email: to });

		const email = await waitForEmail({ to, mailer: 'team-invite' });
		// It is here because it was not sent: under test nothing is.
		expect(email.subject).toBe('Ada Lovelace invited you to join Acme <b>Design</b>');
		// The team name is the inviter's to choose: it is text, never markup.
		expect(email.html).toContain('Acme &lt;b');
		expect(email.html).not.toContain('<b>Design</b>');
		expect(email.text).toContain('Accept invitation');
		expect(email.text).toContain(email.links[0]);

		const link = new URL(email.links[0]);
		expect(link.origin).toBe('http://localhost:5173');
		expect(link.searchParams.get('token')).toMatch(/^[a-zA-Z0-9]{40}$/);

		// The secret is in the email and nowhere an API answers from: not for the
		// owner who listed the invite, and not in the page's own data.
		const asOwner = await context.pb.collection('team_invites').getFullList();
		expect(asOwner.length).toBeGreaterThan(0);
		expect(JSON.stringify(asOwner)).not.toContain(link.searchParams.get('token'));
		expect(Object.keys(asOwner[0])).not.toContain('secret');
		expect(link.pathname).toMatch(/^\/invite\/[a-z0-9]{15}$/);

		// The invitee signs up with that address and has verified nothing yet.
		const invitee = await newUser(context, to);
		const agent = await signedIn(to);

		// Without the link from the email, an unverified account is refused.
		const refused = await agent.post(link.pathname).type('form').send({});
		expect(refused.status).toBe(403);
		const forged = await agent.post(`${link.pathname}?token=${'A'.repeat(43)}`).type('form').send({});
		expect(forged.status).toBe(403);

		await agent.post(link.pathname + link.search).type('form').send({});
		const memberships = await context.admin.collection('team_memberships').getFullList({
			filter: `team = "${team.id}" && user = "${invitee.id}"`
		});
		expect(memberships).toHaveLength(1);
		// Joining a team changes nothing about the account.
		expect((await context.admin.collection('users').getOne(invitee.id)).verified).toBe(false);
		await context.admin.collection('users').delete(invitee.id);
	});

	it('refuses the link to an account with another address', async (context) => {
		const to = `invitee-${rand()}@example.com`;
		await context.agent.post(`/teams/${team.id}/invite`).type('form').send({ email: to });
		const email = await waitForEmail({ to });
		const link = new URL(email.links[0]);

		const other = await newUser(context, `other-${rand()}@example.com`, true);
		const agent = await signedIn(other.email);
		const res = await agent.post(link.pathname + link.search).type('form').send({});
		expect(res.status).toBe(403);
		await context.admin.collection('users').delete(other.id);
	});

	it('a resend straight after is held back, and the same address is one invite', async (context) => {
		const to = `invitee-${rand()}@example.com`;
		await context.agent.post(`/teams/${team.id}/invite`).type('form').send({ email: to });
		await context.agent.post(`/teams/${team.id}/invite`).type('form').send({ email: to.toUpperCase() });
		await waitForEmail({ to });

		const [invite] = await context.admin
			.collection('team_invites')
			.getFullList({ filter: `team = "${team.id}"` });
		await context.agent.post(`/teams/${team.id}?/resendInvite`).type('form').send({ invite_id: invite.id });

		await new Promise((resolve) => setTimeout(resolve, 1500));
		expect(await emails({ to })).toHaveLength(1);
	});

	it('a later resend sends again, and the first link still works', async (context) => {
		const to = `invitee-${rand()}@example.com`;
		await context.agent.post(`/teams/${team.id}/invite`).type('form').send({ email: to });
		const first = await waitForEmail({ to });

		const [invite] = await context.admin
			.collection('team_invites')
			.getFullList({ filter: `team = "${team.id}"` });
		// Two minutes pass.
		await context.admin.collection('team_invites').update(invite.id, {
			last_sent: new Date(Date.now() - 120_000).toISOString()
		});
		await context.agent.post(`/teams/${team.id}?/resendInvite`).type('form').send({ invite_id: invite.id });
		const second = await waitForEmail({ to }, { count: 2 });
		expect(second.id).not.toBe(first.id);
		expect(second.links[0]).toBe(first.links[0]);

		const invitee = await newUser(context, to);
		const agent = await signedIn(to);
		const link = new URL(first.links[0]);
		await agent.post(link.pathname + link.search).type('form').send({});
		const memberships = await context.admin.collection('team_memberships').getFullList({
			filter: `team = "${team.id}" && user = "${invitee.id}"`
		});
		expect(memberships).toHaveLength(1);
		await context.admin.collection('users').delete(invitee.id);
	});

	it('lets a member resend nothing', async (context) => {
		const to = `invitee-${rand()}@example.com`;
		await context.agent.post(`/teams/${team.id}/invite`).type('form').send({ email: to });
		await waitForEmail({ to });
		const [invite] = await context.admin
			.collection('team_invites')
			.getFullList({ filter: `team = "${team.id}"` });
		await context.admin.collection('team_invites').update(invite.id, {
			last_sent: new Date(Date.now() - 120_000).toISOString()
		});

		const member = await newUser(context, `member-${rand()}@example.com`, true);
		await context.admin
			.collection('team_memberships')
			.create({ team: team.id, user: member.id, role: 'member' });
		const agent = await signedIn(member.email);
		await agent.post(`/teams/${team.id}?/resendInvite`).type('form').send({ invite_id: invite.id });
		await new Promise((resolve) => setTimeout(resolve, 1000));
		expect(await emails({ to })).toHaveLength(1);
		await context.admin.collection('users').delete(member.id);
	});
});

describe('delivery', () => {
	const spike = (context: any, body: Record<string, unknown>) =>
		context.request.post('/api/mail/spike').send(body).then((res: any) => res.body);

	it('every call is its own email', async (context) => {
		const to = `each-${rand()}@example.com`;
		const { results } = await spike(context, { mailer: 'spike-ping', to, times: 3 });
		expect(results).toEqual(['captured', 'captured', 'captured']);
		expect(emails({ to })).toHaveLength(3);
	});

	it('a caller that runs twice with one key queues one email', async (context) => {
		const to = `key-${rand()}@example.com`;
		const key = `receipt:${rand()}`;
		const first = await spike(context, { mailer: 'spike-ping', to, key, later: true });
		const second = await spike(context, { mailer: 'spike-ping', to, key, later: true });
		// The second call is handed the first one's run.
		expect(second.results).toEqual(first.results);
		await waitForEmail({ to });
		await new Promise((resolve) => setTimeout(resolve, 1500));
		expect(emails({ to })).toHaveLength(1);
	});

	it('the site an email is from follows the origin it was asked from', async (context) => {
		const to = `site-${rand()}@example.com`;
		await spike(context, { mailer: 'spike-ping', to, origin: 'http://beta.localhost:5173' });
		await spike(context, { mailer: 'spike-ping', to, origin: 'https://evil.example' });
		const [beta, fallback] = emails({ to });
		expect(beta.from).toBe('"Acme Beta" <hello@beta.example.com>');
		expect(beta.links[0]).toBe('http://beta.localhost:5173/somewhere');
		expect(beta.html).toContain('Acme Beta');
		// An origin that is not one of the sites gets the default, never itself.
		expect(fallback.from).toContain('Acme');
		expect(fallback.links[0]).toBe('http://localhost:5173/somewhere');
	});
});

describe('the emails PocketBase sends', () => {
	it('are the app\'s templates, with PocketBase\'s placeholders where the links go', async (context) => {
		const users = await context.admin.collections.getOne('users');
		expect(users.resetPasswordTemplate.subject).toBe('Reset your password');
		expect(users.resetPasswordTemplate.body).toContain('href="{APP_URL}/confirm-reset/{TOKEN}"');
		expect(users.verificationTemplate.body).toContain('href="{APP_URL}/confirm-verification/{TOKEN}"');
		expect(users.confirmEmailChangeTemplate.body).toContain('href="{APP_URL}/confirm-email-change/{TOKEN}"');
		expect(users.otp.emailTemplate.body).toContain('{OTP}');
		expect(users.authAlert.emailTemplate.body).toContain('{ALERT_INFO}');
		// The layout came along, and the settings beside the templates were left alone.
		expect(users.resetPasswordTemplate.body).toContain('role="presentation"');
		expect(users.otp.length).toBeGreaterThan(0);
		expect(users.otp.duration).toBeGreaterThan(0);
	});
});
