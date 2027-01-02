import { describe, it, expect } from "vitest";
import * as devalue from "devalue";
import type { Match } from "@velastack/kit";
import type { RouteId } from "./$types";

describe("GET /confirm-email-change/[token]", () => {
  it("should render the confirm-email-change page", async (context) => {
    const response = await context.request.get(
      "/confirm-email-change/123456" satisfies Match<RouteId>,
    );
    expect(response.status).toBe(200);
  });
});

describe("POST /confirm-email-change/[token]", () => {
  // PocketBase answers 400 to a link it no longer accepts: expired, already
  // used, or not one of its own.
  it("should report a link PocketBase refuses on the form", async (context) => {
    const response = await context.request
      .post("/confirm-email-change/not-a-token" satisfies Match<RouteId>)
      .type("form")
      .send({ password: "password" });
    const data = devalue.parse(response.body.data);
    expect(response.body.status).toBe(400);
    expect(data.form.message.text).toBe(
      "This link is invalid or has expired. Request a new one.",
    );
  });
});
