import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Component } from 'svelte';
import type { z } from 'zod';
import { deliver, type AttemptLog, type Built, type Outcome, type Transport } from './deliver';
import { render } from './render';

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
	/** `never` for an email that must not arrive twice; see ./deliver.ts. */
	duplicates?: 'tolerate' | 'never';
}

export interface MailConfig {
	/** The first is the default. A call's origin picks one; any other origin gets the first. */
	sites: Site[];
	transport: Transport;
	log: AttemptLog;
	db: () => Promise<Reader>;
	/** Signs the links in emails. */
	secret: string;
	lease?: number;
	/** Queues a delivery (src/lib/workflows/deliver-email.ts). */
	enqueue: (job: Job) => Promise<unknown>;
	/** Runs `fn` with the language set. With enable-i18n this is wuchale's `runWithLocale`. */
	withLocale?: <T>(locale: string | undefined, fn: () => T) => T | Promise<T>;
}

export interface Job {
	mailer: string;
	input: unknown;
	key: string;
	origin?: string;
}

const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();

export function createMail(config: MailConfig) {
	const siteFor = (origin?: string) =>
		config.sites.find((site) => site.origin === origin) ?? config.sites[0];

	/** A link secret that needs no storage: an HMAC of the purpose and the value. */
	function sign(purpose: string, value: string) {
		if (!config.secret) throw new Error('APP_SECRET is not set: cannot sign a link');
		return createHmac('sha256', config.secret).update(`${purpose}:${value}`).digest('base64url');
	}
	function verify(purpose: string, value: string, signature: string | null | undefined) {
		if (!signature || !config.secret) return false;
		const expected = Buffer.from(sign(purpose, value));
		const given = Buffer.from(signature);
		return expected.length === given.length && timingSafeEqual(expected, given);
	}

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
		type Options = { key?: string; origin?: string };

		async function build(input: z.infer<Schema>, key: string, site: Site): Promise<Built | null> {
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
				input,
				db,
				site,
				url: (path) => new URL(path, site.origin).href
			});
			if (!prepared) return null;
			const composed = await compose(spec, prepared.props, site, prepared.locale);
			const domain = site.from.slice(site.from.lastIndexOf('@') + 1).replace(/>$/, '');
			return {
				transport: site.transport ?? config.transport,
				record: {
					to: prepared.to,
					subject: composed.subject,
					locale: prepared.locale ?? '',
					site: site.origin
				},
				message: {
					from: site.from,
					to: oneLine(prepared.to),
					...composed,
					key,
					headers: {
						// From the key, so a second attempt at the same email carries the same id.
						'Message-ID': `<${createHash('sha256').update(key).digest('hex').slice(0, 32)}@${domain}>`,
						'Auto-Submitted': 'auto-generated'
					}
				}
			};
		}

		return {
			...spec,
			/** Sends in this call and says how it went. */
			deliver(input: Input, options: Options = {}): Promise<{ status: Outcome; id?: string }> {
				const parsed = spec.schema.parse(input);
				const key = options.key ?? randomUUID();
				return deliver(
					{
						log: config.log,
						key,
						mailer: spec.name,
						duplicates: spec.duplicates ?? 'tolerate',
						lease: config.lease ?? 120_000
					},
					() => build(parsed, key, siteFor(options.origin))
				);
			},
			/**
			 * Queues the send and returns. The key is made here, once, so however
			 * often the step behind it runs, it is the same email. Pass `key` only
			 * when the caller itself may run twice for one event.
			 */
			async deliverLater(input: Input, options: Options = {}) {
				spec.schema.parse(input);
				const key = options.key ?? randomUUID();
				await config.enqueue({ mailer: spec.name, input, key, origin: options.origin });
				return { key };
			},
			/** What a preview shows: the email for these props, sent nowhere. */
			render: (props: Props, options: { origin?: string; locale?: string } = {}) =>
				compose(spec, props, siteFor(options.origin), options.locale)
		};
	}

	return { defineMailer, sign, verify, siteFor, sends: config.transport.delivers };
}
