import type { Options, Pattern } from "../../../core/types";
import { formatResult } from "../../../core/format-result";
import { mergeResults } from "../../../core/util";
import { generate as generateBase } from "./generate";
import { generate as generatePreview } from "./generate.preview";
import { withAuthEmailsNote } from "../email/notes";

const SLUG = "enable-auth" as const;
const VERSION = "1.6.1";
const SOURCE = "src/patterns/enable/auth";
const DOCS = "/enable/auth";

export async function generate(options: Options) {
  const baseRes = await generateBase(options);

  if (options.env === "preview") {
    const previewRes = await generatePreview(options);
    return formatResult(mergeResults([baseRes, previewRes]), options);
  }

  // Before the collections: PocketBase writes a migration for each one, and a
  // component that cannot be installed should leave nothing behind.
  const { assertComponentsAvailable } =
    await import("../../../runtime/write-result");
  await assertComponentsAvailable(options.root, baseRes.components, options);

  const { createCollections } = await import("../../../runtime/collections");
  const migrationCreates = await createCollections(
    baseRes.collections,
    options,
  );

  const { writeResult } = await import("../../../runtime/write-result");

  // Install components and write creates first so runtime modifies that
  // read from disk (e.g. the shadcn-installed sidebar) see the post-install
  // state. Without this, modifies targeting installed components run against
  // a non-existent file, return `not-found`, and are silently dropped.
  const writtenBase = await writeResult(
    await formatResult(
      { ...baseRes, creates: [...baseRes.creates, ...migrationCreates] },
      options,
    ),
    options,
  );

  const { generate: generateRuntime } = await import("./generate.runtime");
  const runtimeRes = await generateRuntime(options);
  const writtenRuntime = await writeResult(
    await formatResult(runtimeRes, options),
    options,
  );

  return withAuthEmailsNote(
    mergeResults([writtenBase, writtenRuntime]),
    options,
  );
}

export default {
  version: VERSION,
  slug: SLUG,
  source: SOURCE,
  docs: DOCS,
  plan: "open",
  title: "Enable authentication",
  summary: "Enables authentication.",
  requires: {
    auth: false,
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
    "authentication",
    "auth",
    "velastack",
    "oauth",
    "pocketbase",
  ],

  command: {
    raw: "vela enable auth",
    base: "vela enable auth",
    argv: [],
  },

  examples: [],

  tests: 27,

  baseline: "velastack",

  variants: ["split"],

  generate: generate,
} satisfies Pattern;
