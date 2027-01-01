import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import prettier from "prettier";
import dedent from "dedent";

import {
  HOOKS_SERVER_SNIPPET,
  modifyHooksServerI18n,
} from "../../../enable/i18n/modifies/hooks.server";
import { unmodifyViteConfig } from "./vite-config";
import { unmodifyLocalesAlias } from "./locales-alias";
import { removePackageImports } from "../../../../runtime/package-imports";
import { LOCALES_IMPORTS } from "../../../enable/i18n/modifies/package-imports";
import { SVELTE_CONFIG_MESSAGE } from "../../../../runtime/config-target";
import { unmodifyHooksServerI18n } from "./hooks.server";
import { unmodifyAppHtml } from "./app-html";
import { modifyHooksI18n } from "../../../enable/i18n/modifies/hooks";
import { unmodifyHooksI18n } from "./hooks";
import { ensureRootLayoutI18n } from "../../../enable/i18n/modifies/+layout";
import { unmodifyRootLayoutI18n } from "./+layout";
import { unmodifyRootLayoutLanguageSelect } from "./root-layout.svelte";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fixturesPath = path.join(__dirname, "fixtures");
const tempDir = path.join(__dirname, "temp");

const expected = (name: string) =>
  fs.readFileSync(path.join(fixturesPath, "expect", name), "utf8");

