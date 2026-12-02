import { describe, expect, it } from "vitest";
import { InvalidArgumentError } from "../../../core/errors";
import { generate, parseMailerArgs } from "./generate";
import type { Options } from "../../../core/types";

const options = (argv: string[]): Options => ({
  argv,
  env: "preview",
  root: "/tmp/project",
  features: {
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
    email: true,
  },
  input: {},
});

describe("parseMailerArgs", () => {
  it("accepts kebab-case", () => {
    expect(parseMailerArgs(["order-receipt"])).toEqual({
      name: "order-receipt",
      exportName: "orderReceipt",
      componentName: "OrderReceipt",
    });
  });

  it("normalises camelCase, PascalCase and snake_case", () => {
    expect(parseMailerArgs(["orderReceipt"]).name).toBe("order-receipt");
    expect(parseMailerArgs(["OrderReceipt"]).name).toBe("order-receipt");
    expect(parseMailerArgs(["order_receipt"]).name).toBe("order-receipt");
  });

  it("rejects a missing name, a bad name, a second name and options", () => {
    expect(() => parseMailerArgs([])).toThrow(InvalidArgumentError);
    expect(() => parseMailerArgs(["9lives"])).toThrow(InvalidArgumentError);
    expect(() => parseMailerArgs(["a", "b"])).toThrow(InvalidArgumentError);
    expect(() => parseMailerArgs(["welcome", "--cron"])).toThrow(
      InvalidArgumentError,
    );
  });

  // The template would overwrite a file every email shares, or sit beside
  // the folder of auth emails under the same name.
  it("rejects the names enable-email's own files have", () => {
    for (const name of ["layout", "button", "auth", "index", "Layout"]) {
      expect(() => parseMailerArgs([name]), name).toThrow(/taken/);
    }
  });
});

describe("generate mailer", () => {
  it("writes the template, the mailer and its server test", async () => {
    const result = await generate(options(["order-receipt"]));
    expect(result.creates.map((f) => f.path)).toEqual([
      "src/lib/emails/order-receipt.svelte",
      "src/lib/mailers/order-receipt.ts",
      "src/lib/mailers/order-receipt.server.test.ts",
    ]);
    expect(result.packages).toEqual([]);

    const [template, mailer, test] = result.creates;
    expect(template.content).toContain("import Layout from './layout.svelte'");
    expect(template.content).toContain('<Layout preheader="Order receipt">');

    expect(mailer.content).toContain(
      "export const orderReceipt = mail.defineMailer({",
    );
    expect(mailer.content).toContain("name: 'order-receipt'");
    expect(mailer.content).toContain(
      "import OrderReceipt from '#lib/emails/order-receipt.svelte'",
    );
    expect(mailer.content).toContain("subject: () => 'Order receipt'");
    expect(mailer.content).toContain("component: OrderReceipt");

    expect(test.content).toContain(
      "import { orderReceipt } from './order-receipt'",
    );
    expect(test.content).toContain("mailer: 'order-receipt'");
    expect(test.content).toContain("orderReceipt.deliverLater(");
  });

  // The name is in the queue: what a run of deliver-email looks the mailer up by.
  it("names the mailer after its file", async () => {
    const result = await generate(options(["Welcome"]));
    expect(result.creates.map((f) => f.path)).toContain(
      "src/lib/mailers/welcome.ts",
    );
    expect(result.creates[1].content).toContain("name: 'welcome'");
  });
});
