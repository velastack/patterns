import fs from "node:fs";
import path from "node:path";
import type { File, Options, Result } from "../../../core/types";
import { getLogger } from "../../../core/logger";
import { modifyOutcomeToFile } from "../../../runtime/modify-file";
import { modifySvelteConfig } from "./modifies/svelte-config";
import { modifyGitignore } from "./modifies/gitignore";
import { modifyRobots } from "./modifies/robots";
import { modifyTsconfigBackend } from "./modifies/tsconfig";
import { languageFromPath } from "../../../core/util";
import {
  hasVitestConfig,
  modifyTestSetup,
  VITEST_CONFIG,
  WITH_BACKEND,
} from "./modifies/test-setup";
import { modifyHooksServerBackend } from "./modifies/hooks.server";
import { modifyEnvVarsFiles } from "../../../runtime/env-vars";
import { BACKEND_ENV_VARS } from "./env-vars";

export async function generate(options: Options) {
  const logger = getLogger(options);
  const modifies: File[] = [];
  const creates: File[] = [];
  const create = (filePath: string, content: string) =>
    creates.push({
      path: filePath,
      language: languageFromPath(filePath),
      content,
      status: "success",
    });

  logger.info("Modifying adapter config");
  const adapter = modifySvelteConfig(options.root);
  const svelteConfigFile = modifyOutcomeToFile(
    adapter.filePath,
    adapter.outcome,
  );
  if (svelteConfigFile) modifies.push(svelteConfigFile);

  // A hooks.server.ts the project already has keeps its handles; the create
  // only writes the file where there is none (see `keepMissing` in index.ts).
  const hooksServerPath = path.join(options.root, "src", "hooks.server.ts");
  const hooksServerFile = modifyOutcomeToFile(
    hooksServerPath,
    modifyHooksServerBackend(hooksServerPath),
  );
  if (hooksServerFile) {
    logger.info("Modifying hooks.server.ts");
    modifies.push(hooksServerFile);
  }

  // SvelteKit 3 exposes only declared variables: the handle above reads
  // these three from `$app/env/private`.
  logger.info("Declaring the PocketBase variables in src/env.ts");
  const envVars = modifyEnvVarsFiles(options.root, BACKEND_ENV_VARS);
  if (envVars.create) creates.push(envVars.create);
  if (envVars.modify) modifies.push(envVars.modify);

  logger.info("Modifying .gitignore");
  const gitignorePath = path.join(options.root, ".gitignore");
  const gitignoreFile = modifyOutcomeToFile(
    gitignorePath,
    modifyGitignore(gitignorePath),
  );
  if (gitignoreFile) modifies.push(gitignoreFile);

  // PocketBase's admin UI is now served under /admin/: keep crawlers out of
  // it, as the minimal template's robots.txt does.
  const robotsPath = path.join(options.root, "static", "robots.txt");
  const robotsFile = modifyOutcomeToFile(robotsPath, modifyRobots(robotsPath));
  if (robotsFile) {
    logger.info("Modifying static/robots.txt");
    modifies.push(robotsFile);
  }

  // A backend brings server tests with it. The static template and a project
  // vela did not create have no harness at all, so what is missing is created:
  // the setup file, and the vitest config that loads it.
  const testSetupPath = path.join(options.root, "test", "setup.ts");
  if (fs.existsSync(testSetupPath)) {
    logger.info("Modifying test/setup.ts");
    const testSetupFile = modifyOutcomeToFile(
      testSetupPath,
      modifyTestSetup(testSetupPath),
    );
    if (testSetupFile) modifies.push(testSetupFile);
  } else {
    logger.info("Creating test/setup.ts");
    create("test/setup.ts", WITH_BACKEND);
  }

  if (!hasVitestConfig(options.root)) {
    logger.info("Creating vitest.config.ts");
    create("vitest.config.ts", VITEST_CONFIG);
  }

  // Kit 3's tsconfig lists no files, so the test harness and PocketBase's
  // generated types are type-checked only when the project's include names them.
  const tsconfigPath = path.join(options.root, "tsconfig.json");
  const tsconfigFile = modifyOutcomeToFile(
    tsconfigPath,
    modifyTsconfigBackend(options.root),
  );
  if (tsconfigFile) {
    logger.info("Modifying tsconfig.json");
    modifies.push(tsconfigFile);
  }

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
