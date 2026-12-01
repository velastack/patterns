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

		const email = await waitForEmail(context.admin, { to, mailer: 'team-invite' });
		expect(email.status).toBe('captured');
		expect(email.subject).toBe('Ada Lovelace invited you to join Acme <b>Design</b>');
		// The team name is the inviter's to choose: it is text, never markup.
		expect(email.html).toContain('Acme &lt;b>Design&lt;/b>');
		expect(email.html).not.toContain('<b>Design</b>');
		expect(email.text).toContain('Accept invitation: http');

		const link = new URL(email.links[0]);
		expect(link.origin).toBe('http://localhost:5173');
		expect(link.pathname).toMatch(/^\/invite\/[a-z0-9]{15}$/);

		// The invitee signs up with that address and has verified nothing yet.
		const invitee = await context.admin
			.collection('users')
			.create({ email: to, password: 'password', passwordConfirm: 'password' });
		const agent = await signedIn(to);

		// Without the secret from the email, an unverified account is refused.
		const refused = await agent.post(link.pathname).type('form').send({});
		expect(refused.status).toBe(403);

		await agent.post(link.pathname + link.search).type('form').send({});
		const memberships = await context.admin.collection('team_memberships').getFullList({
			filter: `team = "${team.id}" && user = "${invitee.id}"`
		});
		expect(memberships).toHaveLength(1);
		expect((await context.admin.collection('users').getOne(invitee.id)).verified).toBe(true);
		await context.admin.collection('users').delete(invitee.id);
	});

	it('refuses the link to an account with another address', async (context) => {
		const to = `invitee-${rand()}@example.com`;
		await context.agent.post(`/teams/${team.id}/invite`).type('form').send({ email: to });
		const email = await waitForEmail(context.admin, { to });
		const link = new URL(email.links[0]);

		const other = await context.admin.collection('users').create({
			email: `other-${rand()}@example.com`,
			password: 'password',
			passwordConfirm: 'password',
			verified: true
		});
		const agent = await signedIn(other.email);
		const res = await agent.post(link.pathname + link.search).type('form').send({});
		expect(res.status).toBe(403);
		await context.admin.collection('users').delete(other.id);
	});

	it('sends once per invite, and a resend straight after is held back', async (context) => {
		const to = `invitee-${rand()}@example.com`;
		await context.agent.post(`/teams/${team.id}/invite`).type('form').send({ email: to });
		// The same address again is the same invite: the unique index refuses it.
		await context.agent.post(`/teams/${team.id}/invite`).type('form').send({ email: to.toUpperCase() });
		await waitForEmail(context.admin, { to });

		const [invite] = await context.admin
			.collection('team_invites')
			.getFullList({ filter: `team = "${team.id}"` });
		await context.agent.post(`/teams/${team.id}?/resendInvite`).type('form').send({ invite_id: invite.id });

		await new Promise((resolve) => setTimeout(resolve, 1500));
		expect(await emails(context.admin, { to })).toHaveLength(1);
	});

	it('lets a member see nothing and resend nothing', async (context) => {
		const to = `invitee-${rand()}@example.com`;
		await context.agent.post(`/teams/${team.id}/invite`).type('form').send({ email: to });
		await waitForEmail(context.admin, { to });
		const [invite] = await context.admin
			.collection('team_invites')
			.getFullList({ filter: `team = "${team.id}"` });

		const member = await context.admin.collection('users').create({
			email: `member-${rand()}@example.com`,
			password: 'password',
			passwordConfirm: 'password',
			verified: true
		});
		await context.admin
			.collection('team_memberships')
			.create({ team: team.id, user: member.id, role: 'member' });
		const agent = await signedIn(member.email);
		const res = await agent.post(`/teams/${team.id}?/resendInvite`).type('form').send({ invite_id: invite.id });
		expect(res.body.status ?? res.status).not.toBe(200);
		await new Promise((resolve) => setTimeout(resolve, 800));
		expect(await emails(context.admin, { to })).toHaveLength(1);
		await context.admin.collection('users').delete(member.id);
	});
});
