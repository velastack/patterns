import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ExecuteCommand,
  Options,
  PackageManagerOperation,
  Result,
} from "../core/types";
import { InvalidArgumentError, MissingShadcnError } from "../core/errors";
import {
  ensureSvelteKitSync,
  executeCommand,
  formatPaths,
  assertComponentsAvailable,
  installComponents,
  installedComponents,
  isExactSpec,
  packageName,
  resolveUiDir,
  restoreDowngradedDependencies,
  writeResult,
} from "./write-result";
import { offlineFetch, registryFetch } from "./registry.mock";
import { SUPERFORMS_VERSION } from "../core/constants";
import { VERSIONS, spec } from "../core/versions";

const tempDirs: string[] = [];

function makeTempRoot() {
  const root = mkdtempSync(path.join(os.tmpdir(), "write-result-"));
  tempDirs.push(root);
  return root;
}

function makeOptions(root: string): Options {
  return {
    argv: ["test"],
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
}

function emptyResult(): Result {
  return {
    creates: [],
    modifies: [],
    deletes: [],
    components: [],
    packages: [],
    collections: [],
    collectionPatches: [],
    collectionDrops: [],
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("writeResult", () => {
  it("writes creates/modifies and removes deletes", async () => {
    const root = makeTempRoot();
    const deletePath = path.join(root, "src", "old.txt");
    mkdirSync(path.dirname(deletePath), { recursive: true });
    writeFileSync(deletePath, "remove me", "utf8");

    const modifyPath = path.join(root, "src", "existing.ts");

    const result = await writeResult(
      {
        ...emptyResult(),
        creates: [
          {
            path: "src/new.ts",
            language: "ts",
            content: "export const a = 1;\n",
            status: "success",
          },
        ],
        modifies: [
          {
            path: modifyPath,
            language: "ts",
            content: "export const b = 2;\n",
            status: "success",
          },
        ],
        deletes: [
          {
            path: "src/old.txt",
            language: "text",
            content: "",
            status: "success",
          },
        ],
      },
      makeOptions(root),
      { executeCommand: vi.fn(), fetch: registryFetch() },
    );

    expect(readFileSync(path.join(root, "src", "new.ts"), "utf8")).toBe(
      "export const a = 1;\n",
    );
    expect(readFileSync(modifyPath, "utf8")).toBe("export const b = 2;\n");
    expect(existsSync(deletePath)).toBe(false);
    expect(result.components).toEqual([]);
    expect(result.packages).toEqual([]);
  });

  it("carries failed and not-found files through without writing them", async () => {
    // A modifier that cannot recognise the file it was asked to edit reports
    // `failed` with a paste-ready snippet. Nothing should be written, but the
    // entry has to reach the caller — these loops used to drop it, so the
    // snippet never left this function and the run looked entirely clean.
    const root = makeTempRoot();
    const result = await writeResult(
      {
        ...emptyResult(),
        modifies: [
          {
            path: "src/hooks.server.ts",
            language: "ts",
            content: "",
            status: "failed",
            message: "Add `handleCms` to your handle sequence.",
          },
        ],
        creates: [
          {
            path: "vite.config.ts",
            language: "ts",
            content: "",
            status: "not-found",
            message: "Create a Vite config first.",
          },
        ],
      },
      makeOptions(root),
    );

    expect(existsSync(path.join(root, "src/hooks.server.ts"))).toBe(false);
    expect(existsSync(path.join(root, "vite.config.ts"))).toBe(false);

    expect(result.modifies).toHaveLength(1);
    expect(result.modifies[0]).toMatchObject({
      path: "src/hooks.server.ts",
      status: "failed",
      message: "Add `handleCms` to your handle sequence.",
    });

    expect(result.creates).toHaveLength(1);
    expect(result.creates[0]).toMatchObject({
      path: "vite.config.ts",
      status: "not-found",
      message: "Create a Vite config first.",
    });
  });

  it("does not let a failed entry overwrite an existing file", async () => {
    const root = makeTempRoot();
    writeFileSync(path.join(root, "keep.ts"), "original", "utf8");

    await writeResult(
      {
        ...emptyResult(),
        creates: [
          {
            path: "keep.ts",
            language: "ts",
            content: "clobbered",
            status: "failed",
            message: "nope",
          },
        ],
      },
      makeOptions(root),
    );

    expect(readFileSync(path.join(root, "keep.ts"), "utf8")).toBe("original");
  });

  it("installs only missing packages and components", async () => {
    const root = makeTempRoot();
    writeFileSync(path.join(root, "components.json"), "{}", "utf8");
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ name: "tmp", dependencies: { existing: "^1.0.0" } }),
      "utf8",
    );

    mkdirSync(path.join(root, "src", "lib", "components", "ui", "button"), {
      recursive: true,
    });

    const executeCommand = vi.fn<
      (
        cwd: string,
        operation: PackageManagerOperation,
        args: string[],
      ) => Promise<void>
    >(async () => {});

    const result = await writeResult(
      {
        ...emptyResult(),
        packages: ["existing", "new-package"],
        components: ["button", "column-header"],
      },
      makeOptions(root),
      { executeCommand, fetch: registryFetch() },
    );

    expect(executeCommand).toHaveBeenNthCalledWith(1, root, "install", [
      "new-package",
    ]);
    expect(executeCommand).toHaveBeenNthCalledWith(2, root, "install", [
      spec("@tanstack/table-core"),
    ]);
    expect(executeCommand).toHaveBeenNthCalledWith(3, root, "execute", [
      "shadcn-svelte",
      "add",
      "--yes",
      "--overwrite",
      "--no-deps-install",
      "dropdown-menu",
    ]);

    expect(
      existsSync(
        path.join(
          root,
          "src",
          "lib",
          "components",
          "ui",
          "column-header",
          "column-header.svelte",
        ),
      ),
    ).toBe(true);

    expect(result.components).toEqual(["column-header", "dropdown-menu"]);
    expect(result.packages).toEqual([
      "new-package",
      spec("@tanstack/table-core"),
    ]);
  });

  it("uninstalls only the listed packages that package.json records", async () => {
    const root = makeTempRoot();
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({
        name: "tmp",
        dependencies: { "sveltekit-negotiate": "^1.0.0" },
        devDependencies: { wuchale: "^0.26.3" },
      }),
      "utf8",
    );

    const executeCommand = vi.fn<
      (
        cwd: string,
        operation: PackageManagerOperation,
        args: string[],
      ) => Promise<void>
    >(async () => {});

    const result = await writeResult(
      {
        ...emptyResult(),
        uninstalls: ["sveltekit-negotiate", spec("wuchale"), "never-there"],
      },
      makeOptions(root),
      { executeCommand, fetch: registryFetch() },
    );

    expect(executeCommand).toHaveBeenCalledTimes(1);
    expect(executeCommand).toHaveBeenCalledWith(root, "uninstall", [
      "sveltekit-negotiate",
      "wuchale",
    ]);
    expect(result.uninstalls).toEqual(["sveltekit-negotiate", "wuchale"]);
  });

  it("ships data-table locally instead of asking shadcn-svelte for it", async () => {
    const root = makeTempRoot();
    writeFileSync(path.join(root, "components.json"), "{}", "utf8");
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ name: "tmp", dependencies: {} }),
      "utf8",
    );

    const executeCommand = vi.fn<
      (
        cwd: string,
        operation: PackageManagerOperation,
        args: string[],
      ) => Promise<void>
    >(async () => {});

    const result = await writeResult(
      { ...emptyResult(), components: ["data-table"] },
      makeOptions(root),
      { executeCommand, fetch: registryFetch() },
    );

    expect(executeCommand).toHaveBeenCalledTimes(1);
    expect(executeCommand).toHaveBeenCalledWith(root, "install", [
      spec("@tanstack/table-core"),
    ]);
    for (const file of [
      "index.ts",
      "data-table.svelte.ts",
      "flex-render.svelte",
      "render-helpers.ts",
    ]) {
      expect(
        existsSync(
          path.join(root, "src", "lib", "components", "ui", "data-table", file),
        ),
      ).toBe(true);
    }
    expect(result.components).toEqual(["data-table"]);
    expect(result.packages).toEqual([spec("@tanstack/table-core")]);
  });

  it("installs a pinned spec but skips it once the name is present", async () => {
    const root = makeTempRoot();
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({
        name: "tmp",
        devDependencies: { "@wuchale/svelte": "^0.21.1" },
      }),
      "utf8",
    );

    const executeCommand = vi.fn<
      (
        cwd: string,
        operation: PackageManagerOperation,
        args: string[],
      ) => Promise<void>
    >(async () => {});

    const result = await writeResult(
      {
        ...emptyResult(),
        // Ranges are what the i18n pattern declares. The already-installed
        // check compares names, so the scoped package below must be recognized
        // as present despite the spec carrying a range.
        packages: [spec("wuchale"), spec("@wuchale/svelte")],
      },
      makeOptions(root),
      { executeCommand, fetch: registryFetch() },
    );

    expect(executeCommand).toHaveBeenCalledTimes(1);
    expect(executeCommand).toHaveBeenNthCalledWith(1, root, "install", [
      spec("wuchale"),
    ]);
    expect(result.packages).toEqual([spec("wuchale")]);
  });
});

