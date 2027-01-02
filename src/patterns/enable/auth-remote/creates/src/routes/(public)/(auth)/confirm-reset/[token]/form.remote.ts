import { form, getRequestEvent } from "$app/server";
import { redirect } from "@sveltejs/kit";
import { setFlash } from "sveltekit-flash-message/server";
import { confirmResetSchema } from "#lib/schemas/confirmReset.js";

export const confirmResetForm = form(confirmResetSchema, async (data) => {
  const { locals, cookies, params } = getRequestEvent();

  try {
    await locals.admin
      .collection("users")
      .confirmPasswordReset(
        params.token as string,
        data.password,
        data.passwordConfirm,
      );
  } catch (err: any) {
    // PocketBase answers 400 to a link it no longer accepts (expired,
    // already used, or not one of its own) and to a password it turns down.
    // Anything else is not the visitor's doing, and the page alone would not
    // tell them apart.
    if (err.status !== 400) {
      console.error("Failed to reset the password:", err);
      return {
        message: "We could not reset your password. Try again in a moment.",
      };
    }
    // A refused password is reported in PocketBase's words.
    const refused = err.response?.data ?? {};
    const password = refused.password ?? refused.passwordConfirm;
    return {
      message:
        password && !refused.token
          ? (password.message as string)
          : "This link is invalid or has expired. Request a new one.",
    };
  }

  locals.pb.authStore.clear();
  locals.pb.authStore.clearCookie(cookies);

  setFlash({ type: "toast", message: "Password reset successfully." }, cookies);
  redirect(303, "/login");
});
