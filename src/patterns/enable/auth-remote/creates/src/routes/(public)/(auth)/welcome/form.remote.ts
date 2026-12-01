import { form, getRequestEvent } from "$app/server";
import { redirect } from "@sveltejs/kit";
import { requireUser } from "@velastack/pocketbase/auth";
import { welcomeSchema } from "#lib/schemas/welcome.js";
import { nextUrl } from "./next-url";

export const welcomeForm = form(welcomeSchema, async (data) => {
  const { locals, url } = getRequestEvent();

  if (!locals.pb.authStore.isValid) {
    redirect(303, "/login");
  }

  const user = requireUser();
  await locals.pb
    .collection("users")
    .update(user.id, { name: data.name.trim() });

  redirect(303, nextUrl(url));
});
