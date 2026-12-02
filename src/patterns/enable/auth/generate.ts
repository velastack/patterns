import { Options, Result } from "../../../core/types";
import { composeCreates } from "../../../core/util";
import {
  FLASH,
  FORMSNAP,
  SUPERFORMS,
  VELASTACK_POCKETBASE,
  ZOD,
} from "../../../core/constants";
import { authEmailCreates } from "../email/generate";

const createsRaw = import.meta.glob<string>("./creates/**", {
  query: "?raw",
  import: "default",
  eager: true,
});

const variantsRaw = import.meta.glob<string>("./variants/**", {
  query: "?raw",
  import: "default",
  eager: true,
});

const CREATES_PREFIX = "./creates/";

export async function generate(options: Options) {
  const variant =
    typeof options.input?.variant === "string"
      ? options.input.variant
      : undefined;

  const creates = composeCreates(
    createsRaw,
    CREATES_PREFIX,
    variantsRaw,
    variant,
  );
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
    "form",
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
    "file-form",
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
    // `requireUser` in the generated code is new in this floor of
    // @velastack/pocketbase: a project on an older release is raised to it.
    packages: [FORMSNAP, FLASH, SUPERFORMS, ZOD, VELASTACK_POCKETBASE],
    collections,
    collectionPatches: [],
    collectionDrops: [],
  } satisfies Result;
}
