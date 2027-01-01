import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

import { unmodifyHooksServerNegotiate } from "./hooks.server";
import { unmodifyHooksNegotiate } from "./hooks";
import { modifyHooksNegotiate } from "../../../enable/content-negotiation/modifies/hooks";
import { unmodifyRootLayoutNegotiate } from "./root-layout.svelte";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fixturesPath = path.join(__dirname, "fixtures");
const tempDir = path.join(__dirname, "temp");

describe("disable content-negotiation modifiers", () => {
  beforeEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
    fs.cpSync(path.join(fixturesPath, "original"), tempDir, {
      recursive: true,
    });
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("unwraps a two-arg sequence back to the original handle", async () => {
    const filePath = path.join(tempDir, "hooks.server.ts");
    unmodifyHooksServerNegotiate(filePath);

    const modified = fs.readFileSync(filePath, "utf8");
    const expected = fs.readFileSync(
      path.join(fixturesPath, "expect", "hooks.server.ts"),
      "utf8",
    );
    await expect(modified).toMatchFormatted(expected, "hooks.server.ts");
  });

  // Written before SvelteKit 3: the old lib alias.
  it.each([
    ["legacy-hooks.server.ts", unmodifyHooksServerNegotiate, "hooks.server.ts"],
    ["legacy-hooks.i18n-compose.ts", unmodifyHooksNegotiate, "hooks.ts"],
    [
      "legacy-root-layout.svelte",
      unmodifyRootLayoutNegotiate,
      "root-layout.svelte",
    ],
  ] as const)("reverts %s", async (file, unmodify, parserPath) => {
    const filePath = path.join(tempDir, file);
    expect(unmodify(filePath)).toEqual({ status: "success", changed: true });

    await expect(fs.readFileSync(filePath, "utf8")).toMatchFormatted(
      fs.readFileSync(path.join(fixturesPath, "expect", file), "utf8"),
      parserPath,
    );
  });

  it("removes handleNegotiate from a multi-arg sequence", async () => {
    const filePath = path.join(tempDir, "hooks.server.many.ts");
    unmodifyHooksServerNegotiate(filePath);

    const modified = fs.readFileSync(filePath, "utf8");
    const expected = fs.readFileSync(
      path.join(fixturesPath, "expect", "hooks.server.many.ts"),
      "utf8",
    );
    await expect(modified).toMatchFormatted(expected, "hooks.server.ts");
  });

  it("puts a handle that was moved aside back the way it was written", async () => {
    const filePath = path.join(tempDir, "hooks.server.function.ts");
    unmodifyHooksServerNegotiate(filePath);

    await expect(fs.readFileSync(filePath, "utf8")).toMatchFormatted(
      fs.readFileSync(
        path.join(fixturesPath, "expect", "hooks.server.function.ts"),
        "utf8",
      ),
      "hooks.server.ts",
    );
  });

  it("empties hooks.server.ts when the negotiation handle was all it had", () => {
    const filePath = path.join(tempDir, "hooks.server.negotiate-only.ts");
    fs.writeFileSync(
      filePath,
      `import { handle as handleNegotiate } from '#lib/negotiate.js';\n\nexport const handle = handleNegotiate;\n`,
    );

    const outcome = unmodifyHooksServerNegotiate(filePath);

    expect(outcome).toEqual({ status: "success", changed: true });
    expect(fs.readFileSync(filePath, "utf8").trim()).toBe("");
  });

  it("reports failure and leaves the file when the handle is not recognised", () => {
    const filePath = path.join(tempDir, "hooks.server.wrapped.ts");
    const original = `import { handle as handleNegotiate } from '#lib/negotiate.js';\n\nexport const handle = dev ? handleNegotiate : handleProd;\n`;
    fs.writeFileSync(filePath, original);

    const outcome = unmodifyHooksServerNegotiate(filePath);

    expect(outcome.status).toBe("failed");
    expect(fs.readFileSync(filePath, "utf8")).toBe(original);
  });

  it("is idempotent for hooks.server.ts", () => {
    const filePath = path.join(tempDir, "hooks.server.ts");

    unmodifyHooksServerNegotiate(filePath);
    const first = fs.readFileSync(filePath, "utf8");

    unmodifyHooksServerNegotiate(filePath);
    const second = fs.readFileSync(filePath, "utf8");

    expect(second).toBe(first);
  });

  it("empties hooks.ts when it only contained the negotiate reroute", () => {
    const filePath = path.join(tempDir, "hooks.negotiate-only.ts");
    expect(fs.existsSync(filePath)).toBe(true);

    const outcome = unmodifyHooksNegotiate(filePath);

    expect(outcome).toEqual({ status: "success", changed: true });
    expect(fs.readFileSync(filePath, "utf8")).toBe("");
  });

  it("empties the hooks.ts enable-content-negotiation writes today, its reroute typed", () => {
    const filePath = path.join(tempDir, "typed", "hooks.ts");
    modifyHooksNegotiate(filePath);
    expect(fs.readFileSync(filePath, "utf8")).toContain("reroute: Reroute");

    const outcome = unmodifyHooksNegotiate(filePath);

    expect(outcome).toEqual({ status: "success", changed: true });
    expect(fs.readFileSync(filePath, "utf8")).toBe("");
  });

  it("unwraps the i18n-compose reroute back to the i18n-only form", async () => {
    const filePath = path.join(tempDir, "hooks.i18n-compose.ts");
    unmodifyHooksNegotiate(filePath);

    const modified = fs.readFileSync(filePath, "utf8");
    const expected = fs.readFileSync(
      path.join(fixturesPath, "expect", "hooks.i18n-compose.ts"),
      "utf8",
    );
    await expect(modified).toMatchFormatted(expected, "hooks.ts");
  });

  it("is idempotent for hooks.ts (i18n compose)", () => {
    const filePath = path.join(tempDir, "hooks.i18n-compose.ts");

    unmodifyHooksNegotiate(filePath);
    const first = fs.readFileSync(filePath, "utf8");

    unmodifyHooksNegotiate(filePath);
    const second = fs.readFileSync(filePath, "utf8");

    expect(second).toBe(first);
  });

  it("removes <Negotiate /> and import from root-layout.svelte", async () => {
    const filePath = path.join(tempDir, "root-layout.svelte");
    unmodifyRootLayoutNegotiate(filePath);

    const modified = fs.readFileSync(filePath, "utf8");
    const expected = fs.readFileSync(
      path.join(fixturesPath, "expect", "root-layout.svelte"),
      "utf8",
    );
    await expect(modified).toMatchFormatted(expected, "root-layout.svelte");
  });

  it("is idempotent for root-layout.svelte", () => {
    const filePath = path.join(tempDir, "root-layout.svelte");

    unmodifyRootLayoutNegotiate(filePath);
    const first = fs.readFileSync(filePath, "utf8");

    unmodifyRootLayoutNegotiate(filePath);
    const second = fs.readFileSync(filePath, "utf8");

    expect(second).toBe(first);
  });
});