describe("installComponents", () => {
  const SHADCN_ADD = [
    "shadcn-svelte",
    "add",
    "--yes",
    "--overwrite",
    "--no-deps-install",
  ];

  function execSpy() {
    return vi.fn<ExecuteCommand>(async () => {});
  }

  function makeProject(
    dependencies: Record<string, string> = {},
    components: string[] = [],
  ) {
    const root = makeTempRoot();
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ name: "tmp", dependencies }),
      "utf8",
    );
    // What makes it a shadcn-svelte project; without it nothing is installed.
    writeFileSync(path.join(root, "components.json"), "{}", "utf8");
    for (const component of components) {
      mkdirSync(uiPath(root, component), { recursive: true });
    }
    return root;
  }

  function uiPath(root: string, ...rest: string[]) {
    return path.join(root, "src", "lib", "components", "ui", ...rest);
  }

  it("refuses a project without components.json before writing anything", async () => {
    const root = makeProject();
    rmSync(path.join(root, "components.json"));
    const executeCommand = execSpy();

    await expect(
      installComponents(
        { root, components: ["data-table", "button"] },
        { executeCommand },
      ),
    ).rejects.toBeInstanceOf(MissingShadcnError);

    expect(executeCommand).not.toHaveBeenCalled();
    expect(existsSync(uiPath(root))).toBe(false);
  });

  it("reports requested components that already exist as skipped", async () => {
    const root = makeProject({}, ["button", "card"]);
    const executeCommand = execSpy();

    const result = await installComponents(
      { root, components: ["button", "card", "badge"] },
      { executeCommand, fetch: registryFetch() },
    );

    expect(executeCommand).toHaveBeenCalledTimes(1);
    expect(executeCommand).toHaveBeenCalledWith(root, "execute", [
      ...SHADCN_ADD,
      "badge",
    ]);
    expect(result).toEqual({
      installed: ["badge"],
      skipped: ["button", "card"],
      packages: [],
    });
  });

  it("puts back a pin shadcn-svelte moved backwards, then installs once", async () => {
    const root = makeProject({
      "sveltekit-superforms": "3.0.0-next.1",
      formsnap: "^2.0.1",
    });
    // What shadcn-svelte's form item does under --no-deps-install: it records
    // its own ranges, replacing any the project has that they do not cover.
    const executeCommand = vi.fn<ExecuteCommand>(async (cwd, operation) => {
      if (operation !== "execute") return;
      const file = path.join(cwd, "package.json");
      const pkg = JSON.parse(readFileSync(file, "utf8"));
      pkg.dependencies["sveltekit-superforms"] = "^2.30.0";
      pkg.devDependencies = { "bits-ui": "^2.14.4" };
      writeFileSync(file, JSON.stringify(pkg, null, 2));
    });
    const messages: string[] = [];

    await installComponents(
      {
        root,
        components: ["badge"],
        logger: { info: (m) => messages.push(m) },
      },
      { executeCommand, fetch: registryFetch() },
    );

    expect(executeCommand.mock.calls.map((c) => [c[1], c[2]])).toEqual([
      ["execute", [...SHADCN_ADD, "badge"]],
      ["install", []],
    ]);
    const pkg = JSON.parse(
      readFileSync(path.join(root, "package.json"), "utf8"),
    );
    expect(pkg.dependencies).toEqual({
      "sveltekit-superforms": "3.0.0-next.1",
      formsnap: "^2.0.1",
    });
    expect(pkg.devDependencies).toEqual({ "bits-ui": "^2.14.4" });
    expect(messages).toContain(
      "Kept sveltekit-superforms@3.0.0-next.1 (shadcn-svelte asked for an older range)",
    );
  });

  it("moves a `next` superforms pin to the release when shadcn-svelte records formsnap", async () => {
    const root = makeProject({ "sveltekit-superforms": "3.0.0-next.1" });
    // shadcn-svelte's form item records formsnap itself (--no-deps-install).
    const executeCommand = vi.fn<ExecuteCommand>(async (cwd, operation) => {
      if (operation !== "execute") return;
      const file = path.join(cwd, "package.json");
      const pkg = JSON.parse(readFileSync(file, "utf8"));
      pkg.devDependencies = { formsnap: "^2.0.1" };
      writeFileSync(file, JSON.stringify(pkg, null, 2));
    });
    const messages: string[] = [];

    await installComponents(
      {
        root,
        components: ["badge"],
        logger: { info: (m) => messages.push(m) },
      },
      { executeCommand, fetch: registryFetch() },
    );

    expect(executeCommand.mock.calls.map((c) => [c[1], c[2]])).toEqual([
      ["execute", [...SHADCN_ADD, "badge"]],
      ["install", []],
    ]);
    const pkg = JSON.parse(
      readFileSync(path.join(root, "package.json"), "utf8"),
    );
    expect(pkg.dependencies).toEqual({
      "sveltekit-superforms": SUPERFORMS_VERSION,
    });
    expect(pkg.devDependencies).toEqual({ formsnap: "^2.1.0" });
    expect(messages).toContain(
      `formsnap 2.1 peers superforms 3: sveltekit-superforms → ${SUPERFORMS_VERSION}, formsnap → ^2.1.0`,
    );
  });

  it("re-syncs SvelteKit before shadcn-svelte when an install pruned node_modules/$app", async () => {
    const root = makeProject();
    mkdirSync(path.join(root, "node_modules", "@sveltejs", "kit"), {
      recursive: true,
    });
    const executeCommand = execSpy();

    await installComponents(
      { root, components: ["badge"] },
      { executeCommand, fetch: registryFetch() },
    );

    expect(executeCommand.mock.calls.map((c) => c[2])).toEqual([
      ["svelte-kit", "sync"],
      [...SHADCN_ADD, "badge"],
    ]);
  });

  it("brings shadcn-svelte's pagination in for data-table-pagination", async () => {
    const root = makeProject({ "@tanstack/table-core": "^9.2.4" }, ["select"]);
    const executeCommand = execSpy();

    const result = await installComponents(
      { root, components: ["data-table-pagination"] },
      { executeCommand, fetch: registryFetch() },
    );

    expect(executeCommand).toHaveBeenCalledWith(root, "execute", [
      ...SHADCN_ADD,
      "pagination",
    ]);
    expect(result.installed).toEqual(["data-table-pagination", "pagination"]);
  });

  it("refuses data-table-pagination over the footer that used to be ui/pagination", async () => {
    const root = makeProject({ "@tanstack/table-core": "^9.2.4" }, [
      "pagination",
    ]);
    writeFileSync(
      uiPath(root, "pagination", "index.ts"),
      'export { default as Pagination } from "./pagination.svelte";\n',
      "utf8",
    );
    const executeCommand = execSpy();

    await expect(
      installComponents(
        { root, components: ["data-table-pagination"] },
        { executeCommand, fetch: registryFetch() },
      ),
    ).rejects.toThrow("vela ui add pagination --overwrite");
    expect(executeCommand).not.toHaveBeenCalled();
    expect(existsSync(uiPath(root, "data-table-pagination"))).toBe(false);
  });

  it("refuses v9 table helpers next to a v8 @tanstack/table-core", async () => {
    const root = makeProject({ "@tanstack/table-core": "^8.21.3" }, [
      "data-table",
    ]);
    const executeCommand = execSpy();

    await expect(
      installComponents(
        {
          root,
          components: ["data-table", "data-table-pagination"],
          overwrite: true,
        },
        { executeCommand, fetch: registryFetch() },
      ),
    ).rejects.toThrow("package.json pins @tanstack/table-core 8.x");
    expect(executeCommand).not.toHaveBeenCalled();
    expect(existsSync(uiPath(root, "data-table-pagination"))).toBe(false);
    expect(existsSync(uiPath(root, "data-table", "index.ts"))).toBe(false);
  });

  it("installs nothing and spawns nothing when everything is present", async () => {
    const root = makeProject({}, ["button", "data-table"]);
    const executeCommand = execSpy();

    const result = await installComponents(
      { root, components: ["button", "data-table"] },
      { executeCommand, fetch: registryFetch() },
    );

    expect(executeCommand).not.toHaveBeenCalled();
    expect(result).toEqual({
      installed: [],
      skipped: ["button", "data-table"],
      packages: [],
    });
  });

  it("re-copies a custom component under overwrite but leaves its existing dependencies alone", async () => {
    const root = makeProject({ "@tanstack/table-core": "^9.2.4" }, [
      "column-header",
      "dropdown-menu",
      "button",
    ]);
    const stale = uiPath(root, "column-header", "column-header.svelte");
    writeFileSync(stale, "old", "utf8");
    const executeCommand = execSpy();

    const result = await installComponents(
      { root, components: ["column-header"], overwrite: true },
      { executeCommand, fetch: registryFetch() },
    );

    expect(readFileSync(stale, "utf8")).not.toBe("old");
    expect(executeCommand).not.toHaveBeenCalled();
    expect(result).toEqual({
      installed: ["column-header"],
      skipped: [],
      packages: [],
    });
  });

  it("hands an existing public component back to shadcn-svelte under overwrite", async () => {
    const root = makeProject({}, ["button"]);
    const executeCommand = execSpy();

    const result = await installComponents(
      { root, components: ["button"], overwrite: true },
      { executeCommand, fetch: registryFetch() },
    );

    expect(executeCommand).toHaveBeenCalledWith(root, "execute", [
      ...SHADCN_ADD,
      "button",
    ]);
    expect(result).toEqual({
      installed: ["button"],
      skipped: [],
      packages: [],
    });
  });

  it("copies custom components where components.json points aliases.ui", async () => {
    const root = makeProject({ "@tanstack/table-core": "^9.2.4" });
    writeFileSync(
      path.join(root, "components.json"),
      JSON.stringify({ aliases: { ui: "#lib/ui" } }),
      "utf8",
    );

    expect(resolveUiDir(root)).toBe(path.join(root, "src", "lib", "ui"));

    await installComponents(
      { root, components: ["data-table"] },
      { executeCommand: execSpy(), fetch: registryFetch() },
    );

    expect(
      existsSync(path.join(root, "src", "lib", "ui", "data-table", "index.ts")),
    ).toBe(true);
    expect(existsSync(uiPath(root, "data-table"))).toBe(false);
  });

  it("falls back to src/lib/components/ui without a usable alias", async () => {
    const root = makeTempRoot();
    const fallback = uiPath(root);

    expect(resolveUiDir(root)).toBe(fallback);

    const configPath = path.join(root, "components.json");
    writeFileSync(configPath, JSON.stringify({ aliases: { ui: "@ui" } }));
    expect(resolveUiDir(root)).toBe(fallback);

    writeFileSync(configPath, JSON.stringify({ aliases: { ui: "#lib" } }));
    expect(resolveUiDir(root)).toBe(path.join(root, "src", "lib"));

    writeFileSync(configPath, "{ not json");
    expect(resolveUiDir(root)).toBe(fallback);
  });

  it("formats installed components with the project's prettier settings", async () => {
    const root = makeProject({ "@tanstack/table-core": "^9.2.4" });
    writeFileSync(
      path.join(root, ".prettierrc"),
      JSON.stringify({ useTabs: true, singleQuote: true }),
      "utf8",
    );
    // Stand in for `shadcn-svelte add`, which writes files in the registry's
    // own style rather than the project's.
    const executeCommand = vi.fn<ExecuteCommand>(async (cwd, operation) => {
      if (operation !== "execute") return;
      mkdirSync(uiPath(cwd, "badge"), { recursive: true });
      writeFileSync(
        uiPath(cwd, "badge", "index.ts"),
        'import Root from "./badge.svelte";\nexport {\n    Root,\n  Root as Badge };\n',
        "utf8",
      );
    });

    await installComponents(
      { root, components: ["data-table", "badge"] },
      { executeCommand, fetch: registryFetch() },
    );

    expect(readFileSync(uiPath(root, "data-table", "index.ts"), "utf8")).toBe(
      [
        "export { default as FlexRender } from './flex-render.svelte';",
        "export { renderComponent, renderSnippet } from './render-helpers.js';",
        "export { createTable } from './data-table.svelte.js';",
        "",
      ].join("\n"),
    );
    expect(readFileSync(uiPath(root, "badge", "index.ts"), "utf8")).toBe(
      "import Root from './badge.svelte';\nexport { Root, Root as Badge };\n",
    );
  });

  it("formats the registry dependencies shadcn-svelte writes alongside", async () => {
    const root = makeProject();
    writeFileSync(
      path.join(root, ".prettierrc"),
      JSON.stringify({ useTabs: true, singleQuote: true }),
      "utf8",
    );
    const registryStyle = 'export { default as Root } from "./root.svelte";\n';
    const projectStyle = "export { default as Root } from './root.svelte';\n";
    // The project's own button, already in its style.
    mkdirSync(uiPath(root, "button"), { recursive: true });
    writeFileSync(uiPath(root, "button", "index.ts"), projectStyle, "utf8");
    // `shadcn-svelte add command` also writes `dialog`, which nobody named,
    // rewrites the `button` that was there, and adds a hook outside ui/.
    const hook = path.join(root, "src", "lib", "hooks", "is-mobile.svelte.ts");
    const executeCommand = vi.fn<ExecuteCommand>(async (cwd, operation) => {
      if (operation !== "execute") return;
      for (const component of ["command", "dialog", "button"]) {
        mkdirSync(uiPath(cwd, component), { recursive: true });
        writeFileSync(uiPath(cwd, component, "index.ts"), registryStyle);
      }
      mkdirSync(path.dirname(hook), { recursive: true });
      writeFileSync(hook, 'export const MOBILE = "mobile";\n');
    });

    const result = await installComponents(
      { root, components: ["command"] },
      { executeCommand, fetch: registryFetch() },
    );

    expect(result.installed).toEqual(["command"]);
    for (const component of ["command", "dialog", "button"]) {
      expect(readFileSync(uiPath(root, component, "index.ts"), "utf8")).toBe(
        projectStyle,
      );
    }
    expect(readFileSync(hook, "utf8")).toBe(
      "export const MOBILE = 'mobile';\n",
    );
  });

  it("pulls badge in for cells", async () => {
    const root = makeProject();
    const executeCommand = execSpy();

    const result = await installComponents(
      { root, components: ["cells"] },
      { executeCommand, fetch: registryFetch() },
    );

    expect(executeCommand).toHaveBeenCalledTimes(1);
    expect(executeCommand).toHaveBeenCalledWith(root, "execute", [
      ...SHADCN_ADD,
      "badge",
    ]);
    expect(result.installed).toEqual(["badge", "cells"]);
  });

  it("pulls input and formsnap in for file-form, not form", async () => {
    const root = makeProject();
    const executeCommand = execSpy();

    const result = await installComponents(
      { root, components: ["file-form"] },
      { executeCommand, fetch: registryFetch() },
    );

    expect(executeCommand).toHaveBeenNthCalledWith(1, root, "install", [
      "formsnap@^2.1.0",
    ]);
    expect(executeCommand).toHaveBeenNthCalledWith(2, root, "execute", [
      ...SHADCN_ADD,
      "input",
    ]);
    expect(result).toEqual({
      installed: ["file-form", "input"],
      skipped: [],
      packages: ["formsnap@^2.1.0"],
    });
  });

  it("copies form from this package, with the registry items and packages it builds on", async () => {
    const root = makeProject();
    const executeCommand = execSpy();

    const result = await installComponents(
      { root, components: ["form"] },
      // The registry no longer lists `form`; the default index here does not either.
      { executeCommand, fetch: registryFetch() },
    );

    const formDir = path.join(root, "src", "lib", "components", "ui", "form");
    const index = readFileSync(path.join(formDir, "index.ts"), "utf8");
    for (const member of [
      "Field",
      "Control",
      "Label",
      "Button",
      "FieldErrors",
      "Description",
      "Fieldset",
      "Legend",
      "ElementField",
    ]) {
      expect(index).toMatch(new RegExp(`\\b${member},`));
    }
    expect(existsSync(path.join(formDir, "form-field.svelte"))).toBe(true);
    expect(executeCommand).toHaveBeenNthCalledWith(1, root, "install", [
      spec("formsnap"),
      spec("sveltekit-superforms"),
    ]);
    expect(executeCommand).toHaveBeenNthCalledWith(2, root, "execute", [
      ...SHADCN_ADD,
      "button",
      "label",
    ]);
    expect(result).toEqual({
      installed: ["button", "form", "label"],
      skipped: [],
      packages: [spec("formsnap"), spec("sveltekit-superforms")],
    });
  });

  it("leaves a form the project took from the registry alone", async () => {
    const root = makeProject();
    const formDir = path.join(root, "src", "lib", "components", "ui", "form");
    mkdirSync(formDir, { recursive: true });
    writeFileSync(path.join(formDir, "index.ts"), "// theirs\n", "utf8");
    const executeCommand = execSpy();

    const result = await installComponents(
      { root, components: ["form"] },
      { executeCommand, fetch: registryFetch() },
    );

    expect(readFileSync(path.join(formDir, "index.ts"), "utf8")).toBe(
      "// theirs\n",
    );
    expect(executeCommand).not.toHaveBeenCalled();
    expect(result).toEqual({ installed: [], skipped: ["form"], packages: [] });
  });

  it("no longer pulls badge in for multiselect", async () => {
    const root = makeProject({ formsnap: "^2.0.1" });
    const executeCommand = execSpy();

    await installComponents(
      { root, components: ["multiselect"] },
      { executeCommand, fetch: registryFetch() },
    );

    expect(executeCommand).toHaveBeenCalledTimes(1);
    expect(executeCommand).toHaveBeenCalledWith(root, "execute", [
      ...SHADCN_ADD,
      "button",
      "command",
      "popover",
    ]);
  });

  it("rejects a name the style's registry does not list before spawning anything", async () => {
    const root = makeProject();
    writeFileSync(
      path.join(root, "components.json"),
      JSON.stringify({ style: "vega" }),
      "utf8",
    );
    const executeCommand = execSpy();

    await expect(
      installComponents(
        { root, components: ["button", "nope", "also-nope"] },
        { executeCommand, fetch: registryFetch() },
      ),
    ).rejects.toThrow(
      new InvalidArgumentError(
        'Unknown components "also-nope", "nope" for style vega. Run `vela ui list` to see what is available.',
      ),
    );
    expect(executeCommand).not.toHaveBeenCalled();
  });

  it("checks the registry before it copies a bundled component or installs its packages", async () => {
    const root = makeProject();
    const executeCommand = execSpy();

    // `file-form` is bundled and brings `input`; `nope` is in no registry.
    await expect(
      installComponents(
        { root, components: ["file-form", "nope"] },
        { executeCommand, fetch: registryFetch() },
      ),
    ).rejects.toThrow(/Unknown component "nope"/);

    expect(executeCommand).not.toHaveBeenCalled();
    expect(existsSync(path.join(root, "src"))).toBe(false);
  });

  it("checks the registry items a bundled component builds on, too", async () => {
    const root = makeProject();
    const executeCommand = execSpy();

    // The registry has dropped `input`, which `file-form` imports.
    await expect(
      installComponents(
        { root, components: ["file-form"] },
        { executeCommand, fetch: registryFetch(["button"]) },
      ),
    ).rejects.toThrow(/Unknown component "input"/);

    expect(executeCommand).not.toHaveBeenCalled();
    expect(existsSync(path.join(root, "src"))).toBe(false);
  });

  it("asks the configured style's index and leaves URLs and scoped items to shadcn", async () => {
    const root = makeProject();
    writeFileSync(
      path.join(root, "components.json"),
      JSON.stringify({ style: "lyra", registry: "https://r.example/reg/" }),
      "utf8",
    );
    const calls: string[] = [];
    const executeCommand = execSpy();

    await installComponents(
      {
        root,
        components: ["button", "https://r.example/x.json", "@acme/thing"],
      },
      { executeCommand, fetch: registryFetch(["button"], calls) },
    );

    expect(calls).toEqual(["https://r.example/reg/styles/lyra/index.json"]);
    expect(executeCommand).toHaveBeenCalledWith(root, "execute", [
      ...SHADCN_ADD,
      "@acme/thing",
      "button",
      "https://r.example/x.json",
    ]);
  });

  it("skips the name check when the registry cannot be read", async () => {
    const root = makeProject();
    const executeCommand = execSpy();
    const messages: string[] = [];

    await installComponents(
      { root, components: ["nope"], logger: { info: (m) => messages.push(m) } },
      { executeCommand, fetch: offlineFetch() },
    );

    expect(executeCommand).toHaveBeenCalledWith(root, "execute", [
      ...SHADCN_ADD,
      "nope",
    ]);
    expect(messages.some((m) => m.includes("Could not read"))).toBe(true);
  });
});

