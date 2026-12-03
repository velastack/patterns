import type { Options, Result } from "../../../core/types";
import { appRelativePath } from "../../../core/util";
import { toDeleteEntry } from "../../destroy/shared";
import {
  teamCreatesReplacedByEmail,
  teamEmailOnlyPaths,
} from "../../enable/teams/email";

const createsRaw = import.meta.glob<string>("../../enable/email/creates/**", {
  query: "?raw",
  import: "default",
  eager: true,
});
const createsAuthRaw = import.meta.glob<string>(
  "../../enable/email/creates-auth/**",
  { query: "?raw", import: "default", eager: true },
);

/**
 * Whole directories: the mailers and templates the project added since
 * (`vela generate mailer`, or by hand) import the wiring that goes, and the
 * emails that were kept instead of sent are of no use without it.
 */
export const EMAIL_DIRECTORIES = [
  "src/lib/mailers",
  "src/lib/emails",
  "src/lib/server/mail",
  "src/routes/dev/mail",
  "data/mail",
];

/** What enable-email installed, and nothing else in a project uses. */
export const EMAIL_UNINSTALLS = [
  "nodemailer",
  "@types/nodemailer",
  "html-to-text",
  "@types/html-to-text",
];

export async function generate(options: Options) {
  const inDirectory = (path: string) =>
    EMAIL_DIRECTORIES.some((directory) => path.startsWith(`${directory}/`));

  const files = [
    ...Object.keys(createsRaw).map((key) =>
      appRelativePath(key, "../../enable/email/creates/"),
    ),
    ...Object.keys(createsAuthRaw).map((key) =>
      appRelativePath(key, "../../enable/email/creates-auth/"),
    ),
  ].filter((path) => !inDirectory(path));

  // In a project with teams, the invitation goes back to a link to copy: the
  // files only the email variant has go, and the ones it replaced come back
  // as enable-teams writes them without email.
  const teams = options.features.teams;
  if (teams) {
    files.push(...teamEmailOnlyPaths().filter((path) => !inDirectory(path)));
  }

  const deletes = [...new Set([...files, ...EMAIL_DIRECTORIES])]
    .sort((a, b) => a.localeCompare(b))
    .map(toDeleteEntry);

  return {
    creates: teams ? teamCreatesReplacedByEmail() : [],
    modifies: [],
    deletes,
    components: [],
    packages: [],
    uninstalls: EMAIL_UNINSTALLS,
    collections: [],
    collectionPatches: [],
    collectionDrops: [],
  } satisfies Result;
}
