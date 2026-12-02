import { randomUUID } from 'node:crypto';
import type { Component } from 'svelte';
import type { z } from 'zod';
import type { Models } from '@velastack/pocketbase';
import type { RecordService } from 'pocketbase-sveltekit';
import { render } from './render';
import type { Transport } from './transport';

/** One of the sites this app sends as. */
export interface Site {
	name: string;
	/** Where its links point, e.g. https://example.com */
	origin: string;
	/** The sender: `"Acme" <hello@example.com>` */
	from: string;
	/** Only when this site sends through its own mail account. */
	transport?: Transport;
}

type Reads<Record> = Pick<
	RecordService<Record>,
	'getOne' | 'getList' | 'getFullList' | 'getFirstListItem'
>;

/** What `prepare` reads with: the superuser client, without its writes. */
export interface Reader {
	collection<Name extends keyof Models>(name: Name): Reads<Models[Name]>;
	/** Builds a filter with its values escaped: `db.filter('email = {:email}', { email })`. */
	filter(expression: string, params?: Record<string, unknown>): string;
}

export interface MailerSpec<Schema extends z.ZodType, Props extends Record<string, any>> {
	/** Names the mailer in a queued delivery and in a captured email. One per file in src/lib/mailers. */
	name: string;
	/** What a call passes, and all that is queued: ids, never records or secrets. */
	schema: Schema;
	/** Loads what the email says, when it is sent. Reads only. `null` sends nothing. */
	prepare(context: {
		input: z.infer<Schema>;
		db: Reader;
		/** The site the email is from. */
		site: Site;
		/** An absolute link into that site: `url('/dashboard')`. */
		url: (path: string) => string;
	}): Promise<{ to: string; props: Props; locale?: string } | null>;
	subject(props: Props): string;
	component: Component<Props>;
	/** Sample props, one entry per preview at /dev/mail. */
	previews?: Record<string, Props>;
}

export interface MailConfig {
	/** The first is the default. A call's origin picks one; any other origin gets the first. */
	sites: [Site, ...Site[]];
	transport: Transport;
	/** A superuser client. A mailer is handed its reads only. */
	db: () => Promise<Reader>;
	/** Queues a delivery (src/lib/workflows/deliver-email.ts). */
	enqueue: (job: Job, key?: string) => Promise<{ runId: string }>;
	/** Runs `fn` with the language set. With enable-i18n this is wuchale's `runWithLocale`. */
	withLocale?: <T>(locale: string | undefined, fn: () => T) => T | Promise<T>;
}

/** What is queued for one email. */
export interface Job {
	mailer: string;
	input: unknown;
	origin?: string;
}

/**
 * `sent`: the mail server took the message, and nothing more. `captured`: it
 * was kept as a file instead (tests, and development without SMTP).
 * `skipped`: `prepare` returned null.
 */
export type Outcome = { status: 'sent' | 'captured' | 'skipped' };

/** A subject or an address on one line: a line break in a header starts another header. */
const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();

export function createMail(config: MailConfig) {
	const siteFor = (origin?: string): Site =>
		config.sites.find((site) => site.origin === origin) ?? config.sites[0];

	const withLocale = async <T>(locale: string | undefined, fn: () => T | Promise<T>): Promise<T> =>
		config.withLocale ? await config.withLocale(locale, fn) : await fn();

	async function compose<Props extends Record<string, any>>(
		spec: { subject(props: Props): string; component: Component<Props> },
		props: Props,
		site: Site,
		locale?: string
	) {
		const composed = await withLocale(locale, async () => ({
			subject: oneLine(spec.subject(props)),
			// `render` may be async: a library that inlines CSS usually is.
			...(await render(spec.component, props, {
				site: { name: site.name, origin: site.origin },
				locale
			}))
		}));
		// A blank email must never go out looking like a success.
		if (!composed.subject || !composed.text.trim()) {
			throw new Error('The email rendered empty');
		}
		return composed;
	}

	function defineMailer<Schema extends z.ZodType, Props extends Record<string, any>>(
		spec: MailerSpec<Schema, Props>
	) {
		type Input = z.input<Schema>;

		return {
			...spec,
			/**
			 * Loads, renders and sends, in this call. Throws if the mail server
			 * does not take the message. `id` names the email: the workflow passes
			 * its run's, so a step that runs twice sends the same Message-ID.
			 */
			async deliver(
				input: Input,
				options: { origin?: string; id?: string } = {}
			): Promise<Outcome> {
				const parsed = spec.schema.parse(input) as z.infer<Schema>;
				const site = siteFor(options.origin);
				const admin = await config.db();
				const db: Reader = {
					filter: (expression, params) => admin.filter(expression, params),
					collection: (name) => {
						const records = admin.collection(name);
						return {
							getOne: records.getOne.bind(records),
							getList: records.getList.bind(records),
							getFullList: records.getFullList.bind(records),
							getFirstListItem: records.getFirstListItem.bind(records)
						};
					}
				};
				const prepared = await spec.prepare({
					input: parsed,
					db,
					site,
					url: (path) => new URL(path, site.origin).href
				});
				if (!prepared) return { status: 'skipped' };

				const composed = await compose(spec, prepared.props, site, prepared.locale);
				const transport = site.transport ?? config.transport;
				await transport.send({
					id: options.id ?? randomUUID(),
					mailer: spec.name,
					from: site.from,
					to: oneLine(prepared.to),
					...composed
				});
				return { status: transport.sends ? 'sent' : 'captured' };
			},
			/**
			 * Queues the send as a workflow run and returns. The run retries until
			 * the mail server takes the message. Pass `key` when the caller itself
			 * may run twice for one event: the second call starts nothing.
			 */
			async deliverLater(
				input: Input,
				options: { origin?: string; key?: string } = {}
			): Promise<{ runId: string }> {
				spec.schema.parse(input);
				return config.enqueue({ mailer: spec.name, input, origin: options.origin }, options.key);
			},
			/** What a preview shows: the email for these props, sent nowhere. */
			render: (props: Props, options: { origin?: string; locale?: string } = {}) =>
				compose(spec, props, siteFor(options.origin), options.locale)
		};
	}

	return {
		defineMailer,
		/** The site for an origin; the first one for an origin that is not listed, or none. */
		siteFor,
		/** Runs `fn` in a language, as a mailer's templates are rendered. */
		withLocale,
		/** False while email is kept as files instead of being sent. */
		sends: config.transport.sends
	};
}

/** What `mail.defineMailer` returns, whatever its input and props. */
export type Mailer = ReturnType<ReturnType<typeof createMail>['defineMailer']>;
