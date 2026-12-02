import { describe, it, expect } from "vitest";
import type { Match } from "@velastack/kit";
import type { RouteId } from "./$types";

describe("POST /join/[id]", () => {
  it("joins the team once, however often the link is used", async (context) => {
    const owner = await context.admin.collection("users").create({
      email: `test-${Math.random().toString(36).slice(2)}@example.com`,
      password: "password",
      passwordConfirm: "password",
    });
    const team = await context.admin.collection("teams").create({
      name: "Test Team",
      owner: owner.id,
    });
    const link = await context.admin
      .collection("team_invite_links")
      .create({ team: team.id });

    await context.agent.authenticateUser();
    for (let i = 0; i < 2; i++) {
      const response = await context.agent
        .post(`/join/${link.id}` satisfies Match<RouteId>)
        .type("form")
        .send({});
      // A second membership would be a 500 from the unique index.
      expect(response.status).toBeLessThan(500);
    }

    const memberships = await context.admin
      .collection("team_memberships")
      .getFullList({
        filter: `team = "${team.id}" && user = "${context.user.id}"`,
      });
    expect(memberships.map((membership) => membership.role)).toEqual([
      "member",
    ]);

    await context.admin.collection("teams").delete(team.id);
    await context.admin.collection("users").delete(owner.id);
  });
});