describe("installedComponents", () => {
  it("lists the directories under the ui directory, sorted", () => {
    const root = makeTempRoot();
    expect(installedComponents(root)).toEqual([]);
    for (const name of ["sonner", "button", "data-table"]) {
      mkdirSync(path.join(root, "src", "lib", "components", "ui", name), {
        recursive: true,
      });
    }
    writeFileSync(
      path.join(root, "src", "lib", "components", "ui", "stray.ts"),
      "",
      "utf8",
    );
    expect(installedComponents(root)).toEqual([
      "button",
      "data-table",
      "sonner",
    ]);
  });
});

describe("formatPaths", () => {
  it("formats files and directories with the project's settings and reports what changed", async () => {
    const root = makeTempRoot();
    writeFileSync(
      path.join(root, ".prettierrc"),
      JSON.stringify({ singleQuote: true }),
      "utf8",
    );
    mkdirSync(path.join(root, "src", "dir"), { recursive: true });
    writeFileSync(
      path.join(root, "src", "app.css"),
      '@import "tailwindcss";\n',
      "utf8",
    );
    writeFileSync(
      path.join(root, "src", "dir", "index.ts"),
      "export const a = 'b';\n",
      "utf8",
    );
    writeFileSync(path.join(root, "src", "dir", "notes.md"), "# x\n", "utf8");

    const changed = await formatPaths(root, [
      "src/app.css",
      "src/dir",
      "src/missing.ts",
    ]);

    expect(changed).toEqual(["src/app.css"]);
    expect(readFileSync(path.join(root, "src", "app.css"), "utf8")).toBe(
      "@import 'tailwindcss';\n",
    );
  });
});

