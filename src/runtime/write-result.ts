import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { detect } from "package-manager-detector";
import { resolveCommand } from "package-manager-detector/commands";
import { spawn } from "cross-spawn";
import type {
  Component,
  ExecuteCommandOptions,
  InstallComponentsOptions,
  InstallComponentsResult,
  Options,
  PackageManagerOperation,
  Result,
  WriteResultRuntime,
} from "../core/types";
import {
  InvalidArgumentError,
  MissingShadcnError,
  RegistryUnavailableError,
} from "../core/errors";
import { getLogger, NOOP_LOGGER, type Logger } from "../core/logger";
import { formatSource } from "../core/format-result";
import {
  FORMSNAP,
  SUPERFORMS,
  SUPERFORMS_VERSION,
  TANSTACK_TABLE_CORE,
} from "../core/constants";
import {
  fetchRegistryIndex,
  readComponentsConfig,
  registryIndexUrl,
  resolveUiDir,
} from "./registry";
import { assertRegistryPagination, assertTableCorePackage } from "./table-core";

export { resolveUiDir };

type CustomNpmPackages = Record<string, string[]>;

/**
 * The components under `src/ui/components` are copied into a project rather
 * than fetched from the shadcn-svelte registry, so their dependencies have to
 * be declared here: every shadcn-svelte component a bundled one imports
 * (`#lib/components/ui/<x>/index.js`) must appear in `customDependencies`, and
 * every npm package that no shadcn item installs for it must appear in
 * `customNpmPackages`.
 *
 * `form` is shadcn-svelte's own formsnap wrapper as it last shipped it: the
 * registry dropped the item from every style on 2026-11-24
 * (huntabyte/shadcn-svelte#2989), and the superforms pages the patterns
 * generate are built on it.
 */
export const customDependencies: Record<string, string[]> = {
  "file-form": ["input"],
  form: ["label", "button"],
  multiselect: ["command", "popover", "button"],
  geopoint: ["button", "leaflet"],
  cells: ["badge"],
  "data-table": [],
  "column-header": ["dropdown-menu", "button"],
  "faceted-filter": ["command", "popover", "button", "separator", "badge"],
  "data-table-pagination": ["pagination", "select"],
  "row-actions": ["dropdown-menu", "button"],
  leaflet: [],
  "auth-menu": ["dropdown-menu", "button"],
};

const customNpmPackages: CustomNpmPackages = {
  "file-form": [FORMSNAP],
  // What the registry item used to record. Superforms is named because the
  // field components import its path types.
  form: [FORMSNAP, SUPERFORMS],
  multiselect: [FORMSNAP],
  geopoint: [],
  cells: [],
  // shadcn-svelte >= 1.2.0 resolves items from the style-scoped registry
  // (/registry/styles/<style>/), which has no `data-table` item, so the
  // TanStack helpers ship from here instead.
  "data-table": [TANSTACK_TABLE_CORE],
  "column-header": [TANSTACK_TABLE_CORE],
  "faceted-filter": [TANSTACK_TABLE_CORE],
  "data-table-pagination": [TANSTACK_TABLE_CORE],
  "row-actions": [],
  leaflet: ["leaflet", "@types/leaflet"],
};

const customComponentAssets = import.meta.glob<string>("../ui/components/**", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The components this package ships, by directory name, sorted. */
export function getAllCustomComponents(): Component[] {
  return [
    ...new Set(
      Object.keys(customComponentAssets).map(componentNameFromAssetPath),
    ),
  ]
    .filter(Boolean)
    .sort();
}

function componentNameFromAssetPath(assetPath: string): string {
  const parts = assetPath.split("/");
  const index = parts.indexOf("components");
  return parts[index + 1] ?? "";
}

function componentRelativeAssetPath(assetPath: string): string {
  const parts = assetPath.split("/");
  const index = parts.indexOf("components");
  return parts.slice(index + 2).join("/");
}

function toTargetPath(root: string, filePath: string): string {
  if (path.isAbsolute(filePath)) {
    return filePath;
  }
  return path.join(root, filePath);
}

function toRelativePath(root: string, filePath: string): string {
  if (path.isAbsolute(filePath)) {
    return path.relative(root, filePath);
  }
  return filePath;
}

function writeFile(filePath: string, content: string): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf8");
}

function removeFile(filePath: string, root: string): void {
  if (!existsSync(filePath)) {
    return;
  }

  rmSync(filePath, { force: true, recursive: true });
  pruneEmptyDirectories(path.dirname(filePath), root);
}

/**
 * Deleting a feature's files must also delete the directories it added, up
 * to the first one that still has content. The CLI detects features by
 * directory (`src/routes/(app)` means auth is on), so an empty leftover
 * directory keeps a disabled feature "enabled".
 */
function pruneEmptyDirectories(dir: string, root: string): void {
  const stop = path.resolve(root);
  let current = path.resolve(dir);
  while (current !== stop && current.startsWith(stop)) {
    if (!existsSync(current) || readdirSync(current).length > 0) {
      return;
    }
    rmSync(current, { recursive: true, force: true });
    current = path.dirname(current);
  }
}

