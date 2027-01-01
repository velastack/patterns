import type { PageServerLoadEvent, Actions } from "./$types";
import { fail, superValidate, message } from "sveltekit-superforms";
import { zod4 } from "sveltekit-superforms/adapters";
import { loginSchema } from "#lib/schemas/login.js";
import { redirect } from "@sveltejs/kit";
import { dev } from "$app/env";
import { getTokenPayload } from "pocketbase-sveltekit";

export const load = async ({ locals, url }: PageServerLoadEvent) => {
  if (locals.pb.authStore.isValid) {
    redirect(303, "/dashboard");
  }

  const authMethods = await locals.admin.collection("users").listAuthMethods();

  const type: "password" | "otp" | "oauth2" = authMethods.otp.enabled
    ? "otp"
    : authMethods.password.enabled
      ? "password"
      : "oauth2";

  return {
    form: await superValidate(
      // A link that knows the address, such as an invitation's, fills it in.
      zod4(
        loginSchema.default({
          type,
          email: url.searchParams.get("email") ?? "",
          password: "",
        }),
      ),
    ),
    authMethods,
  };
};

export const actions = {
  default: async ({ locals, request, cookies, url }) => {
    const form = await superValidate(request, zod4(loginSchema));

    if (!form.valid) {
      return fail(400, { form });
    }

    // Follow only a same-site path (`/x`, not `//host` or `/\host`):
    // `redirect()` throws on an external URL.
    const next = url.searchParams.get("redirect");
    const redirectParam = next && /^\/(?![/\\])/.test(next) ? next : null;
    if (form.data.type === "otp") {
      const req = await locals.pb
        .collection("users")
        .requestOTP(form.data.email);
      return redirect(
        303,
        `/otp/${req.otpId}${redirectParam ? `?redirect=${encodeURIComponent(redirectParam)}` : ""}`,
      );
    } else if (form.data.type === "password") {
      try {
        await locals.pb
          .collection("users")
          .authWithPassword(form.data.email, form.data.password);
      } catch (error: any) {
        // A wrong email or password is a 400. Anything else is not the
        // visitor's doing, and the page alone would not tell them apart.
        if (error.status !== 400) console.error("Failed to sign in:", error);
        return message(
          form,
          { type: "error", text: error.response.message },
          { status: 400 },
        );
      }
    }

    const redirectUrl = redirectParam ?? "/dashboard";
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

    redirect(303, redirectUrl);
  },
} satisfies Actions;
