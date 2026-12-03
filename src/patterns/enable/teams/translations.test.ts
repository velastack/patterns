import { describe, expect, it } from "vitest";
import { teamEmailCreates } from "./email";
import { TEAM_INVITE_TRANSLATIONS } from "./translations";

const PLACEHOLDER = /<\/?\d+\/?>|\{\d+\}/g;
const placeholders = (text: string) => (text.match(PLACEHOLDER) ?? []).sort();

describe("the invitation email's Spanish", () => {
  const files = new Map(
    teamEmailCreates().map((file) => [file.path, file.content]),
  );

  it("has one translation per message", () => {
    const msgids = TEAM_INVITE_TRANSLATIONS.map((entry) => entry.msgid);
    expect(msgids.filter((id, i) => msgids.indexOf(id) !== i)).toEqual([]);
  });

  // An entry is merged only when its file is in the project.
  it("files every message under the mailer or its template", () => {
    const references = [
      ...new Set(TEAM_INVITE_TRANSLATIONS.map((entry) => entry.reference)),
    ];
    expect(references.sort()).toEqual([
      "src/lib/emails/team-invite.svelte",
      "src/lib/mailers/team-invite.ts",
    ]);
    for (const reference of references) {
      expect(files.has(reference), reference).toBe(true);
    }
  });

  // A message is matched by its text, so a template that is reworded leaves
  // its translation behind without anything failing in the project.
  it("translates text the files still contain", () => {
    const stale = TEAM_INVITE_TRANSLATIONS.filter((entry) => {
      // As one line, the way wuchale reads a paragraph.
      const source = files.get(entry.reference)!.replace(/\s+/g, " ");
      return entry.msgid
        .split(PLACEHOLDER)
        .map((fragment) => fragment.trim())
        .filter((fragment) => fragment.length > 1)
        .some((fragment) => !source.includes(fragment));
    }).map((entry) => entry.msgid);
    expect(stale).toEqual([]);
  });

  it("keeps each message's placeholders", () => {
    for (const entry of TEAM_INVITE_TRANSLATIONS) {
      expect(placeholders(entry.msgstr), entry.msgid).toEqual(
        placeholders(entry.msgid),
      );
    }
  });
});
