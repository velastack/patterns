import type { File, Options, Result } from "../../../core/types";
import { appRelativePath, languageFromPath } from "../../../core/util";
import { toDeleteEntry } from "../../destroy/shared";
import { teamEmailOnlyPaths } from "../../enable/teams/email";

const createsRaw = import.meta.glob<string>("../../enable/teams/creates/**", {
  query: "?raw",
  import: "default",
  eager: true,
});

const CREATES_PREFIX = "../../enable/teams/creates/";

export async function generate(options: Options) {
  const deletes: File[] = Object.keys(createsRaw)
    .map((key) => {
      const path = appRelativePath(key, CREATES_PREFIX);
      return {
        path,
        language: languageFromPath(path),
        content: "",
        status: "success" as const,
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));

  // In a project with email: the invitation's mailer, its template and the
  // rest of what only the email variant wrote.
  if (options.features.email) {
    deletes.push(...teamEmailOnlyPaths().map(toDeleteEntry));
    deletes.sort((a, b) => a.path.localeCompare(b.path));
  }

  return {
    creates: [],
    modifies: [],
    deletes,
    components: [],
    packages: [],
    collections: [],
    collectionPatches: [],
    collectionDrops: [],
  } satisfies Result;
}
