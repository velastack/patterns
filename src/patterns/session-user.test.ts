import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const PATTERNS = __dirname;

/**
 * Every file a pattern can put in a project, and the sources of the modifiers
 * that edit a project's own files. Fixtures and `originals` are left out:
 * those are files as a project already has them, older ones included.
 */
function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return ["fixtures", "originals", "temp"].includes(entry.name)
        ? []
        : sources(full);
    }
    return /(?<!\.test)\.(ts|svelte)$/.test(entry.name) ? [full] : [];
  });
}

const files = sources(PATTERNS).map((file) => ({
  file: path.relative(PATTERNS, file),
  source: fs.readFileSync(file, "utf8"),
}));

/** Whether a file is copied into a project, as opposed to code that runs here. */
const isTemplate = (file: string) =>
  /\/(creates[^/]*|templates|providers[^/]*|variants|preview-modifies)\//.test(
    `/${file}`,
  );

describe("how generated code gets the signed-in user", () => {
  // `locals.pb.authStore.record!` tells the compiler there is a user and
  // checks nothing. `requireUser()` checks, says what it is doing, and
  // returns the user typed as the project's own `users` record.
  it("never asserts the session's record with `!`", () => {
    const asserting = files
      .filter(({ source }) => /=\s*locals\.pb\.authStore\.record!/.test(source))
      .map(({ file }) => file);
    const dereferencing = files
      .filter(({ source }) => /authStore\.record!\./.test(source))
      .map(({ file }) => file);

    expect([...asserting, ...dereferencing]).toEqual([]);
  });

  const callers = files.filter(
    ({ file, source }) => isTemplate(file) && source.includes("requireUser("),
  );

  it("uses requireUser() across the patterns that need a session", () => {
    const patterns = new Set(
      callers.map(({ file }) => file.split(path.sep).slice(0, 2).join("/")),
    );
    expect([...patterns].sort()).toEqual([
      "enable/api-keys",
      "enable/auth",
      "enable/auth-remote",
      "enable/notifications",
      "enable/payments",
      "enable/subscriptions",
      "enable/teams",
    ]);
  });

  it.each(callers)(
    "imports requireUser from the package in $file",
    ({ source }) => {
      expect(source).toMatch(
        /import \{ requireUser \} from ["']@velastack\/pocketbase\/auth["'];/,
      );
    },
  );

  // The entry is new in the floor of @velastack/pocketbase. A pattern that
  // writes a call to it names the package, so the installer raises a project
  // that has an older release.
  it.each(
    [
      ...new Set(
        callers.map(({ file }) => file.split(path.sep).slice(0, 2).join("/")),
      ),
    ].map((pattern) => ({ pattern })),
  )(
    "names @velastack/pocketbase in the packages of $pattern",
    ({ pattern }) => {
      const generate = fs.readFileSync(
        path.join(PATTERNS, pattern, "generate.ts"),
        "utf8",
      );
      expect(generate).toContain("VELASTACK_POCKETBASE");
    },
  );
});