/** Each package manager's flag for saving the exact version instead of a range. */
const EXACT_FLAG: Record<string, string> = {
  npm: "--save-exact",
  pnpm: "--save-exact",
  yarn: "--exact",
  bun: "--exact",
};

async function executeWithDetectedPackageManager(
  cwd: string,
  operation: PackageManagerOperation,
  args: string[],
  options: ExecuteCommandOptions = {},
): Promise<void> {
  const packageManager = (await detect({ cwd }))?.name ?? "npm";
  // Adding named packages is `add` (`npm i`, `pnpm add`, `yarn add`):
  // `yarn install <pkg>` is an error.
  const resolved = resolveCommand(
    packageManager,
    operation === "install" && args.length > 0 ? "add" : operation,
    args,
  );
  if (!resolved) {
    throw new Error(
      `Unable to resolve ${operation} command for ${packageManager}`,
    );
  }

  const commandArgs = [...resolved.args];
  if (packageManager === "npm") {
    commandArgs.unshift("--yes");
  }
  const exactFlag = EXACT_FLAG[packageManager];
  if (options.exact && exactFlag) {
    commandArgs.push(exactFlag);
  }

  await new Promise<void>((resolve, reject) => {
    const child = spawn(resolved.command, commandArgs, {
      cwd,
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(
        new Error(`${resolved.command} exited with code ${code ?? "unknown"}`),
      );
    });
  });
}

export async function executeCommand(
  cwd: string,
  operation: PackageManagerOperation,
  args: string[],
  runtime?: WriteResultRuntime,
  options?: ExecuteCommandOptions,
): Promise<void> {
  const runsBin = operation === "execute" || operation === "execute-local";
  const restoreTypes = runsBin ? null : preserveSvelteKitTypes(cwd);
  try {
    if (runtime?.executeCommand) {
      await (options
        ? runtime.executeCommand(cwd, operation, args, options)
        : runtime.executeCommand(cwd, operation, args));
      return;
    }

    await executeWithDetectedPackageManager(cwd, operation, args, options);
  } finally {
    restoreTypes?.();
  }
}

/** Package names `package.json` records, whichever dependency block they sit in. */
export function installedPackagesFromProject(root: string): Set<string> {
  const packageJsonPath = path.join(root, "package.json");
  if (!existsSync(packageJsonPath)) {
    return new Set();
  }

  const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  };

  return new Set([
    ...Object.keys(packageJson.dependencies ?? {}),
    ...Object.keys(packageJson.devDependencies ?? {}),
    ...Object.keys(packageJson.optionalDependencies ?? {}),
    ...Object.keys(packageJson.peerDependencies ?? {}),
  ]);
}

/**
 * Splits an npm install spec into its package name, dropping any range.
 * `wuchale@^0.26.3` -> `wuchale`, `@wuchale/svelte@^0.21.1` -> `@wuchale/svelte`.
 *
 * The name is what `package.json` records, so it -- not the full spec -- is what
 * the already-installed check has to compare against.
 */
export function packageName(spec: string): string {
  const at = spec.indexOf("@", spec.startsWith("@") ? 1 : 0);
  return at === -1 ? spec : spec.slice(0, at);
}

/**
 * A spec naming one exact version (`sveltekit-superforms@3.0.0`),
 * which is saved as written. Package managers otherwise save a caret, and a
 * caret on a prerelease follows every later `next` build.
 */
export function isExactSpec(spec: string): boolean {
  const name = packageName(spec);
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(
    spec.slice(name.length + 1),
  );
}

/**
 * formsnap 2.1 is the first release whose superforms peer admits 3.x, and
 * npm reads that `^3.0.0` peer as excluding `3.0.0-next.*`. Before an install
 * brings formsnap or superforms in next to the other, package.json is moved
 * to what resolves: a `3.0.0-next` superforms pin to the release, a formsnap
 * range below 2.1 to `FORMSNAP`, and the `overrides` entry earlier releases
 * wrote for formsnap 2.0 goes. Left as it is, `npm install` either stops with
 * ERESOLVE or keeps the formsnap 2.0 its lockfile holds, whose peer
 * superforms 3 does not meet.
 */
