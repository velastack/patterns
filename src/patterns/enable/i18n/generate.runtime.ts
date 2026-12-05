import fs from "node:fs";
import path from "node:path";
import type { File, Options, Result } from "../../../core/types";
import { getLogger } from "../../../core/logger";
import { resolveUi } from "../../../core/field/ui";
import { modifyOutcomeToFile } from "../../../runtime/modify-file";
import {
  probeFirstExisting,
  VITE_CONFIG_CANDIDATES,
} from "../../../runtime/config-target";
import { modifyViteConfig } from "./modifies/vite-config";
import { modifyPackageImportsI18n } from "./modifies/package-imports";
import { modifyHooksServerI18n } from "./modifies/hooks.server";
import { modifyHooksI18n } from "./modifies/hooks";
import { modifyAppHtml } from "./modifies/app-html";
import { modifyGitignore } from "./modifies/gitignore";
import { modifyPrettierignore } from "./modifies/prettierignore";
import { ensureRootLayoutI18n } from "./modifies/+layout";
import { modifyRootLayoutLanguageSelect } from "./modifies/root-layout.svelte";
import { modifyLayoutServerLocale } from "./modifies/layout.server";
import { modifyAppDts } from "./modifies/app-d-ts";
import {
  APP_LAYOUT_PATH,
  modifyAppLayoutLanguageSelect,
} from "./modifies/app-layout.svelte";
import { welcomePageCatalog } from "./welcome-catalog";
import {
  entriesInProject,
  translateCatalog,
  withTranslations,
} from "../../../runtime/wuchale-catalog";
import { AUTH_TRANSLATIONS } from "../auth/translations";
import { TEAM_INVITE_TRANSLATIONS } from "../teams/translations";
import {
  MAILER_FILES,
  TRANSLATED_LIB_FILES,
  withWuchaleJsFiles,
} from "../../../runtime/wuchale-config";
import { MAIL_PATH, modifyMailLocale } from "../email/modifies/mail-locale";

export { extractCatalogs } from "./extract-catalogs";

/**
 * The `wuchale.config.js` create, with the library modules that carry
 * visitor-facing text and already exist in the project (the WhatsApp order
 * message, say) listed for the js adapter. A pattern enabled later adds its
 * own module to the written config.
 */
export function withLibraryTexts(root: string, creates: File[]): File[] {
  const present = TRANSLATED_LIB_FILES.filter((file) =>
    fs.existsSync(path.join(root, file)),
  );
  // A project with enable-email: its mailers' subjects.
  if (fs.existsSync(path.join(root, MAIL_PATH))) present.push(...MAILER_FILES);
  if (present.length === 0) return creates;
  return creates.map((file) => {
    if (!file.path.endsWith("wuchale.config.js")) return file;
    const edited = withWuchaleJsFiles(file.content, present);
    return edited?.changed ? { ...file, content: edited.source } : file;
  });
}

