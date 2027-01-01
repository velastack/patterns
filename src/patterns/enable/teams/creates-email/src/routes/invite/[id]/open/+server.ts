import type { RequestHandler } from "./$types";
import { redirect } from "@sveltejs/kit";
import {
  holdsSecret,
  isExpired,
  keepInviteToken,
} from "#lib/server/team-invites.js";

/**
 * Where the link in an invitation's email leads: `/invite/<id>/open?token=…`.
 *
 * The token moves into a short-lived cookie that only the server reads, and
 * the visitor goes on to the invitation without it, so the secret is in one
 * request and not in what follows: the address bar, `Referer`, and the sign-in
 * pages on the way. This route is outside `(app)` because a new person opens
 * it before they have an account.
 */
export const GET: RequestHandler = async ({ params, url, locals, cookies }) => {
  const page = `/invite/${params.id}`;
  const token = url.searchParams.get("token");

  const invite = await locals.admin
    .collection("team_invites")
    .getOne(params.id)
    .catch(() => null);
  const fromEmail = !!invite && !!token && holdsSecret(invite, token);
  if (fromEmail) keepInviteToken(cookies, params.id, token);

  // Signed in: the page says what can be done. So it does for a link that is
  // not the email's, after the sign-in it asks for.
  if (locals.pb.authStore.isValid || !invite || !fromEmail || isExpired(invite))
    redirect(303, page);

  // The reader has the mailbox, so it gives nothing away to send them to the
  // right page: sign in when the address has an account, sign up when not.
  const account = await locals.admin
    .collection("users")
    .getFirstListItem(
      locals.admin.filter("email:lower = {:email}", { email: invite.email }),
    )
    .catch(() => null);
  const query = new URLSearchParams({ redirect: page, email: invite.email });
  redirect(303, `${account ? "/login" : "/signup"}?${query}`);
};
