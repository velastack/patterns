import { timingSafeEqual } from "node:crypto";
import { error, type Cookies } from "@sveltejs/kit";
import { dev } from "$app/env";
import { requireUser } from "@velastack/pocketbase/auth";

/** How long an invitation can be accepted for, counted from its last email. */
export const INVITE_DAYS = 7;

/** How many invitations one person may create in an hour, across all teams. */
export const INVITES_PER_HOUR = 20;

/** An invitation is emailed at most once in this many seconds, */
export const INVITE_RESEND_SECONDS = 60;

/** and at most this many times in all. */
export const INVITE_SENDS = 5;

/** An expired invitation is deleted this many days after it stopped working. */
export const INVITE_KEEP_DAYS = 30;

/**
 * Whether someone who arrives with the link from the email may join with an
 * account under another address. Off: an invitation is for the address it was
 * sent to, and a forwarded email is of no use to anyone else. On: whoever
 * holds the email may accept it, after a confirmation.
 */
export const ACCEPT_WITH_ANOTHER_ADDRESS = false;

/** When an invitation sent now stops working. */
export function inviteExpiry(now = Date.now()) {
  return new Date(now + INVITE_DAYS * 86_400_000).toISOString();
}

/** Whether an invitation's `expires` has passed. One without it never expires. */
export function isExpired(invite: { expires?: string }, now = Date.now()) {
  return !!invite.expires && new Date(invite.expires).getTime() < now;
}

/**
 * Whether `token` is the invitation's secret: what the link in the email
 * carries, and nothing else does. PocketBase fills `secret` in when the invite
 * is created and never returns it from its API; only the superuser client
 * reads it. Compared in constant time.
 */
export function holdsSecret(
  invite: { secret?: string },
  token: string | null | undefined,
) {
  const secret = Buffer.from(invite.secret ?? "");
  const given = Buffer.from(token ?? "");
  return (
    secret.length >= 40 &&
    given.length === secret.length &&
    timingSafeEqual(given, secret)
  );
}

const tokenCookie = (id: string) => `invite_${id}`;

/**
 * Keeps the token from the email's link in a cookie only the server reads, so
 * that the address bar, the server's log and `Referer` carry it only once.
 */
export function keepInviteToken(cookies: Cookies, id: string, token: string) {
  cookies.set(tokenCookie(id), token, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: !dev,
    // Long enough to sign up on the way.
    maxAge: 3600,
  });
}

/** Once the invitation is accepted. */
export function dropInviteToken(cookies: Cookies, id: string) {
  cookies.delete(tokenCookie(id), { path: "/" });
}

/**
 * The invite, and whether the signed-in user may accept it. An invitation
 * belongs to an address: the account must have that address, whatever its
 * letter case, and must have shown it owns the mailbox, by verifying the
 * address or by arriving with the link from the email.
 *
 * Every way of accepting goes through here. Being able to read an invite is
 * not being invited: the team's owners and admins can read it too.
 */
export async function findInvite(
  locals: App.Locals,
  id: string,
  cookies?: Cookies,
) {
  const user = requireUser();
  // As superuser: the answer must not depend on what the visitor may list.
  const invite = await locals.admin
    .collection("team_invites")
    .getOne(id, { expand: "team" })
    .catch(() => null);
  if (!invite) error(404, "Invite not found");

  // The token the link in the email came with, when the visitor opened it.
  const fromEmail = holdsSecret(invite, cookies?.get(tokenCookie(id)));
  const sameAddress =
    !!user.email && user.email.toLowerCase() === invite.email.toLowerCase();

  const state = isExpired(invite)
    ? ("expired" as const)
    : sameAddress
      ? user.verified || fromEmail
        ? ("ok" as const)
        : ("unverified" as const)
      : fromEmail && ACCEPT_WITH_ANOTHER_ADDRESS
        ? ("ok_other_address" as const)
        : ("other_address" as const);

  return { user, invite, state };
}

/**
 * Makes `userId` a member of the team. The unique index on (team, user)
 * refuses a second membership, so joining twice changes nothing.
 */
export async function joinTeam(
  locals: App.Locals,
  userId: string,
  teamId: string,
) {
  try {
    await locals.admin.collection("team_memberships").create({
      user: userId,
      team: teamId,
      role: "member",
    });
  } catch (err) {
    const data = (err as { response?: { data?: Record<string, unknown> } })
      .response?.data;
    if (!data?.team && !data?.user) throw err;
  }
}

/** Accepts the invite for the signed-in user, or answers 403. */
export async function acceptInvite(
  locals: App.Locals,
  id: string,
  cookies?: Cookies,
) {
  const { user, invite, state } = await findInvite(locals, id, cookies);
  if (state !== "ok" && state !== "ok_other_address") {
    error(403, "This invitation is not yours to accept");
  }

  // Nothing about the account changes: joining a team verifies no address.
  await joinTeam(locals, user.id, invite.team);
  await locals.admin
    .collection("team_invites")
    .delete(invite.id)
    .catch(() => {});
  if (cookies) dropInviteToken(cookies, id);
}

/** `sending` until the mail server answers; `kept` when email is not set up. */
export type InviteDelivery = "sending" | "sent" | "kept" | "failed";

/**
 * How the invitation's last email went, read from its workflow run. "Sent"
 * means the mail server took the message, not that it arrived.
 */
export async function inviteDelivery(
  locals: App.Locals,
  invite: { run?: string },
): Promise<InviteDelivery | null> {
  if (!invite.run) return null;
  const { run } = await locals.admin
    .send<{
      run: { status: string; output?: { status?: string } | null } | null;
    }>(`/api/ow/v1/default/runs/${encodeURIComponent(invite.run)}`, {
      method: "GET",
    })
    .catch(() => ({ run: null }));
  if (!run) return null;
  if (run.status === "failed" || run.status === "canceled") return "failed";
  if (run.status !== "completed" && run.status !== "succeeded")
    return "sending";
  // The mailer found nothing to send, or the project keeps email as files.
  return run.output?.status === "sent" ? "sent" : "kept";
}
