import { z } from "zod";
import { mail } from "#lib/server/mail.js";
import { INVITE_DAYS } from "#lib/server/team-invites.js";
import TeamInvite from "#lib/emails/team-invite.svelte";

/**
 * The email an invitation to a team is sent with. The invite and resend
 * actions queue it and keep the run's id on the invite:
 *
 *   await teamInvite.deliverLater({ inviteId, locale }, { origin: url.origin });
 */
export const teamInvite = mail.defineMailer({
  name: "team-invite",
  // The id only: the link's secret is read when the email is sent, never queued.
  schema: z.object({ inviteId: z.string(), locale: z.string().optional() }),
  async prepare({ input, db, url }) {
    const invite = await db
      .collection("team_invites")
      .getOne(input.inviteId, { expand: "team,invited_by" })
      .catch(() => null);
    // Cancelled or accepted between the click and the send.
    if (!invite) return null;

    const inviter = invite.expand?.invited_by;
    // `secret` is a hidden field PocketBase fills in when the invite is
    // created. No API response carries it; this client reads as superuser.
    const token = invite.secret ? `?token=${invite.secret}` : "";
    return {
      to: invite.email,
      locale: input.locale,
      props: {
        teamName: (invite.expand?.team?.name ?? "") as string,
        inviterName: (inviter?.name || inviter?.email || "Someone") as string,
        acceptUrl: url(`/invite/${invite.id}/open${token}`),
        expiresInDays: INVITE_DAYS,
      },
    };
  },
  // A fixed shape around the two names, which are the inviter's to choose.
  subject: ({ inviterName, teamName }) =>
    `${inviterName} invited you to join ${teamName}`,
  component: TeamInvite,
  previews: {
    default: {
      teamName: "Acme Design",
      inviterName: "Ada Lovelace",
      acceptUrl: "https://example.com/invite/abc/open?token=xyz",
      expiresInDays: INVITE_DAYS,
    },
    "names that try something": {
      teamName:
        '<img src=x onerror=alert(1)> "Free prize" https://evil.example',
      inviterName: "Mallory\r\nBcc: victim@example.com",
      acceptUrl: "https://example.com/invite/abc/open?token=xyz",
      expiresInDays: INVITE_DAYS,
    },
  },
});
