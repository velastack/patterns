import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type {
  DetectedProviders,
  Features,
  RouteGroups,
} from "../src/core/types";
import { patterns } from "../src/index";
import { detectProviders as detectProvidersIn } from "../src/runtime/providers";

/**
 * Mirror of the CLI's feature detection.
 *
 * Source of truth: `velastack-cli/src/lib/workspace.ts` (`detectFeatures`,
 * `detectUi`, plus the `isAppMode` / `isPaymentsMode` probes in
 * `getWorkspace`). The CLI has no programmatic API, so the rules are
 * duplicated here on purpose: the harness must hand patterns exactly the flags
 * a user's `vela` would, because that is what the stacking cases exercise.
 * Keep the two in sync.
 */
export function detectFeatures(root: string): Features {
  const has = (rel: string) => existsSync(path.join(root, rel));
  const pkg = readPackageJson(path.join(root, "package.json"));
  const hasDep = (name: string) =>
    Boolean(pkg.dependencies?.[name] || pkg.devDependencies?.[name]);

  return {
    auth: has("src/routes/(app)"),
    api: hasApiRoutes(root),
    apiKeys: has("src/routes/api/api-keys") || has("src/routes/(app)/api-keys"),
    // `data/` is also where a self-hosted CMS keeps cms.sqlite, so the
    // PocketBase client has to be there too.
    backend:
      has("data") &&
      (hasDep("pocketbase-sveltekit") || hasDep("@velastack/pocketbase")),
    i18n: has("wuchale.config.js") || hasDep("wuchale"),
    teams: has("src/routes/(app)/teams") || has("src/lib/teams"),
    // Any payments provider; which one is `detectProviders`' job.
    payments: detectProviders(root).providers.payments !== undefined,
    blog: hasDep("mdsvex"),
    contentNegotiation: hasDep("sveltekit-negotiate"),
    cms: hasDep("@velastack/cms"),
    workflows: has("src/lib/server/workflows.ts"),
    // The code page, not src/lib/server/whatsapp.ts, which goes once the
    // PocketBase SDK has WhatsApp.
    whatsapp: has("src/routes/(public)/(auth)/whatsapp"),
    // The cart store every provider's ecommerce files share a path for.
    ecommerce: has("src/lib/cart.svelte.ts"),
    notifications: has("src/lib/server/notifications.ts"),
    subscriptions: has("src/lib/workflows/sync-stripe-subscriptions.ts"),
    orders: has("src/routes/webhooks/stripe/handlers/checkout"),
    email: has("src/lib/server/mail.ts"),
    ui:
      hasComponentsJson(root) && (hasDep("shadcn-svelte") || hasDep("bits-ui"))
        ? "shadcn"
        : "plain",
  };
}

/**
 * Mirror of the CLI's `readComponentsJson(root) !== undefined` (`detectUi`):
 * a components.json that is not a JSON object counts as absent.
 */
function hasComponentsJson(root: string): boolean {
  const file = path.join(root, "components.json");
  if (!existsSync(file)) return false;
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return Boolean(parsed) && typeof parsed === "object";
  } catch {
    return false;
  }
}

/**
 * The providers in use, by capability. Not a mirror: the CLI calls the same
 * function through the package's `detectProviders`, so the two can't drift.
 */
export function detectProviders(root: string): DetectedProviders {
  return detectProvidersIn(root, patterns);
}

/** Mirror of the `routeGroups` the CLI's `getWorkspace` detects. */
export function detectRouteGroups(root: string): RouteGroups {
  const group = (name: string) =>
    existsSync(path.join(root, "src", "routes", name)) ? name : null;
  return { public: group("(public)"), app: group("(app)") };
}

/**
 * Mirror of the CLI's `hasApiRoutes`: the minimal template ships
 * `src/routes/api/README.md`, so only entries besides that README count.
 */
function hasApiRoutes(root: string): boolean {
  const dir = path.join(root, "src", "routes", "api");
  if (!existsSync(dir)) return false;
  return readdirSync(dir).some((entry) => entry !== "README.md");
}

function readPackageJson(file: string): {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
} {
  if (!existsSync(file)) return {};
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Pattern slugs that, once applied, should flip a feature flag on. */
export const SLUG_TO_FEATURE: Partial<Record<string, keyof Features>> = {
  "enable-auth": "auth",
  "enable-auth-remote": "auth",
  "enable-api": "api",
  "enable-api-keys": "apiKeys",
  "enable-backend": "backend",
  "enable-i18n": "i18n",
  "enable-teams": "teams",
  "enable-payments": "payments",
  "enable-blog": "blog",
  "enable-content-negotiation": "contentNegotiation",
  "enable-cms": "cms",
  "enable-workflows": "workflows",
  "enable-whatsapp": "whatsapp",
  "enable-notifications": "notifications",
  "enable-subscriptions": "subscriptions",
  "enable-orders": "orders",
  "enable-email": "email",
};

/**
 * What `detectFeatures` should report once `slug` has been applied.
 *
 * `enable-X` turns X on and `disable-X` turns it off. Patterns that only
 * build on a feature (generators, notifications, subscriptions) assert that
 * their prerequisite is still detected.
 */
export function expectedFeaturesAfter(slug: string): Partial<Features> {
  const enabled = SLUG_TO_FEATURE[slug];
  if (enabled) return { [enabled]: true };

  if (slug.startsWith("disable-")) {
    const feature = SLUG_TO_FEATURE[`enable-${slug.slice("disable-".length)}`];
    if (feature) return { [feature]: false };
  }

  return {};
}

export const ALL_FEATURES_OFF: Features = {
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
  workflows: false,
  whatsapp: false,
  ecommerce: false,
  notifications: false,
  subscriptions: false,
  orders: false,
};
