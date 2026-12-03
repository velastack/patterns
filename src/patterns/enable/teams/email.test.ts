import { describe, expect, it } from "vitest";
import type { Features, Options } from "../../../core/types";
import { generate } from "./generate";
import { generate as generatePreview } from "./generate.preview";
import {
  teamCreates,
  teamCreatesReplacedByEmail,
  teamCreatesWithEmail,
  teamEmailCreates,
  teamEmailOnlyPaths,
} from "./email";
import { generate as generateEmail } from "../email/generate";
import { generate as generateEmailPreview } from "../email/generate.preview";
import {
  EMAIL_DIRECTORIES,
  generate as generateDisableEmail,
} from "../../disable/email/generate";
import { generate as generateDisableTeams } from "../../disable/teams/generate";
import { TEAM_INVITE_EMAIL_FIELD_NAMES } from "./runtime/pocketbase";

const features = (extra: Partial<Features> = {}): Features => ({
  auth: true,
  api: false,
  apiKeys: false,
  backend: true,
  i18n: false,
  teams: false,
  payments: false,
  blog: false,
  contentNegotiation: false,
  cms: false,
  workflows: true,
  ...extra,
});

const options = (extra: Partial<Features> = {}) =>
  ({
    argv: [],
    env: "preview",
    root: "/tmp/project",
    features: features(extra),
    input: {},
  }) satisfies Options;

const paths = (files: { path: string }[]) => files.map((file) => file.path);

/** What only the email variant has. */
const EMAIL_ONLY = [
  "src/lib/emails/team-invite.svelte",
  "src/lib/mailers/team-invite.ts",
  "src/lib/workflows/clean-team-invites.server.test.ts",
  "src/lib/workflows/clean-team-invites.ts",
  "src/routes/(app)/teams/[id]/invite/mail.server.test.ts",
  "src/routes/invite/[id]/open/+server.ts",
];

/**
 * The files of `creates/` the variant takes the place of, each with how many
 * of its lines the variant does not have.
 *
 * A change to one of these in `creates/` has to be made in `creates-email/`
 * too, or a project with email silently keeps the old code. The count goes
 * up when a line is added or changed in `creates/` only: make the same
 * change in the variant, or, when the variant words that line differently on
 * purpose, raise the number.
 */
const REPLACED: Record<string, number> = {
  "src/lib/server/team-invites.ts": 13,
  "src/routes/(app)/invite/[id]/+page.server.ts": 3,
  "src/routes/(app)/invite/[id]/+page.svelte": 4,
  "src/routes/(app)/teams/[id]/+layout.server.ts": 7,
  "src/routes/(app)/teams/[id]/+layout@(app).svelte": 11,
  "src/routes/(app)/teams/[id]/+page.server.ts": 0,
  "src/routes/(app)/teams/[id]/invite/+page.server.ts": 6,
  "src/routes/(app)/teams/[id]/invite/+page.svelte": 3,
};

const lines = (content: string) =>
  content
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

describe("the files of teams with email", () => {
  it("are the base files, with the variant's in their place", () => {
    const base = paths(teamCreates());
    const all = paths(teamCreatesWithEmail());
    expect(all).toEqual(
      [...new Set([...base, ...EMAIL_ONLY])].sort((a, b) => a.localeCompare(b)),
    );
    expect(teamEmailOnlyPaths()).toEqual(EMAIL_ONLY);
    expect(paths(teamCreatesReplacedByEmail())).toEqual(Object.keys(REPLACED));
    expect(paths(teamEmailCreates())).toEqual(
      [...EMAIL_ONLY, ...Object.keys(REPLACED)].sort((a, b) =>
        a.localeCompare(b),
      ),
    );
  });

  it("keep up with the base files they replace", () => {
    const variant = new Map(
      teamEmailCreates().map((file) => [file.path, file.content]),
    );
    const missing: Record<string, number> = {};
    for (const file of teamCreatesReplacedByEmail()) {
      const have = new Set(lines(variant.get(file.path)!));
      missing[file.path] = lines(file.content).filter(
        (line) => !have.has(line),
      ).length;
    }
    expect(missing).toEqual(REPLACED);
  });

  // The link in the email is the only place the secret appears.
  it("never show the secret to a page", () => {
    for (const file of teamEmailCreates()) {
      if (!/\+(page|layout)(@[^.]*)?\.(svelte|ts)$/.test(file.path)) continue;
      if (file.path.endsWith(".server.ts")) continue;
      expect(file.content, file.path).not.toMatch(/\bsecret\b/);
    }
    const layoutLoad = teamEmailCreates().find(
      (file) => file.path === "src/routes/(app)/teams/[id]/+layout.server.ts",
    )!;
    expect(layoutLoad.content).not.toMatch(/\bsecret\b/);
  });
});

