import path from "node:path";
import fs from "node:fs";
import type { File, Options, Result } from "../../../core/types";
import { getLogger } from "../../../core/logger";
import {
  modifyOutcomeToFile,
  replaceModify,
} from "../../../runtime/modify-file";
import { unmodifyLayoutServer } from "./modifies/+layout.server";
import { unmodifyRootLayoutSvelte } from "./modifies/root-layout.svelte";
import { unmodifyHooksServer } from "./modifies/hooks.server";
import { planDropsForCollections } from "../../destroy/shared";
import {
  restorePocketbaseEmails,
  stopSyncingAuthEmails,
} from "../email/generate.runtime";

export async function generate(options: Options) {
  const logger = getLogger(options);
  const modifies: File[] = [];
  const pushResult = (file: File | null) => {
    if (file) modifies.push(file);
  };

  logger.info("Reverting +layout.server.ts");
  const layoutServerFile = path.join(
    options.root,
    "src",
    "routes",
    "+layout.server.ts",
  );
  pushResult(
    modifyOutcomeToFile(
      layoutServerFile,
      unmodifyLayoutServer(layoutServerFile),
    ),
  );

  logger.info("Reverting root layout");
  const layoutCandidates = [
    path.join(options.root, "src", "routes", "(public)", "root-layout.svelte"),
    path.join(options.root, "src", "routes", "root-layout.svelte"),
    path.join(options.root, "src", "routes", "(public)", "+layout.svelte"),
    path.join(options.root, "src", "routes", "+layout.svelte"),
  ];
  const layoutFile =
    layoutCandidates.find((p) => fs.existsSync(p)) ?? layoutCandidates[0];
  pushResult(
    modifyOutcomeToFile(layoutFile, unmodifyRootLayoutSvelte(layoutFile)),
  );

  logger.info("Reverting hooks.server.ts");
  const hooksServerFile = path.join(options.root, "src", "hooks.server.ts");
  pushResult(
    modifyOutcomeToFile(hooksServerFile, unmodifyHooksServer(hooksServerFile)),
  );

  // In a project with enable-email, the app saved its own auth emails to
  // PocketBase at every start. Their templates go with the pages; PocketBase
  // gets its own back.
  const creates: File[] = [];
  if (options.features.email) {
    replaceModify(modifies, stopSyncingAuthEmails(options));
    if (options.input.destructive === true) {
      creates.push(...(await restorePocketbaseEmails(options)));
    }
  }

  const collectionDrops = await planDropsForCollections(
    ["oauth_accounts"],
    options,
  );

  return {
    creates,
    modifies,
    deletes: [],
    components: [],
    packages: [],
    collections: [],
    collectionPatches: [],
    collectionDrops,
  } satisfies Result;
}
