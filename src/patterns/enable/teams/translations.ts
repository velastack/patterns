import type { CatalogEntry } from "../../../runtime/wuchale-catalog";

const MAILER = "src/lib/mailers/team-invite.ts";
const TEMPLATE = "src/lib/emails/team-invite.svelte";

/**
 * Spanish for the invitation email enable-teams writes in a project with
 * enable-email: the mailer's subject and the template. Merged into
 * `src/locales/es.po` by whichever of teams, email and i18n runs last (see
 * `runtime/wuchale-catalog`).
 *
 * The keys are the messages as wuchale extracts them from `creates-email/`,
 * so a template whose text changes needs its key changed here. The team's
 * own pages ship in English only.
 */
export const TEAM_INVITE_TRANSLATIONS: CatalogEntry[] = [
  {
    reference: MAILER,
    msgid: "Someone",
    msgstr: "Alguien",
  },
  {
    // The subject, and the template's preview line.
    reference: MAILER,
    msgid: "{0} invited you to join {1}",
    msgstr: "{0} te invitó a unirte a {1}",
  },
  {
    reference: TEMPLATE,
    msgid: "{0} invited you to join the team <0/>.",
    msgstr: "{0} te invitó a unirte al equipo <0/>.",
  },
  {
    reference: TEMPLATE,
    msgid: "Accept invitation",
    msgstr: "Aceptar invitación",
  },
  {
    reference: TEMPLATE,
    msgid:
      "The invitation expires in {0} days. If you were not expecting it, you can ignore this email.",
    msgstr:
      "La invitación caduca en {0} días. Si no la esperabas, puedes ignorar este correo.",
  },
];
