// What the generated invite flow allows TODAY (patterns 0.15.3), before any change.
// Drop into src/routes/(app)/invite/[id]/ of a fresh project with auth + teams and
// run `vela test:server today.server`. All four passed on 2026-12-01.
import { describe, it, expect, beforeEach, afterEach, inject } from 'vitest';
import supertest from 'supertest';
import PocketBase from 'pocketbase-sveltekit';

const servers = inject('vela');
let team: { id: string };

async function agentFor(email: string) {
	const client = new PocketBase(servers.pocketbaseUrl);
	await client.collection('users').authWithPassword(email, 'password');
	const agent = supertest.agent(servers.appUrl);
	agent.set('Cookie', client.authStore.exportToCookie().split(';')[0]);
	return { agent, client };
}

beforeEach(async (context) => {
	team = await context.admin.collection('teams').create({ name: 'T', owner: context.user.id });
	await context.admin
		.collection('team_memberships')
		.create({ team: team.id, user: context.user.id, role: 'owner' });
});
afterEach(async (context) => {
	await context.admin.collection('teams').delete(team.id).catch(() => {});
});

const rand = () => Math.random().toString(36).slice(2);

describe('invite acceptance today', () => {
	it('an UNVERIFIED account with the invited address can accept', async (context) => {
		const email = `victim-${rand()}@example.com`;
		const invite = await context.admin.collection('team_invites').create({ team: team.id, email });
		// Someone who does not own the mailbox registers the address first.
		const squatter = await context.admin
			.collection('users')
			.create({ email, password: 'password', passwordConfirm: 'password' });
		expect(squatter.verified).toBe(false);
		const { agent, client } = await agentFor(email);
		// They do not even need the link: the list rule shows them the invite.
		const visible = await client.collection('team_invites').getFullList();
		expect(visible.map((i) => i.id)).toContain(invite.id);
		await agent.post(`/invite/${invite.id}`).type('form').send({});
		const memberships = await context.admin.collection('team_memberships').getFullList({
			filter: `team = "${team.id}" && user = "${squatter.id}"`
		});
		expect(memberships).toHaveLength(1);
		await context.admin.collection('users').delete(squatter.id);
	});

	it('an address that differs only in case cannot see its invite', async (context) => {
		const local = `Mixed-${rand()}`;
		const invite = await context.admin
			.collection('team_invites')
			.create({ team: team.id, email: `${local}@Example.com` });
		const user = await context.admin.collection('users').create({
			email: `${local.toLowerCase()}@example.com`,
			password: 'password',
			passwordConfirm: 'password'
		});
		const { agent } = await agentFor(user.email);
		const res = await agent.get(`/invite/${invite.id}`);
		expect(res.status).toBe(404);
		await context.admin.collection('users').delete(user.id);
	});

	it('a team owner can "accept" someone else\'s invite and gets a second membership', async (context) => {
		const invite = await context.admin
			.collection('team_invites')
			.create({ team: team.id, email: `someone-${rand()}@example.com` });
		await context.agent.authenticateUser();
		await context.agent.post(`/invite/${invite.id}`).type('form').send({});
		const memberships = await context.admin.collection('team_memberships').getFullList({
			filter: `team = "${team.id}" && user = "${context.user.id}"`
		});
		const left = await context.admin
			.collection('team_invites')
			.getFullList({ filter: `id = "${invite.id}"` });
		expect(memberships.map((m) => m.role).sort()).toEqual(['member', 'owner']);
		expect(left).toHaveLength(0);
	});

	it('the same address can be invited twice, and a member can be invited', async (context) => {
		await context.agent.authenticateUser();
		const email = `dupe-${rand()}@example.com`;
		for (let i = 0; i < 2; i++) {
			await context.agent.post(`/teams/${team.id}/invite`).type('form').send({ email });
		}
		await context.agent
			.post(`/teams/${team.id}/invite`)
			.type('form')
			.send({ email: context.user.email });
		const invites = await context.admin
			.collection('team_invites')
			.getFullList({ filter: `team = "${team.id}"` });
		expect(invites).toHaveLength(3);
	});
});
