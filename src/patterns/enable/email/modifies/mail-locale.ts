import fs from "node:fs";
import dedent from "dedent";
import { Project, QuoteKind, SyntaxKind, type SourceFile } from "ts-morph";
import type { ModifyOutcome } from "../../../../core/types";
import {
  ensureBlankLineAfterImports,
  ensureNamedImport,
  formatLikeSource,
  removeNamedImportIfUnused,
} from "../../../../runtime/ts-morph-helpers";

/** The wiring, relative to the project root. */
export const MAIL_PATH = "src/lib/server/mail.ts";

const IMPORTS: [module: string, name: string][] = [
  ["wuchale/load-utils/server", "runWithLocale"],
  ["#locales/data.js", "locales"],
  ["#lib/url.js", "defaultLocale"],
];

const COMMENT = [
  "// The language an email is written in: the one its mailer's `prepare`",
  "// returns, or the default one.",
].join("\n");

const INITIALIZER =
  "(locale, fn) => runWithLocale(locales.find((known) => known === locale) ?? defaultLocale, fn)";

const HINT = dedent`
  Render emails in a language: add this to createMail({ ... }) in src/lib/server/mail.ts:

  import { runWithLocale } from 'wuchale/load-utils/server';
  import { locales } from '#locales/data.js';
  import { defaultLocale } from '#lib/url.js';

  withLocale: (locale, fn) =>
    runWithLocale(locales.find((known) => known === locale) ?? defaultLocale, fn),
`;

function parse(source: string): SourceFile {
  const project = new Project({
    useInMemoryFileSystem: true,
    skipFileDependencyResolution: true,
    manipulationSettings: { quoteKind: QuoteKind.Single },
  });
  return project.createSourceFile("mail.ts", source, { overwrite: true });
}

function mailConfig(sf: SourceFile) {
  const call = sf
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .find((candidate) => candidate.getExpression().getText() === "createMail");
  const config = call?.getArguments()[0];
  return config?.isKind(SyntaxKind.ObjectLiteralExpression) ? config : null;
}

/**
 * The wiring (`src/lib/server/mail.ts`) with `withLocale` added to, or taken
 * out of, its `createMail({ ... })`: what makes a mailer's `locale` mean
 * something once the project has enable-i18n. Whichever of enable-email and
 * enable-i18n runs second applies it; disable-i18n takes it out.
 *
 * `null` when the file has no `createMail({ ... })` to edit.
 */
export function withMailLocale(
  source: string,
  mode: "add" | "remove" = "add",
): { source: string; changed: boolean } | null {
  let sf = parse(source);
  const config = mailConfig(sf);
  if (!config) return null;
  const existing = config.getProperty("withLocale");

  if (mode === "add") {
    if (existing) return { source, changed: false };
    // ts-morph counts the comment lines between properties as members, and
    // an insert index is a position among those.
    const members = config.getPropertiesWithComments();
    const named = (name: string) =>
      members.findIndex(
        (member) =>
          (member.isKind(SyntaxKind.PropertyAssignment) ||
            member.isKind(SyntaxKind.ShorthandPropertyAssignment)) &&
          member.getName() === name,
      );
    // After the client it reads with; before `enqueue`, which is the long one.
    const anchor = Math.max(named("db"), named("transport"));
    config.insertPropertyAssignment(
      anchor === -1 ? members.length : anchor + 1,
      {
        name: "withLocale",
        initializer: INITIALIZER,
        leadingTrivia: `${COMMENT}\n`,
      },
    );
    for (const [module, name] of IMPORTS) ensureNamedImport(sf, module, name);
  } else {
    if (!existing) return { source, changed: false };
    // As text: the property, the comment lines above it, its comma and its line.
    const text = sf.getFullText();
    let start =
      existing.getLeadingCommentRanges()[0]?.getPos() ?? existing.getStart();
    while (start > 0 && /[ \t]/.test(text[start - 1])) start--;
    let end = existing.getEnd();
    if (text[end] === ",") end++;
    end += /^[ \t]*\r?\n/.exec(text.slice(end))?.[0].length ?? 0;
    sf = parse(text.slice(0, start) + text.slice(end));
    for (const [module, name] of IMPORTS) {
      removeNamedImportIfUnused(sf, module, name);
    }
    ensureBlankLineAfterImports(sf);
  }

  formatLikeSource(sf);
  return { source: sf.getFullText(), changed: true };
}

/** The file-based form of `withMailLocale`, for a pattern's modifies. */
export function modifyMailLocale(
  mailPath: string,
  mode: "add" | "remove" = "add",
): ModifyOutcome {
  if (!fs.existsSync(mailPath)) {
    return mode === "add"
      ? { status: "not-found", message: HINT }
      : { status: "success", changed: false };
  }
  const result = withMailLocale(fs.readFileSync(mailPath, "utf8"), mode);
  if (!result) {
    return mode === "add"
      ? { status: "failed", message: HINT }
      : { status: "success", changed: false };
  }
  if (result.changed) fs.writeFileSync(mailPath, result.source);
  return { status: "success", changed: result.changed };
}
