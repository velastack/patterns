import type { PageServerLoadEvent, Actions } from "./$types";
import { fail, message, superValidate } from "sveltekit-superforms";
import { zod4 } from "sveltekit-superforms/adapters";
import { confirmResetSchema } from "#lib/schemas/confirmReset.js";
import { redirect } from "@sveltejs/kit";
import { setFlash } from "sveltekit-flash-message/server";
import { getTokenPayload } from "pocketbase-sveltekit";
import { setPocketbaseErrors } from "@velastack/pocketbase/form";

export const load = async ({ params }: PageServerLoadEvent) => {
  // The reset token is a JWT carrying the account email. Expose it so the
  // page can render a hidden username field for password managers.
  const { email } = getTokenPayload(params.token);

  return {
    form: await superValidate(zod4(confirmResetSchema)),
    email: typeof email === "string" ? email : null,
  };
};

export const actions = {
  default: async ({ locals, request, params, cookies }) => {
    const form = await superValidate(request, zod4(confirmResetSchema));

    if (!form.valid) {
      return fail(400, { form });
    }

    try {
      await locals.admin
        .collection("users")
        .confirmPasswordReset(
          params.token,
          form.data.password,
          form.data.passwordConfirm,
        );
    } catch (error: any) {
      // PocketBase answers 400 to a link it no longer accepts (expired,
      // already used, or not one of its own) and to a password it turns
      // down. Anything else is not the visitor's doing, and the page alone
      // would not tell them apart.
      if (error.status !== 400) {
        console.error("Failed to reset the password:", error);
        return message(
          form,
          {
            type: "error",
            text: "We could not reset your password. Try again in a moment.",
          },
          { status: 400 },
        );
      }
      // A refused password goes on its field.
      if (!error.response?.data?.token && setPocketbaseErrors(form, error)) {
        return fail(400, { form });
      }
      return message(
        form,
        {
          type: "error",
          text: "This link is invalid or has expired. Request a new one.",
        },
        { status: 400 },
      );
    }

    locals.pb.authStore.clear();
    locals.pb.authStore.clearCookie(cookies);

    setFlash(
      { type: "toast", message: "Password reset successfully." },
      cookies,
    );
    return redirect(303, "/login");
  },
} satisfies Actions;
