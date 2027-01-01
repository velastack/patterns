import type { PageServerLoadEvent, Actions } from "./$types";
import { error } from "@sveltejs/kit";
import { redirect } from "sveltekit-flash-message/server";
import { requireUser } from "@velastack/pocketbase/auth";
import { joinTeam } from "#lib/server/team-invites.js";

export const load = async ({ params, locals }: PageServerLoadEvent) => {
  let invite;
  try {
    invite = await locals.pb.collection("team_invite_links").getOne(params.id, {
      expand: "team",
    });
  } catch {
    return error(404, "Invite link not found");
  }

  return { invite };
};

export const actions = {
  default: async ({ locals, params, cookies }) => {
    const user = requireUser();

    let invite;
    try {
      invite = await locals.pb
        .collection("team_invite_links")
        .getOne(params.id, {
          expand: "team",
        });
    } catch {
      return error(404, "Invite link not found");
    }

    await joinTeam(locals, user.id, invite.team);

    redirect(
      303,
      `/dashboard`,
      { type: "toast", message: "Joined team" },
      cookies,
    );
  },
} satisfies Actions;
