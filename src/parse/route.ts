import * as changeCase from "change-case";
import { APP_DIR, PUBLIC_DIR } from "../core/constants";
import { InvalidArgumentError } from "../core/errors";
import type { Options } from "../core/types";
import type {
  Model,
  RouteInfo,
  RouteKind,
  ScaffoldFilePaths,
  ScaffoldUrls,
} from "./types";

const ROUTES_ROOT = "src/routes";
const DYNAMIC_PARAM_RE = /\[([^\]]+)\]/g;
const VALID_SEGMENT_RE = /^[a-zA-Z0-9_\-[\]()]+$/;

type RouteOptions = Pick<Options, "features" | "routeGroups">;

/**
 * The group a route lands in when none is given, or null for a project that
 * has no such group. Without `routeGroups` this is the vela layout.
 */
export function defaultGroup({
  features,
  routeGroups,
}: RouteOptions): string | null {
  const groups = routeGroups ?? { public: PUBLIC_DIR, app: APP_DIR };
  return features.auth ? (groups.app ?? groups.public) : groups.public;
}

/**
 * Whether a route is in the group that needs a session (`(app)`), in a
 * project with auth: `protectedRoutes` covers its pages, form actions and
 * endpoints. It does not cover a remote function written there, which is why
 * the generators ask: such a function checks the session itself.
 */
export function isProtectedRoute(
  route: { fileBase: string },
  { features, routeGroups }: RouteOptions,
): boolean {
  const app = (routeGroups ?? { app: APP_DIR }).app;
  return Boolean(
    features.auth && app && route.fileBase.split("/").includes(app),
  );
}

function routeFileBase(group: string | null, route: string): string {
  return [ROUTES_ROOT, group, route].filter(Boolean).join("/");
}

function defaultRouteSegment(model: Model, kind: RouteKind): string {
  return kind === "scaffold"
    ? changeCase.kebabCase(model.pluralDisplayName)
    : changeCase.kebabCase(model.displayName);
}

function stripRouteGroups(filePath: string): string {
  const withoutRoot = filePath.startsWith(`${ROUTES_ROOT}/`)
    ? filePath.slice(ROUTES_ROOT.length + 1)
    : filePath;
  const segments = withoutRoot.split("/").filter((segment) => {
    return !(segment.startsWith("(") && segment.endsWith(")"));
  });
  return `/${segments.join("/")}`;
}

function extractDynamicParams(filePath: string): string[] {
  const params: string[] = [];
  for (const match of filePath.matchAll(DYNAMIC_PARAM_RE)) {
    params.push(match[1]);
  }
  return params;
}

function validateRouteInput(input: string): void {
  if (input.startsWith("/")) {
    throw new InvalidArgumentError(
      `Route must not start with "/". Got: "${input}"`,
    );
  }
  if (input.startsWith(`${ROUTES_ROOT}/`) || input === ROUTES_ROOT) {
    throw new InvalidArgumentError(
      `Route must not start with "${ROUTES_ROOT}/" — paths are rooted there automatically. Got: "${input}"`,
    );
  }
  const segments = input.split("/");
  for (const segment of segments) {
    if (segment.length === 0) {
      throw new InvalidArgumentError(
        `Route must not contain empty segments. Got: "${input}"`,
      );
    }
    if (segment === "." || segment === "..") {
      throw new InvalidArgumentError(
        `Route must not contain "." or ".." segments. Got: "${input}"`,
      );
    }
    if (segment.startsWith("_")) {
      throw new InvalidArgumentError(
        `Route segments must not start with underscore. Got: "${segment}"`,
      );
    }
    if (!VALID_SEGMENT_RE.test(segment)) {
      throw new InvalidArgumentError(
        `Route segment "${segment}" contains invalid characters. Allowed: letters, digits, underscore, dash, brackets, parentheses.`,
      );
    }
  }
}

function hasRouteGroup(input: string): boolean {
  return input
    .split("/")
    .some((segment) => segment.startsWith("(") && segment.endsWith(")"));
}

export function parseRoute(
  routeInput: string | undefined,
  model: Model,
  options: RouteOptions,
  kind: RouteKind,
): RouteInfo {
  if (routeInput === undefined || routeInput === "") {
    const segment = defaultRouteSegment(model, kind);
    const fileBase = routeFileBase(defaultGroup(options), segment);
    return {
      fileBase,
      urlBase: stripRouteGroups(fileBase),
      dynamicParams: extractDynamicParams(fileBase),
    };
  }

  validateRouteInput(routeInput);

  const fileBase = routeFileBase(
    hasRouteGroup(routeInput) ? null : defaultGroup(options),
    routeInput,
  );

  return {
    fileBase,
    urlBase: stripRouteGroups(fileBase),
    dynamicParams: extractDynamicParams(fileBase),
  };
}

export function scaffoldFilePaths(route: RouteInfo): ScaffoldFilePaths {
  return {
    list: route.fileBase,
    new: `${route.fileBase}/new`,
    show: `${route.fileBase}/[id]`,
    edit: `${route.fileBase}/[id]/edit`,
  };
}

export function scaffoldUrls(route: RouteInfo): ScaffoldUrls {
  return {
    list: route.urlBase,
    new: `${route.urlBase}/new`,
    show: `${route.urlBase}/[id]`,
    edit: `${route.urlBase}/[id]/edit`,
  };
}
