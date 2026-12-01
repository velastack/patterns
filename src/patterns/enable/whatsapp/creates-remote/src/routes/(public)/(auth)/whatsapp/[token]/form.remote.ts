import { form, getRequestEvent } from "$app/server";
import { redirect } from "@sveltejs/kit";
import { dev } from "$app/env";
import { getTokenPayload } from "pocketbase-sveltekit";
import { otpSchema } from "#lib/schemas/otp.js";
import { authWithWhatsApp } from "#lib/server/whatsapp.js";

export const otpForm = form(otpSchema, async (data) => {
  const { locals, cookies, params, url } = getRequestEvent();

  let isNew: boolean;
  try {
    // `isNew` is true when this code created the account.
    ({ isNew } = await authWithWhatsApp(
      locals.pb,
      params.token as string,
      data.otp,
    ));
  } catch (err: any) {
    return {
      message: (err.response?.message as string) ?? "Failed to verify code.",
    };
  }

  // Follow only a same-site path (`/x`, not `//host` or `/\host`):
  // `redirect()` throws on an external URL.
  const next = url.searchParams.get("redirect");
  const redirectUrl =
    next && /^\/(?![/\\])/.test(next) ? next : "/dashboard";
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

  // A new account has only the phone number: ask for a name first.
  redirect(
    303,
    isNew
      ? `/welcome?redirect=${encodeURIComponent(redirectUrl)}`
      : redirectUrl,
  );
});
