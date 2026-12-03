import type { CollectionRulesPatch } from "../../../../core/types";

/** An owner or an admin of the record's team. */
const TEAM_ADMIN =
  "((team.team_memberships_via_team.role ?= 'owner' || team.team_memberships_via_team.role ?= 'admin') && team.team_memberships_via_team.user ?= @request.auth.id)";

/**
 * The person an invite is for: an account that has shown it owns the invited
 * address. PocketBase compares addresses by case, hence `:lower`; without
 * `verified`, anyone could register the address first and read the invite.
 */
const INVITEE =
  "(@request.auth.verified = true && email:lower = @request.auth.email:lower)";

/** One membership per person per team, and one invite per address per team. */
export const TEAM_MEMBERSHIPS_INDEX =
  "CREATE UNIQUE INDEX `idx_team_memberships_team_user` ON `team_memberships` (`team`, `user`)";
export const TEAM_INVITES_INDEX =
  "CREATE UNIQUE INDEX `idx_team_invites_team_email` ON `team_invites` (`team`, `email` COLLATE NOCASE)";

/**
 * What an invite records besides the address: who sent it, for the hourly cap,
 * and when it stops working. `collectionId` is the users collection, by name
 * in a preview and by id at runtime.
 */
export function teamInviteFields(usersCollectionId: string) {
  return [
    {
      name: "invited_by",
      type: "relation",
      cascadeDelete: false,
      collectionId: usersCollectionId,
      maxSelect: 1,
      minSelect: 0,
      required: false,
    },
    {
      name: "expires",
      type: "date",
      required: false,
    },
  ];
}

/**
 * What an invite records in a project with enable-email, where the invitation
 * is sent: the secret the link in the email carries, how often and when it
 * was sent, and the workflow run that sent it last.
 *
 * `secret` is hidden: PocketBase fills it in when the invite is created and
 * returns it to no one but a superuser. An invite from before the field has
 * none, and gets one when it is sent again.
 */
export function teamInviteEmailFields() {
  return [
    {
      name: "secret",
      type: "text",
      hidden: true,
      autogeneratePattern: "[a-zA-Z0-9]{40}",
      min: 40,
      max: 40,
      required: false,
    },
    {
      name: "sends",
      type: "number",
      onlyInt: true,
      min: 0,
      required: false,
    },
    {
      name: "last_sent",
      type: "date",
      required: false,
    },
    {
      name: "run",
      type: "text",
      required: false,
    },
  ];
}

/** The names of `teamInviteEmailFields`, for disable-email to take out. */
export const TEAM_INVITE_EMAIL_FIELD_NAMES = [
  "secret",
  "sends",
  "last_sent",
  "run",
];

/** Applied after all team collections are created (create-time rules are omitted). */
export const TEAM_RULE_PATCHES: CollectionRulesPatch[] = [
  {
    collectionName: "teams",
    listRule:
      "team_memberships_via_team.user ?= @request.auth.id || owner = @request.auth.id",
    viewRule: '@request.auth.id != ""',
    createRule: "owner = @request.auth.id",
    updateRule: "owner = @request.auth.id",
    deleteRule: "owner = @request.auth.id",
  },
  {
    collectionName: "team_memberships",
    listRule:
      "user = @request.auth.id || team.team_memberships_via_team.user ?= @request.auth.id",
    viewRule:
      "user = @request.auth.id || team.team_memberships_via_team.user ?= @request.auth.id",
    createRule: null,
    updateRule:
      "((team.team_memberships_via_team.role ?= 'owner' || team.team_memberships_via_team.role ?= 'admin') && team.team_memberships_via_team.user ?= @request.auth.id)",
    deleteRule:
      "user = @request.auth.id || ((team.team_memberships_via_team.role ?= 'owner' || team.team_memberships_via_team.role ?= 'admin') && team.team_memberships_via_team.user ?= @request.auth.id)",
  },
  {
    collectionName: "team_users",
    listRule:
      "id = @request.auth.id || team.team_memberships_via_team.user ?= @request.auth.id",
    viewRule:
      "id = @request.auth.id || team.team_memberships_via_team.user ?= @request.auth.id",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  },
  {
    collectionName: "team_invites",
    listRule: `${INVITEE} || ${TEAM_ADMIN}`,
    viewRule: `${INVITEE} || ${TEAM_ADMIN}`,
    // `invited_by` is who the hourly cap is counted against, so it cannot be
    // someone else, or left out.
    createRule: `${TEAM_ADMIN} && invited_by = @request.auth.id`,
    updateRule: null,
    deleteRule: TEAM_ADMIN,
  },
  {
    collectionName: "team_invite_links",
    listRule: null,
    viewRule: '@request.auth.id != ""',
    createRule: null,
    updateRule: null,
    deleteRule: null,
  },
];
