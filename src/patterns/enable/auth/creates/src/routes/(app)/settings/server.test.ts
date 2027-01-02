import { describe, it, expect } from "vitest";

describe("POST /settings?/changeEmail", () => {
  // PocketBase refuses the account's own address, and one another account
  // has.
  it("should report an address PocketBase refuses in a toast", async (context) => {
    await context.agent.authenticateUser();
    const response = await context.agent
      .post("/settings?/changeEmail")
      .type("form")
      .send({ email: context.user.email });
    expect(response.body.status).toBe(400);
    const cookies: string[] = response.get("Set-Cookie") ?? [];
    const flash = cookies.find((cookie) => cookie.startsWith("flash="));
    expect(decodeURIComponent(flash ?? "")).toContain(
      "This email address cannot be used.",
    );
  });
});