describe("packageName", () => {
  it("returns a bare name unchanged", () => {
    expect(packageName("wuchale")).toBe("wuchale");
  });

  it("strips a range from an unscoped package", () => {
    expect(packageName(spec("wuchale"))).toBe("wuchale");
  });

  it("keeps the scope on a scoped package with no range", () => {
    expect(packageName("@wuchale/svelte")).toBe("@wuchale/svelte");
  });

  it("strips a range from a scoped package", () => {
    expect(packageName(spec("@wuchale/svelte"))).toBe("@wuchale/svelte");
  });

  it("handles a pinned exact version", () => {
    expect(packageName("stripe@19.3.0")).toBe("stripe");
  });
});

describe("isExactSpec", () => {
  it.each([
    ["sveltekit-superforms@3.0.0", true],
    ["sveltekit-flash-message@3.0.0", true],
    ["@scope/pkg@1.2.3", true],
    ["stripe@19.3.0", true],
    ["formsnap@^2.1.0", false],
    [spec("@sveltejs/adapter-node"), false],
    ["leaflet", false],
    ["@types/leaflet", false],
    ["vite@>=8", false],
  ])("%s → %s", (spec, exact) => {
    expect(isExactSpec(spec)).toBe(exact);
  });
});

describe("writeResult package installs", () => {
  type Call = {
    operation: string;
    args: string[];
    exact: boolean;
    pkg: string;
  };

  /** A fake package manager that records each call and adds the packages to package.json. */
  function recordingInstall(root: string) {
    const calls: Call[] = [];
    const executeCommand: ExecuteCommand = async (
      _cwd,
      operation,
      args,
      options,
    ) => {
      const pkgPath = path.join(root, "package.json");
      calls.push({
        operation,
        args,
        exact: options?.exact ?? false,
        pkg: readFileSync(pkgPath, "utf8"),
      });
      if (operation !== "install") return;
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      pkg.dependencies ??= {};
      for (const spec of args) {
        const name = packageName(spec);
        const range = spec.slice(name.length + 1) || "*";
        pkg.dependencies[name] = options?.exact
          ? range
          : range.replace(/^(\d)/, "^$1");
      }
      writeFileSync(pkgPath, JSON.stringify(pkg, null, "\t") + "\n");
    };
    return { calls, executeCommand };
  }

  function projectWith(pkg: Record<string, unknown>) {
    const root = makeTempRoot();
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify(pkg, null, "\t") + "\n",
    );
    return root;
  }

  describe("a package whose floor the generated code needs", () => {
    const WANTED = "@velastack/pocketbase@^0.5.3";

    /** The release the project's lockfile holds, as `node_modules` shows it. */
    function installVersion(root: string, version: string) {
      const dir = path.join(root, "node_modules", "@velastack", "pocketbase");
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify({ name: "@velastack/pocketbase", version }),
      );
    }

    const install = async (root: string, packages: string[]) => {
      const { calls, executeCommand } = recordingInstall(root);
      await writeResult({ ...emptyResult(), packages }, makeOptions(root), {
        executeCommand,
        fetch: registryFetch(),
      });
      return { calls };
    };

    it("is raised when the project has an older release", async () => {
      // `requireUser` came in 0.5.3: a project on 0.5.1 would get a page that
      // imports what its copy of the package does not have.
      const root = projectWith({
        name: "tmp",
        dependencies: { "@velastack/pocketbase": "^0.5.1" },
      });
      installVersion(root, "0.5.1");

      const { calls } = await install(root, [WANTED]);

      expect(calls.map((call) => [call.operation, call.args])).toEqual([
        ["install", [WANTED]],
      ]);
    });

    it("goes by the installed release, not by what the range would admit", async () => {
      const root = projectWith({
        name: "tmp",
        dependencies: { "@velastack/pocketbase": "^0.5.1" },
      });
      installVersion(root, "0.5.3");

      const { calls } = await install(root, [WANTED]);

      expect(calls).toEqual([]);
    });

    it("goes by the range when nothing is installed yet", async () => {
      const older = projectWith({
        name: "tmp",
        dependencies: { "@velastack/pocketbase": "^0.5.1" },
      });
      const newer = projectWith({
        name: "tmp",
        dependencies: { "@velastack/pocketbase": "^0.6.0" },
      });

      expect((await install(older, [WANTED])).calls).toHaveLength(1);
      expect((await install(newer, [WANTED])).calls).toEqual([]);
    });

    it("leaves a workspace or git dependency alone", async () => {
      const root = projectWith({
        name: "tmp",
        dependencies: { "@velastack/pocketbase": "workspace:*" },
      });

      expect((await install(root, [WANTED])).calls).toEqual([]);
    });

    it("leaves every other package at the version the project has", async () => {
      const root = projectWith({
        name: "tmp",
        dependencies: { zod: "^4.0.0" },
      });
      const dir = path.join(root, "node_modules", "zod");
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify({ name: "zod", version: "4.0.0" }),
      );

      expect((await install(root, ["zod@^4.6.7"])).calls).toEqual([]);
    });
  });

  it("installs exact pins in their own --save-exact command", async () => {
    const root = projectWith({ name: "tmp" });
    const { calls, executeCommand } = recordingInstall(root);
    const result = await writeResult(
      {
        ...emptyResult(),
        packages: [
          "sveltekit-flash-message@3.0.0",
          spec("zod"),
          "sveltekit-superforms@3.0.0",
        ],
      },
      makeOptions(root),
      { executeCommand, fetch: registryFetch() },
    );
    expect(calls.map(({ args, exact }) => ({ args, exact }))).toEqual([
      {
        args: ["sveltekit-flash-message@3.0.0", "sveltekit-superforms@3.0.0"],
        exact: true,
      },
      { args: [spec("zod")], exact: false },
    ]);
    expect(result.packages).toEqual([
      "sveltekit-flash-message@3.0.0",
      spec("zod"),
      "sveltekit-superforms@3.0.0",
    ]);
  });

  // formsnap 2.1's superforms peer (`^3.0.0`) excludes the `next` builds, and
  // npm keeps a lockfile's formsnap 2.0 next to superforms 3 rather than
  // failing, so package.json is put right before the install.
  it("moves a `next` superforms pin to the release before formsnap comes in", async () => {
    const root = projectWith({
      name: "tmp",
      devDependencies: { "sveltekit-superforms": "3.0.0-next.1" },
    });
    const { calls, executeCommand } = recordingInstall(root);
    const messages: string[] = [];
    await writeResult(
      {
        ...emptyResult(),
        packages: ["formsnap@^2.1.0", "sveltekit-superforms@3.0.0"],
      },
      { ...makeOptions(root), logger: { info: (m) => messages.push(m) } },
      { executeCommand, fetch: registryFetch() },
    );
    expect(calls.map((call) => call.args)).toEqual([["formsnap@^2.1.0"]]);
    expect(JSON.parse(calls[0]!.pkg).devDependencies).toEqual({
      "sveltekit-superforms": SUPERFORMS_VERSION,
    });
    expect(messages).toContain(
      `formsnap 2.1 peers superforms 3: sveltekit-superforms → ${SUPERFORMS_VERSION}`,
    );
  });

  it("does the same when a component brings formsnap in", async () => {
    const root = projectWith({
      name: "tmp",
      devDependencies: { "sveltekit-superforms": "3.0.0-next.1" },
    });
    writeFileSync(path.join(root, "components.json"), "{}", "utf8");
    const { calls, executeCommand } = recordingInstall(root);
    await writeResult(
      { ...emptyResult(), components: ["file-form"] },
      makeOptions(root),
      { executeCommand, fetch: registryFetch(["input"]) },
    );
    const install = calls.find((call) => call.operation === "install");
    expect(install?.args).toEqual(["formsnap@^2.1.0"]);
    expect(
      JSON.parse(install!.pkg).devDependencies["sveltekit-superforms"],
    ).toBe(SUPERFORMS_VERSION);
  });

  it("raises formsnap 2.0 and drops its override when superforms joins it", async () => {
    const root = projectWith({
      name: "tmp",
      dependencies: { formsnap: "^2.0.1" },
      overrides: { formsnap: { "sveltekit-superforms": "3.0.0-next.1" } },
    });
    const { calls, executeCommand } = recordingInstall(root);
    await writeResult(
      { ...emptyResult(), packages: ["sveltekit-superforms@3.0.0"] },
      makeOptions(root),
      { executeCommand, fetch: registryFetch() },
    );
    const pkg = JSON.parse(calls[0]!.pkg);
    expect(pkg.dependencies).toEqual({ formsnap: "^2.1.0" });
    expect(pkg.overrides).toBeUndefined();
  });

  it("keeps the other overrides, formsnap's own included", async () => {
    const root = projectWith({
      name: "tmp",
      dependencies: { formsnap: "^2.1.0" },
      overrides: {
        cookie: "1.0.0",
        formsnap: {
          "sveltekit-superforms": "3.0.0-next.1",
          "bits-ui": "2.0.0",
        },
      },
    });
    const { calls, executeCommand } = recordingInstall(root);
    await writeResult(
      { ...emptyResult(), packages: ["sveltekit-superforms@3.0.0"] },
      makeOptions(root),
      { executeCommand, fetch: registryFetch() },
    );
    const pkg = JSON.parse(calls[0]!.pkg);
    expect(pkg.dependencies).toEqual({ formsnap: "^2.1.0" });
    expect(pkg.overrides).toEqual({
      cookie: "1.0.0",
      formsnap: { "bits-ui": "2.0.0" },
    });
  });

  it("leaves package.json alone for installs without formsnap", async () => {
    const root = projectWith({
      name: "tmp",
      devDependencies: { "sveltekit-flash-message": "3.0.0" },
    });
    const { calls, executeCommand } = recordingInstall(root);
    await writeResult(
      { ...emptyResult(), packages: ["sveltekit-superforms@3.0.0"] },
      makeOptions(root),
      { executeCommand, fetch: registryFetch() },
    );
    expect(JSON.parse(calls[0]!.pkg)).toEqual({
      name: "tmp",
      devDependencies: { "sveltekit-flash-message": "3.0.0" },
    });
  });

  it("writes a package.json modify before the install, which then keeps it", async () => {
    const root = projectWith({ name: "tmp", type: "module" });
    const modified =
      JSON.stringify(
        {
          name: "tmp",
          type: "module",
          imports: { "#locales/*": "./src/locales/*" },
        },
        null,
        "\t",
      ) + "\n";
    const { calls, executeCommand } = recordingInstall(root);
    const result = await writeResult(
      {
        ...emptyResult(),
        modifies: [
          {
            path: path.join(root, "package.json"),
            language: "text",
            content: modified,
            status: "success",
          },
        ],
        packages: [spec("wuchale")],
      },
      makeOptions(root),
      { executeCommand, fetch: registryFetch() },
    );
    expect(calls[0]!.pkg).toBe(modified);
    const pkg = JSON.parse(
      readFileSync(path.join(root, "package.json"), "utf8"),
    );
    expect(pkg.imports).toEqual({ "#locales/*": "./src/locales/*" });
    expect(pkg.dependencies).toEqual({ wuchale: VERSIONS.wuchale });
    expect(result.modifies.map((file) => file.path)).toEqual(["package.json"]);
  });
});

