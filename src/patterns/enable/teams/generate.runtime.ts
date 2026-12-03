import path from "node:path";
import type { File, Options, Result } from "../../../core/types";
import { getLogger } from "../../../core/logger";
import {
  applyCollectionRulePatches,
  createCollectionIdempotent,
  readMigration,
} from "../../../runtime/collections";
import {
  getMigrationFile,
  migrationDelay,
  withPocketbase,
} from "../../../runtime/pocketbase";
import { modifyOutcomeToFile } from "../../../runtime/modify-file";
import { ensureSiteFile } from "../../../runtime/site";
import { modifyAppLayoutSvelte } from "./modifies/modify-app-layout";
import { modifyAppSidebar } from "./modifies/modify-app-sidebar";
import { modifyLayoutServer } from "./modifies/+layout.server";
import { modifyNavUser } from "./modifies/modify-nav-user";
import {
  TEAM_INVITES_INDEX,
  TEAM_MEMBERSHIPS_INDEX,
  TEAM_RULE_PATCHES,
  teamInviteEmailFields,
  teamInviteFields,
} from "./runtime/pocketbase";
import {
  addInviteEmailFields,
  upgradeTeamCollections,
} from "./runtime/upgrade";
import { translateTeamInvite } from "./i18n";

async function pushMigrationCreates(
  creates: File[],
  collectionName: string,
  options: Options,
  created = true,
) {
  if (!created) return;
  // Wait so the next schema op lands in a different PocketBase timestamp second.
  await migrationDelay();
  const migrationFile = getMigrationFile(collectionName, "created", options);
  if (!migrationFile) {
    return;
  }
  creates.push(await readMigration(migrationFile, options));
}

