import type { PageServerLoadEvent, Actions } from "./$types";
import { redirect } from "sveltekit-flash-message/server";
import { acceptInvite, findInvite } from "#lib/server/team-invites.js";

export const load = async ({ params, locals, cookies }: PageServerLoadEvent) => {
  const { user, invite, state } = await findInvite(locals, params.id, cookies);

  return {
    state,
    // The address the visitor is signed in with, for when it is another one.
    signedInAs: (user.email ?? "") as string,
    // Only what the page shows, never the record.
    invite: {
      id: invite.id,
      email: invite.email as string,
      teamName: (invite.expand?.team?.name ?? "") as string,
    },
  };
};

export const actions = {
  default: async ({ locals, params, cookies }) => {
    await acceptInvite(locals, params.id, cookies);

    redirect(
      303,
      `/dashboard`,
      { type: "toast", message: "Joined team" },
      cookies,
    );
  },
} satisfies Actions;
