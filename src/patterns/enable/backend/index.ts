import type { Options, Pattern } from "../../../core/types";
import { formatResult } from "../../../core/format-result";
import { mergeResults } from "../../../core/util";
import { generate as generateBase } from "./generate";
import { generate as generatePreview } from "./generate.preview";

const SLUG = "enable-backend" as const;
const VERSION = "1.2.0";
const SOURCE = "src/patterns/enable/backend";
const DOCS = "/enable/backend";

export async function generate(options: Options) {
  const baseRes = await generateBase(options);

  if (options.env === "preview") {
    const previewRes = await generatePreview(options);
    return formatResult(mergeResults([baseRes, previewRes]), options);
  }

  const { generate: generateRuntime } = await import("./generate.runtime");
  const runtimeRes = await generateRuntime(options);
  // An existing hooks.server.ts is composed into by the runtime instead.
  const { keepMissing } = await import("../../../runtime/modify-file");
  const { writeResult } = await import("../../../runtime/write-result");
  return writeResult(
    await formatResult(
      mergeResults([
        { ...baseRes, creates: keepMissing(baseRes.creates, options.root) },
        runtimeRes,
      ]),
      options,
    ),
    options,
  );
}

export default {
  version: VERSION,
  slug: SLUG,
  source: SOURCE,
  docs: DOCS,
  plan: "open",
  title: "Enable Backend",
  summary:
    "Adds the PocketBase backend: installs @velastack/pocketbase and pocketbase-sveltekit, wires up hooks.server.ts, scaffolds the data/ directory, switches the SvelteKit adapter to adapter-node, and keeps crawlers out of the admin UI in robots.txt.",
  requires: {
    auth: false,
    api: false,
    apiKeys: false,
    backend: false,
    i18n: false,
    teams: false,
    payments: false,
    blog: false,
    contentNegotiation: false,
    cms: false,
  },
  category: "backend" as const,
  tags: ["sveltekit", "pocketbase", "backend", "velastack"],

  command: {
    raw: "vela enable backend",
    base: "vela enable backend",
    argv: [],
  },

  examples: [],

  tests: 0,

  baseline: "velastack",

  generate,
} satisfies Pattern;
