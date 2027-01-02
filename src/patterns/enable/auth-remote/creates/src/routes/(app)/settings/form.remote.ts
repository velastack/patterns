import { form, getRequestEvent } from "$app/server";
import { error, invalid } from "@sveltejs/kit";
import { setFlash } from "sveltekit-flash-message/server";
import { requireUser } from "@velastack/pocketbase/auth";
import { profileSchema } from "#lib/schemas/profile.js";
import { changeEmailSchema } from "#lib/schemas/changeEmail.js";
import { changePasswordSchema } from "#lib/schemas/changePassword.js";

// Each of these starts with `requireUser()`. This file is under `(app)`, but
// that does not protect a remote function: it is an endpoint of its own, and
// what a request says about the page it came from is the caller's to write.

export const updateProfileForm = form(profileSchema, async (data) => {
  const user = requireUser();
  const { locals, cookies } = getRequestEvent();

  await locals.pb.collection("users").update(user.id, {
    name: data.name,
    // No file chosen: `undefined`, which leaves the saved avatar alone.
    avatar: data.avatar,
    // An unticked checkbox posts nothing at all, so absent means "off". The
    // box is only shown to accounts with an email; the others keep theirs.
    ...(user.email ? { emailVisibility: data.emailVisibility ?? false } : {}),
  });

  setFlash(
    { type: "toast", message: "Profile updated successfully." },
    cookies,
  );
  return { success: true };
});

export const changeEmailForm = form(changeEmailSchema, async (data, issue) => {
  requireUser();
  const { locals, cookies } = getRequestEvent();

  try {
    await locals.pb.collection("users").requestEmailChange(data.email);
  } catch (err: any) {
    // PocketBase refuses an address it will not take: the account's own, or
    // one another account has. Anything else is not the visitor's doing, and
    // the page alone would not tell them apart.
    if (err.response?.data?.newEmail) {
      invalid(issue.email("This email address cannot be used."));
    }
    console.error("Failed to request an email change:", err);
    invalid(
      issue.email(
        "We could not send the confirmation link. Try again in a moment.",
      ),
    );
  }
  setFlash(
    {
      type: "toast",
      message: "We sent a confirmation link to your new email.",
    },
    cookies,
  );
  return { success: true };
});

export const changePasswordForm = form(changePasswordSchema, async (data) => {
  const user = requireUser();
  const { locals, cookies } = getRequestEvent();

  // As the superuser, so the current password is not asked for: `user` is
  // who PocketBase says this session is, never who the request says.
  await locals.admin.collection("users").update(user.id, {
    password: data.password,
    passwordConfirm: data.passwordConfirm,
  });

  setFlash(
    { type: "toast", message: "Password updated successfully." },
    cookies,
  );
  return { success: true };
});

export const resendVerificationForm = form(async () => {
  const user = requireUser();
  const { locals, cookies } = getRequestEvent();
  // Accounts made with a phone number may have no email to verify.
  const email = user.email;
  if (!email) {
    error(400, "Your account has no email.");
  }

  await locals.pb.collection("users").requestVerification(email);
  setFlash(
    { type: "toast", message: "We sent a verification email to your email." },
    cookies,
  );
  return { success: true };
});
