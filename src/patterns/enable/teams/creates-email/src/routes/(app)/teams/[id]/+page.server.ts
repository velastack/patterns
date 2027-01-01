import type { Actions } from "./$types";
import { randomBytes } from "node:crypto";
import { error, fail } from "@sveltejs/kit";
import { redirect } from "sveltekit-flash-message/server";
import { zod4 } from "sveltekit-superforms/adapters";
import { superValidate } from "sveltekit-superforms";
import { teamSchema } from "#lib/schemas/team.js";
import { setPocketbaseErrors } from "@velastack/pocketbase/form";
import { requireUser } from "@velastack/pocketbase/auth";
import { mail } from "#lib/server/mail.js";
import { teamInvite } from "#lib/mailers/team-invite.js";
import {
  INVITE_RESEND_SECONDS,
  INVITE_SENDS,
  inviteExpiry,
} from "#lib/server/team-invites.js";

export const actions = {
  updateTeam: async ({ locals, params, request, cookies }) => {
    const form = await superValidate(request, zod4(teamSchema));

    if (!form.valid) {
      return fail(400, { form });
    }

    try {
      await locals.pb
        .collection("teams")
        .update(params.id, { name: form.data.name });
    } catch (error) {
      setPocketbaseErrors(form, error);
      return fail(400, { form });
    }

    redirect(
      303,
      `/teams/${params.id}`,
      { type: "toast", message: "Team updated" },
      cookies,
    );
  },
  removeMember: async ({ locals, params, request, cookies }) => {
    const formData = await request.formData();
    const memberId = formData.get("member_id") as string;
    if (!memberId) {
      return error(400, "Member ID is required");
    }

    try {
      await locals.pb.collection("team_memberships").delete(memberId);
    } catch {
      return error(400, "Failed to remove member");
    }

    redirect(
      303,
      `/teams/${params.id}`,
      { type: "toast", message: "Member removed" },
      cookies,
    );
  },
  cancelInvite: async ({ locals, params, request, cookies }) => {
    const formData = await request.formData();
    const inviteId = formData.get("invite_id") as string;
    if (!inviteId) {
      return error(400, "Invite ID is required");
    }

    try {
      await locals.pb.collection("team_invites").delete(inviteId);
    } catch {
      return error(400, "Failed to cancel invite");
    }

    redirect(
      303,
      `/teams/${params.id}`,
      { type: "toast", message: "Invite cancelled" },
      cookies,
    );
  },
  resendInvite: async ({ locals, params, request, cookies, url }) => {
    const user = requireUser();
    const formData = await request.formData();
    const inviteId = formData.get("invite_id") as string;
    if (!inviteId) {
      return error(400, "Invite ID is required");
    }

    // By role, not by who can read the invite: its invitee can read it too.
    const manager = await locals.admin
      .collection("team_users")
      .getFirstListItem(
        locals.admin.filter(
          'team = {:team} && id = {:user} && (role = "owner" || role = "admin")',
          { team: params.id, user: user.id },
        ),
      )
      .catch(() => null);
    if (!manager) {
      return error(403, "Only owners and admins can resend an invitation");
    }

    const invite = await locals.admin
      .collection("team_invites")
      .getOne(inviteId)
      .catch(() => null);
    if (!invite || invite.team !== params.id) {
      return error(404, "Invite not found");
    }

    const back = (message: string) =>
      redirect(303, `/teams/${params.id}`, { type: "toast", message }, cookies);

    // Counted on the invite itself, so that neither limit can be stepped around.
    const sends = Number(invite.sends) || 0;
    if (sends >= INVITE_SENDS) {
      back(
        `This invitation has been sent ${INVITE_SENDS} times. Cancel it and invite again.`,
      );
    }
    const lastSent = invite.last_sent
      ? new Date(invite.last_sent).getTime()
      : 0;
    if (Date.now() - lastSent < INVITE_RESEND_SECONDS * 1000) {
      back("This invitation was sent a moment ago. Give it a minute.");
    }

    // The same link as the first email, which therefore still works, for
    // another week. An invite older than the link's secret gets one now.
    await locals.admin.collection("team_invites").update(invite.id, {
      sends: sends + 1,
      last_sent: new Date().toISOString(),
      expires: inviteExpiry(),
      ...(invite.secret
        ? {}
        : { secret: randomBytes(30).toString("base64url") }),
    });

    const { locale } = locals as { locale?: string };
    const { runId } = await teamInvite.deliverLater(
      { inviteId: invite.id, locale },
      { origin: url.origin },
    );
    await locals.admin
      .collection("team_invites")
      .update(invite.id, { run: runId });

    back(
      mail.sends
        ? `Invitation on its way to ${invite.email} again`
        : "Email is not set up, so nothing was sent: copy the link and share it.",
    );
  },
  deleteTeam: async ({ locals, params, cookies }) => {
    try {
      await locals.pb.collection("teams").delete(params.id);
    } catch {
      return error(400, "Failed to delete team");
    }

    const team = cookies.get("team");
    if (team === params.id) {
      cookies.delete("team", { path: "/" });
    }

    redirect(
      303,
      `/teams`,
      { type: "toast", message: "Team deleted successfully" },
      cookies,
    );
  },
} satisfies Actions;
