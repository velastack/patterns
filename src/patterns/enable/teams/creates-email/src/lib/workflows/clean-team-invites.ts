import { getAdmin, ow } from "#lib/server/workflows.js";
import { INVITE_KEEP_DAYS } from "#lib/server/team-invites.js";

/** Every night, at ten past three. */
export const cron = "10 3 * * *";

/**
 * Deletes the invitations that stopped working a while ago. An expired one
 * stays on the team page for INVITE_KEEP_DAYS, where it can be sent again,
 * and then goes.
 */
export const cleanTeamInvites = ow.defineWorkflow(
  { name: "clean-team-invites" },
  async ({ step }) => {
    return await step.run({ name: "delete-expired" }, async () => {
      const pb = await getAdmin();
      const before = new Date(Date.now() - INVITE_KEEP_DAYS * 86_400_000)
        .toISOString()
        .replace("T", " ");
      const stale = await pb.collection("team_invites").getFullList({
        filter: pb.filter('expires != "" && expires < {:before}', { before }),
      });
      for (const invite of stale) {
        await pb
          .collection("team_invites")
          .delete(invite.id)
          .catch(() => {});
      }
      return { deleted: stale.length };
    });
  },
);
