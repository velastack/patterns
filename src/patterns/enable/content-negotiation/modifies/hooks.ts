import fs from "node:fs";
import path from "node:path";
import dedent from "dedent";
import { Project, QuoteKind, SyntaxKind, type SourceFile } from "ts-morph";
import type { ModifyOutcome } from "../../../../core/types";
import {
  ensureLeadingTypeImport,
  formatLikeSource,
} from "../../../../runtime/ts-morph-helpers";

const NEGOTIATE_ONLY_SNIPPET = dedent`
  import type { Reroute } from '@sveltejs/kit/hooks';
  import { reroute as negotiateReroute } from '#lib/negotiate.js';

  export const reroute: Reroute = ({ url }) => negotiateReroute(url.pathname);
`;

const FAILURE_HINT = dedent`
  Compose your existing reroute in src/hooks.ts with the negotiation reroute:

  import type { Reroute } from '@sveltejs/kit/hooks';
  import { reroute as negotiateReroute } from '#lib/negotiate.js';

  export const reroute: Reroute = ({ url }) => existingReroute(negotiateReroute(url.pathname));
`;

function ensureNegotiateImport(sourceFile: SourceFile) {
  const existing = sourceFile
    .getImportDeclarations()
    .find((d) => d.getModuleSpecifierValue() === "#lib/negotiate.js");
  if (existing) {
    const has = existing.getNamedImports().some((ni) => {
      return (
        ni.getName() === "reroute" &&
        ni.getAliasNode()?.getText() === "negotiateReroute"
      );
    });
    if (!has) {
      existing.addNamedImport({ name: "reroute", alias: "negotiateReroute" });
    }
    return;
  }
  sourceFile.addImportDeclaration({
    namedImports: [{ name: "reroute", alias: "negotiateReroute" }],
    moduleSpecifier: "#lib/negotiate.js",
  });
}

export function modifyHooksNegotiate(hooksPath: string): ModifyOutcome {
  if (!fs.existsSync(hooksPath)) {
    fs.mkdirSync(path.dirname(hooksPath), { recursive: true });
    fs.writeFileSync(hooksPath, NEGOTIATE_ONLY_SNIPPET + "\n");
    return { status: "success", changed: true };
  }

  const original = fs.readFileSync(hooksPath, "utf8");
  if (original.includes("negotiateReroute")) {
    return { status: "success", changed: false };
  }

  const project = new Project({
    compilerOptions: { allowJs: true },
    manipulationSettings: { quoteKind: QuoteKind.Single },
  });
  const sourceFile = project.addSourceFileAtPath(hooksPath);

  const rerouteDecl = sourceFile.getVariableDeclaration("reroute");

  if (!rerouteDecl) {
    ensureNegotiateImport(sourceFile);
    ensureLeadingTypeImport(sourceFile, "@sveltejs/kit/hooks", "Reroute");
    sourceFile.addStatements(
      `\nexport const reroute: Reroute = ({ url }) => negotiateReroute(url.pathname);\n`,
    );
    formatLikeSource(sourceFile);
    sourceFile.saveSync();
    return { status: "success", changed: true };
  }

  const rerouteStmt = rerouteDecl.getFirstAncestorByKind(
    SyntaxKind.VariableStatement,
  );
  if (!rerouteStmt?.hasExportKeyword()) {
    return { status: "failed", message: FAILURE_HINT };
  }

  const init = rerouteDecl.getInitializer();
  if (!init) {
    return { status: "failed", message: FAILURE_HINT };
  }

  const hasI18nHelper = sourceFile
    .getVariableDeclarations()
    .some((d) => d.getName() === "rerouteDeLocalize");
  const initText = init.getText();

  if (hasI18nHelper && initText.includes("rerouteDeLocalize")) {
    ensureNegotiateImport(sourceFile);
    rerouteDecl.setInitializer(
      "({ url }) => rerouteDeLocalize(negotiateReroute(url.pathname))",
    );
    formatLikeSource(sourceFile);
    sourceFile.saveSync();
    return { status: "success", changed: true };
  }

  return { status: "failed", message: FAILURE_HINT };
}
