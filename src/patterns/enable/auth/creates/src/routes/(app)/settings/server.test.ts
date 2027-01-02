import { describe, it, expect } from "vitest";
import { getTokenPayload } from "pocketbase-sveltekit";
import type { Match } from "@velastack/kit";
import type { RouteId } from "./$types";

const newPassword = "a-new-password";

/** The `pb_auth` cookie a response sets, as its `Set-Cookie` line. */
function sessionCookie(response: { get(name: string): unknown }): string {
  const cookies = (response.get("Set-Cookie") ?? []) as string[];
  const session = cookies.find((cookie) => cookie.startsWith("pb_auth="));
  expect(session).toBeDefined();
  return session!;
}

describe("POST /settings?/changePassword", () => {
  it("should change the password", async (context) => {
    // Optional once enable-whatsapp has run; the test user always has one.
    const email = context.user.email!;
    await context.agent.authenticateUser();
    const response = await context.agent
      .post("/settings?/changePassword")
      .type("form")
      .send({ password: newPassword, passwordConfirm: newPassword });
    expect(response.body.status).toBe(200);

    // `context.pb` holds a session from before the change, and PocketBase
    // turns away every request that carries a dead token, sign-in included.
    context.pb.authStore.clear();
    const users = context.pb.collection("users");
    await expect(
      users.authWithPassword(email, "password"),
    ).rejects.toMatchObject({ status: 400 });
    const { record } = await users.authWithPassword(email, newPassword);
    expect(record.id).toBe(context.user.id);
  });

  // PocketBase ends every session of an account whose password changes, the
  // one that changed it included. A browser posts this form as a page
  // request, so the layout loads run after the action, with what the action
  // left of the session: without one, a load that reads as the user fails
  // and the answer is a 500.
  it("should keep the user signed in", async (context) => {
    await context.agent.authenticateUser();
    const response = await context.agent
      .post("/settings?/changePassword")
      .set("Accept", "text/html")
      .type("form")
      .send({ password: newPassword, passwordConfirm: newPassword });
    expect(response.status).toBe(200);

    const [session] = sessionCookie(response).split(";");
    const next = await context.request
      .get("/settings" satisfies Match<RouteId>)
      .set("Cookie", session!);
    expect(next.status).toBe(200);
  });

  it("should end the other sessions of the account", async (context) => {
    // `context.pb` signed in as the user before the test started.
    await context.agent.authenticateUser();
    await context.agent
      .post("/settings?/changePassword")
      .type("form")
      .send({ password: newPassword, passwordConfirm: newPassword });

    await expect(
      context.pb.collection("users").authRefresh(),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("should set a session cookie that expires with its token", async (context) => {
    await context.agent.authenticateUser();
    const response = await context.agent
      .post("/settings?/changePassword")
      .type("form")
      .send({ password: newPassword, passwordConfirm: newPassword });

    const session = sessionCookie(response);
    const [pair] = session.split(";");
    const { token } = JSON.parse(
      decodeURIComponent(pair!.slice("pb_auth=".length)),
    );
    // A token made after the change: the one the request came with is dead.
    await expect(
      context.pb.collection("users").authRefresh({
        headers: { Authorization: token },
      }),
    ).resolves.toMatchObject({ record: { id: context.user.id } });
    const expires = new Date(getTokenPayload(token).exp * 1000);
    expect(session).toContain(`Expires=${expires.toUTCString()}`);
    expect(session).not.toMatch(/max-age/i);
  });

  it("should not change the password if the confirmation differs", async (context) => {
    await context.agent.authenticateUser();
    const response = await context.agent
      .post("/settings?/changePassword")
      .type("form")
      .send({ password: newPassword, passwordConfirm: "something-else" });
    expect(response.body.status).toBe(400);

    const { record } = await context.pb
      .collection("users")
      .authWithPassword(context.user.email!, "password");
    expect(record.id).toBe(context.user.id);
  });
});
