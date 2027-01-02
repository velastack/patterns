import { form, getRequestEvent } from "$app/server";
import { error, redirect } from "@sveltejs/kit";
import { dev } from "$app/env";
import { getTokenPayload } from "pocketbase-sveltekit";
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

export const changeEmailForm = form(changeEmailSchema, async (data) => {
  requireUser();
  const { locals, cookies } = getRequestEvent();

  await locals.pb.collection("users").requestEmailChange(data.email);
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

  // PocketBase ends every session of an account whose password changes,
  // this one included: the token in `locals.pb` is refused from here on,
  // by the loads that run once the form has answered too. Sign in again
  // with the new password, so the visitor stays signed in.
  locals.pb.authStore.clear();
  if (user.email) {
    try {
      await locals.pb
        .collection("users")
        .authWithPassword(user.email, data.password);
    } catch (err) {
      console.error("Failed to sign in after a password change:", err);
    }
  }

  if (!locals.pb.authStore.isValid) {
    // No email to sign in with (an account made with a phone number), or
    // PocketBase would not sign it in by password. The session is over
    // either way: end it here and say so, before the next request does.
    locals.pb.authStore.clearCookie(cookies);
    setFlash(
      { type: "toast", message: "Password updated. Log in again to continue." },
      cookies,
    );
    redirect(303, "/login");
  }

  const cookie = locals.pb.authStore.getCookie();
  cookies.set("pb_auth", cookie, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: !dev,
    // The cookie goes when its token does: PocketBase turns away every
    // request that carries an expired token, sign-in included.
    expires: new Date(getTokenPayload(locals.pb.authStore.token).exp * 1000),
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
