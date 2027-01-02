import type { PageServerLoadEvent, Actions } from "./$types";
import { superValidate, fail, withFiles } from "sveltekit-superforms";
import { zod4 } from "sveltekit-superforms/adapters";
import { setFlash } from "sveltekit-flash-message/server";
import { profileSchema } from "#lib/schemas/profile.js";
import { changeEmailSchema } from "#lib/schemas/changeEmail.js";
import { changePasswordSchema } from "#lib/schemas/changePassword.js";
import { requireUser } from "@velastack/pocketbase/auth";
import { redirect } from "@sveltejs/kit";
import { dev } from "$app/env";
import { getTokenPayload } from "pocketbase-sveltekit";

export const load = async ({ parent }: PageServerLoadEvent) => {
  const { user } = await parent();

  const profileForm = await superValidate(
    {
      avatar: user.avatar,
      name: user.name,
      emailVisibility: user.emailVisibility,
    },
    zod4(profileSchema),
  );
  const emailForm = await superValidate(zod4(changeEmailSchema));
  const passwordForm = await superValidate(zod4(changePasswordSchema));

  return { profileForm, emailForm, passwordForm, user };
};

export const actions = {
  updateProfile: async ({ locals, request, cookies }) => {
    const user = requireUser();
    const form = await superValidate(request, zod4(profileSchema));

    if (!form.valid) {
      return fail(400, { profileForm: form });
    }

    await locals.pb.collection("users").update(user.id, form.data);

    setFlash(
      { type: "toast", message: "Profile updated successfully." },
      cookies,
    );
    return withFiles({ profileForm: form });
  },
  changeEmail: async ({ locals, request, cookies }) => {
    const form = await superValidate(request, zod4(changeEmailSchema));

    if (!form.valid) {
      return fail(400, { emailForm: form });
    }

    await locals.pb.collection("users").requestEmailChange(form.data.email);
    setFlash(
      {
        type: "toast",
        message: "We sent a confirmation link to your new email.",
      },
      cookies,
    );
    return { emailForm: form };
  },
  changePassword: async ({ locals, request, cookies }) => {
    const user = requireUser();
    const form = await superValidate(request, zod4(changePasswordSchema));

    if (!form.valid) {
      return fail(400, { passwordForm: form });
    }

    // As the superuser, so the current password is not asked for: `user` is
    // who PocketBase says this session is, never who the request says.
    await locals.admin.collection("users").update(user.id, {
      password: form.data.password,
      passwordConfirm: form.data.passwordConfirm,
    });

    // PocketBase ends every session of an account whose password changes,
    // this one included: the token in `locals.pb` is refused from here on,
    // by the loads that run for this response too. Sign in again with the
    // new password, so the visitor stays signed in.
    locals.pb.authStore.clear();
    if (user.email) {
      try {
        await locals.pb
          .collection("users")
          .authWithPassword(user.email, form.data.password);
      } catch (error) {
        console.error("Failed to sign in after a password change:", error);
      }
    }

    if (!locals.pb.authStore.isValid) {
      // No email to sign in with (an account made with a phone number), or
      // PocketBase would not sign it in by password. The session is over
      // either way: end it here and say so, before the next request does.
      locals.pb.authStore.clearCookie(cookies);
      setFlash(
        {
          type: "toast",
          message: "Password updated. Log in again to continue.",
        },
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
    return { passwordForm: form };
  },
  resendVerificationEmail: async ({ locals, cookies }) => {
    // Accounts made with a phone number may have no email to verify.
    const email = requireUser().email;
    if (!email) {
      return fail(400, { message: "Your account has no email." });
    }

    await locals.pb.collection("users").requestVerification(email);
    setFlash(
      { type: "toast", message: "We sent a verification email to your email." },
      cookies,
    );
    return {};
  },
} satisfies Actions;
