import type { Actions } from "./$types";
import { fail, setError, superValidate } from "sveltekit-superforms";
import { zod4 } from "sveltekit-superforms/adapters";
import { teamInviteSchema } from "#lib/schemas/teamInvite.js";
import { redirect } from "sveltekit-flash-message/server";
import { setPocketbaseErrors } from "@velastack/pocketbase/form";
import { requireUser } from "@velastack/pocketbase/auth";
import { INVITES_PER_HOUR, inviteExpiry } from "#lib/server/team-invites.js";

export const load = async () => {
  const form = await superValidate(zod4(teamInviteSchema));
  return { form };
};

export const actions = {
  default: async ({ locals, params, request, cookies }) => {
    const user = requireUser();
    const form = await superValidate(request, zod4(teamInviteSchema));

    if (!form.valid) {
      return fail(400, { form });
    }

    // One spelling per address: PocketBase compares addresses by case.
    const email = form.data.email.trim().toLowerCase();

    const member = await locals.pb
      .collection("team_users")
      .getFirstListItem(
        locals.pb.filter("team = {:team} && email:lower = {:email}", {
          team: params.id,
          email,
        }),
      )
      .catch(() => null);
    if (member) {
      return setError(form, "email", "Already a member of this team.");
    }

    const invited = await locals.pb
      .collection("team_invites")
      .getFirstListItem(
        locals.pb.filter("team = {:team} && email:lower = {:email}", {
          team: params.id,
          email,
        }),
      )
      .catch(() => null);
    if (invited) {
      return setError(form, "email", "Already invited to this team.");
    }

    // Counted on the invites, as superuser so that other teams' count too.
    const since = new Date(Date.now() - 3_600_000)
      .toISOString()
      .replace("T", " ");
    const recent = await locals.admin.collection("team_invites").getList(1, 1, {
      filter: locals.admin.filter(
        "invited_by = {:user} && created >= {:since}",
        { user: user.id, since },
      ),
    });
    if (recent.totalItems >= INVITES_PER_HOUR) {
      return setError(
        form,
        "email",
        "Too many invitations in the last hour. Try again later.",
      );
    }

    try {
      // The collection's create rule is what allows only owners and admins,
      // and its unique index refuses a second invite for one address.
      await locals.pb.collection("team_invites").create({
        email,
        team: params.id,
        invited_by: user.id,
        expires: inviteExpiry(),
      });
    } catch (error) {
      setPocketbaseErrors(form, error);
      return fail(400, { form });
    }

    redirect(
      `/teams/${params.id}`,
      {
        type: "toast",
        message: "Invitation created. Copy the link and share it.",
      },
      cookies,
    );
  },
} satisfies Actions;
