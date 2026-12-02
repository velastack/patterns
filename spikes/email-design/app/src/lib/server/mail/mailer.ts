import { randomUUID } from 'node:crypto';
import type { Component } from 'svelte';
import type { z } from 'zod';
import { render } from './render';
import type { Transport } from './transport';

/** One of the sites this app sends as. */
export interface Site {
	name: string;
	/** Where its links point, e.g. https://example.com */
	origin: string;
	from: string;
	/** Only when this site sends through its own mail account. */
	transport?: Transport;
}

/** What `prepare` reads with: the superuser client, without its writes. */
export interface Reader {
	collection(name: string): {
		getOne(id: string, options?: any): Promise<any>;
		getFullList(options?: any): Promise<any[]>;
		getFirstListItem(filter: string, options?: any): Promise<any>;
		getList(page: number, perPage: number, options?: any): Promise<any>;
	};
	filter(expr: string, params: Record<string, unknown>): string;
}

export interface MailerSpec<Schema extends z.ZodType, Props extends Record<string, any>> {
	name: string;
	/** What a call passes, and all that is queued: ids, never records or secrets. */
	schema: Schema;
	/** Loads what the email says, when it is sent. Reads only. `null` sends nothing. */
	prepare(context: {
		input: z.infer<Schema>;
		db: Reader;
		site: Site;
		url: (path: string) => string;
	}): Promise<{ to: string; props: Props; locale?: string } | null>;
	subject(props: Props): string;
	component: Component<Props>;
	/** Sample props, one entry per preview. */
	previews?: Record<string, Props>;
}

export interface MailConfig {
	/** The first is the default. A call's origin picks one; any other origin gets the first. */
	sites: Site[];
	transport: Transport;
	db: () => Promise<Reader>;
	/** Queues a delivery (src/lib/workflows/deliver-email.ts). */
	enqueue: (job: Job, key?: string) => Promise<{ runId: string }>;
	/** Runs `fn` with the language set. With enable-i18n this is wuchale's `runWithLocale`. */
	withLocale?: <T>(locale: string | undefined, fn: () => T) => T | Promise<T>;
}

export interface Job {
	mailer: string;
	input: unknown;
	origin?: string;
}

export type Outcome = { status: 'sent' | 'captured' | 'skipped' };

const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();

export function createMail(config: MailConfig) {
	const siteFor = (origin?: string) =>
		config.sites.find((site) => site.origin === origin) ?? config.sites[0];

	async function compose<Props extends Record<string, any>>(
		spec: Pick<MailerSpec<any, Props>, 'subject' | 'component'>,
		props: Props,
		site: Site,
		locale?: string
	) {
		// `render` may be async: a library that inlines CSS usually is.
		const run = async () => ({
			subject: oneLine(spec.subject(props)),
			...(await render(spec.component, props, { site, locale }))
		});
		const composed = await (config.withLocale ? config.withLocale(locale, run) : run());
		// A blank email must never go out looking like a success.
		if (!composed.subject || !composed.text.trim()) throw new Error('The email rendered empty');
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
			async deliver(input: Input, options: { origin?: string; id?: string } = {}): Promise<Outcome> {
				const parsed = spec.schema.parse(input);
				const site = siteFor(options.origin);
				const admin = await config.db();
				const db: Reader = {
					filter: admin.filter.bind(admin),
					collection: (name) => {
						const c = admin.collection(name);
						return {
							getOne: c.getOne.bind(c),
							getFullList: c.getFullList.bind(c),
							getFirstListItem: c.getFirstListItem.bind(c),
							getList: c.getList.bind(c)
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
			async deliverLater(input: Input, options: { origin?: string; key?: string } = {}) {
				spec.schema.parse(input);
				return config.enqueue({ mailer: spec.name, input, origin: options.origin }, options.key);
			},
			/** What a preview shows: the email for these props, sent nowhere. */
			render: (props: Props, options: { origin?: string; locale?: string } = {}) =>
				compose(spec, props, siteFor(options.origin), options.locale)
		};
	}

	return { defineMailer, siteFor, sends: config.transport.sends };
}
