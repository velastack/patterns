import { File, Options, Result } from "../../../core/types";
import { appRelativePath, languageFromPath } from "../../../core/util";
import { FLASH, VELASTACK_POCKETBASE, ZOD } from "../../../core/constants";
import { authEmailCreates } from "../email/generate";

const createsRaw = import.meta.glob<string>("./creates/**", {
  query: "?raw",
  import: "default",
  eager: true,
});

const CREATES_PREFIX = "./creates/";

export async function generate(options: Options) {
  const creates: File[] = Object.entries(createsRaw)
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
  // In a project that already has email: the emails PocketBase sends, as
  // templates. enable-email writes them when it is the one to run second.
  if (options.features.email) {
    creates.push(...authEmailCreates());
    creates.sort((a, b) => a.path.localeCompare(b.path));
  }

  const components = [
    "sidebar",
    "breadcrumb",
    "separator",
    "collapsible",
    "avatar",
    "dropdown-menu",
    "card",
    "input",
    "label",
    "button",
    "badge",
    "dialog",
    "checkbox",
    "auth-menu",
  ];

  if (options.features.payments) {
    components.push("alert-dialog");
  }

  const collections = [
    {
      listRule: "@request.auth.id = user.id",
      viewRule: "@request.auth.id = user.id",
      name: "oauth_accounts",
      type: "base" as const,
      fields: [
        {
          collectionId: "_pb_users_auth_",
          name: "user",
          type: "relation",
          required: true,
          maxSelect: 1,
        },
        {
          name: "providerId",
          required: true,
          type: "text",
        },
        {
          name: "provider",
          required: true,
          type: "text",
        },
        {
          name: "accessToken",
          type: "text",
        },
        {
          name: "refreshToken",
          type: "text",
        },
        {
          name: "avatarURL",
          type: "text",
        },
        {
          name: "expiry",
          type: "date",
        },
        {
          name: "email",
          type: "text",
        },
        {
          name: "name",
          type: "text",
        },
        {
          name: "username",
          type: "text",
        },
        {
          name: "rawUser",
          type: "json",
        },
      ],
    },
  ];

  return {
    creates,
    modifies: [],
    deletes: [],
    components,
    // The minimal template ships these; a static project turned backend
    // does not. Pinned to the template's versions.
    // `requireUser` in the settings functions is new in the floor of
    // @velastack/pocketbase: a project on an older release is raised to it.
    packages: [FLASH, ZOD, VELASTACK_POCKETBASE],
    collections,
    collectionPatches: [],
    collectionDrops: [],
  } satisfies Result;
}
