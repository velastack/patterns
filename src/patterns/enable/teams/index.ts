import type { Options, Pattern } from "../../../core/types";
import { formatResult } from "../../../core/format-result";
import { mergeResults } from "../../../core/util";
import { TEAM_INVITES_NOTE } from "../email/notes";
import { generate as generateBase } from "./generate";
import { generate as generatePreview } from "./generate.preview";

const SLUG = "enable-teams" as const;
const VERSION = "1.4.0";
const SOURCE = "src/patterns/enable/teams";
const DOCS = "/enable/teams";

export async function generate(options: Options) {
  const baseRes = await generateBase(options);

  if (options.env === "preview") {
    const previewRes = await generatePreview(options);
    return formatResult(mergeResults([baseRes, previewRes]), options);
  }

  // Before the runtime step creates collections: a component that cannot be
  // installed should leave nothing behind.
  const { assertComponentsAvailable } =
    await import("../../../runtime/write-result");
  await assertComponentsAvailable(options.root, baseRes.components, options);

  const { generate: generateRuntime } = await import("./generate.runtime");
  const runtimeRes = await generateRuntime(options);
  const { writeResult } = await import("../../../runtime/write-result");
  const written = await writeResult(
    await formatResult(mergeResults([baseRes, runtimeRes]), options),
    options,
  );
  // In a project with email, the invitation is sent by it.
  return options.features.email
    ? { ...written, notes: [...(written.notes ?? []), TEAM_INVITES_NOTE] }
    : written;
}

export default {
  version: VERSION,
  slug: SLUG,
  source: SOURCE,
  docs: DOCS,
  plan: "pro",
  title: "Enable teams",
  summary:
    "Adds multi-tenant teams with memberships, invites, and a sidebar team switcher. With email, an invitation is sent to its address, with a link that lets a new account join.",
  requires: {
    auth: true,
    api: false,
    apiKeys: false,
    backend: true,
    i18n: false,
    teams: false,
    payments: false,
    blog: false,
    contentNegotiation: false,
    cms: false,
    // The pages are shadcn-svelte markup; there is no plain variant.
    ui: "shadcn",
  },
  category: "auth" as const,
  tags: [
    "sveltekit",
    "teams",
    "pocketbase",
    "velastack",
    "multi-tenant",
    "collaboration",
  ],

  command: {
    raw: "vela enable teams",
    base: "vela enable teams",
    argv: [],
  },

  examples: [],

  tests: 53,

  baseline: "velastack",

  generate,
} satisfies Pattern;
