import { describe, it, expect, beforeEach, afterEach, inject } from "vitest";
import supertest, { type Agent } from "supertest";
import PocketBase from "pocketbase-sveltekit";
import * as devalue from "devalue";
import type { TestContext } from "@velastack/pocketbase/testing";
import { emails, waitForEmail } from "../../../../../../test/mail";

const servers = inject("vela");
const rand = () => Math.random().toString(36).slice(2);
const address = (name: string) => `${name}-${rand()}@example.com`;

let team: { id: string; name: string };

/** A browser signed in as `email`, the way test/setup.ts signs the agent in. */
async function signedIn(email: string) {
  const client = new PocketBase(servers.pocketbaseUrl);
  await client.collection("users").authWithPassword(email, "password");
  const agent = supertest.agent(servers.appUrl);
  agent.set("Cookie", client.authStore.exportToCookie().split(";")[0]);
  return agent;
}

const newUser = (context: TestContext, email: string, verified = false) =>
  context.admin
    .collection("users")
    .create({
      email,
      password: "password",
      passwordConfirm: "password",
      verified,
    });

const invite = (context: TestContext, email: string) =>
  context.agent.post(`/teams/${team.id}/invite`).type("form").send({ email });

const resend = (agent: Agent, inviteId: string) =>
  agent
    .post(`/teams/${team.id}?/resendInvite`)
    .type("form")
    .send({ invite_id: inviteId });

const theInvite = async (context: TestContext) =>
  (
    await context.admin
      .collection("team_invites")
      .getFullList({ filter: `team = "${team.id}"` })
  )[0];

const members = (context: TestContext, userId: string) =>
  context.admin
    .collection("team_memberships")
    .getFullList({ filter: `team = "${team.id}" && user = "${userId}"` });

/** A minute and more passes since the invitation's last email. */
const later = (context: TestContext, inviteId: string) =>
  context.admin
    .collection("team_invites")
    .update(inviteId, {
      last_sent: new Date(Date.now() - 120_000).toISOString(),
    });

/** The pending invitations as the team page gets them. */
async function pending(context: TestContext) {
  const response = await context.agent.get(`/teams/${team.id}/__data.json`);
  const { nodes } = response.body as {
    nodes: ({ type: string; data: unknown[] } | null)[];
  };
  for (const node of nodes) {
    if (node?.type !== "data") continue;
    const data = devalue.unflatten(node.data) as {
      pendingInvites?: {
        email: string;
        delivery: string | null;
        lastSent: string | null;
      }[];
    };
    if (data.pendingInvites) return data.pendingInvites;
  }
  return [];
}

beforeEach(async (context) => {
  await context.agent.authenticateUser();
  await context.admin
    .collection("users")
    .update(context.user.id, { name: "Ada Lovelace" });
  // A name that tries to be markup: the inviter chooses it, the invitee reads it.
  team = await context.admin
    .collection("teams")
    .create({ name: "Acme <b>Design</b>", owner: context.user.id });
  await context.admin
    .collection("team_memberships")
    .create({ team: team.id, user: context.user.id, role: "owner" });
});

afterEach(async (context) => {
  await context.admin
    .collection("teams")
    .delete(team.id)
    .catch(() => {});
});

