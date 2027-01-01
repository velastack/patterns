import { builtinModules } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { dts } from "rolldown-plugin-dts";
import pkg from "./package.json" with { type: "json" };

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Node built-ins as imported in the wild: `fs` or `node:fs`. */
const nodeBuiltinIds = new Set<string>();
for (const name of builtinModules) {
  nodeBuiltinIds.add(name);
  nodeBuiltinIds.add(`node:${name}`);
}

const peerDependencyNames = Object.keys(pkg.peerDependencies ?? {});
const dependencyNames = Object.keys(pkg.dependencies ?? {});

function isExternalDependency(id: string): boolean {
  for (const dep of dependencyNames) {
    if (id === dep || id.startsWith(`${dep}/`)) return true;
  }
  for (const dep of peerDependencyNames) {
    if (id === dep || id.startsWith(`${dep}/`)) return true;
  }
  return false;
}

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Everything under a pattern's own `src/` is a template destined for a
    // generated project, not a test of this package. Listing source dirs
    // individually instead let `src/runtime` sit uncollected for months.
    exclude: ["src/patterns/**/src/**"],
    setupFiles: ["./src/core/test-utils.ts"],
  },
  // Vite would otherwise strip the types out of the declarations
  // rolldown-plugin-dts generates, leaving it nothing to bundle. Setting
  // `exclude` replaces Vite's default, so `.js` stays excluded too.
  oxc: { exclude: [/\.js$/, /\.d\.[cm]?ts$/] },
  build: {
    lib: {
      entry: resolve(__dirname, "src/index.ts"),
      fileName: "index",
      formats: ["es"],
    },
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
    rolldownOptions: {
      external: (id) => nodeBuiltinIds.has(id) || isExternalDependency(id),
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "chunks/[name]-[hash].js",
      },
    },
  },
  plugins: [
    // `apply` keeps it out of vitest, which starts a dev server from this
    // config with no build entries for it to read.
    ...dts({ generator: "tsgo" }).map((plugin) => ({
      ...plugin,
      apply: "build" as const,
    })),
    {
      // A module that imports only types from a package (`import { type
      // SourceFile } from "ts-morph"`) leaves a bare `import "ts-morph"` in
      // the bundled declarations once those types turn out to be unused in
      // the public API. Declarations have no side effects to import, and
      // consumers do not have this package's devDependencies.
      name: "strip-bare-declaration-imports",
      generateBundle(_options, bundle) {
        for (const [fileName, chunk] of Object.entries(bundle)) {
          if (chunk.type !== "chunk" || !/\.d\.[cm]?ts$/.test(fileName))
            continue;
          chunk.code = chunk.code.replace(/^import "[^"]+";\n/gm, "");
        }
      },
    },
  ],
});
