import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Options } from "../../../core/types";
import { generate as generateBase } from "./generate";
import formPattern from "./index";
import { spec } from "../../../core/versions";

vi.mock("../../../parse/env.preview", () => {
  return {
    getPreviewCollections: () => [
      {
        id: "users_preview",
        name: "users",
        type: "auth",
        fields: [
          { name: "email", type: "email" },
          { name: "name", type: "text" },
        ],
      },
      {
        id: "contacts_preview",
        name: "contacts",
        type: "base",
        fields: [
          { name: "name", type: "text", required: true },
          { name: "email", type: "email" },
          { name: "bio", type: "editor" },
        ],
      },
      {
        id: "posts_preview",
        name: "posts",
        type: "base",
        fields: [
          { name: "title", type: "text", required: true },
          {
            name: "owner",
            type: "relation",
            collectionId: "users_preview",
            maxSelect: 1,
            required: true,
          },
        ],
      },
    ],
  };
});

vi.mock("../../../runtime/write-result", () => {
  return {
    writeResult: async (result: unknown) => result,
  };
});

const runtimeCollections = async () => [];

function makeOptions(
  overrides: Partial<Options> & Pick<Options, "argv" | "env">,
): Options {
  return {
    argv: overrides.argv,
    env: overrides.env,
    getCollections: overrides.getCollections ?? (runtimeCollections as never),
    root: overrides.root ?? "/tmp/project",
    features: overrides.features ?? {
      auth: false,
      api: false,
      apiKeys: false,
      backend: true,
      i18n: false,
      teams: false,
      payments: false,
      blog: false,
      contentNegotiation: false,
      cms: false,
    },
    routeGroups: overrides.routeGroups,
    input: overrides.input ?? {},
  };
}