describe("ensureSvelteKitSync", () => {
  it("syncs only when SvelteKit is installed and node_modules/$app is gone", async () => {
    const root = makeTempRoot();
    const executeCommand = vi.fn<ExecuteCommand>(async () => {});
    expect(await ensureSvelteKitSync(root, { executeCommand })).toBe(false);

    mkdirSync(path.join(root, "node_modules", "@sveltejs", "kit"), {
      recursive: true,
    });
    expect(await ensureSvelteKitSync(root, { executeCommand })).toBe(true);
    expect(executeCommand).toHaveBeenCalledWith(root, "execute", [
      "svelte-kit",
      "sync",
    ]);

    mkdirSync(path.join(root, "node_modules", "$app"), { recursive: true });
    writeFileSync(
      path.join(root, "node_modules", "$app", "tsconfig.json"),
      "{}",
    );
    expect(await ensureSvelteKitSync(root, { executeCommand })).toBe(false);
    expect(executeCommand).toHaveBeenCalledTimes(1);
  });
});

describe("executeCommand", () => {
  it("puts back node_modules/$app when an install prunes it", async () => {
    const root = makeTempRoot();
    const appDir = path.join(root, "node_modules", "$app");
    mkdirSync(appDir, { recursive: true });
    writeFileSync(path.join(appDir, "tsconfig.json"), '{"x":1}');
    const prune = vi.fn<ExecuteCommand>(async () => {
      rmSync(appDir, { recursive: true, force: true });
    });

    await executeCommand(root, "install", ["a"], { executeCommand: prune });
    expect(readFileSync(path.join(appDir, "tsconfig.json"), "utf8")).toBe(
      '{"x":1}',
    );

    // `execute` runs tools, not installs: what they do to $app is theirs.
    await executeCommand(root, "execute", ["x"], { executeCommand: prune });
    expect(existsSync(appDir)).toBe(false);
  });
});

