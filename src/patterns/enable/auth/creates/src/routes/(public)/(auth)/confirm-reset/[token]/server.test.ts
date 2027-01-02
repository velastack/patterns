import { describe, it, expect } from "vitest";
import * as devalue from "devalue";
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

describe("POST /confirm-reset/[token]", () => {
  // PocketBase answers 400 to a link it no longer accepts: expired, already
  // used, or not one of its own.
  it("should report a link PocketBase refuses on the form", async (context) => {
    const response = await context.request
      .post("/confirm-reset/not-a-token" satisfies Match<RouteId>)
      .type("form")
      .send({ password: "new-password", passwordConfirm: "new-password" });
    const data = devalue.parse(response.body.data);
    expect(response.body.status).toBe(400);
    expect(data.form.message.text).toBe(
      "This link is invalid or has expired. Request a new one.",
    );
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