describe("enable teams", () => {
  it("writes the email variant only in a project with email", async () => {
    const without = paths((await generate(options())).creates);
    const withEmail = paths((await generate(options({ email: true }))).creates);
    expect(without).toEqual(paths(teamCreates()));
    expect(withEmail.filter((file) => !without.includes(file))).toEqual(
      EMAIL_ONLY,
    );

    const action = "src/routes/(app)/teams/[id]/invite/+page.server.ts";
    const content = async (extra: Partial<Features>) =>
      (await generate(options(extra))).creates.find(
        (file) => file.path === action,
      )!.content;
    expect(await content({})).not.toContain("deliverLater");
    expect(await content({ email: true })).toContain("deliverLater");
  });

  it("gives the invite its email fields only in a project with email", async () => {
    const fields = async (extra: Partial<Features>) =>
      (await generatePreview(options(extra))).collections
        .find((collection) => collection.name === "team_invites")!
        .fields.map((field) => field.name);
    expect(await fields({})).not.toContain("secret");
    expect(await fields({ email: true })).toEqual(
      expect.arrayContaining(TEAM_INVITE_EMAIL_FIELD_NAMES),
    );

    const secret = (await generatePreview(options({ email: true }))).collections
      .find((collection) => collection.name === "team_invites")!
      .fields.find((field) => field.name === "secret")!;
    // Filled in by PocketBase, and returned to no one but a superuser.
    expect(secret).toMatchObject({
      hidden: true,
      autogeneratePattern: "[a-zA-Z0-9]{40}",
    });
  });
});

describe("enable email in a project with teams", () => {
  it("writes the same variant enable-teams would have", async () => {
    const without = paths((await generateEmail(options())).creates);
    const result = await generateEmail(options({ teams: true }));
    const added = result.creates.filter((file) => !without.includes(file.path));
    expect(added).toEqual(teamEmailCreates());
  });

  it("adds the email fields to the invites that are there", async () => {
    expect((await generateEmailPreview(options())).collectionPatches).toEqual(
      [],
    );
    const [patch] = (await generateEmailPreview(options({ teams: true })))
      .collectionPatches;
    expect(patch.collectionName).toBe("team_invites");
    expect(
      patch.changes.map((change) =>
        change.op === "add" ? change.field.name : null,
      ),
    ).toEqual(TEAM_INVITE_EMAIL_FIELD_NAMES);
  });
});

describe("disable email in a project with teams", () => {
  it("puts back the files the variant replaced", async () => {
    expect((await generateDisableEmail(options())).creates).toEqual([]);
    const result = await generateDisableEmail(options({ teams: true }));
    expect(result.creates).toEqual(teamCreatesReplacedByEmail());
  });

  it("deletes what only the variant had", async () => {
    const deletes = paths(
      (await generateDisableEmail(options({ teams: true }))).deletes,
    );
    const covered = (file: string) =>
      deletes.includes(file) ||
      EMAIL_DIRECTORIES.some((directory) => file.startsWith(`${directory}/`));
    expect(EMAIL_ONLY.filter((file) => !covered(file))).toEqual([]);
    // And none of the files it writes back.
    expect(deletes.filter((file) => file in REPLACED)).toEqual([]);
  });
});

describe("disable teams in a project with email", () => {
  it("deletes the variant's files too", async () => {
    const without = paths((await generateDisableTeams(options())).deletes);
    const withEmail = paths(
      (await generateDisableTeams(options({ email: true }))).deletes,
    );
    expect(without.filter((file) => EMAIL_ONLY.includes(file))).toEqual([]);
    expect(withEmail.filter((file) => !without.includes(file))).toEqual(
      EMAIL_ONLY,
    );
  });
});
