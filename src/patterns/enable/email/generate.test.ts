import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Features, Options } from "../../../core/types";
import { EMAIL_PACKAGES, generate } from "./generate";
import { localizeCreates } from "./generate.runtime";
import {
  EMAIL_DIRECTORIES,
  EMAIL_UNINSTALLS,
  generate as generateDisable,
} from "../../disable/email/generate";

const features = (extra: Partial<Features> = {}): Features => ({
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
  workflows: true,
  ...extra,
});

const options = (extra: Partial<Features> = {}, root = "/tmp/project") =>
  ({
    argv: [],
    env: "preview",
    root,
    features: features(extra),
    input: {},
  }) satisfies Options;

const paths = async (extra: Partial<Features> = {}) =>
  (await generate(options(extra))).creates.map((file) => file.path);

const AUTH_FILES = [
  "src/lib/emails/auth/email-change.svelte",
  "src/lib/emails/auth/login-alert.svelte",
  "src/lib/emails/auth/otp.svelte",
  "src/lib/emails/auth/password-reset.svelte",
  "src/lib/emails/auth/verification.svelte",
  "src/lib/server/mail/auth.server.test.ts",
  "src/lib/server/mail/auth.ts",
];

describe("enable email", () => {
  // The places other patterns and a project's own code depend on.
  it("writes the wiring, the parts, the layout and the workflow", async () => {
    expect((await paths()).sort()).toEqual([
      "src/lib/emails/button.svelte",
      "src/lib/emails/layout.svelte",
      "src/lib/mailers/README.md",
      "src/lib/server/mail.ts",
      "src/lib/server/mail/mailer.ts",
      "src/lib/server/mail/render.test.ts",
      "src/lib/server/mail/render.ts",
      "src/lib/server/mail/transport.test.ts",
      "src/lib/server/mail/transport.ts",
      "src/lib/workflows/deliver-email.ts",
      "src/routes/dev/mail/+page.server.ts",
      "src/routes/dev/mail/+page.svelte",
      "src/routes/dev/mail/[mailer]/+page.server.ts",
      "src/routes/dev/mail/[mailer]/+page.svelte",
      "src/routes/dev/mail/previews.ts",
      "src/routes/dev/mail/server.test.ts",
      "test/mail.ts",
    ]);
  });

  it("installs nodemailer and html-to-text, with their types", async () => {
    const result = await generate(options());
    expect(result.packages).toEqual(EMAIL_PACKAGES);
    expect(result.packages.map((spec) => spec.replace(/@[^@]+$/, ""))).toEqual([
      "nodemailer",
      "@types/nodemailer",
      "html-to-text",
      "@types/html-to-text",
    ]);
  });

  it("writes the auth emails only in a project with auth", async () => {
    const without = await paths();
    const withAuth = await paths({ auth: true });
    expect(without.filter((file) => file.includes("auth"))).toEqual([]);
    expect(withAuth.filter((file) => !without.includes(file))).toEqual(
      AUTH_FILES,
    );
  });

  // PocketBase holds one version of each, rendered in the default language,
  // so a catalog entry for one would be a translation nothing shows.
  it("keeps the auth emails out of the translation catalogs", async () => {
    const result = await generate(options({ auth: true }));
    const templates = result.creates.filter((file) =>
      file.path.startsWith("src/lib/emails/auth/"),
    );
    expect(templates).toHaveLength(5);
    for (const template of templates) {
      expect(template.content, template.path).toMatch(
        /^<!-- @wc-ignore-file -->\n/,
      );
    }
  });

  // No secret of its own, and no second set of names for the mail server.
  it("reads the mail server from the variables PocketBase reads", async () => {
    const result = await generate(options());
    const wiring = result.creates.find(
      (file) => file.path === "src/lib/server/mail.ts",
    )!;
    // What it imports from `$app/env/private`.
    const imported = /import \{([^}]+)\} from '\$app\/env\/private'/.exec(
      wiring.content,
    )![1];
    const names = imported.split(",").map((name) => name.trim());
    expect([...new Set(names)].sort()).toEqual([
      "PB_SENDER_ADDRESS",
      "PB_SENDER_NAME",
      "PB_SMTP_HOST",
      "PB_SMTP_PASSWORD",
      "PB_SMTP_PORT",
      "PB_SMTP_TLS",
      "PB_SMTP_USERNAME",
      "TEST",
      "VELA_DATA_DIR",
    ]);
  });
});

describe("the wiring in a project with i18n", () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
  const project = (i18n: boolean) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "email-"));
    roots.push(root);
    if (i18n) fs.writeFileSync(path.join(root, "wuchale.config.js"), "");
    return root;
  };
  const wiring = async (root: string) => {
    const result = await generate(options({}, root));
    return localizeCreates(result.creates, options({}, root)).find(
      (file) => file.path === "src/lib/server/mail.ts",
    )!.content;
  };

  it("renders in the language a mailer asks for", async () => {
    const content = await wiring(project(true));
    expect(content).toContain("withLocale: (locale, fn) =>");
    expect(content).toContain(
      "import { runWithLocale } from 'wuchale/load-utils/server';",
    );
  });

  it("has no language to choose without it", async () => {
    const content = await wiring(project(false));
    expect(content).not.toContain("withLocale");
    expect(content).not.toContain("wuchale");
  });
});

describe("disable email", () => {
  it("deletes everything enable-email wrote, with or without auth", async () => {
    const written = await paths({ auth: true });
    const deletes = (
      await generateDisable(options({ auth: true }))
    ).deletes.map((file) => file.path);
    const covered = (file: string) =>
      deletes.includes(file) ||
      EMAIL_DIRECTORIES.some((directory) => file.startsWith(`${directory}/`));
    expect(written.filter((file) => !covered(file))).toEqual([]);
  });

  // The project's own mailers and templates import the wiring that goes.
  it("deletes the mailers and templates added since", async () => {
    const deletes = (await generateDisable(options())).deletes.map(
      (file) => file.path,
    );
    expect(deletes).toEqual([
      "data/mail",
      "src/lib/emails",
      "src/lib/mailers",
      "src/lib/server/mail",
      "src/lib/server/mail.ts",
      "src/lib/workflows/deliver-email.ts",
      "src/routes/dev/mail",
      "test/mail.ts",
    ]);
  });

  it("uninstalls what enable-email installed", async () => {
    expect((await generateDisable(options())).uninstalls).toEqual(
      EMAIL_UNINSTALLS,
    );
    expect(EMAIL_PACKAGES.map((spec) => spec.replace(/@[^@]+$/, ""))).toEqual(
      EMAIL_UNINSTALLS,
    );
  });
});
