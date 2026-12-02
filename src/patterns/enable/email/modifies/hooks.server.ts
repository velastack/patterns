import fs from "node:fs";
import dedent from "dedent";
import {
  Node,
  Project,
  QuoteKind,
  type ArrowFunction,
  type FunctionDeclaration,
  type FunctionExpression,
  type SourceFile,
} from "ts-morph";
import type { ModifyOutcome } from "../../../../core/types";
import {
  ensureBlankLineAfterImports,
  ensureNamedImport,
  formatLikeSource,
  removeNamedImportIfUnused,
  removeStatementWithComments,
} from "../../../../runtime/ts-morph-helpers";

const AUTH_MODULE = "#lib/server/mail/auth.js";
const SYNC = "syncAuthEmails";
const COMMENT =
  "// PocketBase's own emails, from the templates in src/lib/emails/auth.";

const HINT = dedent`
  Save the auth email templates when the server starts, from the init hook in src/hooks.server.ts:

  import { syncAuthEmails } from '#lib/server/mail/auth.js';

  export const init: ServerInit = async () => {
    await syncAuthEmails();
    await startWorker();
  };
`;

type InitFunction = ArrowFunction | FunctionExpression | FunctionDeclaration;

function findInit(sf: SourceFile): InitFunction | null {
  const initializer = sf.getVariableDeclaration("init")?.getInitializer();
  if (
    initializer &&
    (Node.isArrowFunction(initializer) ||
      Node.isFunctionExpression(initializer))
  ) {
    return initializer;
  }
  return sf.getFunction("init") ?? null;
}

function open(hooksServerPath: string): SourceFile {
  const project = new Project({
    compilerOptions: { allowJs: true },
    manipulationSettings: { quoteKind: QuoteKind.Single },
  });
  return project.addSourceFileAtPath(hooksServerPath);
}

/**
 * Calls `syncAuthEmails()` from the `init` hook, before the workflow worker
 * starts: the templates PocketBase sends are saved to it once per start.
 */
export function modifyHooksServerAuthEmails(
  hooksServerPath: string,
): ModifyOutcome {
  if (!fs.existsSync(hooksServerPath)) {
    return { status: "not-found", message: HINT };
  }
  if (fs.readFileSync(hooksServerPath, "utf8").includes(SYNC)) {
    return { status: "success", changed: false };
  }

  const sf = open(hooksServerPath);
  const init = findInit(sf);
  if (!init) return { status: "failed", message: HINT };

  const body = init.getBody();
  if (!body) return { status: "failed", message: HINT };

  if (Node.isBlock(body)) {
    const statements = body.getStatements();
    const worker = statements.findIndex((statement) =>
      statement.getText().includes("startWorker("),
    );
    body.insertStatements(worker === -1 ? 0 : worker, [
      COMMENT,
      `await ${SYNC}();`,
    ]);
  } else if (Node.isCallExpression(body) || Node.isAwaitExpression(body)) {
    // `() => startWorker()`, as the template has it.
    const call = body.getText().replace(/^await\s+/, "");
    body.replaceWithText(`{\n${COMMENT}\nawait ${SYNC}();\nawait ${call};\n}`);
  } else {
    return { status: "failed", message: HINT };
  }
  init.setIsAsync(true);

  ensureNamedImport(sf, AUTH_MODULE, SYNC);
  formatLikeSource(sf);
  sf.saveSync();
  return { status: "success", changed: true };
}

/**
 * Takes the call out again. An `init` left with nothing but
 * `await startWorker();` goes back to the template's one line.
 */
export function unmodifyHooksServerAuthEmails(
  hooksServerPath: string,
): ModifyOutcome {
  if (!fs.existsSync(hooksServerPath)) {
    return { status: "success", changed: false };
  }
  if (!fs.readFileSync(hooksServerPath, "utf8").includes(SYNC)) {
    return { status: "success", changed: false };
  }

  const sf = open(hooksServerPath);
  const init = findInit(sf);
  const body = init?.getBody();
  if (init && body && Node.isBlock(body)) {
    for (const statement of body.getStatements()) {
      if (/^(?:await\s+)?syncAuthEmails\(\);?$/.test(statement.getText())) {
        removeStatementWithComments(sf, statement);
      }
    }
    const rest = body.getStatementsWithComments();
    if (
      Node.isArrowFunction(init) &&
      rest.length === 1 &&
      /^await startWorker\(\);?$/.test(rest[0].getText())
    ) {
      init.setIsAsync(false);
      body.replaceWithText("startWorker()");
    }
  }
  if (removeNamedImportIfUnused(sf, AUTH_MODULE, SYNC).wasRemoved) {
    ensureBlankLineAfterImports(sf);
  }

  formatLikeSource(sf);
  sf.saveSync();
  return { status: "success", changed: true };
}
