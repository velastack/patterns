import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import supertest from "supertest";
import PocketBase from "pocketbase-sveltekit";
import type { TestContext } from "@velastack/pocketbase/testing";
import type { Match } from "@velastack/kit";
import type { RouteId } from "./$types";

const servers = inject("vela");
const rand = () => Math.random().toString(36).slice(2);

let team: { id: string; name: string };
const created: string[] = [];

/** A user with this address, and an agent and an API client signed in as them. */
async function account(
  context: TestContext,
  email: string,
  verified: boolean,
) {
  const user = await context.admin.collection("users").create({
    email,
    password: "password",
    passwordConfirm: "password",
    verified,
  });
  created.push(user.id);
  const client = new PocketBase(servers.pocketbaseUrl);
  await client.collection("users").authWithPassword(email, "password");
  const agent = supertest.agent(servers.appUrl);
  agent.set("Cookie", client.authStore.exportToCookie().split(";")[0]);
  return { user, client, agent };
}

async function memberships(context: TestContext, userId: string) {
  return context.admin.collection("team_memberships").getFullList({
    filter: `team = "${team.id}" && user = "${userId}"`,
  });
}

beforeEach(async (context) => {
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
  await context.admin
    .collection("teams")
    .delete(team.id)
    .catch(() => {});
  for (const id of created.splice(0)) {
    await context.admin
      .collection("users")
      .delete(id)
      .catch(() => {});
  }
});

describe("POST /invite/[id]", () => {
  it("a verified account with the invited address joins the team", async (context) => {
    const email = `invitee-${rand()}@example.com`;
    const invite = await context.admin
      .collection("team_invites")
      .create({ team: team.id, email });
    const { user, agent } = await account(context, email, true);

    const page = await agent.get(
      `/invite/${invite.id}` satisfies Match<RouteId>,
    );
    expect(page.status).toBe(200);

    await agent
      .post(`/invite/${invite.id}` satisfies Match<RouteId>)
      .type("form")
      .send({});

    const joined = await memberships(context, user.id);
    expect(joined.map((membership) => membership.role)).toEqual(["member"]);
    // The invite is used up.
    await expect(
      context.admin.collection("team_invites").getOne(invite.id),
    ).rejects.toThrow();
  });

  it("an unverified account with the invited address is refused, and cannot list the invite", async (context) => {
    const email = `invitee-${rand()}@example.com`;
    const invite = await context.admin
      .collection("team_invites")
      .create({ team: team.id, email });
    // Anyone can register an address they do not own.
    const { user, client, agent } = await account(context, email, false);

    expect(await client.collection("team_invites").getFullList()).toEqual([]);

    const response = await agent
      .post(`/invite/${invite.id}` satisfies Match<RouteId>)
      .type("form")
      .send({});
    expect(response.status).toBe(403);
    expect(await memberships(context, user.id)).toHaveLength(0);
    expect(
      await context.admin.collection("team_invites").getOne(invite.id),
    ).toBeDefined();
  });

  it("the invited address matches whatever its letter case", async (context) => {
    const local = `Mixed-${rand()}`;
    const invite = await context.admin
      .collection("team_invites")
      .create({ team: team.id, email: `${local}@Example.com` });
    const { user, client, agent } = await account(
      context,
      `${local.toLowerCase()}@example.com`,
      true,
    );

    const listed = await client.collection("team_invites").getFullList();
    expect(listed.map((item) => item.id)).toEqual([invite.id]);

    await agent
      .post(`/invite/${invite.id}` satisfies Match<RouteId>)
      .type("form")
      .send({});
    expect(await memberships(context, user.id)).toHaveLength(1);
  });

  it("a team owner cannot accept someone else's invite", async (context) => {
    const invite = await context.admin
      .collection("team_invites")
      .create({ team: team.id, email: `someone-${rand()}@example.com` });
    await context.admin
      .collection("users")
      .update(context.user.id, { verified: true });
    await context.agent.authenticateUser();

    const response = await context.agent
      .post(`/invite/${invite.id}` satisfies Match<RouteId>)
      .type("form")
      .send({});
    expect(response.status).toBe(403);

    const mine = await memberships(context, context.user.id);
    expect(mine.map((membership) => membership.role)).toEqual(["owner"]);
    expect(
      await context.admin.collection("team_invites").getOne(invite.id),
    ).toBeDefined();
  });

  it("a verified account with another address is refused", async (context) => {
    const invite = await context.admin
      .collection("team_invites")
      .create({ team: team.id, email: `invitee-${rand()}@example.com` });
    const { user, agent } = await account(
      context,
      `other-${rand()}@example.com`,
      true,
    );

    const response = await agent
      .post(`/invite/${invite.id}` satisfies Match<RouteId>)
      .type("form")
      .send({});
    expect(response.status).toBe(403);
    expect(await memberships(context, user.id)).toHaveLength(0);
  });

  it("an expired invite is refused", async (context) => {
    const email = `invitee-${rand()}@example.com`;
    const invite = await context.admin.collection("team_invites").create({
      team: team.id,
      email,
      expires: new Date(Date.now() - 60_000).toISOString(),
    });
    const { user, agent } = await account(context, email, true);

    const response = await agent
      .post(`/invite/${invite.id}` satisfies Match<RouteId>)
      .type("form")
      .send({});
    expect(response.status).toBe(403);
    expect(await memberships(context, user.id)).toHaveLength(0);
  });

  it("someone who is already a member gets no second membership", async (context) => {
    const email = `invitee-${rand()}@example.com`;
    const { user, agent } = await account(context, email, true);
    await context.admin
      .collection("team_memberships")
      .create({ team: team.id, user: user.id, role: "admin" });
    const invite = await context.admin
      .collection("team_invites")
      .create({ team: team.id, email });

    await agent
      .post(`/invite/${invite.id}` satisfies Match<RouteId>)
      .type("form")
      .send({});

    const mine = await memberships(context, user.id);
    expect(mine.map((membership) => membership.role)).toEqual(["admin"]);
  });

  it("returns 404 for an invite that does not exist", async (context) => {
    await context.agent.authenticateUser();
    const response = await context.agent.get(
      `/invite/nobody000000000` satisfies Match<RouteId>,
    );
    expect(response.status).toBe(404);
  });
});

describe("the team_memberships collection", () => {
  it("holds one membership per person per team", async (context) => {
    await expect(
      context.admin.collection("team_memberships").create({
        team: team.id,
        user: context.user.id,
        role: "member",
      }),
    ).rejects.toThrow();
  });
});
