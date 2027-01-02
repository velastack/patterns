import type { PageServerLoadEvent, Actions } from "./$types";
import { superValidate, fail, withFiles } from "sveltekit-superforms";
import { zod4 } from "sveltekit-superforms/adapters";
import { setFlash } from "sveltekit-flash-message/server";
import { profileSchema } from "#lib/schemas/profile.js";
import { changeEmailSchema } from "#lib/schemas/changeEmail.js";
import { changePasswordSchema } from "#lib/schemas/changePassword.js";
import { requireUser } from "@velastack/pocketbase/auth";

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

    try {
      await locals.pb.collection("users").requestEmailChange(form.data.email);
    } catch (error: any) {
      // PocketBase refuses an address it will not take: the account's own,
      // or one another account has. Anything else is not the visitor's
      // doing, and the page alone would not tell them apart.
      const refused = Boolean(error.response?.data?.newEmail);
      if (!refused) {
        console.error("Failed to request an email change:", error);
      }
      // A toast, not an error on the field: the form is in a dialog, which
      // is closed again once the page has loaded.
      setFlash(
        {
          type: "toast",
          message: refused
            ? "This email address cannot be used."
            : "We could not send the confirmation link. Try again in a moment.",
        },
        cookies,
      );
      return fail(400, { emailForm: form });
    }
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