export async function generate(options: Options) {
  const logger = getLogger(options);
  const modifies: File[] = [];

  const pushResult = (file: File | null) => {
    if (file) modifies.push(file);
  };

  logger.info("Modifying vite.config");
  const viteConfigPath =
    probeFirstExisting(options.root, VITE_CONFIG_CANDIDATES) ??
    path.join(options.root, VITE_CONFIG_CANDIDATES[0]);
  pushResult(
    modifyOutcomeToFile(viteConfigPath, modifyViteConfig(viteConfigPath)),
  );

  logger.info("Adding #locales to package.json imports");
  const imports = modifyPackageImportsI18n(options.root);
  pushResult(modifyOutcomeToFile(imports.filePath, imports.outcome));

  logger.info("Modifying hooks.server.ts");
  const hooksServerPath = path.join(options.root, "src", "hooks.server.ts");
  pushResult(
    modifyOutcomeToFile(
      hooksServerPath,
      modifyHooksServerI18n(hooksServerPath),
    ),
  );

  logger.info("Modifying hooks.ts");
  const hooksPath = path.join(options.root, "src", "hooks.ts");
  pushResult(modifyOutcomeToFile(hooksPath, modifyHooksI18n(hooksPath)));

  logger.info("Modifying app.html");
  const appHtmlPath = path.join(options.root, "src", "app.html");
  pushResult(modifyOutcomeToFile(appHtmlPath, modifyAppHtml(appHtmlPath)));

  logger.info("Declaring the request's language in app.d.ts");
  const appDtsPath = path.join(options.root, "src", "app.d.ts");
  pushResult(modifyOutcomeToFile(appDtsPath, modifyAppDts(appDtsPath)));

  logger.info("Modifying root +layout.server.ts");
  const layoutServerPath = path.join(
    options.root,
    "src",
    "routes",
    "+layout.server.ts",
  );
  pushResult(
    modifyOutcomeToFile(
      layoutServerPath,
      modifyLayoutServerLocale(layoutServerPath),
    ),
  );

  logger.info("Modifying root +layout.ts");
  const layoutPath = path.join(options.root, "src", "routes", "+layout.ts");
  pushResult(modifyOutcomeToFile(layoutPath, ensureRootLayoutI18n(layoutPath)));

  logger.info("Modifying root layout language select");
  const rootLayoutCandidates = [
    path.join(options.root, "src", "routes", "(public)", "root-layout.svelte"),
    path.join(options.root, "src", "routes", "root-layout.svelte"),
    path.join(options.root, "src", "routes", "(public)", "+layout.svelte"),
    path.join(options.root, "src", "routes", "+layout.svelte"),
  ];
  const ui = resolveUi(options);
  // With no layout at all, a plain project's not-found hint names the
  // +layout.svelte it would have rather than vela's root-layout.svelte.
  const rootLayoutPath =
    rootLayoutCandidates.find((p) => fs.existsSync(p)) ??
    (ui === "plain" ? rootLayoutCandidates[3] : rootLayoutCandidates[0]);
  pushResult(
    modifyOutcomeToFile(
      rootLayoutPath,
      modifyRootLayoutLanguageSelect(rootLayoutPath, ui),
    ),
  );

  // Signed-in pages have one URL for every language; the select is how a
  // visitor changes it there.
  const appLayoutPath = path.join(options.root, APP_LAYOUT_PATH);
  if (fs.existsSync(appLayoutPath)) {
    logger.info("Adding the language select to the signed-in layout");
    pushResult(
      modifyOutcomeToFile(
        appLayoutPath,
        modifyAppLayoutLanguageSelect(appLayoutPath),
      ),
    );
  }

  // In a project that already has email: what makes a mailer's `locale` mean
  // something. enable-email adds it when it is the one to run second.
  const mailPath = path.join(options.root, MAIL_PATH);
  if (fs.existsSync(mailPath)) {
    logger.info("Rendering emails in the reader's language");
    pushResult(modifyOutcomeToFile(mailPath, modifyMailLocale(mailPath)));
  }

  logger.info("Updating .gitignore");
  const gitignorePath = path.join(options.root, ".gitignore");
  pushResult(
    modifyOutcomeToFile(gitignorePath, modifyGitignore(gitignorePath)),
  );

  logger.info("Updating .prettierignore");
  const prettierignorePath = path.join(options.root, ".prettierignore");
  pushResult(
    modifyOutcomeToFile(
      prettierignorePath,
      modifyPrettierignore(prettierignorePath),
    ),
  );

  const catalog = welcomePageCatalog(options.root, ui);
  if (catalog) logger.info("Translating the welcome page into Spanish");

  // Spanish for the pages other patterns wrote before this one: without it
  // they stay in English, and nothing says so.
  const shipped = entriesInProject(options.root, [
    ...AUTH_TRANSLATIONS,
    // The invitation email, in a project with teams and email.
    ...TEAM_INVITE_TRANSLATIONS,
  ]);
  if (shipped.length > 0)
    logger.info("Translating the pages and emails already here into Spanish");
  const creates: File[] = [];
  if (catalog) {
    const content = withTranslations(catalog.content, shipped).source;
    creates.push({ ...catalog, content });
  } else {
    const translated = translateCatalog(options.root, shipped);
    if (translated.create) creates.push(translated.create);
    pushResult(translated.modify);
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
