import type { Collection } from "../parse/types";
import type { Logger } from "./logger";

export interface Features {
  auth: boolean;
  api: boolean;
  apiKeys: boolean;
  backend: boolean;
  i18n: boolean;
  teams: boolean;
  payments: boolean;
  blog: boolean;
  contentNegotiation: boolean;
  cms: boolean;
  /**
   * The workflow runtime (`src/lib/server/workflows.ts`). Part of the base
   * template since vela 0.13, so only projects created before then lack it;
   * optional so the `requires` of older patterns need not mention it.
   */
  workflows?: boolean;
  /**
   * WhatsApp sign-in on the auth pages (`enable-whatsapp`). Optional so the
   * `requires` of patterns need not mention it.
   */
  whatsapp?: boolean;
  /**
   * A cart (`src/lib/cart.svelte.ts`, from `enable-ecommerce`). Optional so
   * the `requires` of patterns need not mention it.
   */
  ecommerce?: boolean;
  /**
   * In-app notifications (`src/lib/server/notifications.ts`, from
   * `enable-notifications`). Optional so the `requires` of patterns need not
   * mention it.
   */
  notifications?: boolean;
  /**
   * Stripe subscriptions (`enable-subscriptions`), detected by its sync
   * workflow. Optional so the `requires` of patterns need not mention it.
   */
  subscriptions?: boolean;
  /**
   * Orders recorded from Stripe Checkout (`enable-orders`), detected by its
   * webhook handlers. Optional so the `requires` of patterns need not mention it.
   */
  orders?: boolean;
  /**
   * Outgoing email (`src/lib/server/mail.ts`, from `enable-email`). Optional
   * so the `requires` of patterns need not mention it.
   */
  email?: boolean;
  /**
   * The component kit the project has: `shadcn` is shadcn-svelte (a
   * `components.json` plus the package), `plain` is neither. Detected by the
   * caller; optional so the `requires` of patterns need not mention it, and
   * absent means `shadcn`, which is every project `vela create` makes.
   */
  ui?: "shadcn" | "plain";
}

/** A feature that is on or off; `ui` is a value, not a flag. */
export type FeatureFlag = Exclude<keyof Features, "ui">;

/**
 * The route groups a project has, as directory names under `src/routes`.
 * `null` means the project has no such group, so routes that would default
 * into it go directly under `src/routes` (a SvelteKit project vela did not
 * create).
 */
export interface RouteGroups {
  public: string | null;
  app: string | null;
}

export interface Options {
  argv: string[];
  env: "runtime" | "preview";
  root: string;
  features: Features;
  /**
   * Where default routes go. Detected by the caller; absent means the vela
   * layout, `(public)` and `(app)`.
   */
  routeGroups?: RouteGroups;
  /**
   * Reads the live collection schema. Required when `env` is `"runtime"`.
   *
   * Injected by the caller (`vela`) rather than resolved here, because reading
   * the schema may mean spawning a throwaway PocketBase, and only the CLI owns
   * that. Keeps this package free of process-spawning dependencies.
   */
  getCollections?: () => Promise<Collection[]>;
  /**
   * Pattern-specific named inputs (separate from positional argv).
   *
   * Conventional keys consumed by built-in patterns:
   * - `route` (string): override the default SvelteKit route for generators that
   *   produce pages. Format: `(group)/segment[/segment]*` (route group required;
   *   if omitted, the auth-aware default group from `routeGroups` is
   *   prepended). Dynamic segments like `[team_id]` are recognized and threaded into generated href/redirect
   *   expressions and test placeholders.
   * - `destructive` (boolean): consent flag for destroy patterns to perform
   *   filesystem and collection deletions.
   * - `variant` (string): selects an alternate template under `variants/`.
   * - `ui` (`"shadcn" | "plain"`): markup the form generators and
   *   enable-i18n's language select emit. `plain` is native elements with no
   *   components or classes, for projects without shadcn-svelte. Defaults to
   *   `features.ui`, then `shadcn`.
   * - `flash` (boolean): whether the project has `sveltekit-flash-message`
   *   wired up. When false, form actions report through superforms'
   *   `message()` instead. Defaults to true.
   * - `serverTests` (boolean): whether the project has the `vela test:server`
   *   harness. When false, the form generators and enable-ai generate no
   *   `server.test.ts`. Defaults to true.
   * - `metaTags` (boolean): whether the project has `svelte-meta-tags`. When
   *   false, enable-content-negotiation leaves out the demo page's meta tags
   *   loader. Defaults to true.
   * - `server` (boolean): whether the app runs as a Node server, which is what
   *   enable-cms needs to host its backend. Defaults to `features.backend`.
   * - `provider` (string): for patterns that declare `providers`, the id of
   *   the one to generate. Falls back to `--provider <id>` in `argv`.
   * - `providerEnv` (Record<string, string>): values the CLI collected for
   *   the chosen provider's `env` keys, written to `.env` by the pattern.
   * - `rules` (`"auth" | "owner" | "superuser"`): the API rules of a
   *   collection a generator creates. `auth` lets every signed-in user read
   *   and write, `owner` only the user a relation path leads to (an error
   *   when there is none), `superuser` nobody but the server's superuser
   *   client. Unset: `owner` when a path exists and `auth` otherwise, or
   *   `superuser` in a project without auth. An error when the generator
   *   creates no collection.
   */
  input: Record<string, any>;
  /**
   * The provider in use per capability (`{ payments: "stripe" }`), as
   * `detectProviders` reads it from the project. Detected by the caller;
   * absent in preview and in callers that predate it.
   */
  providers?: Partial<Record<string, string>>;
  logger?: Logger;
}

