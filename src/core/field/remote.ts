import type { Field } from "../../parse";
import {
  NATIVE_STYLE,
  SHADCN_STYLE,
  plainRenderer,
  remoteBinding,
} from "./plain";

export type RemoteFieldComponent = "input" | "textarea" | "button";

const REMOTE_FIELD_COMPONENTS: Record<Field["type"], RemoteFieldComponent[]> = {
  text: ["input"],
  number: ["input"],
  email: ["input"],
  password: ["input"],
  url: ["input"],
  date: ["input"],
  bool: [],
  editor: ["textarea"],
  json: ["textarea"],
  select: [],
  file: [],
  autodate: ["input"],
  geoPoint: [],
  relation: [],
};

const REMOTE_FIELD_IMPORTS: Record<RemoteFieldComponent, string> = {
  input: 'import { Input } from "#lib/components/ui/input/index.js";',
  textarea: 'import { Textarea } from "#lib/components/ui/textarea/index.js";',
  button: 'import { Button } from "#lib/components/ui/button/index.js";',
};

export function getRemoteFieldComponents(
  fields: Field[],
): RemoteFieldComponent[] {
  const components = fields.flatMap(
    (field) => REMOTE_FIELD_COMPONENTS[field.type],
  );
  return [...new Set(components)];
}

export function getRemoteFieldImports(
  components: RemoteFieldComponent[],
): string[] {
  return components.map((component) => REMOTE_FIELD_IMPORTS[component]);
}

interface RemoteRenderOptions {
  formVar: string;
  /** Bare elements instead of shadcn's `Input`/`Textarea`; see `PlainStyle`. */
  native?: boolean;
  /** The form edits an existing record; see `RemoteBindingOptions`. */
  edit?: boolean;
}

export function renderRemoteField(
  field: Field,
  options: RemoteRenderOptions,
): string {
  return plainRenderer(
    remoteBinding(options.formVar, { edit: options.edit }),
    options.native ? NATIVE_STYLE : SHADCN_STYLE,
  ).render(field);
}

/** The import a generated remote function needs to call `requireUser()`. */
export const REQUIRE_USER_IMPORT =
  'import { requireUser } from "@velastack/pocketbase/auth";';

/**
 * The first lines of a generated remote function in a protected route: the
 * session check, kept in `user` when the function goes on to use it. Empty
 * when the route is public.
 */
export function requireUserLines(guard: boolean, usesUser: boolean): string {
  if (!guard) return "";
  return [
    "// The folder this file is in protects its pages, not this function: a",
    "// remote function is an endpoint of its own, so it checks the session.",
    usesUser ? "const user = requireUser();" : "requireUser();",
  ].join("\n");
}