export async function generate(options: Options) {
  const logger = getLogger(options);
  const creates: File[] = [];

  await withPocketbase(options.root, async (pb) => {
    const userCollection = await pb.collections.getOne("users");
    const create = (spec: Parameters<typeof createCollectionIdempotent>[1]) =>
      createCollectionIdempotent(pb, spec, logger);

    logger.info("Creating teams collection");
    const teamsResult = await create({
      name: "teams",
      type: "base",
      fields: [
        {
          name: "id",
          type: "text",
          primaryKey: true,
          autogeneratePattern: "[a-z0-9]{15}",
          max: 15,
          min: 15,
          pattern: "^[a-z0-9]+$",
          required: true,
        },
        {
          name: "name",
          type: "text",
          required: true,
        },
        {
          name: "owner",
          type: "relation",
          cascadeDelete: false,
          collectionId: userCollection.id,
          maxSelect: 1,
          minSelect: 0,
          required: true,
        },
        {
          name: "created",
          type: "autodate",
          onCreate: true,
          onUpdate: false,
        },
        {
          name: "updated",
          type: "autodate",
          onCreate: true,
          onUpdate: true,
        },
      ],
    });
    const teamsCollection = teamsResult.collection;
    await pushMigrationCreates(creates, "teams", options, teamsResult.created);

    logger.info("Creating team_memberships collection");
    const teamMembershipsResult = await create({
      name: "team_memberships",
      type: "base",
      fields: [
        {
          name: "id",
          autogeneratePattern: "[a-z0-9]{15}",
          max: 15,
          min: 15,
          pattern: "^[a-z0-9]+$",
          primaryKey: true,
          required: true,
          type: "text",
        },
        {
          name: "team",
          cascadeDelete: true,
          collectionId: teamsCollection.id,
          maxSelect: 1,
          minSelect: 0,
          required: true,
          type: "relation",
        },
        {
          name: "user",
          cascadeDelete: true,
          collectionId: userCollection.id,
          maxSelect: 1,
          minSelect: 0,
          required: true,
          type: "relation",
        },
        {
          name: "role",
          maxSelect: 1,
          required: true,
          type: "select",
          values: ["owner", "admin", "member"],
        },
        {
          name: "created",
          onCreate: true,
          onUpdate: false,
          type: "autodate",
        },
        {
          name: "updated",
          onCreate: true,
          onUpdate: true,
          type: "autodate",
        },
      ],
      indexes: [TEAM_MEMBERSHIPS_INDEX],
    });
    const teamMembershipsCollection = teamMembershipsResult.collection;
    await pushMigrationCreates(
      creates,
      "team_memberships",
      options,
      teamMembershipsResult.created,
    );

    logger.info("Creating team_users view");
    const teamUsersResult = await create({
      name: "team_users",
      type: "view",
      fields: [
        {
          name: "id",
          pattern: "^[a-z0-9]+$",
          primaryKey: true,
          required: true,
          type: "text",
        },
        {
          name: "email",
          exceptDomains: null,
          onlyDomains: null,
          // Accounts made with a phone number may have no email.
          required: false,
          type: "email",
        },
        {
          name: "name",
          max: 255,
          required: false,
          type: "text",
        },
        {
          name: "membership_id",
          cascadeDelete: false,
          collectionId: teamMembershipsCollection.id,
          maxSelect: 1,
          minSelect: 0,
          required: false,
          type: "relation",
        },
        {
          name: "team",
          cascadeDelete: true,
          collectionId: teamsCollection.id,
          maxSelect: 1,
          minSelect: 0,
          required: true,
          type: "relation",
        },
        {
          name: "role",
          maxSelect: 1,
          required: true,
          type: "select",
          values: ["owner", "admin", "member"],
        },
      ],
      viewQuery:
        "select users.id, users.email, users.name, team_memberships.id as membership_id, team_memberships.team, team_memberships.role from users join team_memberships on team_memberships.user = users.id;",
    });
    await pushMigrationCreates(
      creates,
      "team_users",
      options,
      teamUsersResult.created,
    );

    logger.info("Creating team_invites collection");
    const teamInvitesResult = await create({
      name: "team_invites",
      type: "base",
      fields: [
        {
          name: "id",
          type: "text",
          primaryKey: true,
          autogeneratePattern: "[a-z0-9]{15}",
          max: 15,
          min: 15,
          pattern: "^[a-z0-9]+$",
          required: true,
        },
        {
          name: "team",
          type: "relation",
          cascadeDelete: true,
          collectionId: teamsCollection.id,
          maxSelect: 1,
          minSelect: 0,
          required: true,
        },
        {
          name: "email",
          type: "email",
          required: true,
        },
        ...teamInviteFields(userCollection.id),
        // In a project with email, where the invitation is sent.
        ...(options.features.email ? teamInviteEmailFields() : []),
        {
          name: "created",
          onCreate: true,
          onUpdate: false,
          type: "autodate",
        },
        {
          name: "updated",
          onCreate: true,
          onUpdate: true,
          type: "autodate",
        },
      ],
      indexes: [TEAM_INVITES_INDEX],
    });
    await pushMigrationCreates(
      creates,
      "team_invites",
      options,
      teamInvitesResult.created,
    );

    logger.info("Creating team_invite_links collection");
    const teamInviteLinksResult = await create({
      name: "team_invite_links",
      type: "base",
      fields: [
        {
          name: "id",
          autogeneratePattern: "[a-z0-9]{15}",
          max: 15,
          min: 15,
          pattern: "^[a-z0-9]+$",
          primaryKey: true,
          required: true,
          type: "text",
        },
        {
          name: "team",
          cascadeDelete: true,
          collectionId: teamsCollection.id,
          maxSelect: 1,
          minSelect: 0,
          required: true,
          type: "relation",
        },
        {
          name: "created",
          onCreate: true,
          onUpdate: false,
          type: "autodate",
        },
        {
          name: "updated",
          onCreate: true,
          onUpdate: true,
          type: "autodate",
        },
      ],
      indexes: [
        "CREATE UNIQUE INDEX `idx_9y3Oz1KVzz` ON `team_invite_links` (`team`)",
      ],
    });
    await pushMigrationCreates(
      creates,
      "team_invite_links",
      options,
      teamInviteLinksResult.created,
    );

    // A project that enabled teams before invites were bound to a verified
    // address has neither the fields nor the unique indexes. Duplicates are
    // removed first, here and in a migration for every other database.
    creates.push(
      ...(await upgradeTeamCollections(pb, options, logger, {
        memberships: !teamMembershipsResult.created,
        invites: !teamInvitesResult.created,
        usersCollectionId: userCollection.id,
      })),
    );

    // Teams run again in a project that has got email since: enable-email
    // adds these when it is the one to run second.
    if (options.features.email) {
      creates.push(...(await addInviteEmailFields(pb, options, logger)));
    }

    // Only the collections whose rules differ. Saving `team_users` again is
    // refused once someone belongs to two teams (the view's id is the user's,
    // so PocketBase finds it twice), and its rules have not changed since the
    // first release.
    const stalePatches: typeof TEAM_RULE_PATCHES = [];
    for (const patch of TEAM_RULE_PATCHES) {
      const { collectionName, ...rules } = patch;
      const current = (await pb.collections.getOne(
        collectionName,
      )) as unknown as Record<string, unknown>;
      const differs = Object.entries(rules).some(
        ([rule, value]) => (current[rule] ?? null) !== (value ?? null),
      );
      if (differs) stalePatches.push(patch);
    }

    logger.info("Applying team rule patches");
    const ruleMigrations = await applyCollectionRulePatches(
      pb,
      stalePatches,
      options,
      logger,
    );
    creates.push(...ruleMigrations);
  });

  const modifies: File[] = [];
  const pushResult = (file: File | null) => {
    if (file) modifies.push(file);
  };

  logger.info("Modifying (app) +layout.server.ts");
  const layoutServerPath = path.join(
    options.root,
    "src",
    "routes",
    "(app)",
    "+layout.server.ts",
  );
  pushResult(
    modifyOutcomeToFile(layoutServerPath, modifyLayoutServer(layoutServerPath)),
  );

  logger.info("Modifying (app) +layout.svelte");
  const appLayoutPath = path.join(
    options.root,
    "src",
    "routes",
    "(app)",
    "+layout.svelte",
  );
  pushResult(
    modifyOutcomeToFile(appLayoutPath, modifyAppLayoutSvelte(appLayoutPath)),
  );

  logger.info("Modifying app-sidebar");
  const appSidebarPath = path.join(
    options.root,
    "src",
    "lib",
    "components",
    "app-sidebar.svelte",
  );
  pushResult(
    modifyOutcomeToFile(appSidebarPath, modifyAppSidebar(appSidebarPath)),
  );

  logger.info("Modifying nav-user");
  const navUserPath = path.join(
    options.root,
    "src",
    "lib",
    "components",
    "nav-user.svelte",
  );
  pushResult(modifyOutcomeToFile(navUserPath, modifyNavUser(navUserPath)));

  // The invitation email's Spanish, in a project with email and i18n.
  if (options.features.email) {
    const translated = translateTeamInvite(options);
    if (translated.create) creates.push(translated.create);
    pushResult(translated.modify);
  }

  // The invite and join pages and the sidebar header show `site.name`.
  const siteFile = await ensureSiteFile(options);
  if (siteFile) creates.push(siteFile);

  return {
    creates,
    modifies,
    deletes: [],
    components: [],
    packages: [],
    collections: [],
    collectionPatches: [],
    collectionDrops: [],
  } satisfies Result;
}
