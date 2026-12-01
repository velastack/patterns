import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROUTES = path.join(__dirname, "creates", "src", "routes");

function remoteFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return remoteFiles(full);
    return entry.name.endsWith(".remote.ts") ? [full] : [];
  });
}

/** Each exported remote function of a file: its name and the text of its body. */
function remoteFunctions(source: string): { name: string; body: string }[] {
  const starts = [
    ...source.matchAll(/^export const (\w+) = (?:form|query|command)\(/gm),
  ];
  return starts.map((match, i) => ({
    name: match[1]!,
    body: source.slice(match.index, starts[i + 1]?.index ?? source.length),
  }));
}

describe("the remote functions enable-auth-remote writes", () => {
  const files = remoteFiles(ROUTES).map((file) => ({
    file: path.relative(ROUTES, file),
    source: fs.readFileSync(file, "utf8"),
  }));
  const functions = files.flatMap(({ file, source }) =>
    remoteFunctions(source).map((fn) => ({ file, ...fn })),
  );

  it("are all found by this test", () => {
    // every `export const` of a remote file is one of the three kinds
    for (const { file, source } of files) {
      const exported = source.match(/^export const \w+/gm) ?? [];
      expect(remoteFunctions(source), file).toHaveLength(exported.length);
    }
    expect(functions.length).toBeGreaterThan(8);
  });

  // `protectedRoutes` covers the pages under `(app)`, not a remote function
  // written there: it is an endpoint of its own, reached with whatever the
  // caller says about the page it came from. Without a session these used to
  // run as far as `record!.id`, and fail there with a 500.
  it.each(functions.filter(({ file }) => file.startsWith("(app)")))(
    "checks the session first in $file: $name",
    ({ body }) => {
      const statements = body.slice(body.indexOf("=> {") + 4).trimStart();
      expect(statements).toMatch(/^(const user = )?requireUser\(\);/);
    },
  );

  it.each(functions)(
    "does not take the session's record on trust in $file: $name",
    ({ body }) => {
      expect(body).not.toMatch(/authStore\.record!/);
    },
  );

  it.each(files.filter(({ source }) => source.includes("requireUser(")))(
    "imports requireUser from the package in $file",
    ({ source }) => {
      expect(source).toContain(
        'import { requireUser } from "@velastack/pocketbase/auth";',
      );
    },
  );
});
