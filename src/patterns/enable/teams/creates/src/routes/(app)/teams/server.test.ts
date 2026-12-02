import { describe, it, expect } from "vitest";
import type { Match } from "@velastack/kit";
import type { RouteId } from "./$types";

describe("GET /teams", () => {
  it("authenticated user should be able to access the teams page", async (context) => {
    await context.agent.authenticateUser();
    const response = await context.agent.get("/teams" satisfies Match<RouteId>);
    expect(response.status).toBe(200);
  });
});

describe("POST /teams?/acceptInvite", () => {
  it("accepts an invite for the signed-in user's verified address", async (context) => {
    const other = await context.admin.collection("users").create({
      email: `test-${Math.random().toString(36).slice(2)}@example.com`,
      password: "password",
      passwordConfirm: "password",
    });
    const team = await context.admin.collection("teams").create({
      name: "Test Team",
      owner: other.id,
    });
    const invite = await context.admin
      .collection("team_invites")
      .create({ team: team.id, email: context.user.email });

    await context.agent.authenticateUser();

    // Not verified yet: the invite is not theirs to accept.
    const refused = await context.agent
      .post("/teams?/acceptInvite")
      .type("form")
      .send({ invite_id: invite.id });
    expect(refused.status).toBe(403);

    await context.admin
      .collection("users")
      .update(context.user.id, { verified: true });
    await context.agent
      .post("/teams?/acceptInvite")
      .type("form")
      .send({ invite_id: invite.id });

    const memberships = await context.admin
      .collection("team_memberships")
      .getFullList({
        filter: `team = "${team.id}" && user = "${context.user.id}"`,
      });
    expect(memberships).toHaveLength(1);

    await context.admin.collection("teams").delete(team.id);
    await context.admin.collection("users").delete(other.id);
  });

  it("an owner cannot accept an invite sent to someone else", async (context) => {
    const team = await context.admin.collection("teams").create({
      name: "Test Team",
      owner: context.user.id,
    });
    await context.admin.collection("team_memberships").create({
      team: team.id,
      user: context.user.id,
      role: "owner",
    });
    const invite = await context.admin.collection("team_invites").create({
      team: team.id,
      email: `test-${Math.random().toString(36).slice(2)}@example.com`,
    });
    await context.admin
      .collection("users")
      .update(context.user.id, { verified: true });

    await context.agent.authenticateUser();
    const response = await context.agent
      .post("/teams?/acceptInvite")
      .type("form")
      .send({ invite_id: invite.id });
    expect(response.status).toBe(403);

    const memberships = await context.admin
      .collection("team_memberships")
      .getFullList({
        filter: `team = "${team.id}" && user = "${context.user.id}"`,
      });
    expect(memberships.map((membership) => membership.role)).toEqual([
      "owner",
    ]);

    await context.admin.collection("teams").delete(team.id);
  });
});
