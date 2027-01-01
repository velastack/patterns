import type { PageServerLoadEvent, Actions } from "./$types";
import { fail, superValidate } from "sveltekit-superforms";
import { zod4 } from "sveltekit-superforms/adapters";
import { teamRoleSchema } from "#lib/schemas/teamRole.js";
import { redirect } from "sveltekit-flash-message/server";
import { setPocketbaseErrors } from "@velastack/pocketbase/form";

export const load = async ({ locals, params }: PageServerLoadEvent) => {
  const member = await locals.pb
    .collection("team_memberships")
    .getOne(params.member_id);
  const form = await superValidate(member, zod4(teamRoleSchema));

  return { form };
};

export const actions = {
  default: async ({ locals, params, request, cookies }) => {
    const form = await superValidate(request, zod4(teamRoleSchema));

    if (!form.valid) {
      return fail(400, { form });
    }

    try {
      await locals.pb.collection("team_memberships").update(params.member_id, {
        role: form.data.role,
      });
    } catch (error) {
      setPocketbaseErrors(form, error);
      return fail(400, { form });
    }

    redirect(
      `/teams/${params.id}`,
      { type: "toast", message: "Role updated successfully" },
      cookies,
    );
  },
} satisfies Actions;
