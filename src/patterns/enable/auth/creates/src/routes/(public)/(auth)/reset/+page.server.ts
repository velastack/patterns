import type { PageServerLoadEvent, Actions } from "./$types";
import { fail, superValidate } from "sveltekit-superforms";
import { zod4 } from "sveltekit-superforms/adapters";
import { resetSchema } from "#lib/schemas/reset.js";
import { redirect } from "@sveltejs/kit";
import { setFlash } from "sveltekit-flash-message/server";

export const load = async ({ locals }: PageServerLoadEvent) => {
  if (locals.pb.authStore.isValid) {
    redirect(303, "/dashboard");
  }

  return { form: await superValidate(zod4(resetSchema)) };
};

export const actions = {
  default: async ({ locals, request, cookies }) => {
    const form = await superValidate(request, zod4(resetSchema));

    if (!form.valid) {
      return fail(400, { form });
    }

    try {
      await locals.pb.collection("users").requestPasswordReset(form.data.email);
    } catch (error) {
      // PocketBase accepts any email, with an account or not, so a failure
      // here is not the visitor's doing: log it and say so, not a 500.
      console.error("Failed to request a password reset:", error);
      setFlash(
        {
          type: "toast",
          message: "We could not send the reset link. Try again in a moment.",
        },
        cookies,
      );
      return fail(400, { form });
    }

    setFlash(
      {
        type: "toast",
        message: "We sent a password reset link to your email.",
      },
      cookies,
    );

    return { form };
  },
} satisfies Actions;