function reconcileFormsnap(
  root: string,
  installed: Set<string>,
  toInstall: string[],
  logger: Logger,
): void {
  const names = new Set(toInstall.map(packageName));
  const formsnap = names.has("formsnap") || installed.has("formsnap");
  const touched = names.has("formsnap") || names.has("sveltekit-superforms");
  if (!formsnap || !touched) {
    return;
  }
  const file = path.join(root, "package.json");
  if (!existsSync(file)) {
    return;
  }
  const text = readFileSync(file, "utf8");
  const pkg = JSON.parse(text) as Record<string, unknown>;
  const changed: string[] = [];

  const formsnapRange = FORMSNAP.slice(packageName(FORMSNAP).length + 1);
  const wantedFloor = rangeFloor(formsnapRange)!;
  for (const block of DEPENDENCY_BLOCKS) {
    const deps = pkg[block] as Record<string, string> | undefined;
    if (!deps) {
      continue;
    }
    if (deps["sveltekit-superforms"]?.startsWith("3.0.0-")) {
      deps["sveltekit-superforms"] = SUPERFORMS_VERSION;
      changed.push(`sveltekit-superforms → ${SUPERFORMS_VERSION}`);
    }
    const floor =
      deps.formsnap === undefined ? null : rangeFloor(deps.formsnap);
    if (floor && compareFloors(floor, wantedFloor) < 0) {
      deps.formsnap = formsnapRange;
      changed.push(`formsnap → ${formsnapRange}`);
    }
  }

  const overrides = pkg.overrides as Record<string, unknown> | undefined;
  const entry = overrides?.formsnap;
  if (
    typeof entry === "object" &&
    entry !== null &&
    "sveltekit-superforms" in entry
  ) {
    const { "sveltekit-superforms": _, ...rest } = entry as Record<
      string,
      unknown
    >;
    const { formsnap: __, ...others } = overrides!;
    const next =
      Object.keys(rest).length > 0 ? { ...others, formsnap: rest } : others;
    if (Object.keys(next).length > 0) {
      pkg.overrides = next;
    } else {
      delete pkg.overrides;
    }
    changed.push("dropped the overrides entry formsnap 2.0 needed");
  }

  if (changed.length === 0) {
    return;
  }
  const indent = text.match(/^[{]\s*\n([\t ]+)/)?.[1] ?? "\t";
  writeFileSync(file, `${JSON.stringify(pkg, null, indent)}\n`, "utf8");
  logger.info(`formsnap 2.1 peers superforms 3: ${changed.join(", ")}`);
}

/**
 * SvelteKit 3's tsconfig extends `$app/tsconfig`, which `svelte-kit sync`
 * writes to `node_modules/$app`. A package-manager install prunes that folder
 * (it is no package) and only an argument-less npm install's `prepare` writes
 * it back, so after `npm install <pkg>` every tool that reads the tsconfig
 * (shadcn-svelte, svelte-check without sync, the editor) fails on the missing
 * `extends`. Syncing again is no fix mid-pattern: it loads vite.config, which
 * may already name a plugin whose own config the pattern has not written yet.
 * So the folder is copied aside before an install and put back after.
 */
function preserveSvelteKitTypes(root: string): (() => void) | null {
  const appDir = path.join(root, "node_modules", "$app");
  if (!existsSync(appDir)) {
    return null;
  }
  const saved = mkdtempSync(path.join(os.tmpdir(), "vela-app-types-"));
  cpSync(appDir, path.join(saved, "$app"), { recursive: true });
  return () => {
    try {
      if (!existsSync(appDir) && existsSync(path.join(root, "node_modules"))) {
        cpSync(path.join(saved, "$app"), appDir, { recursive: true });
      }
    } finally {
      rmSync(saved, { recursive: true, force: true });
    }
  };
}

/**
 * Run `svelte-kit sync` when SvelteKit is installed but `node_modules/$app`
 * is missing (a fresh copy of `node_modules`, or an install made outside
 * vela), so shadcn-svelte can read the tsconfig. Best effort: a sync that
 * fails is reported and left to shadcn-svelte to complain about.
 */
export async function ensureSvelteKitSync(
  root: string,
  runtime?: WriteResultRuntime,
  logger: Logger = NOOP_LOGGER,
): Promise<boolean> {
  if (!existsSync(path.join(root, "node_modules", "@sveltejs", "kit"))) {
    return false;
  }
  if (existsSync(path.join(root, "node_modules", "$app", "tsconfig.json"))) {
    return false;
  }
  try {
    await executeCommand(root, "execute", ["svelte-kit", "sync"], runtime);
    return true;
  } catch (error) {
    logger.info(
      `svelte-kit sync failed (${error instanceof Error ? error.message : String(error)}); node_modules/$app is missing`,
    );
    return false;
  }
}

type DependencyBlocks = Record<string, Record<string, string> | undefined>;

const DEPENDENCY_BLOCKS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
] as const;

/** The lowest version a range names, as numbers, or null when it is no semver range. */
function rangeFloor(spec: string): number[] | null {
  const match = spec
    .trim()
    .match(
      /^(?:[\^~=v]|>=?)?\s*(\d+)(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(-[0-9A-Za-z.-]+)?$/,
    );
  if (!match) {
    return null;
  }
  const part = (value: string | undefined) =>
    value === undefined || /[xX*]/.test(value) ? 0 : Number(value);
  // A prerelease sorts below its release.
  return [part(match[1]), part(match[2]), part(match[3]), match[4] ? 0 : 1];
}

function compareFloors(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return a[i]! - b[i]!;
    }
  }
  return 0;
}

