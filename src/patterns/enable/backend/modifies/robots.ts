import fs from "node:fs";
import type { ModifyOutcome } from "../../../../core/types";

/**
 * The backend serves PocketBase's admin UI under /admin/, and a crawler
 * fetches it unless robots.txt says not to. The minimal template ships the
 * rule; a static project gains it here, with the backend.
 */
const ADMIN_RULE = "Disallow: /admin/";
const ALLOW_ALL_RULE = "Disallow:";

// The comment the templates put above each form of the file.
const ALLOW_ALL_COMMENT = "# allow crawling everything by default";
const ADMIN_COMMENT = "# allow crawling everything but the PocketBase admin UI";

const isUserAgent = (line: string) => /^\s*user-agent\s*:/i.test(line);
const isWildcardAgent = (line: string) =>
  /^\s*user-agent\s*:\s*\*\s*(#.*)?$/i.test(line);
const isRule = (line: string) => /^\s*(dis)?allow\s*:/i.test(line);
const disallowed = (line: string) =>
  /^\s*disallow\s*:\s*([^\s#]*)/i.exec(line)?.[1];

/**
 * The rule lines of the `User-agent: *` group, as indexes into `lines`:
 * `agent` is the last `User-agent` line that opens the group, `rules` the
 * Allow and Disallow lines under it.
 */
function wildcardGroup(lines: string[]) {
  const start = lines.findIndex(isWildcardAgent);
  if (start === -1) return null;
  // A group may open with several User-agent lines.
  let agent = start;
  while (agent + 1 < lines.length && isUserAgent(lines[agent + 1])) agent++;
  const rules: number[] = [];
  for (let i = agent + 1; i < lines.length; i++) {
    if (isUserAgent(lines[i])) break;
    if (isRule(lines[i])) rules.push(i);
  }
  return { agent, rules };
}

/** Swaps the template's comment for the one that matches the new rule. */
function swapComment(lines: string[], from: string, to: string) {
  const at = lines.findIndex((line) => line.trim() === from);
  if (at !== -1) lines[at] = to;
}

function write(filePath: string, original: string, lines: string[]) {
  const next = lines.join("\n");
  if (next === original) return { status: "success", changed: false } as const;
  fs.writeFileSync(filePath, next, "utf8");
  return { status: "success", changed: true } as const;
}

/**
 * Adds `Disallow: /admin/` for every crawler. A project with no static
 * robots.txt is left alone: it may have none on purpose, or serve one from a
 * route.
 */
export function modifyRobots(robotsPath: string): ModifyOutcome {
  if (!fs.existsSync(robotsPath)) return { status: "success", changed: false };

  const original = fs.readFileSync(robotsPath, "utf8");
  const lines = original.split("\n");
  const group = wildcardGroup(lines);

  if (!group) {
    // After a blank line, unless the file is empty.
    const body = original.trimEnd();
    const next = `${body ? `${body}\n\n` : ""}User-agent: *\n${ADMIN_RULE}\n`;
    fs.writeFileSync(robotsPath, next, "utf8");
    return { status: "success", changed: true };
  }

  const paths = group.rules.map((i) => disallowed(lines[i]));
  // Already kept out of /admin/, or out of the whole site.
  if (paths.some((p) => p === "/admin/" || p === "/admin" || p === "/")) {
    return { status: "success", changed: false };
  }

  // The template's "allow everything" is an empty Disallow: the rule takes
  // its place. Any other group keeps its rules and gains this one first.
  const allowAll = group.rules.find((i) => disallowed(lines[i]) === "");
  if (allowAll !== undefined) {
    lines[allowAll] = ADMIN_RULE;
    swapComment(lines, ALLOW_ALL_COMMENT, ADMIN_COMMENT);
  } else {
    lines.splice(group.agent + 1, 0, ADMIN_RULE);
  }

  return write(robotsPath, original, lines);
}

/** Takes the rule back out; a group it was alone in allows everything again. */
export function unmodifyRobots(robotsPath: string): ModifyOutcome {
  if (!fs.existsSync(robotsPath)) return { status: "success", changed: false };

  const original = fs.readFileSync(robotsPath, "utf8");
  const lines = original.split("\n");
  const group = wildcardGroup(lines);
  if (!group) return { status: "success", changed: false };

  const admin = group.rules.find((i) => {
    const p = disallowed(lines[i]);
    return p === "/admin/" || p === "/admin";
  });
  if (admin === undefined) return { status: "success", changed: false };

  if (group.rules.length === 1) {
    lines[admin] = ALLOW_ALL_RULE;
    swapComment(lines, ADMIN_COMMENT, ALLOW_ALL_COMMENT);
  } else {
    lines.splice(admin, 1);
  }

  return write(robotsPath, original, lines);
}
