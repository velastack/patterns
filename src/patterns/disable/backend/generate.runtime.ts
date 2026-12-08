import fs from "node:fs";
import path from "node:path";
import type { File, Options, Result } from "../../../core/types";
import { getLogger } from "../../../core/logger";
import {
  modifyOutcomeToFile,
  revertOutcomeToFile,
} from "../../../runtime/modify-file";
import { toDeleteEntry } from "../../destroy/shared";
import { ensureSiteFile } from "../../../runtime/site";
import { unmodifyHooksServerBackend } from "./modifies/hooks.server";
import { unmodifyLayoutServerMeta } from "./modifies/layout-server";
import { unmodifySvelteConfig } from "../../enable/backend/modifies/svelte-config";
import { unmodifyGitignore } from "../../enable/backend/modifies/gitignore";
import { unmodifyRobots } from "../../enable/backend/modifies/robots";
import { unmodifyTestSetup } from "../../enable/backend/modifies/test-setup";
import { BACKEND_ENV_VARS } from "../../enable/backend/env-vars";
import { WORKFLOWS_ENV_VARS } from "../../enable/workflows/env-vars";
import { unmodifyEnvVarsFiles } from "../../../runtime/env-vars";

/** Every server test under a directory; they need the PocketBase test context. */
function serverTestFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...serverTestFiles(full));
    else if (entry.name === "server.test.ts") found.push(full);
  }
  return found;
}

export async function generate(options: Options) {
  const logger = getLogger(options);
  const creates: File[] = [];
  const modifies: File[] = [];
  const deletes: File[] = [];

  logger.info("Reverting adapter config");
  const revert = unmodifySvelteConfig(options.root);
  const svelteConfigFile = modifyOutcomeToFile(revert.filePath, revert.outcome);
  if (svelteConfigFile) modifies.push(svelteConfigFile);

  // Only the backend's handle and worker come out; handles other patterns
  // composed in stay. The file goes when nothing else was in it.
  logger.info("Reverting hooks.server.ts");
  const hooksServerPath = path.join(options.root, "src", "hooks.server.ts");
  const hooksServerRevert = revertOutcomeToFile(
    hooksServerPath,
    unmodifyHooksServerBackend(hooksServerPath),
  );
  if (hooksServerRevert.modify) modifies.push(hooksServerRevert.modify);
  if (hooksServerRevert.delete) deletes.push(hooksServerRevert.delete);

  // The file goes when these were all it declared. The workflow runtime
  // (deleted with the backend) is the only reader of its switches, so they
  // go too, but only from a project that has it: `TEST` is a common name.
  const hasWorkflows = fs.existsSync(
    path.join(options.root, "src", "lib", "server", "workflows.ts"),
  );
  logger.info(
    hasWorkflows
      ? "Removing the PocketBase and workflow variables from src/env.ts"
      : "Removing the PocketBase variables from src/env.ts",
  );
  const envVars = unmodifyEnvVarsFiles(
    options.root,
    (hasWorkflows ? WORKFLOWS_ENV_VARS : BACKEND_ENV_VARS).map(
      (spec) => spec.name,
    ),
  );
  if (envVars.modify) modifies.push(envVars.modify);
  if (envVars.delete) deletes.push(envVars.delete);

  logger.info("Reverting .gitignore");
  const gitignorePath = path.join(options.root, ".gitignore");
  const gitignoreFile = modifyOutcomeToFile(
    gitignorePath,
    unmodifyGitignore(gitignorePath),
  );
  if (gitignoreFile) modifies.push(gitignoreFile);

  // No backend, no /admin/ to keep crawlers out of.
  const robotsPath = path.join(options.root, "static", "robots.txt");
  const robotsFile = modifyOutcomeToFile(
    robotsPath,
    unmodifyRobots(robotsPath),
  );
  if (robotsFile) {
    logger.info("Reverting static/robots.txt");
    modifies.push(robotsFile);
  }

  logger.info("Reverting src/routes/+layout.server.ts");
  const layoutServerPath = path.join(
    options.root,
    "src",
    "routes",
    "+layout.server.ts",
  );
  const layoutServerFile = modifyOutcomeToFile(
    layoutServerPath,
    unmodifyLayoutServerMeta(layoutServerPath),
  );
  if (layoutServerFile) modifies.push(layoutServerFile);

  // The converted layout reads `src/lib/site.ts`. Every template ships it; a
  // project from before that gets one here, named as PocketBase knew it.
  if (layoutServerFile?.status === "success") {
    const siteFile = await ensureSiteFile(options);
    if (siteFile) creates.push(siteFile);
  }

  // Server tests run against the PocketBase-backed test context that the
  // backend's test/setup.ts provides; without it they neither type-check nor
  // run.
  for (const testFile of serverTestFiles(path.join(options.root, "src"))) {
    logger.info(`Removing ${path.relative(options.root, testFile)}`);
    deletes.push(toDeleteEntry(testFile));
  }

  logger.info("Reverting test/setup.ts");
  const testSetupPath = path.join(options.root, "test", "setup.ts");
  const testSetupFile = modifyOutcomeToFile(
    testSetupPath,
    unmodifyTestSetup(testSetupPath),
  );
  if (testSetupFile) modifies.push(testSetupFile);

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
