import { describe, it, expect } from "vitest";
import type { Match } from "@velastack/kit";
import type { RouteId } from "./$types";

describe("GET /confirm-reset/[token]", () => {
  it("should render the confirm-reset page", async (context) => {
    const response = await context.request.get(
      "/confirm-reset/123456" satisfies Match<RouteId>,
    );
    expect(response.status).toBe(200);
  });
});

describe("the password reset email", () => {
  it("links to this page, not to PocketBase's own", async (context) => {
    const users = await context.admin.collections.getOne("users");
    expect(users.resetPasswordTemplate.body).toContain(
      "{APP_URL}/confirm-reset/{TOKEN}",
    );
    expect(users.resetPasswordTemplate.body).not.toContain("/_/#/");
  });
});
