import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type PocketBase from "pocketbase";
import type { Options } from "../../../../core/types";
import { NOOP_LOGGER } from "../../../../core/logger";
import { TEAM_INVITES_INDEX, TEAM_MEMBERSHIPS_INDEX } from "./pocketbase";
import {
  CLEANUP_MIGRATION_SOURCE,
  addInviteEmailFields,
  removeDuplicates,
  removeInviteEmailFields,
  upgradeTeamCollections,
} from "./upgrade";

// The real one sleeps a second so PocketBase names its migrations apart.
vi.mock("../../../../runtime/pocketbase", async (original) => ({
  ...(await original<typeof import("../../../../runtime/pocketbase")>()),
  migrationDelay: vi.fn(async () => {}),
}));

type Row = Record<string, string>;

/** Just enough of the SDK: records per collection, and collection models. */
function fakePocketbase(
  records: Record<string, Row[]>,
  collections: Record<
    string,
    { fields: { name: string }[]; indexes: string[] }
  >,
) {
  const updates: { name: string; body: Record<string, unknown> }[] = [];
  const pb = {
    collection: (name: string) => ({
      getFullList: async ({ sort }: { sort: string }) => {
        const keys = sort.split(",").map((key) => ({
          field: key.replace(/^-/, ""),
          direction: key.startsWith("-") ? -1 : 1,
        }));
        return [...records[name]].sort((a, b) => {
          for (const { field, direction } of keys) {
            if (a[field] !== b[field]) {
              return a[field] < b[field] ? -direction : direction;
            }
          }
          return 0;
        });
      },
      delete: async (id: string) => {
        records[name] = records[name].filter((row) => row.id !== id);
        return true;
      },
      update: async (id: string, body: Row) => {
        Object.assign(
          records[name].find((row) => row.id === id)!,
          body,
        );
      },
    }),
    collections: {
      getOne: async (name: string) => ({ id: name, ...collections[name] }),
      update: async (name: string, body: Record<string, unknown>) => {
        updates.push({ name, body });
      },
    },
  };
  return { pb: pb as unknown as PocketBase, updates };
}

const membership = (id: string, team: string, user: string, role: string) => ({
  id,
  team,
  user,
  role,
  created: `2026-01-01 00:00:0${id.slice(-1)}.000Z`,
});
const invite = (id: string, team: string, email: string) => ({
  id,
  team,
  email,
  created: `2026-01-01 00:00:0${id.slice(-1)}.000Z`,
});

describe("removeDuplicates", () => {
  it("keeps a person's highest role per team", async () => {
    const records = {
      team_memberships: [
        membership("m1", "one", "ada", "member"),
        membership("m2", "one", "ada", "owner"),
        membership("m3", "one", "ada", "admin"),
        membership("m4", "two", "ada", "member"),
        membership("m5", "one", "bob", "member"),
        membership("m6", "one", "bob", "member"),
      ],
      team_invites: [],
    };
    const { pb } = fakePocketbase(records, {});

    const removed = await removeDuplicates(pb);

    expect(removed.memberships).toBe(3);
    // The owner row stays; the other team is untouched; of two equal roles the
    // older one stays.
    expect(records.team_memberships.map((row) => row.id)).toEqual([
      "m2",
      "m4",
      "m5",
    ]);
  });

  it("keeps the newest invite per address per team, in lower case", async () => {
    const records = {
      team_memberships: [],
      team_invites: [
        invite("i1", "one", "x@example.com"),
        invite("i2", "one", "X@Example.com"),
        invite("i3", "one", "x@EXAMPLE.com"),
        invite("i4", "two", "x@example.com"),
        invite("i5", "one", "Solo@Example.com"),
      ],
    };
    const { pb } = fakePocketbase(records, {});

    const removed = await removeDuplicates(pb);

    expect(removed).toMatchObject({ invites: 2, lowercased: 2 });
    expect(records.team_invites.map((row) => `${row.id}:${row.email}`)).toEqual(
      ["i3:x@example.com", "i4:x@example.com", "i5:solo@example.com"],
    );
  });

  it("changes nothing in a database without duplicates", async () => {
    const records = {
      team_memberships: [membership("m1", "one", "ada", "owner")],
      team_invites: [invite("i1", "one", "x@example.com")],
    };
    const { pb } = fakePocketbase(records, {});

    expect(await removeDuplicates(pb)).toEqual({
      memberships: 0,
      invites: 0,
      lowercased: 0,
    });
  });
});

