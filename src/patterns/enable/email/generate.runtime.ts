import fs from "node:fs";
import path from "node:path";
import type { File, Options, Result } from "../../../core/types";
import { getLogger } from "../../../core/logger";
import { modifyOutcomeToFile } from "../../../runtime/modify-file";
import { modifyEnvVarsFiles } from "../../../runtime/env-vars";
import { ensureSiteFile } from "../../../runtime/site";
import {
  MAILER_FILES,
  modifyWuchaleJsFiles,
} from "../../../runtime/wuchale-config";
import { EMAIL_ENV_VARS } from "./env-vars";
import { modifyHooksServerAuthEmails } from "./modifies/hooks.server";
import { MAIL_PATH, withMailLocale } from "./modifies/mail-locale";
import { translateTeamInvite } from "../teams/i18n";

/** A project with enable-i18n, by the file it wrote. */
export function hasI18n(root: string): boolean {
  return fs.existsSync(path.join(root, "wuchale.config.js"));
}

/**
 * The wiring as this project needs it: with `withLocale` when the project
 * has enable-i18n, which is otherwise the one to add it.
 */
export function localizeCreates(creates: File[], options: Options): File[] {
  if (!hasI18n(options.root)) return creates;
  return creates.map((file) => {
    if (file.path !== MAIL_PATH) return file;
    const localized = withMailLocale(file.content);
    return localized?.changed ? { ...file, content: localized.source } : file;
  });
}

/**
 * The `init` hook saving the auth emails to PocketBase at start. For
 * enable-email in a project with auth, and for enable-auth in one with email.
 */
export function syncAuthEmailsAtStart(options: Options): File | null {
  getLogger(options).info("Saving the auth emails from hooks.server.ts");
  const hooksServerPath = path.join(options.root, "src", "hooks.server.ts");
  return modifyOutcomeToFile(
    hooksServerPath,
    modifyHooksServerAuthEmails(hooksServerPath),
  );
}

/**
 * What a team's invitation needs to be sent, in a project that has teams: the
 * fields on `team_invites`, and the email's Spanish. The files are in
 * `teamEmailCreates()`.
 */
export async function sendTeamInvitesByEmail(
  options: Options,
): Promise<{ creates: File[]; modifies: File[] }> {
  const logger = getLogger(options);
  const creates: File[] = [];
  const modifies: File[] = [];

  const { withPocketbase } = await import("../../../runtime/pocketbase");
  const { addInviteEmailFields } = await import("../teams/runtime/upgrade");
  await withPocketbase(options.root, async (pb) => {
    creates.push(...(await addInviteEmailFields(pb, options, logger)));
  });

  const translated = translateTeamInvite(options);
  if (translated.create) creates.push(translated.create);
  if (translated.modify) modifies.push(translated.modify);

  return { creates, modifies };
}

/** Lists the mailers for wuchale's js adapter, in a project with enable-i18n. */
export function translateMailers(options: Options): File | null {
  if (!hasI18n(options.root)) return null;
  getLogger(options).info("Listing the mailers in wuchale.config.js");
  const wuchaleConfig = path.join(options.root, "wuchale.config.js");
  return modifyOutcomeToFile(
    wuchaleConfig,
    modifyWuchaleJsFiles(wuchaleConfig, MAILER_FILES),
  );
}

export async function generate(options: Options) {
  const logger = getLogger(options);
  const creates: File[] = [];
  const modifies: File[] = [];
  const push = (file: File | null) => {
    if (file) modifies.push(file);
  };

  logger.info("Declaring the mail variables in src/env.ts");
  const envVars = modifyEnvVarsFiles(options.root, EMAIL_ENV_VARS);
  if (envVars.create) creates.push(envVars.create);
  if (envVars.modify) modifies.push(envVars.modify);

  if (options.features.auth) push(syncAuthEmailsAtStart(options));
  push(translateMailers(options));

  if (options.features.teams) {
    const invites = await sendTeamInvitesByEmail(options);
    creates.push(...invites.creates);
    modifies.push(...invites.modifies);
  }

  // The sender and the links of an email come from `site`.
  const siteFile = await ensureSiteFile(options);
  if (siteFile) creates.push(siteFile);

  return {
    creates,
    modifies,
    deletes: [],
    components: [],
    packages: [],
    collections: [],
    collectionPatches: [],
    collectionDrops: [],
  } satisfies Result;
}