export type Component = string;

/**
 * An npm install spec: either a bare name (`wuchale`, `@wuchale/svelte`) or a
 * name with a range (`wuchale@^0.26.3`). Ranges pin what a pattern installs;
 * without one, `npm install` resolves to whatever is latest at run time.
 */
export type Package = string;

/**
 * `execute` runs a package's bin wherever the package manager finds it,
 * downloading it when the project does not have it (`npx`, `pnpm dlx`).
 * `execute-local` runs a bin the project has installed (`npx`, `pnpm exec`):
 * for a tool whose config imports its own package from the project.
 */
export type PackageManagerOperation =
  "execute" | "execute-local" | "install" | "uninstall";

export interface ExecuteCommandOptions {
  /**
   * Save the exact version installed rather than a range (`--save-exact`,
   * or the package manager's equivalent). Set for specs that name one version.
   */
  exact?: boolean;
}

/** `options` is passed only when set, so a seam may ignore it. */
export type ExecuteCommand = (
  cwd: string,
  operation: PackageManagerOperation,
  args: string[],
  options?: ExecuteCommandOptions,
) => Promise<void>;

/**
 * The seams for anything that leaves the process: the package-manager spawn
 * and the HTTP client the shadcn-svelte registry is read with.
 */
export interface WriteResultRuntime {
  executeCommand?: ExecuteCommand;
  fetch?: typeof fetch;
}

export interface InstallComponentsOptions {
  /** Project root: holds `package.json` and `components.json`. */
  root: string;
  /**
   * shadcn-svelte item names and/or the components this package ships
   * (`data-table`, `multiselect`, `geopoint`, ...).
   */
  components: Component[];
  /**
   * Re-add the named components even when their directory exists. Applies to
   * the named components only; the dependencies they pull in are still
   * installed only when missing.
   */
  overwrite?: boolean;
  logger?: Logger;
}

export interface InstallComponentsResult {
  /** Written this run: requested components plus the dependencies they pulled in, sorted. */
  installed: Component[];
  /** Requested but left alone because the directory already existed; empty with `overwrite`. */
  skipped: Component[];
  /** npm specs installed for the custom components, in install order. */
  packages: Package[];
}

/** One entry of a style's registry index (`/registry/styles/<style>/index.json`). */
export interface RegistryItem {
  name: string;
  /** `registry:ui`, `registry:block`, `registry:hook`, `registry:lib`, `registry:font`, ... */
  type: string;
}

export interface ListComponentsOptions {
  root: string;
}

export interface ListComponentsResult {
  /** The style `components.json` names (shadcn-svelte's default when it names none). */
  style: string;
  /** Directories under the project's ui directory, sorted. */
  installed: Component[];
  /** The components this package ships (`data-table`, `multiselect`, ...), sorted. */
  custom: Component[];
  /** Every item the style's registry index lists; empty when the registry could not be read. */
  registry: RegistryItem[];
  /** Why `registry` is empty, when the registry could not be read. */
  registryUnavailable?: string;
}

