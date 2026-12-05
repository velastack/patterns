import fs from "node:fs";
import path from "node:path";
import type {
  File,
  Options,
  Result,
  WriteResultRuntime,
} from "../../../core/types";
import { getLogger } from "../../../core/logger";
import { languageFromPath } from "../../../core/util";
import { executeCommand } from "../../../runtime/write-result";

/**
 * Where wuchale writes the modules the pattern's code imports as `#locales/*`
 * (`data.js`, the loaders, `main.url.js`) and the `.po` catalogs. Its cache,
 * `src/locales/.wuchale`, is a directory and is in .gitignore.
 */
const LOCALES_DIR = path.join("src", "locales");

/** Only what wuchale has to say about the project; a clean run prints nothing. */
export const EXTRACT_COMMAND = ["wuchale", "--log-level", "warn"];

/** For the result's notes when the extraction did not run to its end. */
export const extractFailedNote = (reason: string) =>
  `wuchale did not finish extracting the project's texts (${reason}), so src/locales may lack catalogs or the modules the new code imports as #locales/*. Fix what wuchale reported and run \`vela i18n extract\`.`;

/** The files directly under src/locales, by path relative to the root. */
function localesFiles(root: string): Map<string, string> {
  const files = new Map<string, string>();
  const dir = path.join(root, LOCALES_DIR);
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    files.set(
      path.join(LOCALES_DIR, entry.name),
      fs.readFileSync(path.join(dir, entry.name), "utf8"),
    );
  }
  return files;
}

/**
 * Runs wuchale once over the project the result was just written to. The
 * pattern's files import `#locales/data.js`, `#locales/main.url.js` and the
 * loaders, which only wuchale writes: left to the first `vela dev` or
 * `vela build`, a type-check straight after `vela enable i18n` fails on every
 * one of those imports. It is the project's own wuchale that runs, since the
 * config imports it.
 *
 * What wuchale wrote joins the result. A failure does not throw: the pattern
 * is applied by then, and wuchale exits 1 on a project file it cannot parse
 * (often with its modules already written), which is the user's to fix. The
 * result says so in its notes instead.
 */
export async function extractCatalogs(
  result: Result,
  options: Options,
  runtime?: WriteResultRuntime,
): Promise<Result> {
  const logger = getLogger(options);
  const before = localesFiles(options.root);
  const notes = [...(result.notes ?? [])];

  logger.info("Extracting the project's texts into src/locales");
  try {
    await executeCommand(
      options.root,
      "execute-local",
      EXTRACT_COMMAND,
      runtime,
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    logger.info(`wuchale did not finish: ${reason}`);
    notes.push(extractFailedNote(reason));
  }

  const reported = new Set(
    [...result.creates, ...result.modifies].map((file) => file.path),
  );
  const creates: File[] = [];
  const modifies: File[] = [];
  for (const [file, content] of localesFiles(options.root)) {
    const previous = before.get(file);
    // Also a catalog the pattern created and wuchale then filled in.
    if (previous === content || reported.has(file)) continue;
    (previous === undefined ? creates : modifies).push({
      path: file,
      language: languageFromPath(file),
      content,
      status: "success",
    });
  }

  return {
    ...result,
    creates: [...result.creates, ...creates],
    modifies: [...result.modifies, ...modifies],
    ...(notes.length > 0 ? { notes } : {}),
  };
}