describe("upgradeTeamCollections", () => {
  let root: string | undefined;
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    root = undefined;
  });

  function project(): Options {
    root = mkdtempSync(path.join(os.tmpdir(), "teams-upgrade-"));
    mkdirSync(path.join(root, "migrations"));
    return { root, env: "runtime" } as Options;
  }

  const OLD = {
    team_memberships: { fields: [{ name: "id" }], indexes: [] },
    team_invites: { fields: [{ name: "id" }, { name: "email" }], indexes: [] },
  };
  const existing = { memberships: true, invites: true, usersCollectionId: "u" };

  it("removes duplicates, writes the clean-up migration and adds what is missing", async () => {
    const options = project();
    const records = {
      team_memberships: [
        membership("m1", "one", "ada", "member"),
        membership("m2", "one", "ada", "owner"),
      ],
      team_invites: [],
    };
    const { pb, updates } = fakePocketbase(records, OLD);

    await upgradeTeamCollections(pb, options, NOOP_LOGGER, existing);

    expect(records.team_memberships.map((row) => row.id)).toEqual(["m2"]);
    expect(readdirSync(path.join(options.root, "migrations"))).toEqual([
      expect.stringMatching(
        /^\d+_removed_duplicate_team_members_and_invites\.js$/,
      ),
    ]);
    expect(updates).toEqual([
      {
        name: "team_memberships",
        body: {
          fields: OLD.team_memberships.fields,
          indexes: [TEAM_MEMBERSHIPS_INDEX],
        },
      },
      {
        name: "team_invites",
        body: {
          fields: [
            ...OLD.team_invites.fields,
            expect.objectContaining({ name: "invited_by", collectionId: "u" }),
            expect.objectContaining({ name: "expires", type: "date" }),
          ],
          indexes: [TEAM_INVITES_INDEX],
        },
      },
    ]);
  });

  it("does nothing to collections that are up to date, or that this run created", async () => {
    const options = project();
    const current = {
      team_memberships: { fields: [], indexes: [TEAM_MEMBERSHIPS_INDEX] },
      team_invites: {
        fields: [{ name: "invited_by" }, { name: "expires" }],
        // PocketBase may hand the statement back in its own spelling.
        indexes: [
          "CREATE UNIQUE INDEX idx_team_invites_team_email ON team_invites (team, email COLLATE NOCASE)",
        ],
      },
    };
    const upToDate = fakePocketbase({}, current);
    expect(
      await upgradeTeamCollections(upToDate.pb, options, NOOP_LOGGER, existing),
    ).toEqual([]);
    expect(upToDate.updates).toEqual([]);

    const fresh = fakePocketbase({}, OLD);
    expect(
      await upgradeTeamCollections(fresh.pb, options, NOOP_LOGGER, {
        ...existing,
        memberships: false,
        invites: false,
      }),
    ).toEqual([]);
    expect(readdirSync(path.join(options.root, "migrations"))).toEqual([]);
  });
});

describe("the clean-up migration", () => {
  it("removes duplicates before any index exists, and has no way back", () => {
    expect(CLEANUP_MIGRATION_SOURCE).toContain("DELETE FROM team_memberships");
    expect(CLEANUP_MIGRATION_SOURCE).toContain("DELETE FROM team_invites");
    expect(CLEANUP_MIGRATION_SOURCE).toContain("SET email = lower(email)");
    expect(CLEANUP_MIGRATION_SOURCE).not.toContain("INDEX");
  });
});

describe("the invite's email fields", () => {
  let root = "";
  const project = () => {
    root = mkdtempSync(path.join(os.tmpdir(), "teams-email-"));
    mkdirSync(path.join(root, "migrations"));
    return { env: "runtime", root } as unknown as Options;
  };
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    root = "";
  });
  const names = (body: Record<string, unknown>) =>
    (body.fields as { name: string }[]).map((field) => field.name);
  const stage0 = ["id", "team", "email", "invited_by", "expires"];
  const emailFields = ["secret", "sends", "last_sent", "run"];

  it("are added to a collection that lacks them", async () => {
    const { pb, updates } = fakePocketbase(
      {},
      {
        team_invites: {
          fields: stage0.map((name) => ({ name })),
          indexes: [TEAM_INVITES_INDEX],
        },
      },
    );

    await addInviteEmailFields(pb, project(), NOOP_LOGGER);

    expect(updates).toHaveLength(1);
    expect(names(updates[0].body)).toEqual([...stage0, ...emailFields]);
    // The index stays as it is: only fields are sent.
    expect(updates[0].body.indexes).toBeUndefined();
    const secret = (
      updates[0].body.fields as { name: string; hidden?: boolean }[]
    ).find((field) => field.name === "secret")!;
    expect(secret.hidden).toBe(true);
  });

  it("are added once", async () => {
    const { pb, updates } = fakePocketbase(
      {},
      {
        team_invites: {
          fields: [...stage0, ...emailFields].map((name) => ({ name })),
          indexes: [],
        },
      },
    );

    expect(await addInviteEmailFields(pb, project(), NOOP_LOGGER)).toEqual([]);
    expect(updates).toEqual([]);
  });

  it("are taken out again, and nothing else is", async () => {
    const { pb, updates } = fakePocketbase(
      {},
      {
        team_invites: {
          fields: [...stage0, "secret", "sends", "run"].map((name) => ({
            name,
          })),
          indexes: [],
        },
      },
    );

    await removeInviteEmailFields(pb, project(), NOOP_LOGGER);

    expect(updates).toHaveLength(1);
    expect(names(updates[0].body)).toEqual(stage0);
  });

  it("leave a project without teams alone", async () => {
    const pb = {
      collections: {
        getOne: async () => {
          throw Object.assign(new Error("not found"), { status: 404 });
        },
      },
    } as unknown as PocketBase;
    expect(await addInviteEmailFields(pb, project(), NOOP_LOGGER)).toEqual([]);
    expect(await removeInviteEmailFields(pb, project(), NOOP_LOGGER)).toEqual(
      [],
    );
  });
});