describe("generate form pattern", () => {
  it("errors when no fields are provided and there is no backend to derive from", async () => {
    await expect(
      generateBase(
        makeOptions({
          env: "preview",
          features: {
            auth: false,
            api: false,
            apiKeys: false,
            backend: false,
            i18n: false,
            teams: false,
            payments: false,
            blog: false,
            contentNegotiation: false,
            cms: false,
          },
          argv: ["contact"],
        }),
      ),
    ).rejects.toThrow(
      /Cannot derive fields from a collection without a backend/,
    );
  });

  it("derives fields from an existing collection and creates a record on submit", async () => {
    const result = await generateBase(
      makeOptions({
        env: "preview",
        argv: ["contact"],
      }),
    );

    const schema = result.creates.find((file) =>
      file.path.endsWith("src/lib/schemas/contact.ts"),
    );
    // Fields come from the mocked contacts collection (name, email, bio).
    expect(schema?.content).toContain("name: z.string().nonempty()");
    expect(schema?.content).toContain("email: z.email().optional()");
    expect(schema?.content).toContain("bio: z.string().optional()");

    const page = result.creates.find((file) =>
      file.path.endsWith("+page.svelte"),
    );
    expect(page?.content).toContain('name="name"');
    expect(page?.content).toContain('name="email"');
    expect(page?.content).toContain('name="bio"');

    // Server action creates a record (no redirect — flash + return form).
    const server = result.creates.find((file) =>
      file.path.endsWith("+page.server.ts"),
    );
    expect(server?.content).toContain("import { setPocketbaseErrors }");
    expect(server?.content).toContain(
      'await locals.admin.collection("contacts").create',
    );
    expect(server?.content).toContain("setFlash");
    expect(server?.content).toContain("Contact created");
    expect(server?.content).not.toContain("redirect(303");
  });

  it("injects current_user when deriving from a collection with an auth-bound relation", async () => {
    const result = await generateBase(
      makeOptions({
        env: "preview",
        features: {
          auth: true,
          api: false,
          apiKeys: false,
          backend: true,
          i18n: false,
          teams: false,
          payments: false,
          blog: false,
          contentNegotiation: false,
          cms: false,
        },
        argv: ["post"],
      }),
    );

    const server = result.creates.find((file) =>
      file.path.endsWith("+page.server.ts"),
    );
    // load() does NOT seed sentinel data into superValidate — that slot is for
    // existing record data only (edit page). Sentinel rides along on the hidden
    // input as a literal value, then the action replaces it with the real id.
    expect(server?.content).toContain(
      "form: await superValidate(zod4(postSchema))",
    );
    expect(server?.content).not.toContain('owner: "current_user"');
    // The form is in the protected group, so there is a user: the action says
    // so with `requireUser()`, first thing, and takes the owner from it.
    expect(server?.path).toContain("/(app)/");
    expect(server?.content).toContain(
      'import { requireUser } from "@velastack/pocketbase/auth";',
    );
    expect(server?.content).toMatch(
      /default: async \([^)]*\) => \{\s*const user = requireUser\(\);/,
    );
    expect(server?.content).toContain("owner: user.id");
    expect(server?.content).not.toContain("authStore.record");
    expect(result.packages).toContain(spec("@velastack/pocketbase"));

    // In a public route there may be no user, and the owner is whoever is
    // signed in, if anyone.
    const open = await generateBase(
      makeOptions({
        env: "preview",
        features: {
          auth: true,
          api: false,
          apiKeys: false,
          backend: true,
          i18n: false,
          teams: false,
          payments: false,
          blog: false,
          contentNegotiation: false,
          cms: false,
        },
        argv: ["post"],
        input: { route: "(public)/posts/new" },
      }),
    );
    const openServer = open.creates.find((file) =>
      file.path.endsWith("+page.server.ts"),
    );
    expect(openServer?.path).toContain("/(public)/");
    expect(openServer?.content).toContain(
      "owner: locals.pb.authStore.record?.id",
    );
    expect(openServer?.content).not.toContain("requireUser");
    expect(open.packages).not.toContain(spec("@velastack/pocketbase"));

    const page = result.creates.find((file) =>
      file.path.endsWith("+page.svelte"),
    );
    // current_user field is hidden with literal sentinel value, not bound to $formData.
    expect(page?.content).toContain(
      '<input type="hidden" name="owner" value="current_user" />',
    );
  });

  it.each([
    { name: "derived from a collection", argv: ["post"], ui: undefined },
    { name: "derived, ui: plain", argv: ["post"], ui: "plain" },
    {
      name: "explicit fields",
      argv: ["note", "title:text", "owner:user", "reviewers:users"],
      ui: undefined,
    },
    {
      name: "explicit fields, ui: plain",
      argv: ["note", "title:text", "owner:user", "reviewers:users"],
      ui: "plain",
    },
  ])(
    "loads the related records the relation fields read ($name)",
    async ({ argv, ui }) => {
      const result = await generateBase(
        makeOptions({ env: "preview", argv, input: ui ? { ui } : {} }),
      );

      const page = result.creates.find((file) =>
        file.path.endsWith("+page.svelte"),
      );
      const server = result.creates.find((file) =>
        file.path.endsWith("+page.server.ts"),
      );

      // Everything the page reads off `data` has to come out of `load`.
      const read = new Set(
        [...(page?.content ?? "").matchAll(/\bdata\.(\w+)/g)].map(
          (match) => match[1],
        ),
      );
      expect([...read].sort()).toEqual(["form", "users"]);

      expect(server?.content).toContain(
        "load = async ({ locals }: PageServerLoadEvent) =>",
      );
      // One fetch per collection, however many fields point at it.
      expect(
        server?.content.match(
          /const users = await locals\.admin\.collection\("users"\)\.getFullList\(\);/g,
        ),
      ).toHaveLength(1);
      expect(server?.content).toMatch(/return \{ form[^}]*, users \}/);
    },
  );

  it("does not load the collection behind an injected current_user relation", async () => {
    const result = await generateBase(
      makeOptions({
        env: "preview",
        features: {
          auth: true,
          api: false,
          apiKeys: false,
          backend: true,
          i18n: false,
          teams: false,
          payments: false,
          blog: false,
          contentNegotiation: false,
          cms: false,
        },
        argv: ["post"],
      }),
    );

    const server = result.creates.find((file) =>
      file.path.endsWith("+page.server.ts"),
    );
    expect(server?.content).toContain("load = async () =>");
    expect(server?.content).not.toContain("getFullList");
  });

  it("generates page, server and schema files from parsed fields", async () => {
    const result = await generateBase(
      makeOptions({
        env: "preview",
        features: {
          auth: true,
          api: false,
          apiKeys: false,
          backend: true,
          i18n: false,
          teams: false,
          payments: false,
          blog: false,
          contentNegotiation: false,
          cms: false,
        },
        argv: [
          "contact",
          "name:text!",
          'status:select(draft:"Draft",published:"Published")',
          "attachments:files",
          "owner:current_user",
        ],
      }),
    );

    expect(result.creates.map((file) => file.path)).toEqual([
      "src/routes/(app)/contact/+page.svelte",
      "src/routes/(app)/contact/+page.server.ts",
      "src/routes/(app)/contact/server.test.ts",
      "src/lib/schemas/contact.ts",
    ]);

    const page = result.creates.find((file) =>
      file.path.endsWith("+page.svelte"),
    );
    const server = result.creates.find((file) =>
      file.path.endsWith("+page.server.ts"),
    );
    const schema = result.creates.find((file) =>
      file.path.endsWith("src/lib/schemas/contact.ts"),
    );
    const serverTest = result.creates.find((file) =>
      file.path.endsWith("/contact/server.test.ts"),
    );

    expect(page?.content).toContain("const statusLabels =");
    expect(page?.content).toContain(
      '<FileForm.Field {form} name="attachments"',
    );
    expect(page?.content).toContain('name="owner"');
    expect(page?.content).toContain('enctype="multipart/form-data"');
    expect(page?.content).toContain('placeholder="Select an option"');
    expect(page?.content).toContain('placeholder="Search users..."');

    expect(server?.content).toContain("withFiles");
    expect(server?.content).toContain("setFlash");
    expect(serverTest?.content).toContain('describe("GET /contact"');
    expect(serverTest?.content).toContain('describe("POST /contact"');

    expect(schema?.content).toContain(
      "'attachments+': z.instanceof(File).array().optional()",
    );
    expect(schema?.content).toContain(
      "'attachments-': z.string().array().optional()",
    );

    expect(result.components).toEqual([
      "form",
      "input",
      "multiselect",
      "file-form",
      "button",
    ]);
  });

  it("generates a form without a backend when given simple field types", async () => {
    const result = await generateBase(
      makeOptions({
        env: "preview",
        features: {
          auth: false,
          api: false,
          apiKeys: false,
          backend: false,
          i18n: false,
          teams: false,
          payments: false,
          blog: false,
          contentNegotiation: false,
          cms: false,
        },
        argv: ["note", "title:text!", "body:editor"],
      }),
    );

    expect(result.creates.map((file) => file.path)).toEqual([
      "src/routes/(public)/note/+page.svelte",
      "src/routes/(public)/note/+page.server.ts",
      "src/routes/(public)/note/server.test.ts",
      "src/lib/schemas/note.ts",
    ]);

    const schema = result.creates.find((file) =>
      file.path.endsWith("src/lib/schemas/note.ts"),
    );
    expect(schema?.content).not.toContain("@velastack/pocketbase");
    expect(schema?.content).toContain("title: z.string().nonempty()");
  });

  it("generates native markup with no components for ui: plain", async () => {
    const features = {
      auth: false,
      api: false,
      apiKeys: false,
      backend: false,
      i18n: false,
      teams: false,
      payments: false,
      blog: false,
      contentNegotiation: false,
      cms: false,
    };
    const result = await generateBase(
      makeOptions({
        env: "preview",
        features,
        argv: ["note", "title:text!", "done:bool", "cover:file"],
        input: { ui: "plain", flash: false, serverTests: false },
      }),
    );

    expect(result.creates.map((file) => file.path)).toEqual([
      "src/routes/(public)/note/+page.svelte",
      "src/routes/(public)/note/+page.server.ts",
      "src/lib/schemas/note.ts",
    ]);
    expect(result.components).toEqual([]);
    expect(result.packages).toEqual([
      spec("sveltekit-superforms"),
      spec("zod"),
    ]);

    const page = result.creates[0].content;
    expect(page).not.toContain("#lib/components/ui/");
    expect(page).not.toContain("class=");
    expect(page).toContain(
      "const { form: formData, errors, constraints, message, enhance } = superForm(",
    );
    expect(page).toContain(
      '<form method="POST" enctype="multipart/form-data" use:enhance>',
    );
    expect(page).toContain('<p role="status">{$message}</p>');
    expect(page).toContain('<button type="submit">Submit</button>');

    const server = result.creates[1].content;
    expect(server).toContain(
      'import { fail, message, superValidate } from "sveltekit-superforms";',
    );
    expect(server).toContain(
      'return message(form, "Form posted successfully");',
    );
    expect(server).not.toContain("sveltekit-flash-message");
    expect(server).not.toContain("cookies");
  });

  it("keeps flash messages and server tests for ui: plain in a vela project", async () => {
    const result = await generateBase(
      makeOptions({
        env: "preview",
        features: {
          auth: false,
          api: false,
          apiKeys: false,
          backend: false,
          i18n: false,
          teams: false,
          payments: false,
          blog: false,
          contentNegotiation: false,
          cms: false,
        },
        argv: ["note", "done:bool"],
        input: { ui: "plain" },
      }),
    );

    expect(result.creates.map((file) => file.path)).toContain(
      "src/routes/(public)/note/server.test.ts",
    );
    const page = result.creates[0].content;
    expect(page).toContain(
      "const { form: formData, errors, enhance } = superForm(",
    );
    expect(page).not.toContain("$message");
    expect(result.creates[1].content).toContain("setFlash(");
  });

  it("follows the detected ui and route groups of a bare project", async () => {
    const result = await generateBase(
      makeOptions({
        env: "preview",
        argv: ["note", "title:text"],
        features: {
          auth: false,
          api: false,
          apiKeys: false,
          backend: false,
          i18n: false,
          teams: false,
          payments: false,
          blog: false,
          contentNegotiation: false,
          cms: false,
          ui: "plain",
        },
        routeGroups: { public: null, app: null },
        input: { flash: false, serverTests: false },
      }),
    );

    expect(result.creates.map((f) => f.path)).toContain(
      "src/routes/note/+page.svelte",
    );
    expect(result.components).toEqual([]);
    const page = result.creates.find((f) => f.path.endsWith("+page.svelte"));
    expect(page?.content).not.toContain("#lib/components/ui/");
  });

  it("lets input.ui override the detected ui", async () => {
    const result = await generateBase(
      makeOptions({
        env: "preview",
        argv: ["note", "title:text"],
        features: {
          auth: false,
          api: false,
          apiKeys: false,
          backend: false,
          i18n: false,
          teams: false,
          payments: false,
          blog: false,
          contentNegotiation: false,
          cms: false,
          ui: "shadcn",
        },
        input: { ui: "plain" },
      }),
    );
    expect(result.components).toEqual([]);
  });

  it("rejects an unknown ui", async () => {
    await expect(
      generateBase(
        makeOptions({
          env: "preview",
          argv: ["note", "title:text"],
          input: { ui: "bootstrap" },
        }),
      ),
    ).rejects.toThrow('Unknown ui "bootstrap"');
  });

  it("throws when a relation field is requested without a backend", async () => {
    await expect(
      generateBase(
        makeOptions({
          env: "preview",
          features: {
            auth: false,
            api: false,
            apiKeys: false,
            backend: false,
            i18n: false,
            teams: false,
            payments: false,
            blog: false,
            contentNegotiation: false,
            cms: false,
          },
          argv: ["note", "title:text!", "owner:users"],
        }),
      ),
    ).rejects.toThrow();
  });

  it("emits files at a custom --route with dynamic params", async () => {
    const result = await generateBase(
      makeOptions({
        env: "preview",
        features: {
          auth: true,
          api: false,
          apiKeys: false,
          backend: false,
          i18n: false,
          teams: false,
          payments: false,
          blog: false,
          contentNegotiation: false,
          cms: false,
        },
        argv: ["project", "name:text!"],
        input: { route: "(app)/[team_id]/projects/new" },
      }),
    );

    expect(result.creates.map((file) => file.path)).toEqual([
      "src/routes/(app)/[team_id]/projects/new/+page.svelte",
      "src/routes/(app)/[team_id]/projects/new/+page.server.ts",
      "src/routes/(app)/[team_id]/projects/new/server.test.ts",
      "src/lib/schemas/project.ts",
    ]);

    const test = result.creates.find((file) =>
      file.path.endsWith("/projects/new/server.test.ts"),
    );
    expect(test?.content).toContain(
      "// TODO: customize test fixture values for dynamic route params: team_id",
    );
    expect(test?.content).toContain('describe("/test_team_id/projects/new"');
    expect(test?.content).toContain('agent.get("/test_team_id/projects/new")');
  });

  it("returns the same create output in preview and runtime", async () => {
    const argv = ["note", "title:text", "body:editor"];
    // A project that uses prettier without configuring it, like the preview.
    const root = mkdtempSync(path.join(os.tmpdir(), "generate-form-"));
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ devDependencies: { prettier: "^3.0.0" } }),
    );

    const previewResult = await formPattern.generate(
      makeOptions({
        env: "preview",
        argv,
      }),
    );

    const runtimeResult = await formPattern.generate(
      makeOptions({
        env: "runtime",
        root,
        argv,
      }),
    );
    rmSync(root, { recursive: true, force: true });

    expect(runtimeResult.creates).toEqual(previewResult.creates);
    expect(runtimeResult.components).toEqual(previewResult.components);
    expect(runtimeResult.packages).toEqual(previewResult.packages);
  });
});
