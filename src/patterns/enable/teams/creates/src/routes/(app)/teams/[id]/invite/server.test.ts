import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import type { Agent } from "supertest";
import PocketBase from "pocketbase-sveltekit";
import type { Match } from "@velastack/kit";
import * as devalue from "devalue";
import type { RouteId } from "./$types";

/**
 * Signs the agent in as someone else, against PocketBase and with the session
 * in the `pb_auth` cookie, the way test/setup.ts signs it in. The app's own
 * login page is not involved.
 */
async function signIn(agent: Agent, email: string, password: string) {
  const client = new PocketBase(inject("vela").pocketbaseUrl);
  await client.collection("users").authWithPassword(email, password);
  agent.set("Cookie", client.authStore.exportToCookie().split(";")[0]);
}

let team: { id: string; name: string };

beforeEach(async (context) => {
  await context.agent.authenticateUser();

  team = await context.admin.collection("teams").create({
    name: "Test Team",
    owner: context.user.id,
  });

  await context.admin.collection("team_memberships").create({
    team: team.id,
    user: context.user.id,
    role: "owner",
  });
});

afterEach(async (context) => {
  try {
    await context.admin.collection("teams").delete(team.id);
  } catch {}
});

describe("GET /teams/[id]/invite", () => {
  it("authenticated user should be able to access invite page", async (context) => {
    const response = await context.agent.get(
      `/teams/${team.id}/invite` satisfies Match<RouteId>,
    );
    expect(response.status).toBe(200);
  });
});

