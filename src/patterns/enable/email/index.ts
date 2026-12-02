import type { Options, Pattern, Result } from "../../../core/types";
import { formatResult } from "../../../core/format-result";
import { mergeResults, withNotes } from "../../../core/util";
import { generate as generateWorkflowsBase } from "../workflows/generate";
import { generate as generateBase } from "./generate";
import { generate as generatePreview } from "./generate.preview";

const SLUG = "enable-email" as const;
const VERSION = "1.0.0";
const SOURCE = "src/patterns/enable/email";
const DOCS = "/enable/email";

const NOTES = [
  "Nothing is sent yet: until PB_SMTP_HOST is set, each email is printed where `vela dev` runs and kept in data/mail. Under `vela test:server` nothing is ever sent.",
];

const AUTH_NOTE =
  "The emails PocketBase sends (verification, password reset and the rest) now come from src/lib/emails/auth. The app saves them to PocketBase when it starts, and in development PocketBase writes that change to migrations/: commit it.";

export async function generate(options: Options) {
  const baseRes: Result = await generateBase(options);
  // `configured`: the caller goes on to write the mail server's settings.
  const notes = [
    ...(options.input.configured === true ? [] : NOTES),
    ...(options.features.auth ? [AUTH_NOTE] : []),
  ];

  if (options.env === "preview") {
    const previewRes = await generatePreview(options);
    return {
      ...(await formatResult(mergeResults([baseRes, previewRes]), options)),
      notes,
    };
  }

  const parts: Result[] = [];

  // `deliverLater` is a workflow run. The base template has the runtime; a
  // project from before it gets it here, as `vela enable workflows` would.
  if (!options.features.workflows) {
    const { generate: generateWorkflowsRuntime } =
      await import("../workflows/generate.runtime");
    parts.push(await generateWorkflowsBase(options));
    parts.push(await generateWorkflowsRuntime(options));
  }

  const { generate: generateRuntime, localizeCreates } =
    await import("./generate.runtime");
  parts.push({
    ...baseRes,
    creates: localizeCreates(baseRes.creates, options),
  });
  parts.push(await generateRuntime(options));

  const { writeResult } = await import("../../../runtime/write-result");
  const written = await writeResult(
    await formatResult(mergeResults(parts), options),
    options,
  );
  return withNotes(written, { ...written, notes });
}

export default {
  version: VERSION,
  slug: SLUG,
  source: SOURCE,
  docs: DOCS,
  plan: "open",
  title: "Enable email",
  summary:
    "Adds outgoing email as code the app owns: mailers in src/lib/mailers, Svelte templates with a shared layout, delivery through a workflow run that retries, previews at /dev/mail, and a test helper that reads what was not sent. With auth, the emails PocketBase sends come from the same templates.",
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
  },
  category: "backend" as const,
  tags: [
    "sveltekit",
    "pocketbase",
    "email",
    "smtp",
    "nodemailer",
    "transactional email",
    "workflows",
    "velastack",
  ],

  command: {
    raw: "vela enable email",
    base: "vela enable email",
    argv: [],
  },

  examples: [],

  tests: 6,

  baseline: "velastack",

  generate,
} satisfies Pattern;