describe("restoreDowngradedDependencies", () => {
  it("restores downgrades and non-semver specs, keeps raises and additions", () => {
    const before = {
      dependencies: {
        "sveltekit-superforms": "3.0.0-next.1",
        local: "file:../x",
      },
      devDependencies: {
        formsnap: "^2.0.1",
        "bits-ui": "^2.8.0",
        zod: "^4.1.0",
      },
    };
    const after = {
      dependencies: { "sveltekit-superforms": "^2.30.0", local: "^1.0.0" },
      devDependencies: {
        formsnap: "^2.0.1",
        "bits-ui": "^2.14.4",
        zod: "^3.25.0",
        "tailwind-variants": "^3.1.1",
      },
    };
    const { pkg, restored } = restoreDowngradedDependencies(before, after);
    expect(pkg).toEqual({
      dependencies: {
        "sveltekit-superforms": "3.0.0-next.1",
        local: "file:../x",
      },
      devDependencies: {
        formsnap: "^2.0.1",
        "bits-ui": "^2.14.4",
        zod: "^4.1.0",
        "tailwind-variants": "^3.1.1",
      },
    });
    expect(restored).toEqual([
      "sveltekit-superforms@3.0.0-next.1",
      "local@file:../x",
      "zod@^4.1.0",
    ]);
  });

  it("treats a release as above its own prerelease", () => {
    const { restored } = restoreDowngradedDependencies(
      { devDependencies: { a: "3.0.0" } },
      { devDependencies: { a: "^3.0.0-next.1" } },
    );
    expect(restored).toEqual(["a@3.0.0"]);
  });
});