/**
 * The dependency entries `shadcn-svelte add` changed that have to go back:
 * shadcn replaces any range its registry item's own range does not cover,
 * downgrades included. The form item asked for `sveltekit-superforms` ^2,
 * which SvelteKit 3 cannot install, over the project's 3.x pin (the item is
 * gone from the registry and `form` ships from this package now, but any
 * item may do the same to another package). So an
 * entry the project already had is restored when shadcn moved it below
 * where it was, or when it is not a semver range at all (file:, git,
 * workspace:). A raised floor and every new entry are kept.
 */
export function restoreDowngradedDependencies(
  before: DependencyBlocks,
  after: DependencyBlocks,
): { pkg: DependencyBlocks; restored: string[] } {
  const pkg: DependencyBlocks = { ...after };
  const restored: string[] = [];
  const previous = new Map<string, string>();
  for (const block of DEPENDENCY_BLOCKS) {
    for (const [name, spec] of Object.entries(before[block] ?? {})) {
      previous.set(name, spec);
    }
  }
  for (const block of DEPENDENCY_BLOCKS) {
    const entries = after[block];
    if (!entries) {
      continue;
    }
    for (const [name, spec] of Object.entries(entries)) {
      const old = previous.get(name);
      if (old === undefined || old === spec) {
        continue;
      }
      const oldFloor = rangeFloor(old);
      const newFloor = rangeFloor(spec);
      const keep =
        oldFloor !== null &&
        newFloor !== null &&
        compareFloors(newFloor, oldFloor) >= 0;
      if (keep) {
        continue;
      }
      pkg[block] = { ...(pkg[block] as Record<string, string>), [name]: old };
      restored.push(`${name}@${old}`);
    }
  }
  return { pkg, restored };
}

function readPackageJson(root: string): Record<string, unknown> | null {
  const file = path.join(root, "package.json");
  if (!existsSync(file)) {
    return null;
  }
  return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
}

/**
 * Packages a project is brought up to, not just given when it has none: what
 * the generated code imports from them did not exist in earlier releases.
 * Any other package is left at whatever version the project has, since a
 * floor in `versions.json` rises every week and a generator should not move
 * a project's dependencies each time it runs.
 */
const FLOOR_ENFORCED = new Set<string>([
  // `requireUser` in `@velastack/pocketbase/auth` is new in 0.5.3.
  "@velastack/pocketbase",
]);

/**
 * Whether the project has `spec`'s package at a version below the one the
 * spec starts at, for the packages in `FLOOR_ENFORCED`. The version is the
 * installed one when there is a `node_modules`, since a range such as
 * `^0.5.1` says nothing about which release the lockfile holds; without one,
 * the floor of the range in `package.json`.
 */
function isBelowFloor(root: string, spec: string): boolean {
  const name = packageName(spec);
  if (!FLOOR_ENFORCED.has(name)) return false;
  const wanted = rangeFloor(spec.slice(name.length + 1));
  if (!wanted) return false;

  let have: number[] | null = null;
  const installedManifest = path.join(
    root,
    "node_modules",
    ...name.split("/"),
    "package.json",
  );
  if (existsSync(installedManifest)) {
    try {
      const { version } = JSON.parse(readFileSync(installedManifest, "utf8"));
      have = typeof version === "string" ? rangeFloor(version) : null;
    } catch {
      have = null;
    }
  } else {
    const manifest = JSON.parse(
      readFileSync(path.join(root, "package.json"), "utf8"),
    ) as Record<string, Record<string, string> | undefined>;
    const range = [
      "dependencies",
      "devDependencies",
      "optionalDependencies",
      "peerDependencies",
    ]
      .map((block) => manifest[block]?.[name])
      .find((value) => typeof value === "string");
    have = range ? rangeFloor(range) : null;
  }
  // Something that is not a plain version (a workspace or git dependency) is
  // the project's own business.
  return have !== null && compareFloors(have, wanted) < 0;
}

async function installPackages(
  root: string,
  packages: string[],
  runtime?: WriteResultRuntime,
  logger: Logger = NOOP_LOGGER,
): Promise<string[]> {
  if (packages.length === 0) {
    return [];
  }

  const installed = installedPackagesFromProject(root);
  const toInstall = [...new Set(packages)].filter(
    (pkg) => !installed.has(packageName(pkg)) || isBelowFloor(root, pkg),
  );
  if (toInstall.length === 0) {
    return [];
  }

  reconcileFormsnap(root, installed, toInstall, logger);

  logger.info(`Installing packages: ${toInstall.join(", ")}`);
  // `--save-exact` applies to a whole command, so exact pins go in their own.
  const exact = toInstall.filter(isExactSpec);
  const ranged = toInstall.filter((spec) => !isExactSpec(spec));
  if (exact.length > 0) {
    await executeCommand(root, "install", exact, runtime, { exact: true });
  }
  if (ranged.length > 0) {
    await executeCommand(root, "install", ranged, runtime);
  }
  return toInstall;
}

/**
 * `npm uninstall` for the listed packages that `package.json` records. The
 * inverse of `installPackages`: names not present are skipped, so a disable
 * pattern can name everything its enable counterpart installed.
 */
