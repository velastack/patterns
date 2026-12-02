import dedent from "dedent";
import type { File, Options, Result } from "../../../core/types";
import { InvalidArgumentError } from "../../../core/errors";
import { languageFromPath } from "../../../core/util";

export interface MailerArgs {
  /** Kebab-case: the mailer's name and its file names. */
  name: string;
  /** camelCase: the exported binding. */
  exportName: string;
  /** PascalCase: the template, as the mailer imports it. */
  componentName: string;
}

const NAME_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/**
 * Names whose template would land on a file enable-email wrote
 * (`src/lib/emails/layout.svelte`), or beside the folder of auth emails.
 */
const RESERVED = new Set(["layout", "button", "auth", "index"]);

const USAGE = "Invalid command arguments. Expected: <name>";

export function toKebabCase(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[_\s]+/g, "-")
    .toLowerCase();
}

export function toCamelCase(kebab: string): string {
  return kebab.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

export function toPascalCase(kebab: string): string {
  const camel = toCamelCase(kebab);
  return camel.charAt(0).toUpperCase() + camel.slice(1);
}

/** `<name>`: `welcome`, `order-receipt`. `orderReceipt` is read as `order-receipt`. */
export function parseMailerArgs(argv: string[]): MailerArgs {
  const flag = argv.find((arg) => arg.startsWith("-"));
  if (flag) throw new InvalidArgumentError(`Unknown option: ${flag}`);
  if (argv.length !== 1) throw new InvalidArgumentError(USAGE);

  const raw = argv[0];
  const name = toKebabCase(raw);
  if (!NAME_RE.test(name)) {
    throw new InvalidArgumentError(
      `Invalid mailer name: "${raw}". Use letters, numbers and dashes, e.g. order-receipt.`,
    );
  }
  if (RESERVED.has(name)) {
    throw new InvalidArgumentError(
      `"${name}" is taken by a file every email shares. Name the mailer after what it says, e.g. welcome.`,
    );
  }

  return {
    name,
    exportName: toCamelCase(name),
    componentName: toPascalCase(name),
  };
}

/** `order-receipt` as a subject to start from: `Order receipt`. */
function subjectFor(name: string): string {
  const words = name.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function mailerSnippet(args: MailerArgs): string {
  const { name, exportName, componentName } = args;
  return dedent`
    import { z } from 'zod';
    import { mail } from '#lib/server/mail.js';
    import ${componentName} from '#lib/emails/${name}.svelte';

    /**
     * Send from any server code:
     *
     *   await ${exportName}.deliverLater({ userId: user.id }, { origin: url.origin });
     *
     * \`deliverLater\` queues the email and tries again until the mail server
     * takes it; \`deliver\` sends in the call and returns the outcome.
     */
    export const ${exportName} = mail.defineMailer({
    	name: '${name}',
    	// What a call passes, and all that is queued. Ids, not records.
    	schema: z.object({ userId: z.string() }),
    	// Runs when the email is sent, and only reads. Return null to send nothing.
    	async prepare({ input, db, url }) {
    		const user = await db
    			.collection('users')
    			.getOne(input.userId)
    			.catch(() => null);
    		if (!user?.email) return null;
    		return { to: user.email, props: { name: user.name ?? '', url: url('/') } };
    	},
    	subject: () => '${subjectFor(name)}',
    	component: ${componentName},
    	// What /dev/mail/${name} shows while \`vela dev\` runs.
    	previews: { default: { name: 'Ada', url: 'https://example.com/' } }
    });
  `;
}

function templateSnippet(args: MailerArgs): string {
  return dedent`
    <script lang="ts">
    	import Layout from './layout.svelte';
    	import Button from './button.svelte';

    	let { name, url }: { name: string; url: string } = $props();
    </script>

    <Layout preheader="${subjectFor(args.name)}">
    	<p style="margin:0 0 16px">Hello{name ? \` \${name}\` : ''},</p>
    	<p style="margin:0 0 16px">Write what this email says here.</p>
    	<Button href={url}>Open the app</Button>
    </Layout>
  `;
}

function testSnippet(args: MailerArgs): string {
  const { name, exportName } = args;
  return dedent`
    import { afterAll, beforeAll, describe, expect, it } from 'vitest';
    import { startWorker, stopWorker } from '#lib/server/workflows.js';
    import { emails, waitForEmail } from '../../../test/mail';
    import { ${exportName} } from './${name}';

    describe('${name}', () => {
    	// \`deliverLater\` starts a run of the deliver-email workflow. The test
    	// process runs a worker of its own, so the run completes here without
    	// going through the dev server.
    	beforeAll(() => startWorker());
    	afterAll(() => stopWorker());

    	// Nothing is sent under \`vela test:server\`: the email is kept, and read here.
    	it('reaches the user', async (context) => {
    		const result = await ${exportName}.deliver({ userId: context.user.id });
    		expect(result.status).toBe('captured');

    		const [email] = emails({ to: context.user.email, mailer: '${name}' });
    		expect(email.subject).toBe('${subjectFor(name)}');
    		expect(email.text).toContain('Hello');
    		expect(email.links).toHaveLength(1);
    	});

    	it('sends nothing to a user who is gone', async () => {
    		const result = await ${exportName}.deliver({ userId: 'nobody000000000' });
    		expect(result.status).toBe('skipped');
    	});

    	it('is sent later when queued', async (context) => {
    		const { runId } = await ${exportName}.deliverLater({ userId: context.user.id });
    		expect(runId).toBeTruthy();

    		const email = await waitForEmail({ to: context.user.email, mailer: '${name}' });
    		expect(email.subject).toBe('${subjectFor(name)}');
    	});
    });
  `;
}

function toFile(path: string, content: string): File {
  return {
    path,
    language: languageFromPath(path),
    content: `${content}\n`,
    status: "success",
  };
}

export async function generate(options: Options): Promise<Result> {
  const args = parseMailerArgs(options.argv);

  const creates = [
    toFile(`src/lib/emails/${args.name}.svelte`, templateSnippet(args)),
    toFile(`src/lib/mailers/${args.name}.ts`, mailerSnippet(args)),
    // Named to match the `server` filter `vela test:server` runs by default.
    toFile(`src/lib/mailers/${args.name}.server.test.ts`, testSnippet(args)),
  ];

  return {
    creates,
    modifies: [],
    deletes: [],
    components: [],
    packages: [],
    collections: [],
    collectionPatches: [],
    collectionDrops: [],
  } satisfies Result;
}
