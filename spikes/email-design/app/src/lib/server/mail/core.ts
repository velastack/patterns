// SPIKE, second pass: the mail runtime a project would have in src/lib/server.
// Changes from the first pass: a row per attempt (no delete hand-over), a lease
// so a dead attempt is taken over, at-least-once unless the mailer says
// `duplicates: 'never'`, an optional key, a sender per site, a read-only
// client in `prepare`, signed links, and html-to-text for the text part.
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { render as renderSvelte } from 'svelte/server';
import { convert } from 'html-to-text';
import type { Component } from 'svelte';
import type { z } from 'zod';

export interface Message {
	from: string;
	to: string;
	subject: string;
	html: string;
	text: string;
	headers: Record<string, string>;
	/** The same for every attempt at one email. A transport may pass it to a provider that dedupes. */
	key: string;
}

export interface Transport {
	name: string;
	/** False for a transport that keeps the message instead of sending it. */
	delivers: boolean;
	send(message: Message): Promise<{ id?: string }>;
}

/** Thrown by a transport that knows the message was not accepted. */
export class NotAccepted extends Error {}

/** Another attempt at this email holds the lease. Retry later. */
export class Busy extends Error {}

type Row = {
	id: string;
	key: string;
	attempt: number;
	status: Status;
	locked_until: string;
};

type Status = 'claimed' | 'sending' | 'accepted' | 'captured' | 'skipped' | 'failed' | 'unknown';

type Collection = {
	create(body: Record<string, unknown>): Promise<any>;
	update(id: string, body: Record<string, unknown>): Promise<any>;
	getOne(id: string, options?: any): Promise<any>;
	getFullList(options?: any): Promise<any[]>;
	getFirstListItem(filter: string, options?: any): Promise<any>;
	getList(page: number, perPage: number, options?: any): Promise<any>;
};
type Pb = { collection(name: string): Collection; filter(expr: string, params: any): string };

/** What `prepare` gets: the superuser client, reads only. */
export interface Reader {
	collection(name: string): Pick<Collection, 'getOne' | 'getFullList' | 'getFirstListItem' | 'getList'>;
	filter: Pb['filter'];
}

export interface Site {
	/** The origin links point at, e.g. https://example.com */
	origin: string;
	from: { name?: string; address: string };
	/** Only when this site sends through its own account. */
	transport?: Transport;
}

export interface Prepared<Props> {
	to: string;
	props: Props;
	locale?: string;
}

export interface MailerSpec<Schema extends z.ZodType, Props extends Record<string, any>> {
	name: string;
	/** What a call passes, and all that is queued: ids, never records or secrets. */
	schema: Schema;
	/** Loads what the email says, at delivery time. Reads only. `null` sends nothing. */
	prepare(context: {
		input: z.infer<Schema>;
		db: Reader;
		site: Site;
		url: (path: string) => string;
	}): Promise<Prepared<Props> | null>;
	subject(props: Props): string;
	component: Component<Props>;
	previews?: Record<string, Props>;
	/**
	 * What to do when an earlier attempt may or may not have reached the mail
	 * server. `tolerate` (the default) sends again: the email arrives, perhaps
	 * twice. `never` holds it for a person.
	 */
	duplicates?: 'tolerate' | 'never';
}

export interface MailConfig {
	transport: Transport;
	/** The first is the default. A call's origin picks one; an unknown origin gets the first. */
	sites: Site[];
	admin: () => Promise<Pb>;
	secret: string;
	/** How long an attempt may take before another may take over. Longer than any transport timeout. */
	lease?: number;
	enqueue?: (job: DeliveryJob) => Promise<unknown>;
	locale?: <T>(run: () => T, locale: string | undefined) => T | Promise<T>;
	/** Called with every message nothing was sent for, in development. */
	onCapture?: (message: Message) => void;
}

export interface DeliveryJob {
	mailer: string;
	input: unknown;
	key: string;
	origin?: string;
}

export type Outcome = 'accepted' | 'captured' | 'skipped' | 'duplicate' | 'unknown';

const DONE: Status[] = ['accepted', 'captured', 'skipped'];

/** A header value on one line. */
const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();