describe("disable i18n modifiers", () => {
  beforeEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
    fs.cpSync(path.join(fixturesPath, "original"), tempDir, {
      recursive: true,
    });
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("removes the wuchale plugin from vite.config.ts", async () => {
    const filePath = path.join(tempDir, "vite.config.ts");
    const outcome = unmodifyViteConfig(filePath);

    expect(outcome).toEqual({ status: "success", changed: true });
    await expect(fs.readFileSync(filePath, "utf8")).toMatchFormatted(
      expected("vite.config.ts"),
      "vite.config.ts",
    );
  });

  it("removes the legacy $locales alias from the sveltekit() arg", async () => {
    // What `vela migrate sveltekit-3` leaves of a project enabled on Kit 2.
    const root = path.join(tempDir, "alias-root");
    fs.mkdirSync(root);
    fs.copyFileSync(
      path.join(tempDir, "legacy-alias.vite.config.ts"),
      path.join(root, "vite.config.ts"),
    );

    const result = unmodifyLocalesAlias(root);

    expect(result.outcome).toEqual({ status: "success", changed: true });
    await expect(fs.readFileSync(result.filePath, "utf8")).toMatchFormatted(
      expected("legacy-alias.vite.config.ts"),
      "vite.config.ts",
    );
    expect(unmodifyLocalesAlias(root).outcome).toEqual({
      status: "success",
      changed: false,
    });
  });

  it("leaves a sveltekit() arg without the alias alone", () => {
    const root = path.join(tempDir, "alias-root");
    fs.mkdirSync(root);
    fs.copyFileSync(
      path.join(tempDir, "vite.config.ts"),
      path.join(root, "vite.config.ts"),
    );
    const before = fs.readFileSync(path.join(root, "vite.config.ts"), "utf8");

    // A bare `sveltekit()`: the `{}` resolving adds is not kept.
    expect(unmodifyLocalesAlias(root).outcome).toEqual({
      status: "success",
      changed: false,
    });
    expect(fs.readFileSync(path.join(root, "vite.config.ts"), "utf8")).toBe(
      before,
    );
  });

  it("refuses a svelte.config.js (SvelteKit 2) with the migrate message", () => {
    const root = path.join(tempDir, "svelte-root");
    fs.mkdirSync(root);
    const configPath = path.join(root, "svelte.config.js");
    fs.copyFileSync(path.join(tempDir, "legacy-svelte.config.js"), configPath);
    const before = fs.readFileSync(configPath, "utf8");

    const result = unmodifyLocalesAlias(root);

    expect(result.outcome).toEqual({
      status: "failed",
      message: SVELTE_CONFIG_MESSAGE,
    });
    expect(fs.readFileSync(configPath, "utf8")).toBe(before);
  });

  describe("package.json #locales import", () => {
    const writePkg = (imports: Record<string, string>) => {
      const pkgPath = path.join(tempDir, "package.json");
      fs.writeFileSync(
        pkgPath,
        JSON.stringify({ name: "app", type: "module", imports }, null, "\t") +
          "\n",
      );
      return pkgPath;
    };
    const remove = () =>
      removePackageImports(
        tempDir,
        Object.keys(LOCALES_IMPORTS),
        LOCALES_IMPORTS,
      );

    it("removes the entry enable-i18n added", () => {
      const pkgPath = writePkg({
        "#lib": "./src/lib/index.js",
        "#lib/*": "./src/lib/*",
        "#locales/*": "./src/locales/*",
      });

      expect(remove().outcome).toEqual({ status: "success", changed: true });
      expect(JSON.parse(fs.readFileSync(pkgPath, "utf8")).imports).toEqual({
        "#lib": "./src/lib/index.js",
        "#lib/*": "./src/lib/*",
      });
      expect(remove().outcome).toEqual({ status: "success", changed: false });
    });

    it("keeps an entry the developer repointed", () => {
      const pkgPath = writePkg({ "#locales/*": "./src/i18n/*" });

      expect(remove().outcome).toEqual({ status: "success", changed: false });
      expect(JSON.parse(fs.readFileSync(pkgPath, "utf8")).imports).toEqual({
        "#locales/*": "./src/i18n/*",
      });
    });
  });

  it("unwraps the wuchale handle out of hooks.server.ts", async () => {
    const filePath = path.join(tempDir, "hooks.server.ts");
    const outcome = unmodifyHooksServerI18n(filePath);

    expect(outcome).toEqual({ status: "success", changed: true });
    await expect(fs.readFileSync(filePath, "utf8")).toMatchFormatted(
      expected("hooks.server.ts"),
      "hooks.server.ts",
    );
  });

  it("is idempotent for hooks.server.ts", () => {
    const filePath = path.join(tempDir, "hooks.server.ts");
    unmodifyHooksServerI18n(filePath);
    const first = fs.readFileSync(filePath, "utf8");

    const outcome = unmodifyHooksServerI18n(filePath);

    expect(outcome).toEqual({ status: "success", changed: false });
    expect(fs.readFileSync(filePath, "utf8")).toBe(first);
  });

  // enable-i18n then disable-i18n, on the shapes enable composes with.
  it.each([
    [
      "a handle written as a function",
      dedent`
        /** Tags every response with the app version. */
        export async function handle({ event, resolve }) {
          return resolve(event);
        }
      `,
    ],
    [
      "a file with an init and no handle",
      dedent`
        import type { ServerInit } from '@sveltejs/kit/hooks';

        export const init: ServerInit = () => {};
      `,
    ],
    [
      "the static template",
      dedent`
        import { handleStatic } from '@velastack/kit';

        /**
         * The footer links to pages that do not exist yet.
         */
        export const handle = handleStatic();
      `,
    ],
  ])("round-trips %s", async (_label, source) => {
    const filePath = path.join(tempDir, "hooks.roundtrip.ts");
    fs.writeFileSync(filePath, source + "\n");

    expect(modifyHooksServerI18n(filePath).status).toBe("success");
    expect(unmodifyHooksServerI18n(filePath)).toEqual({
      status: "success",
      changed: true,
    });

    await expect(fs.readFileSync(filePath, "utf8")).toMatchFormatted(
      source,
      "hooks.server.ts",
    );
  });

  it("reports failure and leaves a handle it cannot unwrap", () => {
    const filePath = path.join(tempDir, "hooks.wrapped.ts");
    const original = `const handleWuchale = () => {};\n\nexport const handle = dev ? handleWuchale : handleProd;\n`;
    fs.writeFileSync(filePath, original);

    expect(unmodifyHooksServerI18n(filePath).status).toBe("failed");
    expect(fs.readFileSync(filePath, "utf8")).toBe(original);
  });

  // However the project's prettier config reshaped it.
  it.each([
    ["as written", { semi: true, trailingComma: "none" }],
    ["reformatted", { semi: false, trailingComma: "all" }],
  ] as const)(
    "empties the hooks.server.ts enable-i18n created (%s)",
    async (_label, options) => {
      const filePath = path.join(tempDir, "hooks.created.ts");
      fs.writeFileSync(
        filePath,
        await prettier.format(HOOKS_SERVER_SNIPPET, {
          parser: "typescript",
          ...options,
        }),
      );

      const outcome = unmodifyHooksServerI18n(filePath);

      expect(outcome).toEqual({ status: "success", changed: true });
      expect(fs.readFileSync(filePath, "utf8").trim()).toBe("");
    },
  );

  it("puts a real lang back in app.html", () => {
    const filePath = path.join(tempDir, "app.html");
    const outcome = unmodifyAppHtml(filePath);

    expect(outcome).toEqual({ status: "success", changed: true });
    expect(fs.readFileSync(filePath, "utf8")).toContain('<html lang="en">');
  });

  it("empties the +layout.ts enable-i18n wrote", () => {
    const filePath = path.join(tempDir, "src", "routes", "+layout.ts");

    // Emptied, not removed: the runtime reports it as a delete.
    expect(unmodifyRootLayoutI18n(filePath)).toEqual({
      status: "success",
      changed: true,
    });
    expect(fs.readFileSync(filePath, "utf8")).toBe("");
  });

  it("empties the +layout.ts enable-i18n writes today, its event typed", () => {
    const filePath = path.join(tempDir, "typed", "+layout.ts");
    ensureRootLayoutI18n(filePath);
    expect(fs.readFileSync(filePath, "utf8")).toContain(
      "({ url, data }: LayoutLoadEvent)",
    );

    expect(unmodifyRootLayoutI18n(filePath)).toEqual({
      status: "success",
      changed: true,
    });
    expect(fs.readFileSync(filePath, "utf8")).toBe("");
  });

  it("empties a legacy +layout.ts (pre-Kit 3 environment module)", () => {
    const filePath = path.join(tempDir, "src", "routes", "legacy-+layout.ts");

    expect(unmodifyRootLayoutI18n(filePath)).toEqual({
      status: "success",
      changed: true,
    });
    expect(fs.readFileSync(filePath, "utf8")).toBe("");
  });

  it("empties a legacy hooks.server.ts enable-i18n created (Handle from @sveltejs/kit)", () => {
    const filePath = path.join(tempDir, "legacy-hooks.created.ts");

    const outcome = unmodifyHooksServerI18n(filePath);

    expect(outcome).toEqual({ status: "success", changed: true });
    expect(fs.readFileSync(filePath, "utf8").trim()).toBe("");
  });

  it("keeps the route options a +layout.ts held before i18n", async () => {
    const filePath = path.join(tempDir, "src", "routes", "+layout.plain.ts");
    const source = "export const prerender = true;\n";
    fs.writeFileSync(filePath, source);

    expect(ensureRootLayoutI18n(filePath).status).toBe("success");
    expect(unmodifyRootLayoutI18n(filePath)).toEqual({
      status: "success",
      changed: true,
    });

    await expect(fs.readFileSync(filePath, "utf8")).toMatchFormatted(
      source,
      "+layout.ts",
    );
  });

  it("asks for a hand with a +layout.ts that grew other code", () => {
    const filePath = path.join(tempDir, "src", "routes", "+layout.custom.ts");
    const original = fs.readFileSync(filePath, "utf8");

    expect(unmodifyRootLayoutI18n(filePath).status).toBe("failed");
    expect(fs.readFileSync(filePath, "utf8")).toBe(original);
  });

  it("leaves a +layout.ts without i18n alone", () => {
    const filePath = path.join(tempDir, "src", "routes", "+layout.plain.ts");
    fs.writeFileSync(filePath, "export const prerender = true;\n");
    expect(unmodifyRootLayoutI18n(filePath)).toEqual({
      status: "success",
      changed: false,
    });
  });

  it("empties hooks.ts when the de-localizing reroute was all it held", () => {
    const filePath = path.join(tempDir, "src", "hooks.ts");
    modifyHooksI18n(filePath);

    expect(unmodifyHooksI18n(filePath)).toEqual({
      status: "success",
      changed: true,
    });
    expect(fs.readFileSync(filePath, "utf8")).toBe("");
  });

  it("empties a legacy hooks.ts ($locales alias imports)", () => {
    const filePath = path.join(tempDir, "legacy-hooks.ts");

    expect(unmodifyHooksI18n(filePath)).toEqual({
      status: "success",
      changed: true,
    });
    expect(fs.readFileSync(filePath, "utf8")).toBe("");
  });

  it("leaves the reroute content negotiation wrote in hooks.ts", async () => {
    const filePath = path.join(tempDir, "src", "hooks.negotiate.ts");
    const source = dedent`
      import { reroute as negotiateReroute } from '#lib/negotiate.js';

      export const reroute = ({ url }) => negotiateReroute(url.pathname);
    `;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, source + "\n");

    expect(modifyHooksI18n(filePath).status).toBe("success");
    expect(unmodifyHooksI18n(filePath)).toEqual({
      status: "success",
      changed: true,
    });

    await expect(fs.readFileSync(filePath, "utf8")).toMatchFormatted(
      source,
      "hooks.ts",
    );
  });

  it("reports failure and leaves a reroute it cannot unwrap", () => {
    const filePath = path.join(tempDir, "hooks.reroute.ts");
    const original = dedent`
      const rerouteDeLocalize = (url: string) => url;

      export const reroute = ({ url }) => custom(rerouteDeLocalize(url.pathname));
    `;
    fs.writeFileSync(filePath, original + "\n");

    expect(unmodifyHooksI18n(filePath).status).toBe("failed");
    expect(fs.readFileSync(filePath, "utf8")).toBe(original + "\n");
  });

  it("leaves a hooks.ts without i18n alone", () => {
    const filePath = path.join(tempDir, "hooks.transport.ts");
    const original = "export const transport = {};\n";
    fs.writeFileSync(filePath, original);

    expect(unmodifyHooksI18n(filePath)).toEqual({
      status: "success",
      changed: false,
    });
    expect(fs.readFileSync(filePath, "utf8")).toBe(original);
  });

  it("takes the language select out of a legacy root layout (pre-Kit 3 imports)", async () => {
    const filePath = path.join(tempDir, "legacy-root-layout.svelte");
    const outcome = unmodifyRootLayoutLanguageSelect(filePath);

    expect(outcome).toEqual({ status: "success", changed: true });
    await expect(fs.readFileSync(filePath, "utf8")).toMatchFormatted(
      expected("legacy-root-layout.svelte"),
      "root-layout.svelte",
    );
  });

  it("takes the language select out of the root layout", async () => {
    const filePath = path.join(tempDir, "root-layout.svelte");
    const outcome = unmodifyRootLayoutLanguageSelect(filePath);

    expect(outcome).toEqual({ status: "success", changed: true });
    await expect(fs.readFileSync(filePath, "utf8")).toMatchFormatted(
      expected("root-layout.svelte"),
      "root-layout.svelte",
    );
  });

  it("takes the language select out of a plain layout", () => {
    const filePath = path.join(tempDir, "bare-layout.svelte");
    const outcome = unmodifyRootLayoutLanguageSelect(filePath);

    expect(outcome).toEqual({ status: "success", changed: true });
    // Back to exactly what `sv create` wrote.
    expect(fs.readFileSync(filePath, "utf8")).toBe(
      expected("bare-layout.svelte"),
    );
  });
});
