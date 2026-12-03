import type { Options, Result } from "../../../core/types";

/** For a run that leaves a project with both auth and email. */
export const AUTH_EMAILS_NOTE =
  "The emails PocketBase sends (verification, password reset and the rest) now come from src/lib/emails/auth. The app saves them to PocketBase when it starts, and PocketBase writes that change to migrations/ the next time `vela dev` or `vela test:server` runs: run `npm run format` and commit it.";

/** For a run that leaves a project with both teams and email. */
export const TEAM_INVITES_NOTE =
  "Team invitations are now sent by email: src/lib/mailers/team-invite.ts and src/lib/emails/team-invite.svelte. The link in the email lets a new account join without verifying its address first, and the team page shows how each send went.";

/**
 * `result` with the note above, in a project that already has email. For
 * enable-auth and enable-auth-remote, which write the auth emails when they
 * are the pattern to run second.
 */
export function withAuthEmailsNote(result: Result, options: Options): Result {
  if (!options.features.email || options.env !== "runtime") return result;
  return { ...result, notes: [...(result.notes ?? []), AUTH_EMAILS_NOTE] };
}
