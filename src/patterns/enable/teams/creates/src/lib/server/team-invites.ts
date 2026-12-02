import { error } from "@sveltejs/kit";
import { requireUser } from "@velastack/pocketbase/auth";

/** How long an invitation can be accepted for. */
export const INVITE_DAYS = 7;

/** How many invitations one person may create in an hour, across all teams. */
export const INVITES_PER_HOUR = 20;

/** When an invitation created now stops working. */
export function inviteExpiry(now = Date.now()) {
  return new Date(now + INVITE_DAYS * 86_400_000).toISOString();
}

/** Whether an invitation's `expires` has passed. One without it never expires. */
export function isExpired(invite: { expires?: string }, now = Date.now()) {
  return !!invite.expires && new Date(invite.expires).getTime() < now;
}

/**
 * The invite, and whether the signed-in user may accept it. An invitation
 * belongs to an address: the account must have that address, whatever its
 * letter case, and must have verified it. Otherwise anyone could register the
 * address first and join in the invitee's place.
 *
 * Every way of accepting goes through here. Being able to read an invite is
 * not being invited: the team's owners and admins can read it too.
 */
export async function findInvite(locals: App.Locals, id: string) {
  const user = requireUser();
  // As superuser: the answer must not depend on what the visitor may list.
  const invite = await locals.admin
    .collection("team_invites")
    .getOne(id, { expand: "team" })
    .catch(() => null);
  if (!invite) error(404, "Invite not found");

  const sameAddress =
    !!user.email && user.email.toLowerCase() === invite.email.toLowerCase();

  const state = isExpired(invite)
    ? ("expired" as const)
    : !sameAddress
      ? ("other_address" as const)
      : user.verified
        ? ("ok" as const)
        : ("unverified" as const);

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
export async function acceptInvite(locals: App.Locals, id: string) {
  const { user, invite, state } = await findInvite(locals, id);
  if (state !== "ok") error(403, "This invitation is not yours to accept");

  await joinTeam(locals, user.id, invite.team);
  await locals.admin
    .collection("team_invites")
    .delete(invite.id)
    .catch(() => {});
}