async function uninstallPackages(
  root: string,
  packages: string[],
  runtime?: WriteResultRuntime,
  logger: Logger = NOOP_LOGGER,
): Promise<string[]> {
  if (packages.length === 0) {
    return [];
  }

  const installed = installedPackagesFromProject(root);
  const toRemove = [...new Set(packages.map(packageName))].filter((pkg) =>
    installed.has(pkg),
  );
  if (toRemove.length === 0) {
    return [];
  }

  logger.info(`Removing packages: ${toRemove.join(", ")}`);
  await executeCommand(root, "uninstall", toRemove, runtime);
  return toRemove;
}

export function isCustomComponent(component: string): boolean {
  return getAllCustomComponents().includes(component);
}

function customNpmPackagesFor(components: string[]): string[] {
  return [
    ...new Set(
      components.flatMap((component) => customNpmPackages[component] ?? []),
    ),
  ];
}

function copyCustomComponent(
  component: string,
  targetComponentsDir: string,
): void {
  const targetDir = path.join(targetComponentsDir, component);
  mkdirSync(targetDir, { recursive: true });

  for (const [assetPath, content] of Object.entries(customComponentAssets)) {
    if (componentNameFromAssetPath(assetPath) !== component) {
      continue;
    }
    const relativePath = componentRelativeAssetPath(assetPath);
    if (!relativePath) {
      continue;
    }

    const outputPath = path.join(targetDir, relativePath);
    mkdirSync(path.dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, content, "utf8");
  }
}

const FORMATTABLE_EXTENSIONS = new Set([
  ".ts",
  ".js",
  ".svelte",
  ".json",
  ".css",
]);

function* filesUnder(target: string): Generator<string> {
  if (!existsSync(target)) {
    return;
  }
  if (statSync(target).isFile()) {
    yield target;
    return;
  }
  const entries = readdirSync(target, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile()) {
      yield path.join(entry.parentPath, entry.name);
    }
  }
}

/**
 * `shadcn-svelte add` and `apply` write files in the registry's style and the
 * bundled components carry this repo's; the project's `npm run lint` expects
 * its own. Runs the project's prettier over the given files and directories
 * (relative to the root or absolute) and returns the relative paths it
 * changed. Paths that do not exist are skipped.
 */
export async function formatPaths(
  root: string,
  paths: string[],
): Promise<string[]> {
  const context = { env: "runtime" as const, root };
  const changed: string[] = [];
  for (const target of paths) {
    for (const filePath of filesUnder(toTargetPath(root, target))) {
      if (!FORMATTABLE_EXTENSIONS.has(path.extname(filePath))) {
        continue;
      }
      const content = readFileSync(filePath, "utf8");
      const formatted = await formatSource(content, filePath, context);
      if (formatted !== content) {
        writeFileSync(filePath, formatted, "utf8");
        changed.push(path.relative(root, filePath));
      }
    }
  }
  return changed;
}

/**
 * A digest of every file under the given directories. Content, not mtime: a
 * file rewritten within the filesystem's timestamp tick keeps its mtime.
 */
function fileDigests(dirs: string[]): Map<string, string> {
  const digests = new Map<string, string>();
  for (const dir of dirs) {
    for (const filePath of filesUnder(dir)) {
      digests.set(
        filePath,
        createHash("sha1").update(readFileSync(filePath)).digest("hex"),
      );
    }
  }
  return digests;
}

/** The files under the directories that are new or changed since `before`. */
function filesWrittenSince(
  before: Map<string, string>,
  dirs: string[],
): string[] {
  return [...fileDigests(dirs)]
    .filter(([filePath, digest]) => before.get(filePath) !== digest)
    .map(([filePath]) => filePath);
}

