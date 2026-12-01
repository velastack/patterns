import type { CollectionSpec, Options, Result } from "../../../core/types";
import { appRelativePath, languageFromPath } from "../../../core/util";
import { spec } from "../../../core/versions";
import { VELASTACK_POCKETBASE } from "../../../core/constants";

const createsRaw = import.meta.glob<string>("./creates/**", {
  query: "?raw",
  import: "default",
  eager: true,
});

const CREATES_PREFIX = "./creates/";

const apiKeysCollection: CollectionSpec = {
  listRule: "@request.auth.id = user.id",
  viewRule: "@request.auth.id = user.id",
  createRule: "@request.auth.id = user.id",
  updateRule: "@request.auth.id = user.id",
  deleteRule: "@request.auth.id = user.id",
  name: "api_keys",
  type: "base",
  fields: [
    {
      collectionId: "_pb_users_auth_",
      maxSelect: 1,
      name: "user",
      type: "relation",
    },
    {
      name: "key_hash",
      type: "text",
    },
    {
      name: "label",
      type: "text",
      required: true,
    },
    {
      name: "last_used",
      type: "date",
    },
    {
      name: "created",
      onCreate: true,
      onUpdate: false,
      type: "autodate",
    },
    {
      name: "updated",
      onCreate: true,
      onUpdate: true,
      type: "autodate",
    },
  ],
};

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
    // `form`: the new-key page is a superforms page. Auth's own pages bring
    // the component in, but `enable auth --remote` has none.
    components: ["alert-dialog", "button", "badge", "form"],
    // `requireUser` in the generated code is new in this floor of
    // @velastack/pocketbase: a project on an older release is raised to it.
    packages: [spec("@types/node"), VELASTACK_POCKETBASE],
    collections: [apiKeysCollection],
    collectionPatches: [],
    collectionDrops: [],
  } satisfies Result;
}
