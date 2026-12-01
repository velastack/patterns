// SPIKE: what would ship as the `@velastack/mail` package.
import { render as renderSvelte } from 'svelte/server';
import type { Component } from 'svelte';
import type { z } from 'zod';

export interface Message {
	from: string;
	to: string;
	subject: string;
	html: string;
	text: string;
	headers: Record<string, string>;
}

export interface Transport {
	name: string;
	/** False for a transport that keeps the message instead of sending it. */
	delivers: boolean;
	send(message: Message): Promise<{ id?: string }>;
}

/**
 * Thrown by a transport when it knows the message was NOT accepted (could not
 * connect, bad credentials, the server refused the envelope). Anything else a
 * transport throws leaves the outcome unknown, and is never retried.
 */
export class NotAccepted extends Error {
	constructor(
		message: string,
		public cause?: unknown
	) {
		super(message);
	}
}

type Pb = {
	collection(name: string): {
		create(body: Record<string, unknown>): Promise<any>;
		update(id: string, body: Record<string, unknown>): Promise<any>;
		delete(id: string): Promise<any>;
		getFirstListItem(filter: string): Promise<any>;
	};
	filter(expr: string, params: Record<string, unknown>): string;
};

export interface Prepared<Props> {
	to: string;
	props: Props;
	locale?: string;
}

export interface MailerSpec<Schema extends z.ZodType, Props extends Record<string, any>> {
	name: string;
	/** What a call passes, and all that is queued: ids, never records or secrets. */
	schema: Schema;
	/**
	 * Runs at delivery time with a superuser client. Loads what the email
	 * says, so a queued email reflects the data as it is when it is sent.
	 * `null` sends nothing (the invite was cancelled, the user is gone).
	 */
	prepare(context: {
		input: z.infer<Schema>;
		admin: any;
		url: (path: string) => string;
	}): Promise<Prepared<Props> | null>;
	subject(props: Props): string;
	component: Component<Props>;
	/** Sample props, one entry per preview. */
	previews?: Record<string, Props>;
}

export interface MailConfig {
	transport: Transport;
	from: { name?: string; address: string };
	/** Origins a link may point at; the first is the default. */
	origins: string[];
	admin: () => Promise<Pb>;
	/** Queues a delivery. Absent in a project without workflows. */
	enqueue?: (job: DeliveryJob, key: string) => Promise<unknown>;
	wrap?: (run: () => RenderedBody, locale: string | undefined) => RenderedBody | Promise<RenderedBody>;
}

export interface DeliveryJob {
	mailer: string;
	input: unknown;
	key: string;
	origin?: string;
}

export type DeliveryStatus = 'sent' | 'captured' | 'skipped' | 'duplicate' | 'unknown';

interface RenderedBody {
	html: string;
	text: string;
}

const SVELTE_MARKERS = /<!--(?:\[!?|\]|)-->/g;

const ENTITIES: Record<string, string> = {
	'&amp;': '&',
	'&lt;': '<',
	'&gt;': '>',
	'&quot;': '"',
	'&#39;': "'",
	'&nbsp;': ' '
};

/** The text/plain alternative of an email rendered by the components in src/lib/emails. */
export function toText(html: string): string {
	return html
		.replace(/<(style|head|title)[\s\S]*?<\/\1>/gi, '')
		.replace(/<[^>]+data-email-hidden[\s\S]*?<\/[a-z0-9]+>/gi, '')
		.replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => {
			const text = label.replace(/<[^>]+>/g, '').trim();
			return text && text !== href ? `${text}: ${href}` : href;
		})
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<li\b[^>]*>/gi, '- ')
		.replace(/<\/(p|div|h[1-6]|li|tr|table|section)>/gi, '\n\n')
		.replace(/<[^>]+>/g, '')
		.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity])
		.split('\n')
		.map((line) => line.replace(/[ \t]+/g, ' ').trim())
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/** A header value on one line: a CR or LF in user data cannot start a new header. */
const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();

