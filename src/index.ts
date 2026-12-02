import packageJson from "../package.json";
import type { AssertComponentsAvailableOptions } from "./runtime/write-result";
import type {
  ApplyBaseColorOptions,
  ApplyColorsResult,
  ApplyThemeOptions,
  Component,
  DetectedProviders,
  InstallComponentsOptions,
  InstallComponentsResult,
  ListComponentsOptions,
  ListComponentsResult,
  SwitchStyleOptions,
  SwitchStyleResult,
  WriteResultRuntime,
} from "./core/types";
import type { EnvVarSpec } from "./runtime/env-vars-file";
import type {
  ModifyEnvVarsResult,
  UnmodifyEnvVarsResult,
} from "./runtime/env-vars";
import type {
  OverrideValue,
  PackageJsonEditResult,
} from "./runtime/package-imports";
export {
  InvalidArgumentError,
  MissingShadcnError,
  RegistryUnavailableError,
} from "./core/errors";
export type {
  ApplyBaseColorOptions,
  ApplyColorsResult,
  ApplyThemeOptions,
  Component,
  DetectedProviders,
  ExecuteCommand,
  FeatureFlag,
  ExecuteCommandOptions,
  File,
  InstallComponentsOptions,
  InstallComponentsResult,
  ListComponentsOptions,
  ListComponentsResult,
  ModifyOutcome,
  Options,
  Package,
  Pattern,
  Provider,
  ProviderEnvVar,
  ProviderMarker,
  RegistryItem,
  Requires,
  SwitchStyleOptions,
  SwitchStyleResult,
  WriteResultRuntime,
} from "./core/types";
export {
  isLibSpecifier,
  libAliasPath,
  libModule,
  libSpecifier,
} from "./runtime/lib-specifier";
export {
  ENV_DECL_CANDIDATES,
  envVarEntry,
  envVarsFile,
  type EnvVarSpec,
} from "./runtime/env-vars-file";
export type { ModifyEnvVarsResult, UnmodifyEnvVarsResult };
export type { AssertComponentsAvailableOptions };
export type { OverrideValue, PackageJsonEditResult };
export {
  ADAPTER_NODE,
  ADAPTER_STATIC,
  FLASH,
  FORMSNAP,
  LEGACY_POCKETBASE_TYPES,
  NEGOTIATE,
  POCKETBASE_BIN_ENV,
  POCKETBASE_TYPES,
  SUPERFORMS,
  SUPERFORMS_VERSION,
  VELASTACK_CMS,
  VELASTACK_KIT,
  VELASTACK_POCKETBASE,
} from "./core/constants";
export {
  NODE_FLOOR,
  VERSIONS,
  VERSION_HOLDS,
  VERSION_TRACKS,
  spec,
} from "./core/versions";
export {
  capabilityName,
  providerEnvVars,
  providerFromArgv,
  providerMarkers,
  resolveProvider,
  unknownProviderMessage,
} from "./core/providers";
export { FIELD_SYNTAX_HELP } from "./parse/syntax";
export { RULES_MODES, type RulesMode } from "./core/shared";
export {
  blockingFeatures,
  unmetRequirements,
  type RequirementsContext,
  type Unmet,
} from "./core/requires";
import generateForm from "./patterns/generate/form";
import generateFormRemote from "./patterns/generate/form-remote";
import generateMigration from "./patterns/generate/migration";
import generateResource from "./patterns/generate/resource";
import generateScaffold from "./patterns/generate/scaffold";
import generateScaffoldRemote from "./patterns/generate/scaffold-remote";
import generateSchema from "./patterns/generate/schema";
import generateShop from "./patterns/generate/shop";
import generateWorkflow from "./patterns/generate/workflow";
import generateMailer from "./patterns/generate/mailer";
import enableAi from "./patterns/enable/ai";
import enableAnalytics from "./patterns/enable/analytics";
import enableAuth from "./patterns/enable/auth";
import enableOg from "./patterns/enable/og";
import enableAuthRemote from "./patterns/enable/auth-remote";
import enableApi from "./patterns/enable/api";
import enableApiKeys from "./patterns/enable/api-keys";
import enableBackend from "./patterns/enable/backend";
import enableBlog from "./patterns/enable/blog";
import enableCms from "./patterns/enable/cms";
import enableContentNegotiation from "./patterns/enable/content-negotiation";
import enableI18n from "./patterns/enable/i18n";
import enableNotifications from "./patterns/enable/notifications";
import enablePayments from "./patterns/enable/payments";
import enableEcommerce from "./patterns/enable/ecommerce";
import enableEmail from "./patterns/enable/email";
import enableSubscriptions from "./patterns/enable/subscriptions";
import enableOrders from "./patterns/enable/orders";
import enableTeams from "./patterns/enable/teams";
import enableWhatsapp from "./patterns/enable/whatsapp";
import enableWorkflows from "./patterns/enable/workflows";
import destroySchema from "./patterns/destroy/schema";
import destroyForm from "./patterns/destroy/form";
import destroyResource from "./patterns/destroy/resource";
import destroyScaffold from "./patterns/destroy/scaffold";
import destroyShop from "./patterns/destroy/shop";
import disableAi from "./patterns/disable/ai";
import disableAnalytics from "./patterns/disable/analytics";
import disableOg from "./patterns/disable/og";
import disableApi from "./patterns/disable/api";
import disableApiKeys from "./patterns/disable/api-keys";
import disableAuth from "./patterns/disable/auth";
import disableBackend from "./patterns/disable/backend";
import disableContentNegotiation from "./patterns/disable/content-negotiation";
import disableEmail from "./patterns/disable/email";
import disableI18n from "./patterns/disable/i18n";
import disableNotifications from "./patterns/disable/notifications";
import disableTeams from "./patterns/disable/teams";
import disablePayments from "./patterns/disable/payments";
import disableEcommerce from "./patterns/disable/ecommerce";
import disableSubscriptions from "./patterns/disable/subscriptions";
import disableOrders from "./patterns/disable/orders";
import disableWhatsapp from "./patterns/disable/whatsapp";

