import type { Actions } from "./$types";
import { fail, message, setError, superValidate } from "sveltekit-superforms";
import { zod4 } from "sveltekit-superforms/adapters";
import { confirmEmailChangeSchema } from "#lib/schemas/confirmEmailChange.js";
import { redirect } from "@sveltejs/kit";
import { setFlash } from "sveltekit-flash-message/server";

export const load = async () => {
  return { form: await superValidate(zod4(confirmEmailChangeSchema)) };
};

export const actions = {
  default: async ({ locals, params, request, cookies }) => {
    const form = await superValidate(request, zod4(confirmEmailChangeSchema));

    if (!form.valid) {
      return fail(400, { form });
    }

    try {
      await locals.admin
        .collection("users")
        .confirmEmailChange(params.token, form.data.password);
    } catch (error: any) {
      // PocketBase answers 400 to a link it no longer accepts (expired,
      // already used, or not one of its own) and to a wrong password.
      // Anything else is not the visitor's doing, and the page alone would
      // not tell them apart.
      if (error.status !== 400) {
        console.error("Failed to confirm the email change:", error);
        return message(
          form,
          {
            type: "error",
            text: "We could not change your email. Try again in a moment.",
          },
          { status: 400 },
        );
      }
      // The password is checked against the account the link names, so a
      // refused link is reported as a wrong password too: only a refusal
      // that names the password alone is about the password.
      const refused = error.response?.data ?? {};
      if (refused.password && !refused.token) {
        return setError(form, "password", "Incorrect password.");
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
      { type: "toast", message: "Email changed successfully." },
      cookies,
    );
    return redirect(303, "/login");
  },
} satisfies Actions;
