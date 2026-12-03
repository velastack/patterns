import type { File, Options } from "../../../core/types";
import { getLogger } from "../../../core/logger";
import { hasSpanish, translateCatalog } from "../../../runtime/wuchale-catalog";
import { TEAM_INVITE_TRANSLATIONS } from "./translations";

/**
 * The invitation email's Spanish in the project's catalog. For enable-teams
 * in a project with email, and for enable-email in one with teams; nothing
 * happens in a project without i18n, or one that dropped Spanish. enable-i18n
 * merges the same entries when it is the one to run last.
 */
export function translateTeamInvite(options: Options): {
  create: File | null;
  modify: File | null;
} {
  if (!hasSpanish(options.root)) return { create: null, modify: null };
  getLogger(options).info("Translating the invitation email into Spanish");
  return translateCatalog(options.root, TEAM_INVITE_TRANSLATIONS);
}