export const version = packageJson.version;

export const patterns = [
  generateForm,
  generateFormRemote,
  generateMigration,
  generateSchema,
  generateWorkflow,
  generateMailer,
  generateResource,
  generateScaffold,
  generateScaffoldRemote,
  generateShop,
  enableAi,
  enableAnalytics,
  enableOg,
  enableAuth,
  enableAuthRemote,
  enableApi,
  enableApiKeys,
  enableBackend,
  enableBlog,
  enableCms,
  enableContentNegotiation,
  enableI18n,
  enableNotifications,
  enablePayments,
  enableEcommerce,
  enableEmail,
  enableSubscriptions,
  enableOrders,
  enableTeams,
  enableWhatsapp,
  enableWorkflows,
  destroySchema,
  destroyForm,
  destroyResource,
  destroyScaffold,
  destroyShop,
  disableAi,
  disableAnalytics,
  disableOg,
  disableApi,
  disableApiKeys,
  disableAuth,
  disableBackend,
  disableContentNegotiation,
  disableEmail,
  disableI18n,
  disableNotifications,
  disableTeams,
  disablePayments,
  disableEcommerce,
  disableSubscriptions,
  disableOrders,
  disableWhatsapp,
];

type PatternEntry = (typeof patterns)[number];

export type Slug = PatternEntry["slug"];
export type Category = PatternEntry["category"];

export const bySlug = Object.fromEntries(
  patterns.map((pattern) => [pattern.slug, pattern]),
) as Record<Slug, PatternEntry>;

export const byCategory = patterns.reduce(
  (acc, pattern) => {
    const category = pattern.category;
    acc[category] ??= [];
    acc[category].push(pattern);
    return acc;
  },
  {} as Record<Category, PatternEntry[]>,
);

/**
 * Installs shadcn-svelte items and the components this package ships
 * (`data-table`, `multiselect`, `geopoint`, ...) into a project, pulling in
 * the shadcn and npm dependencies they need. Node-only: the runtime is loaded
 * on the first call so this entry stays importable in the browser preview.
 */
export async function installComponents(
  options: InstallComponentsOptions,
  runtime?: WriteResultRuntime,
): Promise<InstallComponentsResult> {
  const { installComponents: run } = await import("./runtime/write-result");
  return run(options, runtime);
}

/**
 * The preflight for `installComponents`: throws what it would throw for these
 * components (`MissingShadcnError`, or `InvalidArgumentError` for a name the
 * style's registry does not list) and changes nothing. For a caller with side
 * effects of its own ahead of the install; a pattern that lists components
 * and creates collections runs it first. A registry that cannot be read is not an error
 * here: the names go unchecked and the install reports it. Node-only, loaded
 * on first call like `installComponents`.
 */