/** The component directories a project has, sorted. */
export function installedComponents(root: string): Component[] {
  const uiDir = resolveUiDir(root);
  if (!existsSync(uiDir)) {
    return [];
  }
  return readdirSync(uiDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/** Bare item names are checked against the index; URLs and `@scope/item` are shadcn's to resolve. */
const BARE_ITEM_NAME = /^[a-z0-9][a-z0-9-]*$/i;

/**
 * How long an unreachable registry is left alone. One command checks the
 * names up to three times (a pattern's preflight, `writeResult`,
 * `installComponents`); offline, only the first should wait out the timeout
 * and say so. Short, so a long-lived caller asks again once it may be online.
 */
const REGISTRY_RETRY_MS = 30_000;

const registryUnavailableAt = new WeakMap<typeof fetch, Map<string, number>>();

/**
 * A name the style's registry does not list would otherwise reach
 * `shadcn-svelte add`, which fails after a fetch with a message that never
 * mentions the style. Skipped when the registry cannot be read: shadcn will
 * report that itself.
 */
async function assertKnownRegistryItems(
  root: string,
  components: Component[],
  runtime: WriteResultRuntime | undefined,
  logger: Logger,
): Promise<void> {
  const bare = components.filter((component) => BARE_ITEM_NAME.test(component));
  if (bare.length === 0) {
    return;
  }
  const config = readComponentsConfig(root);
  const url = registryIndexUrl(config.registry, config.style);
  const fetchImpl = runtime?.fetch ?? globalThis.fetch;
  const failedAt = registryUnavailableAt.get(fetchImpl)?.get(url);
  if (failedAt !== undefined && Date.now() - failedAt < REGISTRY_RETRY_MS) {
    return;
  }
  let known: Set<string>;
  try {
    const index = await fetchRegistryIndex(root, { runtime });
    known = new Set(index.map((item) => item.name));
  } catch (error) {
    if (!(error instanceof RegistryUnavailableError)) throw error;
    logger.info(`${error.message}; leaving component names to shadcn-svelte`);
    let failures = registryUnavailableAt.get(fetchImpl);
    if (!failures) {
      failures = new Map();
      registryUnavailableAt.set(fetchImpl, failures);
    }
    failures.set(url, Date.now());
    return;
  }
  const unknown = bare.filter((component) => !known.has(component));
  if (unknown.length === 0) {
    return;
  }
  const names = unknown.map((component) => `"${component}"`).join(", ");
  throw new InvalidArgumentError(
    `Unknown component${unknown.length > 1 ? "s" : ""} ${names} for style ${config.style}. Run \`vela ui list\` to see what is available.`,
  );
}

/** What one `installComponents` call will do, worked out without touching the project. */
interface ComponentPlan {
  /** Requested but already in the project, and so left alone. */
  skipped: Component[];
  /** Copied from this package: the requested ones and the bundled components they build on, sorted. */
  custom: Component[];
  /** Handed to `shadcn-svelte add`: the requested ones and what the bundled components import, sorted. */
  registry: Component[];
}

function planComponentInstall(
  root: string,
  components: Component[],
  overwrite: boolean,
): ComponentPlan {
  const requested = [...new Set(components)];
  if (requested.length === 0) {
    return { skipped: [], custom: [], registry: [] };
  }

  // `shadcn-svelte add` exits 1 without a `components.json`, after the custom
  // components and their packages are already in. Checked first, so a project
  // without shadcn-svelte is refused whole rather than left half-written.
  if (!existsSync(path.join(root, "components.json"))) {
    throw new MissingShadcnError(
      `Adding ${requested.length > 1 ? "components" : "a component"} (${requested.join(", ")})`,
    );
  }

  const componentsDir = resolveUiDir(root);
  const isPresent = (component: string) =>
    existsSync(path.join(componentsDir, component));

  const skipped = overwrite ? [] : requested.filter(isPresent);
  const toInstall = requested.filter(
    (component) => !skipped.includes(component),
  );

  const customToInstall = new Set(toInstall.filter(isCustomComponent));
  const publicToInstall = new Set(
    toInstall.filter((component) => !isCustomComponent(component)),
  );

  // Dependencies are added only when missing, even under `overwrite`:
  // re-adding `button` because `pagination` was re-added would clobber edits
  // the user never asked to lose.
  for (const component of [...customToInstall]) {
    for (const dependency of customDependencies[component] ?? []) {
      if (isPresent(dependency)) {
        continue;
      }
      if (isCustomComponent(dependency)) {
        customToInstall.add(dependency);
      } else {
        publicToInstall.add(dependency);
      }
    }
  }

  return {
    skipped,
    custom: [...customToInstall].sort(),
    registry: [...publicToInstall].sort(),
  };
}

/**
 * Every reason an install would be refused, checked before it writes
 * anything: copying a bundled component, installing its packages and
 * spawning `shadcn-svelte add` all come after.
 */
async function assertPlanInstallable(
  root: string,
  plan: ComponentPlan,
  runtime: WriteResultRuntime | undefined,
  logger: Logger,
): Promise<void> {
  // `installPackages` keeps an existing @tanstack/table-core whatever its range.
  assertTableCorePackage(root, plan.custom);
  if (plan.custom.includes("data-table-pagination")) {
    assertRegistryPagination(root);
  }
  await assertKnownRegistryItems(root, plan.registry, runtime, logger);
}

export interface AssertComponentsAvailableOptions {
  /** As for `installComponents`: also check the named components that are already present. */
  overwrite?: boolean;
  logger?: Logger;
}

/**
 * The preflight for `installComponents`: throws what it would throw for
 * these components, and changes nothing. `MissingShadcnError` without a
 * `components.json`, `InvalidArgumentError` for a name the style's registry
 * does not list (or a project whose table helpers are a major behind).
 * Components already in the project are not checked, as they are not
 * installed.
 *
 * For a caller with side effects of its own ahead of the install. A pattern
 * creates its collections first, and PocketBase writes each one's migration
 * file as it does, so a component the registry has dropped used to leave a
 * migration (and the bundled components, and their packages) behind a run
 * that then failed. `writeResult` and `installComponents` run the same
 * checks before their first write.
 *
 * A registry that cannot be read (offline, a timeout, an HTTP error) does not
 * fail the preflight: the names go unchecked, a line is logged, and
 * `shadcn-svelte add` reports the problem if it is still there at install
 * time, as it did before there was a preflight. The failure is remembered for
 * 30 seconds so the later checks of the same run neither wait nor repeat it.
 */
export async function assertComponentsAvailable(
  root: string,
  components: Component[],
  options: AssertComponentsAvailableOptions = {},
  runtime?: WriteResultRuntime,
): Promise<void> {
  const plan = planComponentInstall(
    root,
    components,
    options.overwrite ?? false,
  );
  await assertPlanInstallable(root, plan, runtime, getLogger(options));
}

export async function installComponents(
  options: InstallComponentsOptions,
  runtime?: WriteResultRuntime,
): Promise<InstallComponentsResult> {
  const { root, components, overwrite = false } = options;
  const logger = getLogger(options);
  const plan = planComponentInstall(root, components, overwrite);
  await assertPlanInstallable(root, plan, runtime, logger);
  return applyComponentPlan(root, plan, runtime, logger);
}

/** Carries out a plan `assertPlanInstallable` has passed. */
async function applyComponentPlan(
  root: string,
  plan: ComponentPlan,
  runtime: WriteResultRuntime | undefined,
  logger: Logger,
): Promise<InstallComponentsResult> {
  const { skipped, custom: customList, registry: publicList } = plan;
  if (skipped.length > 0) {
    logger.info(`Already present: ${skipped.join(", ")}`);
  }
  if (customList.length === 0 && publicList.length === 0) {
    return { installed: [], skipped, packages: [] };
  }

  const componentsDir = resolveUiDir(root);
  mkdirSync(componentsDir, { recursive: true });

  const installed: string[] = [];
  let packages: string[] = [];
  const shadcnDirs = [path.join(root, "src", "lib"), componentsDir];
  let beforeShadcn: Map<string, string> | undefined;

  // The bundled components carry this repo's style and shadcn-svelte's files
  // the registry's. Whatever reached the project is formatted, whether or not
  // the install got to its end: a package install or `shadcn-svelte add` that
  // fails after the components were copied used to leave them as they came,
  // for the project's `prettier --check` to trip over.
  const formatWritten = () =>
    formatPaths(root, [
      ...new Set([
        ...installed.map((component) => path.join(componentsDir, component)),
        ...(beforeShadcn ? filesWrittenSince(beforeShadcn, shadcnDirs) : []),
      ]),
    ]);

  try {
    if (customList.length > 0) {
      logger.info(`Installing custom components: ${customList.join(", ")}`);
    }
    for (const component of customList) {
      copyCustomComponent(component, componentsDir);
      installed.push(component);
    }

    packages = await installPackages(
      root,
      customNpmPackagesFor(customList),
      runtime,
      logger,
    );

    // `shadcn-svelte add` writes more than the items it is given: each one's
    // registry dependencies too (`command` brings `dialog` and `input-group`),
    // over a copy the project already has, and hooks and utils beside the
    // components. All of it arrives in the registry's style.
    beforeShadcn = publicList.length > 0 ? fileDigests(shadcnDirs) : undefined;

    if (publicList.length > 0) {
      logger.info(
        `Installing shadcn-svelte components: ${publicList.join(", ")}`,
      );
      // shadcn-svelte reads the tsconfig, whose `extends` an install may have pruned.
      await ensureSvelteKitSync(root, runtime, logger);
      // shadcn only records its packages; they are installed below, once any
      // pin it moved backwards is put back.
      const before = readPackageJson(root);
      await executeCommand(
        root,
        "execute",
        [
          "shadcn-svelte",
          "add",
          "--yes",
          "--overwrite",
          "--no-deps-install",
          ...publicList,
        ],
        runtime,
      );
      installed.push(...publicList);
      const after = readPackageJson(root);
      if (before && after && JSON.stringify(before) !== JSON.stringify(after)) {
        const { pkg, restored } = restoreDowngradedDependencies(
          before as DependencyBlocks,
          after as DependencyBlocks,
        );
        if (restored.length > 0) {
          logger.info(
            `Kept ${restored.join(", ")} (shadcn-svelte asked for an older range)`,
          );
          const file = path.join(root, "package.json");
          const indent =
            readFileSync(file, "utf8").match(/^[{]\s*\n([\t ]+)/)?.[1] ?? "\t";
          writeFileSync(file, `${JSON.stringify(pkg, null, indent)}\n`, "utf8");
        }
        const recorded = (pkg: Record<string, unknown>) =>
          new Set(
            DEPENDENCY_BLOCKS.flatMap((block) =>
              Object.keys((pkg[block] as Record<string, string>) ?? {}),
            ),
          );
        const had = recorded(before);
        const added = [...recorded(after)].filter((name) => !had.has(name));
        reconcileFormsnap(root, had, added, logger);
        await executeCommand(root, "install", [], runtime);
      }
    }
  } catch (error) {
    // The install's error is the one to report.
    await formatWritten().catch(() => {});
    throw error;
  }
  await formatWritten();

  const installedList = [...new Set(installed)].sort();
  return { installed: installedList, skipped, packages };
}

export async function writeResult(
  result: Result,
  options: Options,
  runtime?: WriteResultRuntime,
): Promise<Result> {
  const logger = getLogger(options);

  const writtenResult: Result = {
    creates: [],
    modifies: [],
    deletes: [],
    components: [],
    packages: [],
    collections: [],
    collectionPatches: [],
    collectionDrops: [],
  };

  // Before anything is dropped, written or installed: a component that
  // cannot be installed refuses the whole result.
  const componentPlan = planComponentInstall(
    options.root,
    result.components,
    false,
  );
  await assertPlanInstallable(options.root, componentPlan, runtime, logger);

  let dropMigrationCreates: Result["creates"] = [];
  if (result.collectionDrops.length > 0) {
    const { dropCollections } = await import("./collections");
    // PocketBase writes these while the collections drop, after the result
    // was formatted, so they still carry its own style.
    dropMigrationCreates = await Promise.all(
      (await dropCollections(result.collectionDrops, options)).map(
        async (file) => ({
          ...file,
          content: await formatSource(file.content, file.path, options, {
            created: true,
          }),
        }),
      ),
    );
  }

  // A package.json edit lands before the package manager runs, so the install
  // builds on it. Written after, its content (read before the install) would
  // take back every dependency the install just recorded.
  const packageJsonPath = path.resolve(options.root, "package.json");
  const isPackageJson = (file: Result["modifies"][number]) =>
    file.status === "success" &&
    path.resolve(toTargetPath(options.root, file.path)) === packageJsonPath;
  for (const file of result.modifies.filter(isPackageJson)) {
    writeFile(packageJsonPath, file.content);
  }

  const packageInstalls = await installPackages(
    options.root,
    result.packages,
    runtime,
    logger,
  );

  const componentInstalls = await applyComponentPlan(
    options.root,
    componentPlan,
    runtime,
    logger,
  );

  const packageUninstalls = await uninstallPackages(
    options.root,
    result.uninstalls ?? [],
    runtime,
    logger,
  );

  for (const file of [...result.creates, ...dropMigrationCreates]) {
    if (file.status !== "success") {
      // A modifier that could not recognise the file it was asked to edit
      // reports `failed` / `not-found` with a paste-ready remediation snippet.
      // Nothing is written, but the entry has to survive into the result: this
      // loop used to `continue` before pushing, so the entry never reached the
      // caller at all and the snippet was lost. The pattern reported success
      // and simply said nothing about the file it had given up on.
      writtenResult.creates.push({
        ...file,
        path: toRelativePath(options.root, file.path),
      });
      continue;
    }
    const target = toTargetPath(options.root, file.path);
    if (!existsSync(target)) {
      writeFile(target, file.content);
      writtenResult.creates.push({
        ...file,
        path: toRelativePath(options.root, file.path),
      });
      continue;
    }
    // A `written` file is the run's own (a migration PocketBase wrote and
    // `readMigration` formatted), reported even when there is nothing left
    // to write: the CLI lists a new migration from this entry.
    const changed = readFileSync(target, "utf8") !== file.content;
    if (changed) {
      writeFile(target, file.content);
    }
    if (changed || file.written) {
      // The marker is this module's and `readMigration`'s; callers get the
      // entry in the shape it always had.
      const { written: _written, ...reported } = file;
      writtenResult.modifies.push({
        ...reported,
        path: toRelativePath(options.root, file.path),
      });
    }
  }

  for (const file of result.modifies) {
    if (isPackageJson(file)) {
      writtenResult.modifies.push({
        ...file,
        path: toRelativePath(options.root, file.path),
      });
      continue;
    }
    if (file.status !== "success") {
      // Carried through unwritten, so the caller can report the failure. See
      // the note in the creates loop above.
      writtenResult.modifies.push({
        ...file,
        path: toRelativePath(options.root, file.path),
      });
      continue;
    }
    writeFile(toTargetPath(options.root, file.path), file.content);
    writtenResult.modifies.push({
      ...file,
      path: toRelativePath(options.root, file.path),
    });
  }

  for (const file of result.deletes) {
    if (file.status !== "success") {
      writtenResult.deletes.push({
        ...file,
        path: toRelativePath(options.root, file.path),
      });
      continue;
    }
    if (existsSync(toTargetPath(options.root, file.path))) {
      removeFile(toTargetPath(options.root, file.path), options.root);
      writtenResult.deletes.push({
        ...file,
        path: toRelativePath(options.root, file.path),
      });
    }
  }

  return {
    ...result,
    creates: writtenResult.creates,
    modifies: writtenResult.modifies,
    deletes: writtenResult.deletes,
    components: componentInstalls.installed,
    packages: [...new Set([...packageInstalls, ...componentInstalls.packages])],
    ...(packageUninstalls.length > 0 ? { uninstalls: packageUninstalls } : {}),
  };
}
