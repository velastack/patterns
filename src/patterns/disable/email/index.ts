import type { Options, Pattern } from "../../../core/types";
import { formatResult } from "../../../core/format-result";
import { mergeResults } from "../../../core/util";
import { generate as generateBase } from "./generate";

const SLUG = "disable-email" as const;
const VERSION = "1.1.0";
const SOURCE = "src/patterns/disable/email";
const DOCS = "/disable/email";

export async function generate(options: Options) {
  const baseRes = await generateBase(options);

  if (options.env !== "runtime") {
    return formatResult(baseRes, options);
  }

  const { generate: generateRuntime } = await import("./generate.runtime");
  const runtimeRes = await generateRuntime(options);
  const merged = await formatResult(
    mergeResults([baseRes, runtimeRes]),
    options,
  );

  if (options.input.destructive !== true) {
    return merged;
  }

  const { writeResult } = await import("../../../runtime/write-result");
  return writeResult(merged, options);
}

export default {
  version: VERSION,
  slug: SLUG,
  source: SOURCE,
  docs: DOCS,
  plan: "open",
  title: "Disable email",
  summary:
    "Removes outgoing email: deletes the wiring, every mailer and template, the delivery workflow, the previews and the test helper, uninstalls nodemailer and html-to-text, and takes the mail variables out of src/env.ts. With auth, PocketBase goes back to sending its own emails. With teams, an invitation goes back to a link to copy. The workflow runtime stays.",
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
    email: true,
  },
  category: "backend" as const,
  tags: ["sveltekit", "pocketbase", "email", "smtp", "velastack"],

  command: {
    raw: "vela disable email",
    base: "vela disable email",
    argv: [],
  },

  examples: [],

  tests: 0,

  baseline: "velastack",

  generate,
} satisfies Pattern;
