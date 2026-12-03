import type { Options, Result } from "../../../core/types";
import { appRelativePath, languageFromPath } from "../../../core/util";
import { envVarsFile } from "../../../runtime/env-vars-file";
import { WORKFLOWS_ENV_VARS } from "../workflows/env-vars";
import { EMAIL_ENV_VARS } from "./env-vars";
import { teamInviteEmailFields } from "../teams/runtime/pocketbase";

const previewRaw = import.meta.glob<string>("./preview-modifies/**", {
  query: "?raw",
  import: "default",
  eager: true,
});

const PREVIEW_PREFIX = "./preview-modifies/";

/** The `init` hook only changes where there are auth emails to save. */
const AUTH_ONLY = new Set(["src/hooks.server.ts"]);

export async function generate(options: Options) {
  const modifies = Object.entries(previewRaw)
    .map(([key, content]) => {
      const path = appRelativePath(key, PREVIEW_PREFIX);
      return {
        path,
        language: languageFromPath(path),
        content,
        status: "success" as const,
      };
    })
    .filter((file) => options.features.auth || !AUTH_ONLY.has(file.path))
    .concat({
      // The template's declarations, then the ones the runtime adds.
      path: "src/env.ts",
      language: languageFromPath("src/env.ts"),
      content: envVarsFile([...WORKFLOWS_ENV_VARS, ...EMAIL_ENV_VARS]),
      status: "success" as const,
    })
    .sort((a, b) => a.path.localeCompare(b.path));

  return {
    creates: [],
    modifies,
    deletes: [],
    components: [],
    packages: [],
    collections: [],
    // In a project with teams: what a sent invitation keeps on its record.
    collectionPatches: options.features.teams
      ? [
          {
            collectionName: "team_invites",
            changes: teamInviteEmailFields().map((field) => ({
              op: "add" as const,
              field,
            })),
          },
        ]
      : [],
    collectionDrops: [],
  } satisfies Result;
}
