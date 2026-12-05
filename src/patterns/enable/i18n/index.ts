import type { Options, Pattern } from "../../../core/types";
import { formatResult } from "../../../core/format-result";
import { mergeResults } from "../../../core/util";
import { generate as generateBase } from "./generate";
import { generate as generatePreview } from "./generate.preview";

const SLUG = "enable-i18n" as const;
const VERSION = "1.4.2";
const SOURCE = "src/patterns/enable/i18n";
const DOCS = "/enable/i18n";

export async function generate(options: Options) {
  const baseRes = await generateBase(options);

  if (options.env === "preview") {
    const previewRes = await generatePreview(options);
    return formatResult(mergeResults([baseRes, previewRes]), options);
  }

  const {
    generate: generateRuntime,
    withLibraryTexts,
    extractCatalogs,
  } = await import("./generate.runtime");
  baseRes.creates = withLibraryTexts(options.root, baseRes.creates);
  const runtimeRes = await generateRuntime(options);
  const { writeResult } = await import("../../../runtime/write-result");
  const written = await writeResult(
    await formatResult(mergeResults([baseRes, runtimeRes]), options),
    options,
  );
  // Last: wuchale needs its config written and its packages installed.
  return extractCatalogs(written, options);
}

export default {
  version: VERSION,
  slug: SLUG,
  source: SOURCE,
  docs: DOCS,
  plan: "open",
  title: "Enable i18n",
  summary: "Enables i18n with Wuchale and locale-aware routing.",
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
  category: "i18n" as const,
  tags: ["sveltekit", "i18n", "localization", "wuchale", "velastack"],

  command: {
    raw: "vela enable i18n",
    base: "vela enable i18n",
    argv: [],
  },

  examples: [],

  tests: 0,

  baseline: "velastack",

  generate,
} satisfies Pattern;
