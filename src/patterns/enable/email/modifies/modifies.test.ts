import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import {
  modifyHooksServerAuthEmails,
  unmodifyHooksServerAuthEmails,
} from "./hooks.server";
import { modifyMailLocale, withMailLocale } from "./mail-locale";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesPath = path.join(__dirname, "fixtures");
const tempDir = path.join(__dirname, "temp");

/** The wiring as enable-email writes it. */
const MAIL = fs.readFileSync(
  path.join(__dirname, "..", "creates", "src", "lib", "server", "mail.ts"),
  "utf8",
);

const original = (name: string) =>
  fs.readFileSync(path.join(fixturesPath, "original", name), "utf8");
const expected = (name: string) =>
  fs.readFileSync(path.join(fixturesPath, "expect", name), "utf8");

describe("enable email modifiers", () => {
  beforeEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
    fs.cpSync(path.join(fixturesPath, "original"), tempDir, {
      recursive: true,
    });
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe("hooks.server.ts", () => {
    it("saves the auth emails before the template's worker starts", async () => {
      const filePath = path.join(tempDir, "hooks.server.ts");
      expect(modifyHooksServerAuthEmails(filePath)).toEqual({
        status: "success",
        changed: true,
      });
      await expect(fs.readFileSync(filePath, "utf8")).toMatchFormatted(
        expected("hooks.server.ts"),
        "hooks.server.ts",
      );
    });

    it("joins an init hook that already does other things", async () => {
      const filePath = path.join(tempDir, "block.hooks.server.ts");
      expect(modifyHooksServerAuthEmails(filePath)).toEqual({
        status: "success",
        changed: true,
      });
      await expect(fs.readFileSync(filePath, "utf8")).toMatchFormatted(
        expected("block.hooks.server.ts"),
        "hooks.server.ts",
      );
    });

    it("changes nothing the second time", () => {
      const filePath = path.join(tempDir, "hooks.server.ts");
      modifyHooksServerAuthEmails(filePath);
      const once = fs.readFileSync(filePath, "utf8");
      expect(modifyHooksServerAuthEmails(filePath)).toEqual({
        status: "success",
        changed: false,
      });
      expect(fs.readFileSync(filePath, "utf8")).toBe(once);
    });

    it("says what to add when there is no init hook", () => {
      const filePath = path.join(tempDir, "no-init.hooks.server.ts");
      const outcome = modifyHooksServerAuthEmails(filePath);
      expect(outcome).toMatchObject({
        status: "failed",
        message: expect.stringContaining("await syncAuthEmails();"),
      });
      expect(fs.readFileSync(filePath, "utf8")).toBe(
        original("no-init.hooks.server.ts"),
      );
    });

    it("reports a missing file", () => {
      expect(
        modifyHooksServerAuthEmails(path.join(tempDir, "missing.ts")).status,
      ).toBe("not-found");
    });

    it.each(["hooks.server.ts", "block.hooks.server.ts"])(
      "comes out of %s leaving it as it was",
      async (name) => {
        const filePath = path.join(tempDir, name);
        modifyHooksServerAuthEmails(filePath);
        expect(unmodifyHooksServerAuthEmails(filePath)).toEqual({
          status: "success",
          changed: true,
        });
        await expect(fs.readFileSync(filePath, "utf8")).toMatchFormatted(
          original(name),
          "hooks.server.ts",
        );
      },
    );

    it("leaves a file without the call alone", () => {
      const filePath = path.join(tempDir, "hooks.server.ts");
      expect(unmodifyHooksServerAuthEmails(filePath)).toEqual({
        status: "success",
        changed: false,
      });
      expect(fs.readFileSync(filePath, "utf8")).toBe(
        original("hooks.server.ts"),
      );
    });
  });

  describe("src/lib/server/mail.ts", () => {
    it("is given the language of enable-i18n", async () => {
      const result = withMailLocale(MAIL);
      expect(result?.changed).toBe(true);
      await expect(result!.source).toMatchFormatted(
        expected("mail.ts"),
        "mail.ts",
      );
    });

    it("changes nothing the second time", () => {
      const once = withMailLocale(MAIL)!.source;
      expect(withMailLocale(once)).toEqual({ source: once, changed: false });
    });

    it("gives it up again, leaving the file as it was", async () => {
      const result = withMailLocale(withMailLocale(MAIL)!.source, "remove");
      expect(result?.changed).toBe(true);
      await expect(result!.source).toMatchFormatted(MAIL, "mail.ts");
    });

    it("has nothing to take out of a file that never had it", () => {
      expect(withMailLocale(MAIL, "remove")).toEqual({
        source: MAIL,
        changed: false,
      });
    });

    it("says what to add to a file it cannot read", () => {
      expect(withMailLocale("export const mail = wired();")).toBeNull();
      const filePath = path.join(tempDir, "custom-mail.ts");
      fs.writeFileSync(filePath, "export const mail = wired();\n");
      expect(modifyMailLocale(filePath)).toMatchObject({
        status: "failed",
        message: expect.stringContaining("withLocale"),
      });
      expect(modifyMailLocale(filePath, "remove")).toEqual({
        status: "success",
        changed: false,
      });
    });

    it("edits the file in place", () => {
      const filePath = path.join(tempDir, "mail.ts");
      fs.writeFileSync(filePath, MAIL);
      expect(modifyMailLocale(filePath)).toEqual({
        status: "success",
        changed: true,
      });
      expect(fs.readFileSync(filePath, "utf8")).toContain("runWithLocale");
      expect(modifyMailLocale(path.join(tempDir, "missing.ts")).status).toBe(
        "not-found",
      );
    });
  });
});
