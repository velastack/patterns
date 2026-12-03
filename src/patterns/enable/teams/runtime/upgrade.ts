import fs from "node:fs";
import path from "node:path";
import type PocketBase from "pocketbase";
import type {
  CollectionFieldSpec,
  CollectionFieldsPatch,
  File,
  Options,
} from "../../../../core/types";
import { MIGRATIONS_DIR } from "../../../../core/constants";
import type { Logger } from "../../../../core/logger";
import {
  applyCollectionFieldsPatches,
  readMigration,
} from "../../../../runtime/collections";
import { migrationDelay } from "../../../../runtime/pocketbase";
import {
  TEAM_INVITE_EMAIL_FIELD_NAMES,
  TEAM_INVITES_INDEX,
  TEAM_MEMBERSHIPS_INDEX,
  teamInviteEmailFields,
  teamInviteFields,
} from "./pocketbase";

const CLEANUP_MIGRATION =
  /^\d+_removed_duplicate_team_members_and_invites\.js$/;

/** `idx_team_invites_team_email` out of a `CREATE INDEX` statement. */
function indexName(statement: string): string {
  return /INDEX\s+`?([A-Za-z0-9_]+)`?/i.exec(statement)?.[1] ?? statement;
}

function lacksIndex(indexes: string[] | undefined, statement: string) {
  const name = indexName(statement);
  return !(indexes ?? []).some((index) => indexName(index) === name);
}

/**
 * Runs on every other database before the unique indexes are added: the one
 * the project deploys to, a colleague's. The same clean-up as
 * `removeDuplicates` below, which does it here and now through the API.
 */
export const CLEANUP_MIGRATION_SOURCE = `/// <reference path="../pb_data/types.d.ts" />

// Team memberships and invites could be created twice: nothing stopped a
// second membership for one person, or a second invite for one address. The
// migrations after this one add a unique index to each collection, which a
// database holding duplicates would refuse. So the duplicates go first.
migrate(
	(app) => {
		// One membership per person per team. The highest role stays.
		app
			.db()
			.newQuery(
				"DELETE FROM team_memberships WHERE id IN (" +
					"SELECT id FROM (" +
					"SELECT id, ROW_NUMBER() OVER (" +
					"PARTITION BY team, [[user]] " +
					"ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, created, id" +
					") AS position FROM team_memberships" +
					") WHERE position > 1)"
			)
			.execute();

		// One invite per address per team, whatever its letter case. The newest stays.
		app
			.db()
			.newQuery(
				"DELETE FROM team_invites WHERE id IN (" +
					"SELECT id FROM (" +
					"SELECT id, ROW_NUMBER() OVER (" +
					"PARTITION BY team, lower(email) ORDER BY created DESC, id DESC" +
					") AS position FROM team_invites" +
					") WHERE position > 1)"
			)
			.execute();

		// Invited addresses are kept in lower case from here on.
		app
			.db()
			.newQuery("UPDATE team_invites SET email = lower(email) WHERE email != lower(email)")
			.execute();
	},
	// The rows that were removed are gone; there is nothing to put back.
	() => {}
);
`;

const ROLE_ORDER: Record<string, number> = { owner: 0, admin: 1, member: 2 };

export interface RemovedDuplicates {
  memberships: number;
  invites: number;
  lowercased: number;
}

/**
 * The clean-up, on the database the pattern is talking to: a user's highest
 * role per team stays, the newest invite per address per team stays, and
 * stored invite addresses become lower case.
 */
export async function removeDuplicates(
  pb: Pick<PocketBase, "collection">,
): Promise<RemovedDuplicates> {
  const removed = { memberships: 0, invites: 0, lowercased: 0 };

  const memberships = await pb
    .collection("team_memberships")
    .getFullList({ sort: "created,id" });
  const byPerson = new Map<string, typeof memberships>();
  for (const membership of memberships) {
    const key = `${membership.team}:${membership.user}`;
    byPerson.set(key, [...(byPerson.get(key) ?? []), membership]);
  }
  for (const group of byPerson.values()) {
    // Stable sort: among equal roles the oldest stays.
    const [, ...extra] = [...group].sort(
      (a, b) => (ROLE_ORDER[a.role] ?? 2) - (ROLE_ORDER[b.role] ?? 2),
    );
    for (const membership of extra) {
      await pb.collection("team_memberships").delete(membership.id);
      removed.memberships++;
    }
  }

  const invites = await pb
    .collection("team_invites")
    .getFullList({ sort: "-created,-id" });
  const seen = new Set<string>();
  for (const invite of invites) {
    const email = String(invite.email ?? "");
    const key = `${invite.team}:${email.toLowerCase()}`;
    if (seen.has(key)) {
      await pb.collection("team_invites").delete(invite.id);
      removed.invites++;
      continue;
    }
    seen.add(key);
    if (email !== email.toLowerCase()) {
      await pb
        .collection("team_invites")
        .update(invite.id, { email: email.toLowerCase() });
      removed.lowercased++;
    }
  }

  return removed;
}