export async function assertComponentsAvailable(
  root: string,
  components: Component[],
  options: AssertComponentsAvailableOptions = {},
  runtime?: WriteResultRuntime,
): Promise<void> {
  const { assertComponentsAvailable: run } =
    await import("./runtime/write-result");
  return run(root, components, options, runtime);
}

/**
 * What a project has installed, what this package can copy in, and what the
 * configured style's registry offers. Node-only, loaded on first call like
 * `installComponents`.
 */
export async function listComponents(
  options: ListComponentsOptions,
  runtime?: WriteResultRuntime,
): Promise<ListComponentsResult> {
  const { listComponents: run } = await import("./runtime/ui");
  return run(options, runtime);
}

/** Moves a project to another shadcn-svelte style, re-adding its registry components. */
export async function switchStyle(
  options: SwitchStyleOptions,
  runtime?: WriteResultRuntime,
): Promise<SwitchStyleResult> {
  const { switchStyle: run } = await import("./runtime/ui");
  return run(options, runtime);
}

/** Sets the base palette through `shadcn-svelte apply`. */
export async function applyBaseColor(
  options: ApplyBaseColorOptions,
  runtime?: WriteResultRuntime,
): Promise<ApplyColorsResult> {
  const { applyBaseColor: run } = await import("./runtime/ui");
  return run(options, runtime);
}

/** Sets the accent color through `shadcn-svelte apply`, keeping the base palette. */
export async function applyTheme(
  options: ApplyThemeOptions,
  runtime?: WriteResultRuntime,
): Promise<ApplyColorsResult> {
  const { applyTheme: run } = await import("./runtime/ui");
  return run(options, runtime);
}

/**
 * The provider in use for each capability (`{ payments: "stripe" }`), read
 * from what each registered provider leaves in the project. Node-only, loaded
 * on first call like `installComponents`.
 */
export async function detectProviders(
  root: string,
): Promise<DetectedProviders> {
  const { detectProviders: run } = await import("./runtime/providers");
  return run(root, patterns);
}

/*
 * Project-file editors the CLI's `bless` and `migrate sveltekit-3` share with
 * the patterns. Node-only, so each loads its module on first call (like
 * `installComponents`) and the entry stays importable in the browser
 * preview; the module functions themselves are synchronous.
 */

/**
 * Declare `specs` in `src/env.ts` (or `src/env.js`); existing entries are
 * never touched. Without a declaration file, `create` holds a new
 * `src/env.ts` for the caller to write. An edited file is saved in place and
 * reported in `modify`; one that can't be edited safely fails with the
 * entries to paste.
 */
export async function modifyEnvVars(
  root: string,
  specs: EnvVarSpec[],
): Promise<ModifyEnvVarsResult> {
  const { modifyEnvVars: run } = await import("./runtime/env-vars");
  return run(root, specs);
}

/**
 * Remove the declarations of `names` from `src/env.ts`. `deleted` means only
 * the import and an empty `variables` are left (the emptied file is saved;
 * delete it).
 */
export async function unmodifyEnvVars(
  root: string,
  names: string[],
): Promise<UnmodifyEnvVarsResult> {
  const { unmodifyEnvVars: run } = await import("./runtime/env-vars");
  return run(root, names);
}

/** Add missing package.json `imports` entries; never overwrites a different value. */
export async function ensurePackageImports(
  root: string,
  entries: Record<string, string>,
): Promise<PackageJsonEditResult> {
  const { ensurePackageImports: run } =
    await import("./runtime/package-imports");
  return run(root, entries);
}

/**
 * Remove package.json `imports` keys (only those still equal to `expected`,
 * when given), dropping an `imports` left empty.
 */
export async function removePackageImports(
  root: string,
  keys: string[],
  expected?: Record<string, string>,
): Promise<PackageJsonEditResult> {
  const { removePackageImports: run } =
    await import("./runtime/package-imports");
  return run(root, keys, expected);
}

/** Deep-merge package.json `overrides`; never overwrites a different version. */
export async function ensurePackageOverrides(
  root: string,
  overrides: Record<string, OverrideValue>,
): Promise<PackageJsonEditResult> {
  const { ensurePackageOverrides: run } =
    await import("./runtime/package-imports");
  return run(root, overrides);
}