export interface SwitchStyleOptions {
  root: string;
  /** One of shadcn-svelte's styles: `nova`, `vega`, `maia`, ... */
  style: string;
  /**
   * Also apply the style's preset font (fontsource import, `--font-sans`,
   * `html { @apply font-sans }`), which is most of what makes a style look
   * as designed. Defaults to true.
   */
  font?: boolean;
  /**
   * Called with the components about to be re-added from the new style's
   * registry, before anything is written; return false to abort.
   */
  confirm?: (components: Component[]) => Promise<boolean> | boolean;
  logger?: Logger;
}

export interface SwitchStyleResult {
  /** `unchanged` when the project already had the style, `cancelled` when `confirm` said no. */
  status: "switched" | "unchanged" | "cancelled";
  style: string;
  /** Registry components re-added from the new style, sorted. */
  reinstalled: Component[];
  /** Relative paths written this run. */
  filesModified: string[];
  /** Packages that appeared in `package.json` this run (the preset font). */
  packages: Package[];
  /** Things worth a look afterwards, such as a previous font import left in the stylesheet. */
  hints: string[];
}

export interface ApplyBaseColorOptions {
  root: string;
  /** One of shadcn-svelte's base colors: `neutral`, `stone`, `zinc`, `mauve`, `olive`, `mist`, `taupe`. */
  color: string;
}

export interface ApplyThemeOptions {
  root: string;
  /** A base color or an accent (`blue`, `rose`, `emerald`, ...). */
  theme: string;
}

export interface ApplyColorsResult {
  /** What `components.json` records after the run. */
  baseColor: string;
  /** The accent applied to the tokens; the base color itself for `applyBaseColor`. */
  theme: string;
  /** Relative paths written this run. */
  filesModified: string[];
}

export interface Example {
  command: string;
  description: string;
}

export interface CollectionFieldSpec {
  name: string;
  type: string;
  required?: boolean;
  /** PocketBase collection id for relation fields (runtime). Preview may use the related collection name as a readable stand-in. */
  collectionId?: string;
  maxSelect?: number;
  minSelect?: number;
  values?: string[];
  onCreate?: boolean;
  onUpdate?: boolean;
  primaryKey?: boolean;
  /** PocketBase's own field, such as a collection's `id`. */
  system?: boolean;
  cascadeDelete?: boolean;
  pattern?: string;
  min?: number;
  max?: number;
  autogeneratePattern?: string;
  exceptDomains?: null;
  onlyDomains?: null;
}

export interface CollectionSpec {
  name: string;
  type: "base" | "auth" | "view";
  listRule?: string | null;
  viewRule?: string | null;
  createRule?: string | null;
  updateRule?: string | null;
  deleteRule?: string | null;
  fields: CollectionFieldSpec[];
  /** View collection SQL (PocketBase). */
  viewQuery?: string;
  indexes?: string[];
}

/**
 * PocketBase rule fields applied in order after collections exist.
 * Use when create-time rules fail validation (e.g. cross-collection references)
 * or when rules must be layered after related collections are present.
 */
export interface CollectionRulesPatch {
  collectionName: string;
  listRule?: string | null;
  viewRule?: string | null;
  createRule?: string | null;
  updateRule?: string | null;
  deleteRule?: string | null;
}

export type FieldChange =
  | { op: "add"; field: CollectionFieldSpec }
  | { op: "remove"; fieldName: string }
  | { op: "rename"; from: string; to: string };

export interface CollectionFieldsPatch {
  collectionName: string;
  changes: FieldChange[];
  /** `CREATE INDEX` statements to add to the ones the collection has. */
  indexes?: string[];
}

export interface CollectionDropSpec {
  name: string;
  exists: boolean;
  rowCount: number;
}

export interface Result {
  creates: File[];
  modifies: File[];
  deletes: File[];
  components: Component[];
  packages: Package[];
  collections: CollectionSpec[];
  collectionPatches: CollectionFieldsPatch[];
  collectionDrops: CollectionDropSpec[];
  /**
   * Packages to remove from the project. Only names `package.json` records
   * are uninstalled, so a disable pattern can list what its enable pattern
   * added without checking first.
   */
  uninstalls?: Package[];
  /**
   * Things the user has to know about what was generated and could not tell
   * from the file list, one sentence each, for the caller to print with the
   * result: a collection only the superuser client can reach, for instance.
   */
  notes?: string[];
}

