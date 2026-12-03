import fs from "node:fs";
import path from "node:path";
import type { File, Options, Result } from "../../../core/types";
import { getLogger } from "../../../core/logger";
import { modifyOutcomeToFile } from "../../../runtime/modify-file";
import { unmodifyEnvVarsFiles } from "../../../runtime/env-vars";
import {
  MAILER_FILES,
  modifyWuchaleJsFiles,
} from "../../../runtime/wuchale-config";
import { MIGRATIONS_DIR } from "../../../core/constants";
import { EMAIL_ENV_NAMES } from "../../enable/email/env-vars";
import { unmodifyHooksServerAuthEmails } from "../../enable/email/modifies/hooks.server";

/** The `init` hook no longer saving the auth emails. Also for disable-auth. */
export function stopSyncingAuthEmails(options: Options): File | null {
  const hooksServerPath = path.join(options.root, "src", "hooks.server.ts");
  return modifyOutcomeToFile(
    hooksServerPath,
    unmodifyHooksServerAuthEmails(hooksServerPath),
  );
}

function migrationFiles(root: string): string[] {
  const dir = path.join(root, MIGRATIONS_DIR);
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

/**
 * The users collection sending PocketBase's own emails again. The app saved
 * its templates over them at every start; with the code gone they would stay
 * as they are, a copy nobody can edit.
 */
export async function restorePocketbaseEmails(
  options: Options,
): Promise<File[]> {
  const logger = getLogger(options);
  const { withPocketbase, migrationDelay } =
    await import("../../../runtime/pocketbase");
  const { restoreAuthTemplates } = await import("./runtime/auth-templates");

  const before = new Set(migrationFiles(options.root));
  await withPocketbase(options.root, async (pb) => {
    logger.info("Putting PocketBase's own emails back on users");
    const restored = await restoreAuthTemplates(pb);
    if (restored.length > 0) await migrationDelay();
  });

  // PocketBase writes the change as a migration, the same way it wrote the
  // one that saved the app's templates.
  return migrationFiles(options.root)
    .filter((file) => !before.has(file))
    .map((file) => ({
      path: path.join(MIGRATIONS_DIR, file),
      language: "js",
      content: fs.readFileSync(
        path.join(options.root, MIGRATIONS_DIR, file),
        "utf8",
      ),
      status: "success" as const,
    }));
}

export async function generate(options: Options) {
  const logger = getLogger(options);
  const creates: File[] = [];
  const modifies: File[] = [];
  const deletes: File[] = [];
  const push = (file: File | null) => {
    if (file) modifies.push(file);
  };

  logger.info("Removing the mail variables from src/env.ts");
  const envVars = unmodifyEnvVarsFiles(options.root, EMAIL_ENV_NAMES);
  push(envVars.modify);
  if (envVars.delete) deletes.push(envVars.delete);

  logger.info("Reverting hooks.server.ts");
  push(stopSyncingAuthEmails(options));

  const wuchaleConfig = path.join(options.root, "wuchale.config.js");
  if (fs.existsSync(wuchaleConfig)) {
    logger.info("Taking the mailers out of wuchale.config.js");
    push(
      modifyOutcomeToFile(
        wuchaleConfig,
        modifyWuchaleJsFiles(wuchaleConfig, MAILER_FILES, "remove"),
      ),
    );
  }

  // Changes PocketBase, so only on the run that also deletes the files.
  if (options.features.auth && options.input.destructive === true) {
    creates.push(...(await restorePocketbaseEmails(options)));
  }

  // The fields a sent invitation kept on `team_invites`. The invitations
  // stay, and work as links for a verified account.
  if (options.features.teams && options.input.destructive === true) {
    const { withPocketbase } = await import("../../../runtime/pocketbase");
    const { removeInviteEmailFields } =
      await import("../../enable/teams/runtime/upgrade");
    await withPocketbase(options.root, async (pb) => {
      creates.push(...(await removeInviteEmailFields(pb, options, logger)));
    });
  }

  return {
    creates,
    modifies,
    deletes,
    components: [],
    packages: [],
    collections: [],
    collectionPatches: [],
    collectionDrops: [],
  } satisfies Result;
}
