import fs from "node:fs";
import dedent from "dedent";
import { Project, QuoteKind, type Statement } from "ts-morph";
import type { ModifyOutcome } from "../../../../core/types";
import {
  LEGACY_LOAD_STATEMENT,
  LOAD_STATEMENT,
} from "../../../enable/i18n/modifies/+layout";
import { libModule } from "../../../../runtime/lib-specifier";
import {
  ensureBlankLineAfterImports,
  isEffectivelyEmpty,
  pruneUnusedImports,
  removeImportByModuleSpecifier,
  removeStatementWithComments,
  formatLikeSource,
  type ModuleMatch,
} from "../../../../runtime/ts-morph-helpers";
import { localesModule } from "./locales-module";

const FAILURE_HINT = dedent`
  src/routes/+layout.ts still loads wuchale locales. Remove these from it:

  import { browser } from '$app/env';
  import { loadLocale } from 'wuchale/load-utils';
  import { getLocale } from '#locales/main.url.js';
  import { hasLocalizedUrl } from '#lib/url.js';
  import '#locales/main.loader.svelte.js';
  import '#locales/js.loader.js';

  and the loadLocale(...) call inside load().
`;

const SIDE_EFFECT_MODULES = [
  localesModule("main.loader.svelte"),
  localesModule("js.loader"),
];
const BINDING_MODULES: ModuleMatch[] = [
  // `$app/env`, or the module it replaced before SvelteKit 3.
  (specifier) => /^\$app\/env(ironment)?$/.test(specifier),
  "wuchale/load-utils",
  localesModule("main.url"),
  libModule("url.ts"),
  // The type of the load's event.
  "./$types",
];

/** The loads enable-i18n has written: today's, and the URL-only one before it. */
const WRITTEN_LOADS = [LOAD_STATEMENT, LEGACY_LOAD_STATEMENT];

/**
 * Quotes and whitespace are the project's formatter's; the event's type is
 * there or not with the TypeScript the project was enabled under.
 */
function normalize(source: string): string {
  return source
    .replace(/["']/g, "'")
    .replace(/\s+/g, "")
    .replace(":LayoutLoadEvent)", ")");
}

/**
 * Undo `ensureRootLayoutI18n`: drop the wuchale load and its imports, leaving
 * whatever else the file holds. A file enable-i18n wrote whole comes out
 * empty, for the caller to delete.
 */
export function unmodifyRootLayoutI18n(layoutPath: string): ModifyOutcome {
  if (!fs.existsSync(layoutPath)) {
    return { status: "success", changed: false };
  }

  const original = fs.readFileSync(layoutPath, "utf8");
  if (!original.includes("loadLocale") && !/[$#]locales\//.test(original)) {
    return { status: "success", changed: false };
  }

  const project = new Project({
    compilerOptions: { allowJs: true },
    manipulationSettings: { quoteKind: QuoteKind.Single },
  });
  const sourceFile = project.addSourceFileAtPath(layoutPath);

  const loadStatement: Statement | undefined =
    sourceFile
      .getVariableStatements()
      .find((s) => s.getDeclarations().some((d) => d.getName() === "load")) ??
    sourceFile.getFunction("load");

  if (loadStatement) {
    // A load that grew code of its own needs a hand; only the one enable-i18n
    // wrote is safe to take out wholesale.
    const load = normalize(loadStatement.getText());
    if (!WRITTEN_LOADS.some((written) => normalize(written) === load)) {
      return { status: "failed", message: FAILURE_HINT };
    }
    removeStatementWithComments(sourceFile, loadStatement);
  }

  for (const moduleSpecifier of SIDE_EFFECT_MODULES) {
    removeImportByModuleSpecifier(sourceFile, moduleSpecifier);
  }
  pruneUnusedImports(sourceFile, BINDING_MODULES);

  if (isEffectivelyEmpty(sourceFile)) {
    // Emptied rather than removed: the runtime turns an empty +layout.ts into
    // a delete entry, so the removal is written and reported like any other.
    fs.writeFileSync(layoutPath, "", "utf8");
    return { status: "success", changed: true };
  }

  formatLikeSource(sourceFile);
  ensureBlankLineAfterImports(sourceFile);
  sourceFile.saveSync();
  return {
    status: "success",
    changed: sourceFile.getFullText() !== original,
  };
}