describe("an invitation by email", () => {
  it("is emailed with a link that lets a new account join", async (context) => {
    const to = address("invitee");
    await invite(context, to);

    // It is here because it was not sent: under test nothing is.
    const email = await waitForEmail({ to, mailer: "team-invite" });
    expect(email.subject).toBe(
      "Ada Lovelace invited you to join Acme <b>Design</b>",
    );
    // The team's name is text in the email, never markup.
    expect(email.html).toContain("Acme &lt;b");
    expect(email.html).not.toContain("<b>Design</b>");
    expect(email.text).toContain("Accept invitation");
    expect(email.text).toContain(email.links[0]);

    const link = new URL(email.links[0]);
    expect(link.pathname).toMatch(/^\/invite\/[a-z0-9]{15}\/open$/);
    const token = link.searchParams.get("token")!;
    expect(token).toMatch(/^[a-zA-Z0-9]{40}$/);
    const page = link.pathname.replace(/\/open$/, "");

    // The invitee signs up with that address and has verified nothing yet.
    const invitee = await newUser(context, to);
    const agent = await signedIn(to);

    // Without the link from the email an unverified account is refused, and
    // so it is with a link somebody made up.
    expect((await agent.post(page).type("form").send({})).status).toBe(403);
    await agent.get(`${link.pathname}?token=${"A".repeat(40)}`);
    expect((await agent.post(page).type("form").send({})).status).toBe(403);

    // Opening the link keeps its token in a cookie and goes on without it.
    const opened = await agent.get(link.pathname + link.search);
    expect(opened.status).toBe(303);
    expect(opened.headers.location).toBe(page);
    const cookie = String(opened.headers["set-cookie"]);
    expect(cookie).toContain("HttpOnly");
    expect(cookie.toLowerCase()).toContain("samesite=lax");

    await agent.post(page).type("form").send({});
    expect(await members(context, invitee.id)).toHaveLength(1);
    // Joining a team changes nothing about the account.
    expect(
      (await context.admin.collection("users").getOne(invitee.id)).verified,
    ).toBe(false);
    // The invitation is used up.
    expect(await theInvite(context)).toBeUndefined();

    await context.admin.collection("users").delete(invitee.id);
  });

  it("keeps the secret out of everything the API answers", async (context) => {
    const to = address("invitee");
    await invite(context, to);
    const email = await waitForEmail({ to });
    const token = new URL(email.links[0]).searchParams.get("token")!;

    // The owner can list the invite, and still not read what the email holds.
    const asOwner = await context.pb.collection("team_invites").getFullList();
    expect(asOwner).toHaveLength(1);
    expect(Object.keys(asOwner[0])).not.toContain("secret");
    expect(JSON.stringify(asOwner)).not.toContain(token);

    const page = await context.agent.get(`/teams/${team.id}/__data.json`);
    expect(page.text).not.toContain(token);
  });

  it("sends a new person to sign up, and a known one to sign in", async (context) => {
    const to = address("invitee");
    await invite(context, to);
    const email = await waitForEmail({ to });
    const link = new URL(email.links[0]);
    const page = link.pathname.replace(/\/open$/, "");

    const stranger = await context.request.get(link.pathname + link.search);
    expect(stranger.status).toBe(303);
    const signup = new URL(stranger.headers.location, servers.appUrl);
    expect(signup.pathname).toBe("/signup");
    expect(signup.searchParams.get("email")).toBe(to);
    expect(signup.searchParams.get("redirect")).toBe(page);
    // The token went into the cookie, not into the address of the next page.
    expect(stranger.headers.location).not.toContain(
      link.searchParams.get("token"),
    );

    const invitee = await newUser(context, to);
    const known = await context.request.get(link.pathname + link.search);
    expect(new URL(known.headers.location, servers.appUrl).pathname).toBe(
      "/login",
    );

    // A link that is not the email's says nothing about who has an account.
    const guess = await context.request.get(
      `${link.pathname}?token=${"A".repeat(40)}`,
    );
    expect(guess.headers.location).toBe(page);
    expect(guess.headers["set-cookie"]).toBeUndefined();

    await context.admin.collection("users").delete(invitee.id);
  });

  it("is for its address: the link does not work for another account", async (context) => {
    const to = address("invitee");
    await invite(context, to);
    const email = await waitForEmail({ to });
    const link = new URL(email.links[0]);

    const another = address("other");
    const other = await newUser(context, another, true);
    const agent = await signedIn(another);
    await agent.get(link.pathname + link.search);
    const response = await agent
      .post(link.pathname.replace(/\/open$/, ""))
      .type("form")
      .send({});
    expect(response.status).toBe(403);
    expect(await members(context, other.id)).toHaveLength(0);

    await context.admin.collection("users").delete(other.id);
  });

  it("sends nothing for an invitation that is gone", async () => {
    const { teamInvite } = await import("#lib/mailers/team-invite.js");
    const result = await teamInvite.deliver({ inviteId: "nobody000000000" });
    expect(result.status).toBe("skipped");
  });
});

