import type { File } from "../../../core/types";
import { filesFromGlob } from "../../../core/util";

const createsRaw = import.meta.glob<string>("./creates/**", {
  query: "?raw",
  import: "default",
  eager: true,
});
// With enable-email: the invitation is sent by email. Some of these are new
// files (the mailer, its template, the route the email's link opens); the
// rest take the place of a file in `creates/` with the same path.
const createsEmailRaw = import.meta.glob<string>("./creates-email/**", {
  query: "?raw",
  import: "default",
  eager: true,
});

const sorted = (files: File[]) =>
  files.sort((a, b) => a.path.localeCompare(b.path));

/** What enable-teams writes in a project without email. */
export function teamCreates(): File[] {
  return sorted(Object.values(filesFromGlob(createsRaw, "./creates/")));
}

/**
 * The invitation by email: written wherever teams and email meet, by
 * whichever of the two patterns runs second.
 */
export function teamEmailCreates(): File[] {
  return sorted(
    Object.values(filesFromGlob(createsEmailRaw, "./creates-email/")),
  );
}

/** Every file of enable-teams in a project with email. */
export function teamCreatesWithEmail(): File[] {
  const files = new Map(teamCreates().map((file) => [file.path, file]));
  for (const file of teamEmailCreates()) files.set(file.path, file);
  return sorted([...files.values()]);
}

/**
 * The files of `creates/` that the email variant replaced, as they are
 * without email: what disable-email writes back in a project with teams.
 */
export function teamCreatesReplacedByEmail(): File[] {
  const replaced = new Set(teamEmailCreates().map((file) => file.path));
  return teamCreates().filter((file) => replaced.has(file.path));
}

/** The files only the email variant has: what goes when email does. */
export function teamEmailOnlyPaths(): string[] {
  const base = new Set(teamCreates().map((file) => file.path));
  return teamEmailCreates()
    .map((file) => file.path)
    .filter((path) => !base.has(path));
}