function writeCleanupMigration(options: Options): string | null {
  const dir = path.join(options.root, MIGRATIONS_DIR);
  // Once is enough: a second run finds the indexes in place and never gets here,
  // unless the first one stopped half way.
  if (fs.readdirSync(dir).some((file) => CLEANUP_MIGRATION.test(file))) {
    return null;
  }
  const file = path.join(
    dir,
    `${Math.floor(Date.now() / 1000)}_removed_duplicate_team_members_and_invites.js`,
  );
  fs.writeFileSync(file, CLEANUP_MIGRATION_SOURCE, "utf8");
  return file;
}

export interface UpgradeTeamCollections {
  /** `team_memberships` was already there when the pattern ran. */
  memberships: boolean;
  /** `team_invites` was already there when the pattern ran. */
  invites: boolean;
  usersCollectionId: string;
}

/**
 * Brings team collections made by an earlier release up to this one: the
 * invite's `invited_by` and `expires`, and the two unique indexes. Collections
 * this run created need nothing and are skipped. Returns the migration files.
 */
export async function upgradeTeamCollections(
  pb: PocketBase,
  options: Options,
  logger: Logger,
  existing: UpgradeTeamCollections,
): Promise<File[]> {
  const patches: CollectionFieldsPatch[] = [];
  let needsCleanup = false;

  if (existing.memberships) {
    const collection = await pb.collections.getOne("team_memberships");
    if (lacksIndex(collection.indexes, TEAM_MEMBERSHIPS_INDEX)) {
      needsCleanup = true;
      patches.push({
        collectionName: "team_memberships",
        changes: [],
        indexes: [TEAM_MEMBERSHIPS_INDEX],
      });
    }
  }

  if (existing.invites) {
    const collection = await pb.collections.getOne("team_invites");
    const have = new Set(
      (collection.fields as { name: string }[]).map((field) => field.name),
    );
    const missing = (
      teamInviteFields(existing.usersCollectionId) as CollectionFieldSpec[]
    ).filter((field) => !have.has(field.name));
    const index = lacksIndex(collection.indexes, TEAM_INVITES_INDEX);
    if (index) needsCleanup = true;
    if (missing.length > 0 || index) {
      patches.push({
        collectionName: "team_invites",
        changes: missing.map((field) => ({ op: "add" as const, field })),
        ...(index ? { indexes: [TEAM_INVITES_INDEX] } : {}),
      });
    }
  }

  if (patches.length === 0) return [];

  const files: File[] = [];
  if (needsCleanup) {
    logger.info("Removing duplicate team memberships and invites");
    const removed = await removeDuplicates(pb);
    if (removed.memberships || removed.invites || removed.lowercased) {
      logger.info(
        `Removed ${removed.memberships} duplicate membership(s) and ${removed.invites} duplicate invite(s); lower-cased ${removed.lowercased} invite address(es)`,
      );
    }
    const cleanup = writeCleanupMigration(options);
    if (cleanup) {
      files.push(await readMigration(cleanup, options));
      // The index migrations must sort after it.
      await migrationDelay();
    }
  }

  files.push(
    ...(await applyCollectionFieldsPatches(pb, patches, options, logger)),
  );
  return files;
}

async function inviteFieldNames(pb: PocketBase): Promise<Set<string> | null> {
  const collection = await pb.collections
    .getOne("team_invites")
    .catch(() => null);
  if (!collection) return null;
  return new Set(
    (collection.fields as { name: string }[]).map((field) => field.name),
  );
}

/**
 * The invite's fields for a project with enable-email, on a `team_invites`
 * that lacks them: for enable-email in a project with teams, and for
 * enable-teams run again in one that has since got email. Returns the
 * migration PocketBase wrote, or nothing when the fields are there.
 */
export async function addInviteEmailFields(
  pb: PocketBase,
  options: Options,
  logger: Logger,
): Promise<File[]> {
  const have = await inviteFieldNames(pb);
  if (!have) return [];
  const missing = (teamInviteEmailFields() as CollectionFieldSpec[]).filter(
    (field) => !have.has(field.name),
  );
  if (missing.length === 0) return [];

  logger.info("Adding the email fields to team_invites");
  return applyCollectionFieldsPatches(
    pb,
    [
      {
        collectionName: "team_invites",
        changes: missing.map((field) => ({ op: "add" as const, field })),
      },
    ],
    options,
    logger,
  );
}

/** The reverse, for disable-email in a project with teams. */
export async function removeInviteEmailFields(
  pb: PocketBase,
  options: Options,
  logger: Logger,
): Promise<File[]> {
  const have = await inviteFieldNames(pb);
  if (!have) return [];
  const present = TEAM_INVITE_EMAIL_FIELD_NAMES.filter((name) =>
    have.has(name),
  );
  if (present.length === 0) return [];

  logger.info("Removing the email fields from team_invites");
  return applyCollectionFieldsPatches(
    pb,
    [
      {
        collectionName: "team_invites",
        changes: present.map((fieldName) => ({
          op: "remove" as const,
          fieldName,
        })),
      },
    ],
    options,
    logger,
  );
}
