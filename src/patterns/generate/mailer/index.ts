import type { Options, Pattern } from "../../../core/types";
import { formatResult } from "../../../core/format-result";
import { InvalidArgumentError } from "../../../core/errors";
import { generate as generateBase } from "./generate";

const SLUG = "generate-mailer" as const;
const VERSION = "1.0.0";
const SOURCE = "src/patterns/generate/mailer";
const DOCS = "/generate/mailer";

export async function generate(options: Options) {
  // The mailer imports `mail` from the wiring enable-email writes.
  if (options.env === "runtime" && !options.features.email) {
    throw new InvalidArgumentError(
      "This project has no email yet. Run `vela enable email` first.",
    );
  }

  const baseRes = await generateBase(options);

  if (options.env !== "runtime") {
    return formatResult(baseRes, options);
  }

  const { writeResult } = await import("../../../runtime/write-result");
  return writeResult(await formatResult(baseRes, options), options);
}

export default {
  version: VERSION,
  slug: SLUG,
  source: SOURCE,
  docs: DOCS,
  plan: "open",
  title: "Generate a mailer",
  summary:
    "Adds one email the app sends: a mailer in src/lib/mailers, its Svelte template in src/lib/emails, and a server test that reads the email instead of sending it.",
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
  category: "generators" as const,
  tags: ["email", "mailer", "transactional email", "svelte", "pocketbase"],

  command: {
    raw: "vela generate mailer welcome",
    base: "vela generate mailer",
    argv: ["welcome"],
  },

  examples: [
    {
      command: "welcome",
      description:
        "An email sent with welcome.deliverLater({ userId }), or welcome.deliver() when the request needs the outcome.",
    },
    {
      command: "order-receipt",
      description:
        "src/lib/mailers/order-receipt.ts, exported as orderReceipt, with its template and test.",
    },
  ],

  tests: 3,

  baseline: "velastack",

  generate,
} satisfies Pattern;