export function createMail(config: MailConfig) {
	const origin = (wanted?: string) =>
		wanted && config.origins.includes(wanted) ? wanted : config.origins[0];

	async function render<Props extends Record<string, any>>(
		spec: Pick<MailerSpec<any, Props>, 'component' | 'subject'>,
		props: Props,
		locale?: string
	) {
		const run = (): RenderedBody => {
			const out = renderSvelte(spec.component, { props });
			const body = out.body.replace(SVELTE_MARKERS, '');
			const html =
				`<!doctype html><html lang="${locale ?? 'en'}"><head><meta charset="utf-8">` +
				`<meta name="viewport" content="width=device-width">` +
				`<meta name="color-scheme" content="light dark">${out.head}</head>` +
				`<body style="margin:0">${body}</body></html>`;
			return { html, text: toText(body) };
		};
		const body = config.wrap ? await config.wrap(run, locale) : run();
		return { subject: oneLine(spec.subject(props)), ...body };
	}

	/** One row per key in `emails`: creating it is the claim, and only one caller can. */
	async function claim(admin: Pb, key: string, mailer: string) {
		const emails = admin.collection('emails');
		for (let round = 0; round < 2; round++) {
			try {
				return await emails.create({ key, mailer, status: 'sending' });
			} catch (error: any) {
				if (error?.response?.data?.key?.code !== 'validation_not_unique') throw error;
			}
			const existing = await emails
				.getFirstListItem(admin.filter('key = {:key}', { key }))
				.catch(() => null);
			// Only a send known to have failed gives the key back. Deleting the row
			// is the hand-over: of two callers, one delete succeeds.
			if (existing?.status !== 'failed') return null;
			try {
				await emails.delete(existing.id);
			} catch {
				return null;
			}
		}
		return null;
	}

	async function deliver<Schema extends z.ZodType, Props extends Record<string, any>>(
		spec: MailerSpec<Schema, Props>,
		rawInput: unknown,
		options: { key: string; origin?: string }
	): Promise<{ status: DeliveryStatus; id?: string }> {
		const input = spec.schema.parse(rawInput);
		const admin = await config.admin();
		const emails = admin.collection('emails');
		const row = await claim(admin, options.key, spec.name);
		if (!row) return { status: 'duplicate' };

		let prepared: Prepared<Props> | null;
		let message: Message;
		try {
			const base = origin(options.origin);
			prepared = await spec.prepare({
				input,
				admin,
				url: (path) => new URL(path, base).href
			});
			if (!prepared) {
				await emails.update(row.id, { status: 'skipped' });
				return { status: 'skipped', id: row.id };
			}
			const rendered = await render(spec, prepared.props, prepared.locale);
			const domain = config.from.address.split('@')[1];
			message = {
				from: config.from.name
					? `"${oneLine(config.from.name).replace(/["\\]/g, '')}" <${config.from.address}>`
					: config.from.address,
				to: oneLine(prepared.to),
				...rendered,
				headers: {
					// The same email, sent twice by accident, carries the same id.
					'Message-ID': `<${row.id}@${domain}>`,
					'X-Entity-Ref-ID': row.id,
					'Auto-Submitted': 'auto-generated'
				}
			};
		} catch (error) {
			// Nothing was handed to a transport: the key is free to try again.
			await emails.update(row.id, { status: 'failed', error: String(error) }).catch(() => {});
			throw error;
		}

		const common = {
			to: message.to,
			subject: message.subject,
			locale: prepared.locale ?? '',
			transport: config.transport.name
		};
		let result: { id?: string };
		try {
			result = await config.transport.send(message);
		} catch (error) {
			if (error instanceof NotAccepted) {
				await emails
					.update(row.id, { ...common, status: 'failed', error: error.message })
					.catch(() => {});
				throw error;
			}
			await emails
				.update(row.id, { ...common, status: 'unknown', error: String(error) })
				.catch(() => {});
			return { status: 'unknown', id: row.id };
		}

		const status = config.transport.delivers ? 'sent' : 'captured';
		// If this write is lost the row stays `sending`, which is never sent again.
		await emails
			.update(row.id, {
				...common,
				status,
				provider_id: result.id ?? '',
				sent: new Date().toISOString(),
				...(config.transport.delivers ? {} : { html: message.html, text: message.text })
			})
			.catch(() => {});
		return { status, id: row.id };
	}

	function defineMailer<Schema extends z.ZodType, Props extends Record<string, any>>(
		spec: MailerSpec<Schema, Props>
	) {
		type Input = z.input<Schema>;
		type Options = { key: string; origin?: string };
		return {
			...spec,
			/** Sends in this call. Resolves once the transport has the message. */
			deliver: (input: Input, options: Options) => deliver(spec, input, options),
			/** Queues the send as a workflow run and returns at once. */
			deliverLater: async (input: Input, options: Options) => {
				spec.schema.parse(input);
				if (!config.enqueue) throw new Error('deliverLater needs workflows');
				await config.enqueue(
					{ mailer: spec.name, input, key: options.key, origin: options.origin },
					options.key
				);
			},
			render: (props: Props, locale?: string) => render(spec, props, locale)
		};
	}

	return { defineMailer, render, origin, configured: config.transport.delivers };
}
