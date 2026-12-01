import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ENABLE = path.join(__dirname, "..");

/**
 * Every file a pattern can put in a project. Fixtures and `originals` are
 * left out: those are pages as a project already has them.
 */
function written(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (!entry.isDirectory()) {
      return /(?<!\.test)\.ts$/.test(entry.name) ? [full] : [];
    }
    return ["fixtures", "originals"].includes(entry.name) ? [] : written(full);
  });
}

/** Each `cookies.set("pb_auth", ...)` call in `source`, through its closing `});`. */
function sessionCookieWrites(source: string): string[] {
  return (
    source.match(/cookies\.set\(\s*["']pb_auth["'][\s\S]*?\}\s*\);/g) ?? []
  );
}

describe("the session cookie the generated pages write", () => {
  const writers = written(ENABLE)
    .map((file) => ({
      file: path.relative(ENABLE, file),
      source: fs.readFileSync(file, "utf8"),
    }))
    .filter(({ source }) => sessionCookieWrites(source).length > 0);

  it("is written by the sign-in pages of every pattern that has them", () => {
    const patterns = new Set(
      writers.map(({ file }) => file.split(path.sep)[0]),
    );
    expect([...patterns].sort()).toEqual([
      "auth",
      "auth-remote",
      "payments",
      "whatsapp",
    ]);
  });

  // PocketBase answers 401 to every request that carries an expired token,
  // sign-in and password reset included. A cookie that outlives its token
  // (it had `maxAge` of thirty days, on a five-day token) locks the visitor
  // out until they delete it.
  it.each(writers)("expires with its token in $file", ({ source }) => {
    for (const write of sessionCookieWrites(source)) {
      expect(write).toContain(
        "expires: new Date(getTokenPayload(locals.pb.authStore.token).exp * 1000)",
      );
      expect(write).not.toContain("maxAge");
    }
    expect(source).toMatch(
      /import \{ getTokenPayload \} from ["']pocketbase-sveltekit["'];/,
    );
  });
});