/** Everything Svelte leaves for hydration; Outlook's conditional comments stay. */
const COMMENTS = /<!--(?!\[if\b)[\s\S]*?-->/g;

export function toText(html: string): string {
	return convert(html, {
		wordwrap: false,
		selectors: [
			{ selector: '[data-email-hidden]', format: 'skip' },
			{ selector: 'img', format: 'skip' },
			{ selector: 'a', options: { hideLinkHrefIfSameAsText: true, linkBrackets: false } }
		]
	});
}

export function createMail(config: MailConfig) {
	const lease = config.lease ?? 120_000;
	const siteFor = (origin?: string) =>
		config.sites.find((site) => site.origin === origin) ?? config.sites[0];

	/** A link secret that needs no storage: HMAC of the purpose and the value. */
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

	async function render<Props extends Record<string, any>>(
		spec: Pick<MailerSpec<any, Props>, 'component' | 'subject'>,
		props: Props,
		locale?: string
	) {
		const run = () => {
			const out = renderSvelte(spec.component, { props });
			const body = out.body.replace(COMMENTS, '');
			const html =
				`<!doctype html><html lang="${locale ?? 'en'}"><head><meta charset="utf-8">` +
				`<meta name="viewport" content="width=device-width">` +
				`<meta name="color-scheme" content="light dark">${out.head}</head>` +
				`<body style="margin:0">${body}</body></html>`;
			return { subject: oneLine(spec.subject(props)), html, text: toText(body) };
		};
		const rendered = await (config.locale ? config.locale(run, locale) : run());
		// A blank email must never go out looking like a success.
		if (!rendered.subject || !rendered.text.trim()) {
			throw new Error('The email rendered empty');
		}
		return rendered;
	}

	/**
	 * This attempt's row, or the reason there is none. One row per attempt, and
	 * a unique index on (key, attempt): of two callers that both decide to make
	 * attempt n, one create succeeds.
	 */
	async function claim(
		admin: Pb,
		key: string,
		mailer: string,
		duplicates: 'tolerate' | 'never'
	): Promise<Row | Outcome> {
		const emails = admin.collection('emails');
		const rows: Row[] = await emails.getFullList({
			filter: admin.filter('key = {:key}', { key }),
			sort: 'attempt'
		});
		if (rows.some((row) => DONE.includes(row.status))) return 'duplicate';

		const last = rows.at(-1);
		if (last?.status === 'unknown' && duplicates === 'never') return 'unknown';
		if (last && (last.status === 'claimed' || last.status === 'sending')) {
			if (new Date(last.locked_until).getTime() > Date.now()) {
				throw new Busy(`Attempt ${last.attempt} at ${key} is still running`);
			}
			// Its lease ran out. Before the transport was called nothing can have
			// left; after, we cannot know.
			const status = last.status === 'claimed' ? 'failed' : 'unknown';
			await emails.update(last.id, { status, error: 'The attempt did not finish' });
			if (status === 'unknown' && duplicates === 'never') return 'unknown';
		}

		const attempt = rows.length + 1;
		try {
			return await emails.create({
				key,
				attempt,
				mailer,
				status: 'claimed',
				locked_until: new Date(Date.now() + lease).toISOString()
			});
		} catch (error) {
			const taken = await emails
				.getFirstListItem(admin.filter('key = {:key} && attempt = {:attempt}', { key, attempt }))
				.catch(() => null);
			if (taken) throw new Busy(`Attempt ${attempt} at ${key} was taken`);
			throw error;
		}
	}

	async function deliver<Schema extends z.ZodType, Props extends Record<string, any>>(
		spec: MailerSpec<Schema, Props>,
		rawInput: unknown,
		options: { key?: string; origin?: string } = {}
	): Promise<{ status: Outcome; id?: string }> {
		const input = spec.schema.parse(rawInput);
		const key = options.key ?? randomUUID();
		const duplicates = spec.duplicates ?? 'tolerate';
		const admin = await config.admin();
		const emails = admin.collection('emails');

		const row = await claim(admin, key, spec.name, duplicates);
		if (typeof row === 'string') return { status: row };

		const site = siteFor(options.origin);
		const transport = site.transport ?? config.transport;
		let message: Message;
		try {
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
			if (!prepared) {
				await emails.update(row.id, { status: 'skipped' });
				return { status: 'skipped', id: row.id };
			}
			const rendered = await render(spec, prepared.props, prepared.locale);
			const domain = site.from.address.split('@')[1];
			message = {
				from: site.from.name
					? `"${oneLine(site.from.name).replace(/["\\]/g, '')}" <${site.from.address}>`
					: site.from.address,
				to: oneLine(prepared.to),
				...rendered,
				key,
				headers: {
					// From the key, so a second attempt at the same email carries the same id.
					'Message-ID': `<${createHash('sha256').update(key).digest('hex').slice(0, 32)}@${domain}>`,
					'Auto-Submitted': 'auto-generated'
				}
			};
			await emails.update(row.id, {
				status: 'sending',
				to: message.to,
				subject: message.subject,
				locale: prepared.locale ?? '',
				site: site.origin,
				transport: transport.name
			});
		} catch (error) {
			// The transport was never called: safe to try again.
			await emails.update(row.id, { status: 'failed', error: String(error) }).catch(() => {});
			throw error;
		}

		let result: { id?: string };
		try {
			result = await transport.send(message);
		} catch (error) {
			const known = error instanceof NotAccepted;
			await emails
				.update(row.id, { status: known ? 'failed' : 'unknown', error: String(error) })
				.catch(() => {});
			if (known || duplicates === 'tolerate') throw error;
			return { status: 'unknown', id: row.id };
		}

		const status = transport.delivers ? 'accepted' : 'captured';
		await emails
			.update(row.id, {
				status,
				provider_id: result.id ?? '',
				sent: new Date().toISOString(),
				...(transport.delivers ? {} : { html: message.html, text: message.text })
			})
			.catch(() => {});
		if (!transport.delivers) config.onCapture?.(message);
		return { status, id: row.id };
	}

	function defineMailer<Schema extends z.ZodType, Props extends Record<string, any>>(
		spec: MailerSpec<Schema, Props>
	) {
		type Input = z.input<Schema>;
		type Options = { key?: string; origin?: string };
		return {
			...spec,
			/** Sends in this call and says how it went. */
			deliver: (input: Input, options?: Options) => deliver(spec, input, options),
			/**
			 * Queues the send and returns. The key is made here, once, so however
			 * often the step behind it runs, it is the same email. Pass `key` only
			 * when the caller itself may run twice for one event.
			 */
			deliverLater: async (input: Input, options: Options = {}) => {
				spec.schema.parse(input);
				if (!config.enqueue) throw new Error('deliverLater needs workflows');
				const key = options.key ?? randomUUID();
				await config.enqueue({ mailer: spec.name, input, key, origin: options.origin });
				return { key };
			},
			render: (props: Props, locale?: string) => render(spec, props, locale)
		};
	}

	return {
		defineMailer,
		render,
		sign,
		verify,
		siteFor,
		configured: config.transport.delivers
	};
}
