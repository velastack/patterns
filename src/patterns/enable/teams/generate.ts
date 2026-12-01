import type { Options, Result } from "../../../core/types";
import { appRelativePath, languageFromPath } from "../../../core/util";
import { VELASTACK_POCKETBASE } from "../../../core/constants";

const createsRaw = import.meta.glob<string>("./creates/**", {
  query: "?raw",
  import: "default",
  eager: true,
});

const CREATES_PREFIX = "./creates/";

export async function generate(_options: Options) {
  const creates = Object.entries(createsRaw)
    .map(([key, content]) => {
      const path = appRelativePath(key, CREATES_PREFIX);
      return {
        path,
        language: languageFromPath(path),
        content,
        status: "success" as const,
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));

  return {
    creates,
    modifies: [],
    deletes: [],
    components: [
      "card",
      "button",
      "avatar",
      "badge",
      "table",
      "alert-dialog",
      "form",
      "input",
      "dialog",
      "select",
      "dropdown-menu",
    ],
    // `requireUser` in the generated code is new in this floor of
    // @velastack/pocketbase: a project on an older release is raised to it.
    packages: [VELASTACK_POCKETBASE],
    collections: [],
    collectionPatches: [],
    collectionDrops: [],
  } satisfies Result;
}
