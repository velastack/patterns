import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ExecuteCommand, Options, Result } from "../../../core/types";
import {
  EXTRACT_COMMAND,
  extractCatalogs,
  extractFailedNote,
} from "./extract-catalogs";

const LOCALES = path.join("src", "locales");
const DATA = path.join(LOCALES, "data.js");
const LOADER = path.join(LOCALES, "main.loader.svelte.js");
const ENGLISH = path.join(LOCALES, "en.po");
const SPANISH = path.join(LOCALES, "es.po");

const EMPTY: Result = {
  creates: [],
  modifies: [],
  deletes: [],
  components: [],
  packages: [],
  collections: [],
  collectionPatches: [],
  collectionDrops: [],
};

describe("enable i18n extraction", () => {
  let root: string;
  let options: Options;

  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };

  /** A wuchale that writes `files`, then exits as `fails` says. */
  const wuchale = (files: Record<string, string>, fails?: string) =>
    vi.fn<ExecuteCommand>(async () => {
      for (const [file, content] of Object.entries(files)) write(file, content);
      if (fails) throw new Error(fails);
    });

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "enable-i18n-extract-"));
    options = {
      argv: [],
      env: "runtime",
      root,
      features: {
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
      input: {},
    };
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("runs the project's own wuchale in the project", async () => {
    const executeCommand = wuchale({});

    await extractCatalogs(EMPTY, options, { executeCommand });

    expect(executeCommand).toHaveBeenCalledExactlyOnceWith(
      root,
      "execute-local",
      EXTRACT_COMMAND,
    );
    expect(EXTRACT_COMMAND[0]).toBe("wuchale");
  });

  it("reports the files wuchale wrote, but not its cache", async () => {
    const executeCommand = wuchale({
      [DATA]: "export const locales = ['en','es']",
      [LOADER]: "export {}",
      [ENGLISH]: 'msgid ""\n',
      [path.join(LOCALES, ".wuchale", "main.proxy.js")]: "export {}",
    });

    const result = await extractCatalogs(EMPTY, options, { executeCommand });

    expect(result.creates.map((file) => file.path).sort()).toEqual(
      [DATA, ENGLISH, LOADER].sort(),
    );
    expect(result.creates.find((file) => file.path === DATA)).toEqual({
      path: DATA,
      language: "js",
      content: "export const locales = ['en','es']",
      status: "success",
    });
    expect(result.modifies).toEqual([]);
    expect(result.notes).toBeUndefined();
  });

  it("lists once a catalog the pattern created and wuchale filled in", async () => {
    write(SPANISH, 'msgid "Welcome"\nmsgstr "Bienvenido"\n');
    const created: Result = {
      ...EMPTY,
      creates: [
        {
          path: SPANISH,
          language: "text",
          content: 'msgid "Welcome"\nmsgstr "Bienvenido"\n',
          status: "success",
        },
      ],
    };
    const executeCommand = wuchale({
      [SPANISH]: '#: src/routes/+page.svelte\nmsgid "Welcome"\n',
    });

    const result = await extractCatalogs(created, options, { executeCommand });

    expect(result.creates).toEqual(created.creates);
    expect(result.modifies).toEqual([]);
  });

  it("reports a catalog that was already there as modified, when it changed", async () => {
    // What disable-i18n leaves behind for the next enable.
    write(SPANISH, 'msgid "Welcome"\nmsgstr "Bienvenido"\n');
    write(ENGLISH, 'msgid "Welcome"\nmsgstr "Welcome"\n');
    const executeCommand = wuchale({
      [SPANISH]: 'msgid "Welcome"\nmsgstr "Bienvenido"\n\nmsgid "Bye"\n',
      [DATA]: "export const locales = ['en','es']",
    });

    const result = await extractCatalogs(EMPTY, options, { executeCommand });

    expect(result.creates.map((file) => file.path)).toEqual([DATA]);
    expect(result.modifies.map((file) => file.path)).toEqual([SPANISH]);
  });

  it("keeps the result and says what to do when wuchale fails", async () => {
    const written: Result = {
      ...EMPTY,
      packages: ["wuchale"],
      notes: ["An earlier note."],
    };
    const executeCommand = wuchale({}, "npx exited with code 1");

    const result = await extractCatalogs(written, options, { executeCommand });

    expect(result.packages).toEqual(["wuchale"]);
    expect(result.creates).toEqual([]);
    expect(result.notes).toEqual([
      "An earlier note.",
      extractFailedNote("npx exited with code 1"),
    ]);
    expect(result.notes?.[1]).toContain("vela i18n extract");
  });

  it("still reports what a failed run left in src/locales", async () => {
    const executeCommand = wuchale(
      { [DATA]: "export const locales = ['en','es']" },
      "npx exited with code 1",
    );

    const result = await extractCatalogs(EMPTY, options, { executeCommand });

    expect(result.creates.map((file) => file.path)).toEqual([DATA]);
    expect(result.notes).toHaveLength(1);
  });
});
