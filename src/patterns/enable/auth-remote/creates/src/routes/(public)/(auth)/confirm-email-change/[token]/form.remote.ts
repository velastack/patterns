import { form, getRequestEvent } from "$app/server";
import { redirect } from "@sveltejs/kit";
import { setFlash } from "sveltekit-flash-message/server";
import { confirmEmailChangeSchema } from "#lib/schemas/confirmEmailChange.js";

export const confirmEmailChangeForm = form(
  confirmEmailChangeSchema,
  async (data) => {
    const { locals, cookies, params } = getRequestEvent();

    try {
      await locals.admin
        .collection("users")
        .confirmEmailChange(params.token as string, data.password);
    } catch (err: any) {
      // PocketBase answers 400 to a link it no longer accepts (expired,
      // already used, or not one of its own) and to a wrong password.
      // Anything else is not the visitor's doing, and the page alone would
      // not tell them apart.
      if (err.status !== 400) {
        console.error("Failed to confirm the email change:", err);
        return {
          message: "We could not change your email. Try again in a moment.",
        };
      }
      // The password is checked against the account the link names, so a
      // refused link is reported as a wrong password too: only a refusal
      // that names the password alone is about the password.
      const refused = err.response?.data ?? {};
      return {
        message:
          refused.password && !refused.token
            ? "Incorrect password."
            : "This link is invalid or has expired. Request a new one.",
      };
    }

    locals.pb.authStore.clear();
    locals.pb.authStore.clearCookie(cookies);

    setFlash(
      { type: "toast", message: "Email changed successfully." },
      cookies,
    );
    redirect(303, "/login");
  },
);