/** One `.env` key a provider needs; the CLI prompts for it and the pattern writes it. */
export interface ProviderEnvVar {
  /** The `.env` key, e.g. `PUBLIC_PLAUSIBLE_DOMAIN`. */
  key: string;
  /** Prompt label shown by the CLI. */
  label: string;
  /** What `src/env.ts` says the variable is for; the label when absent. */
  description?: string;
  /** Prompt hint only; never written to `.env`. */
  placeholder?: string;
  /** Written to `.env` when the user supplies nothing. */
  default?: string;
  /**
   * An API key or other credential: the CLI prompts for it without echoing
   * it back. Written to `.env` like any other value.
   */
  secret?: boolean;
  /**
   * Read in the browser: declared `public: true` in `src/env.ts`, so it is
   * imported from `$app/env/public`. SvelteKit 3 goes by this declaration,
   * not by a `PUBLIC_` prefix.
   */
  public?: boolean;
  /**
   * The CLI refuses a blank value for it. The pattern still writes whatever
   * it is handed.
   */
  required?: boolean;
}

/**
 * Something only one provider leaves in a project, so the provider in use can
 * be read back from disk instead of being recorded anywhere: a name declared
 * in `src/env.ts`, an app-relative path, or a `package.json` dependency.
 */
export type ProviderMarker =
  { env: string } | { path: string } | { dependency: string };

/**
 * One implementation of a capability the user picks with `--provider <id>`:
 * `vela enable analytics --provider plausible`. `id` is the stable CLI value,
 * `label` the friendly name shown in prompts.
 */
export interface Provider {
  id: string;
  label: string;
  env?: ProviderEnvVar[];
  /**
   * Any one present means this provider is in use. Defaults to the first
   * `env` key's declaration in `src/env.ts`.
   */
  markers?: ProviderMarker[];
  /** Prerequisites when this provider is chosen, on top of the pattern's own. */
  requires?: Partial<Requires>;
}

/** The providers `detectProviders` found in a project, by capability. */
export interface DetectedProviders {
  /** `{ payments: "stripe", analytics: "plausible" }` */
  providers: Record<string, string>;
  /** Capabilities where more than one provider's markers are present. */
  ambiguous: { capability: string; ids: string[] }[];
}

/**
 * What a pattern needs before it can run. A `true` feature is required;
 * `false` only means "not required". `providers` narrows a capability to the
 * providers the pattern supports: `{ payments: ["stripe"] }`.
 */
export interface Requires extends Features {
  providers?: Partial<Record<string, string[]>>;
}

export interface Pattern {
  version: string;
  slug: string;
  source: string;
  plan: "open" | "pro" | "agency";
  title: string;
  /** The pattern's docs page as a path under velastack.dev/docs, e.g. `/enable/auth`. */
  docs: string;
  summary: string;

  requires: Requires;

  // Categories and tags for browsing patterns on the website.
  category: string;
  tags: string[];

  // Example command for the pattern. This is used to generate the command for the pattern.
  command: {
    raw: string;
    base: string;
    argv: string[];
  };

  examples: Example[];

  tests: number;

  // The baseline project that the pattern is based on.
  baseline: "sv" | "velastack" | "velastack-auth";

  // Optional named alternates that override files in creates/. Selected via options.input.variant.
  variants?: string[];

  // Optional provider implementations the user picks one of, in prompt order.
  // Selected via options.input.provider; see core/providers.ts.
  providers?: Provider[];

  // The capability whose detected provider this pattern takes instead of
  // asking for one: `"payments"` for a pattern built on enable-payments.
  inheritsProvider?: string;

  /**
   * Features that must be off before this pattern runs, because their code
   * depends on what it removes: `disable-payments` is blocked by `ecommerce`,
   * whose cart imports the payments client. `blockingFeatures` lists the
   * ones a project has on; the CLI refuses and names the disable to run first.
   */
  blockedBy?: FeatureFlag[];

  // The main generator function for the pattern.
  generate: (options: Options) => Promise<Result>;
}

export type FileStatus = "success" | "failed" | "not-found";

export interface File {
  path: string;
  language: string;
  content: string;
  status: FileStatus;
  message?: string;
  /**
   * This run has already put the content on disk: a migration PocketBase
   * wrote, which `readMigration` formatted in place. `writeResult` does not
   * write it again, and reports it among the modifies as it did when it was
   * the one to format it.
   */
  written?: boolean;
}

export type ModifyOutcome =
  | { status: "success"; changed: boolean }
  | { status: "failed"; message: string }
  | { status: "not-found"; message: string };