describe("assertComponentsAvailable", () => {
  function makeProject(present: string[] = []) {
    const root = makeTempRoot();
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ name: "tmp", dependencies: {} }),
      "utf8",
    );
    writeFileSync(
      path.join(root, "components.json"),
      JSON.stringify({ style: "vega" }),
      "utf8",
    );
    for (const component of present) {
      mkdirSync(path.join(root, "src", "lib", "components", "ui", component), {
        recursive: true,
      });
    }
    return root;
  }

  it("passes components the registry lists or this package ships, and writes nothing", async () => {
    const root = makeProject();

    await assertComponentsAvailable(
      root,
      ["button", "form", "file-form", "auth-menu"],
      {},
      { fetch: registryFetch() },
    );

    expect(existsSync(path.join(root, "src"))).toBe(false);
  });

  it("throws what the install would for a name the registry does not list", async () => {
    const root = makeProject();

    await expect(
      assertComponentsAvailable(
        root,
        ["button", "gone"],
        {},
        { fetch: registryFetch() },
      ),
    ).rejects.toThrow(
      new InvalidArgumentError(
        'Unknown component "gone" for style vega. Run `vela ui list` to see what is available.',
      ),
    );
  });

  it("does not check a component the project already has", async () => {
    const root = makeProject(["gone"]);
    const calls: string[] = [];

    await assertComponentsAvailable(
      root,
      ["gone"],
      {},
      { fetch: registryFetch(undefined, calls) },
    );

    expect(calls).toEqual([]);
  });

  it("refuses a project without components.json", async () => {
    const root = makeProject();
    rmSync(path.join(root, "components.json"));

    await expect(
      assertComponentsAvailable(root, ["button"]),
    ).rejects.toBeInstanceOf(MissingShadcnError);
    await expect(assertComponentsAvailable(root, [])).resolves.toBeUndefined();
  });

  it("lets an unreachable registry through, asking and saying so once", async () => {
    const root = makeProject();
    const fetch = vi.fn(offlineFetch());
    const info = vi.fn();
    const executeCommand = vi.fn<ExecuteCommand>(async () => {});
    const logger = { info } as unknown as Options["logger"];

    await assertComponentsAvailable(root, ["button"], { logger }, { fetch });
    // The install's own check, in the same run.
    await installComponents(
      { root, components: ["button"], logger },
      { executeCommand, fetch },
    );

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(
      info.mock.calls.filter(([line]) =>
        String(line).includes("leaving component names to shadcn-svelte"),
      ),
    ).toHaveLength(1);
    expect(executeCommand).toHaveBeenCalledWith(root, "execute", [
      "shadcn-svelte",
      "add",
      "--yes",
      "--overwrite",
      "--no-deps-install",
      "button",
    ]);
  });
});