describe("POST /teams/[id]/invite", () => {
  it("owner should be able to create invite with valid email", async (context) => {
    const inviteEmail = `test-${Math.random().toString(36).slice(2)}@example.com`;

    await context.agent
      .post(`/teams/${team.id}/invite` satisfies Match<RouteId>)
      .type("form")
      .send({
        email: inviteEmail,
      });

    const invites = await context.admin
      .collection("team_invites")
      .getList(1, 1, {
        filter: `team = "${team.id}" && email = "${inviteEmail}"`,
      });
    expect(invites.items).toHaveLength(1);
    expect(invites.items[0].email).toBe(inviteEmail);
    expect(invites.items[0].team).toBe(team.id);
  });

  it("admin should be able to create invite with valid email", async (context) => {
    const email = `test-${Math.random().toString(36).slice(2)}@example.com`;
    const password = "password";

    const adminUser = await context.admin.collection("users").create({
      email,
      password,
      passwordConfirm: password,
    });

    await context.admin.collection("team_memberships").create({
      team: team.id,
      user: adminUser.id,
      role: "admin",
    });

    await signIn(context.agent, email, password);

    const inviteEmail = `test-${Math.random().toString(36).slice(2)}@example.com`;

    await context.agent
      .post(`/teams/${team.id}/invite` satisfies Match<RouteId>)
      .type("form")
      .send({
        email: inviteEmail,
      });

    const invites = await context.admin
      .collection("team_invites")
      .getList(1, 1, {
        filter: `team = "${team.id}" && email = "${inviteEmail}"`,
      });
    expect(invites.items).toHaveLength(1);
    expect(invites.items[0].email).toBe(inviteEmail);
    expect(invites.items[0].team).toBe(team.id);

    context.admin.collection("users").delete(adminUser.id);
  });

  it("member should not be able to create invite", async (context) => {
    const email = `test-${Math.random().toString(36).slice(2)}@example.com`;
    const password = "password";

    const memberUser = await context.admin.collection("users").create({
      email,
      password,
      passwordConfirm: password,
    });

    await context.admin.collection("team_memberships").create({
      team: team.id,
      user: memberUser.id,
      role: "member",
    });

    await signIn(context.agent, email, password);

    const inviteEmail = `test-${Math.random().toString(36).slice(2)}@example.com`;

    await context.agent
      .post(`/teams/${team.id}/invite` satisfies Match<RouteId>)
      .type("form")
      .send({
        email: inviteEmail,
      });

    const invites = await context.admin
      .collection("team_invites")
      .getList(1, 1, {
        filter: `team = "${team.id}" && email = "${inviteEmail}"`,
      });
    expect(invites.items).toHaveLength(0);

    context.admin.collection("users").delete(memberUser.id);
  });

  it("stores the address in lower case", async (context) => {
    const local = `Mixed-${Math.random().toString(36).slice(2)}`;

    await context.agent
      .post(`/teams/${team.id}/invite` satisfies Match<RouteId>)
      .type("form")
      .send({ email: `${local}@Example.com` });

    const invites = await context.admin
      .collection("team_invites")
      .getFullList({ filter: `team = "${team.id}"` });
    expect(invites.map((invite) => invite.email)).toEqual([
      `${local.toLowerCase()}@example.com`,
    ]);
    // Who invited, and until when the invitation can be accepted.
    expect(invites[0].invited_by).toBe(context.user.id);
    expect(new Date(invites[0].expires).getTime()).toBeGreaterThan(Date.now());
  });

  it("the same address is invited once, whatever its letter case", async (context) => {
    const inviteEmail = `test-${Math.random().toString(36).slice(2)}@example.com`;

    for (const email of [inviteEmail, inviteEmail, inviteEmail.toUpperCase()]) {
      await context.agent
        .post(`/teams/${team.id}/invite` satisfies Match<RouteId>)
        .type("form")
        .send({ email });
    }

    const invites = await context.admin
      .collection("team_invites")
      .getFullList({ filter: `team = "${team.id}"` });
    expect(invites).toHaveLength(1);

    // The index, not only the action, is what refuses a second one.
    await expect(
      context.admin
        .collection("team_invites")
        .create({ team: team.id, email: inviteEmail.toUpperCase() }),
    ).rejects.toThrow();
  });

  it("someone who is already a member is not invited", async (context) => {
    const response = await context.agent
      .post(`/teams/${team.id}/invite` satisfies Match<RouteId>)
      .type("form")
      .send({ email: String(context.user.email).toUpperCase() });

    const data = devalue.parse(response.body.data);
    expect(data.form.valid).toBe(false);

    const invites = await context.admin
      .collection("team_invites")
      .getFullList({ filter: `team = "${team.id}"` });
    expect(invites).toHaveLength(0);
  });

  it("an invite cannot be created in someone else's name", async (context) => {
    const other = await context.admin.collection("users").create({
      email: `test-${Math.random().toString(36).slice(2)}@example.com`,
      password: "password",
      passwordConfirm: "password",
    });

    // Straight to the API, as the owner: the create rule is what refuses it.
    await expect(
      context.pb.collection("team_invites").create({
        team: team.id,
        email: `test-${Math.random().toString(36).slice(2)}@example.com`,
        invited_by: other.id,
      }),
    ).rejects.toThrow();

    await context.admin.collection("users").delete(other.id);
  });

  it("holds an inviter to twenty invitations an hour", async (context) => {
    for (let i = 0; i < 20; i++) {
      await context.admin.collection("team_invites").create({
        team: team.id,
        email: `cap-${i}-${Math.random().toString(36).slice(2)}@example.com`,
        invited_by: context.user.id,
      });
    }

    const inviteEmail = `test-${Math.random().toString(36).slice(2)}@example.com`;
    const response = await context.agent
      .post(`/teams/${team.id}/invite` satisfies Match<RouteId>)
      .type("form")
      .send({ email: inviteEmail });

    const data = devalue.parse(response.body.data);
    expect(data.form.valid).toBe(false);

    const invites = await context.admin
      .collection("team_invites")
      .getFullList({ filter: `team = "${team.id}"` });
    expect(invites).toHaveLength(20);
  });

  it("should return 400 for invalid email", async (context) => {
    const response = await context.agent
      .post(`/teams/${team.id}/invite` satisfies Match<RouteId>)
      .type("form")
      .send({
        email: "invalid-email",
      });

    const data = devalue.parse(response.body.data);
    expect(data.form.valid).toBe(false);
  });

  it("should return 400 for missing email", async (context) => {
    const response = await context.agent
      .post(`/teams/${team.id}/invite` satisfies Match<RouteId>)
      .type("form")
      .send({});

    const data = devalue.parse(response.body.data);
    expect(data.form.valid).toBe(false);
  });

  it("should return 400 for empty email", async (context) => {
    const response = await context.agent
      .post(`/teams/${team.id}/invite` satisfies Match<RouteId>)
      .type("form")
      .send({
        email: "",
      });

    const data = devalue.parse(response.body.data);
    expect(data.form.valid).toBe(false);
  });
});
