import { form, getRequestEvent } from "$app/server";
import { setFlash } from "sveltekit-flash-message/server";
import { resetSchema } from "#lib/schemas/reset.js";

export const resetForm = form(resetSchema, async (data) => {
  const { locals, cookies } = getRequestEvent();

  try {
    await locals.pb.collection("users").requestPasswordReset(data.email);
  } catch (err) {
    // PocketBase accepts any email, with an account or not, so a failure
    // here is not the visitor's doing: log it and say so, not a 500.
    console.error("Failed to request a password reset:", err);
    setFlash(
      {
        type: "toast",
        message: "We could not send the reset link. Try again in a moment.",
      },
      cookies,
    );
    return { success: false };
  }

  setFlash(
    {
      type: "toast",
      message: "We sent a password reset link to your email.",
    },
    cookies,
  );

  return { success: true };
});