describe("the invite form", () => {
  it("is told whether an email goes out, and for how long its link works", async (context) => {
    const response = await context.agent.get(
      `/teams/${team.id}/invite/__data.json`,
    );
    expect(response.status).toBe(200);
    const { nodes } = response.body as {
      nodes: ({ type: string; data: unknown[] } | null)[];
    };
    const data = nodes
      .filter((node) => node?.type === "data")
      .map(
        (node) =>
          devalue.unflatten(node!.data) as { sends?: boolean; days?: number },
      )
      .find((loaded) => loaded.sends !== undefined);
    // Under test nothing is sent, so the form says there is a link to share.
    expect(data).toMatchObject({ sends: false, days: 7 });
  });
});

describe("the team page", () => {
  it("says how the email went", async (context) => {
    const to = address("invitee");
    await invite(context, to);
    await waitForEmail({ to });

    // The run that sent it is on the invite.
    expect((await theInvite(context)).run).toBeTruthy();

    // Under test email is kept as a file, which the page calls not sent.
    await expect
      .poll(
        async () =>
          (await pending(context)).find((row) => row.email === to)?.delivery,
      )
      .toBe("kept");
    expect((await pending(context))[0].lastSent).toBeTruthy();
  });
});

describe("sending an invitation again", () => {
  it("is held back straight after, and one address is one invitation", async (context) => {
    const to = address("invitee");
    await invite(context, to);
    await invite(context, to.toUpperCase());
    await waitForEmail({ to });

    const invites = await context.admin
      .collection("team_invites")
      .getFullList({ filter: `team = "${team.id}"` });
    expect(invites).toHaveLength(1);

    await resend(context.agent, invites[0].id);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(emails({ to })).toHaveLength(1);
    expect((await theInvite(context)).sends).toBe(1);
  });

  it("sends the same link again, for another week", async (context) => {
    const to = address("invitee");
    await invite(context, to);
    const first = await waitForEmail({ to });

    const before = await theInvite(context);
    await later(context, before.id);
    // It was about to stop working.
    await context.admin
      .collection("team_invites")
      .update(before.id, {
        expires: new Date(Date.now() + 60_000).toISOString(),
      });

    await resend(context.agent, before.id);
    const second = await waitForEmail({ to }, { count: 2 });
    expect(second.id).not.toBe(first.id);
    expect(second.links[0]).toBe(first.links[0]);

    const after = await theInvite(context);
    expect(after.sends).toBe(2);
    expect(after.run).not.toBe(before.run);
    expect(new Date(after.expires).getTime()).toBeGreaterThan(
      Date.now() + 6 * 86_400_000,
    );

    // The first email's link still works.
    const invitee = await newUser(context, to);
    const agent = await signedIn(to);
    const link = new URL(first.links[0]);
    await agent.get(link.pathname + link.search);
    await agent
      .post(link.pathname.replace(/\/open$/, ""))
      .type("form")
      .send({});
    expect(await members(context, invitee.id)).toHaveLength(1);

    await context.admin.collection("users").delete(invitee.id);
  });

  it("stops after five emails", async (context) => {
    const to = address("invitee");
    await invite(context, to);
    await waitForEmail({ to });

    const { id } = await theInvite(context);
    await context.admin.collection("team_invites").update(id, { sends: 5 });
    await later(context, id);

    await resend(context.agent, id);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(emails({ to })).toHaveLength(1);
    expect((await theInvite(context)).sends).toBe(5);
  });

  it("is for owners and admins, not for everyone who can read the invite", async (context) => {
    const to = address("invitee");
    await invite(context, to);
    await waitForEmail({ to });
    const { id } = await theInvite(context);
    await later(context, id);

    // A member of the team.
    const memberAddress = address("member");
    const member = await newUser(context, memberAddress, true);
    await context.admin
      .collection("team_memberships")
      .create({ team: team.id, user: member.id, role: "member" });
    expect((await resend(await signedIn(memberAddress), id)).status).toBe(403);

    // The invitee, verified, who can read the invite as well.
    const invitee = await newUser(context, to, true);
    expect((await resend(await signedIn(to), id)).status).toBe(403);

    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(emails({ to })).toHaveLength(1);
    expect((await theInvite(context)).sends).toBe(1);

    await context.admin.collection("users").delete(member.id);
    await context.admin.collection("users").delete(invitee.id);
  });
});