describe("writeResult with a component that cannot be installed", () => {
  it("refuses the result before it writes, installs or deletes anything", async () => {
    const root = makeTempRoot();
    const packageJson = JSON.stringify({ name: "tmp", dependencies: {} });
    writeFileSync(path.join(root, "package.json"), packageJson, "utf8");
    writeFileSync(path.join(root, "components.json"), "{}", "utf8");
    writeFileSync(path.join(root, "old.ts"), "old\n", "utf8");
    const executeCommand = vi.fn<ExecuteCommand>(async () => {});

    await expect(
      writeResult(
        {
          ...emptyResult(),
          creates: [
            {
              path: "src/new.ts",
              language: "ts",
              content: "export const a = 1;\n",
              status: "success",
            },
          ],
          modifies: [
            {
              path: "package.json",
              language: "json",
              content: '{ "name": "changed" }\n',
              status: "success",
            },
          ],
          deletes: [
            { path: "old.ts", language: "ts", content: "", status: "success" },
          ],
          packages: ["zod"],
          components: ["file-form", "gone"],
        },
        makeOptions(root),
        { executeCommand, fetch: registryFetch() },
      ),
    ).rejects.toThrow(/Unknown component "gone"/);

    expect(executeCommand).not.toHaveBeenCalled();
    expect(readFileSync(path.join(root, "package.json"), "utf8")).toBe(
      packageJson,
    );
    expect(existsSync(path.join(root, "src"))).toBe(false);
    expect(existsSync(path.join(root, "old.ts"))).toBe(true);
  });
});

describe("writeResult with files the run has already written", () => {
  it("reports a migration formatted in place, without writing it again", async () => {
    const root = makeTempRoot();
    const migration = path.join(root, "migrations", "1_created_posts.js");
    mkdirSync(path.dirname(migration), { recursive: true });
    const content = "migrate(() => {});\n";
    writeFileSync(migration, content, "utf8");
    const file = {
      path: migration,
      language: "js",
      content,
      status: "success" as const,
    };

    const marked = await writeResult(
      { ...emptyResult(), creates: [{ ...file, written: true }] },
      makeOptions(root),
    );
    // What the CLI lists a new migration from.
    expect(marked.creates).toEqual([]);
    expect(marked.modifies).toEqual([
      { ...file, path: "migrations/1_created_posts.js" },
    ]);

    // Unmarked and unchanged, it is an earlier run's file: not reported.
    const unmarked = await writeResult(
      { ...emptyResult(), creates: [file] },
      makeOptions(root),
    );
    expect(unmarked.creates).toEqual([]);
    expect(unmarked.modifies).toEqual([]);
  });
});

describe("installComponents when the install fails part-way", () => {
  function makeProject() {
    const root = makeTempRoot();
    writeFileSync(
      path.join(root, "package.json"),
      // A project that uses prettier, with settings unlike this repo's.
      JSON.stringify({ name: "tmp", devDependencies: { prettier: "^3.0.0" } }),
      "utf8",
    );
    writeFileSync(path.join(root, "components.json"), "{}", "utf8");
    writeFileSync(
      path.join(root, ".prettierrc"),
      JSON.stringify({ useTabs: true, singleQuote: true }),
      "utf8",
    );
    return root;
  }

  const uiFile = (root: string, ...rest: string[]) =>
    path.join(root, "src", "lib", "components", "ui", ...rest);

  it("formats the bundled components it copied when a package install fails", async () => {
    const root = makeProject();
    const executeCommand = vi.fn<ExecuteCommand>(async (_cwd, operation) => {
      if (operation === "install") throw new Error("npm exited with code 1");
    });

    await expect(
      installComponents(
        { root, components: ["file-form", "auth-menu"] },
        { executeCommand, fetch: registryFetch() },
      ),
    ).rejects.toThrow("npm exited with code 1");

    // This repo writes double quotes; the project wants single.
    const index = readFileSync(uiFile(root, "file-form", "index.ts"), "utf8");
    expect(index).toContain("from './file-field.svelte'");
    expect(index).not.toContain('"');
    expect(
      readFileSync(uiFile(root, "auth-menu", "context.ts"), "utf8"),
    ).toContain("\tisDesktop: boolean;");
  });

  it("formats what shadcn-svelte wrote before it failed", async () => {
    const root = makeProject();
    const executeCommand = vi.fn<ExecuteCommand>(async (_cwd, operation) => {
      if (operation !== "execute") return;
      mkdirSync(uiFile(root, "button"), { recursive: true });
      writeFileSync(
        uiFile(root, "button", "index.ts"),
        'export const a = "b"\n',
        "utf8",
      );
      throw new Error("shadcn-svelte exited with code 1");
    });

    await expect(
      installComponents(
        { root, components: ["button"] },
        { executeCommand, fetch: registryFetch() },
      ),
    ).rejects.toThrow("shadcn-svelte exited with code 1");

    expect(readFileSync(uiFile(root, "button", "index.ts"), "utf8")).toBe(
      "export const a = 'b';\n",
    );
  });
});
