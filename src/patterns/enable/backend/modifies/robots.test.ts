import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { modifyRobots, unmodifyRobots } from "./robots";

const STATIC_TEMPLATE = [
  "# allow crawling everything by default",
  "User-agent: *",
  "Disallow:",
  "",
].join("\n");

const MINIMAL_TEMPLATE = [
  "# allow crawling everything but the PocketBase admin UI",
  "User-agent: *",
  "Disallow: /admin/",
  "",
].join("\n");

describe("enable backend robots.txt", () => {
  let dir: string;
  let file: string;
  const read = () => fs.readFileSync(file, "utf8");
  const write = (content: string) => fs.writeFileSync(file, content, "utf8");

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "enable-backend-robots-"));
    file = path.join(dir, "robots.txt");
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("turns the static template's file into the minimal template's", () => {
    write(STATIC_TEMPLATE);
    expect(modifyRobots(file)).toEqual({ status: "success", changed: true });
    expect(read()).toBe(MINIMAL_TEMPLATE);
  });

  it("leaves a file that already has the rule alone", () => {
    write(MINIMAL_TEMPLATE);
    expect(modifyRobots(file)).toEqual({ status: "success", changed: false });
    expect(read()).toBe(MINIMAL_TEMPLATE);
  });

  it("does not create a robots.txt the project does not have", () => {
    expect(modifyRobots(file)).toEqual({ status: "success", changed: false });
    expect(fs.existsSync(file)).toBe(false);
  });

  it("keeps the project's own rules and its sitemap line", () => {
    write(
      [
        "User-agent: *",
        "Disallow: /drafts/",
        "",
        "Sitemap: https://example.com/sitemap.xml",
        "",
      ].join("\n"),
    );
    modifyRobots(file);
    expect(read()).toBe(
      [
        "User-agent: *",
        "Disallow: /admin/",
        "Disallow: /drafts/",
        "",
        "Sitemap: https://example.com/sitemap.xml",
        "",
      ].join("\n"),
    );
  });

  it("adds a group for every crawler when the file names only some", () => {
    write(["User-agent: GPTBot", "Disallow: /", ""].join("\n"));
    modifyRobots(file);
    expect(read()).toBe(
      [
        "User-agent: GPTBot",
        "Disallow: /",
        "",
        "User-agent: *",
        "Disallow: /admin/",
        "",
      ].join("\n"),
    );
  });

  it("leaves a site that turns every crawler away as it is", () => {
    const closed = ["User-agent: *", "Disallow: /", ""].join("\n");
    write(closed);
    expect(modifyRobots(file)).toEqual({ status: "success", changed: false });
    expect(read()).toBe(closed);
  });

  it("is undone by disable: the static template's file comes back", () => {
    write(STATIC_TEMPLATE);
    modifyRobots(file);
    expect(unmodifyRobots(file)).toEqual({ status: "success", changed: true });
    expect(read()).toBe(STATIC_TEMPLATE);
  });

  it("disable removes only its own rule from a group with others", () => {
    write(
      ["User-agent: *", "Disallow: /admin/", "Disallow: /drafts/", ""].join(
        "\n",
      ),
    );
    unmodifyRobots(file);
    expect(read()).toBe(["User-agent: *", "Disallow: /drafts/", ""].join("\n"));
  });

  it("disable leaves a file without the rule alone", () => {
    write(STATIC_TEMPLATE);
    expect(unmodifyRobots(file)).toEqual({
      status: "success",
      changed: false,
    });
  });
});
