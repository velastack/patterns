import type { File, Options, Result } from "../../../core/types";
import { filesFromGlob } from "../../../core/util";
import { spec } from "../../../core/versions";
import { teamEmailCreates } from "../teams/email";

const createsRaw = import.meta.glob<string>("./creates/**", {
  query: "?raw",
  import: "default",
  eager: true,
});
// With enable-auth: the five emails PocketBase sends, as templates, and the
// code that saves them to it.
const createsAuthRaw = import.meta.glob<string>("./creates-auth/**", {
  query: "?raw",
  import: "default",
  eager: true,
});

const sorted = (files: Record<string, File>) =>
  Object.values(files).sort((a, b) => a.path.localeCompare(b.path));

/**
 * Nodemailer sends, html-to-text makes the text part from the HTML one. Each
 * ships no types of its own.
 */
export const EMAIL_PACKAGES = [
  spec("nodemailer"),
  spec("@types/nodemailer"),
  spec("html-to-text"),
  spec("@types/html-to-text"),
];

/** What enable-email writes in every project. */
export function emailCreates(): File[] {
  return sorted(filesFromGlob(createsRaw, "./creates/"));
}

/**
 * The auth emails: written wherever auth and email meet, by whichever of the
 * two patterns runs second, and taken out by whichever is disabled first.
 */
export function authEmailCreates(): File[] {
  return sorted(filesFromGlob(createsAuthRaw, "./creates-auth/"));
}

export async function generate(options: Options) {
  const creates = emailCreates();
  if (options.features.auth) creates.push(...authEmailCreates());
  // In a project that already has teams: the invitation, sent by email.
  // enable-teams writes the same files when it is the one to run second.
  if (options.features.teams) creates.push(...teamEmailCreates());

  return {
    creates: creates.sort((a, b) => a.path.localeCompare(b.path)),
    modifies: [],
    deletes: [],
    components: [],
    packages: EMAIL_PACKAGES,
    collections: [],
    collectionPatches: [],
    collectionDrops: [],
  } satisfies Result;
}
