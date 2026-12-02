/**
 * The delivery rules. An email is tried until the mail server accepts it and
 * never after: each try is one row in the log, numbered, and only one caller
 * can create a given number.
 *
 * Nothing here knows about PocketBase, SMTP or Svelte. `log` keeps the
 * attempts (./log.ts), and `build` loads and renders the email and says which
 * transport takes it (../mail.ts).
 */

export interface Message {
	from: string;
	to: string;
	subject: string;
	html: string;
	text: string;
	headers: Record<string, string>;
	attachments?: { filename: string; content: Uint8Array | string; contentType?: string }[];
	/** The same for every attempt at one email. A transport may hand it to a provider that dedupes. */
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

/** Another attempt at this email holds the lease. Try again later. */
export class Busy extends Error {}

export type Status = 'claimed' | 'sending' | 'accepted' | 'captured' | 'skipped' | 'failed' | 'unknown';

export interface Attempt {
	id: string;
	key: string;
	attempt: number;
	status: Status;
	locked_until: string;
}

export interface AttemptLog {
	/** Every attempt at this key, oldest first. */
	list(key: string): Promise<Attempt[]>;
	/** The new attempt, or `null` when that number is already taken. */
	create(row: { key: string; attempt: number; mailer: string; locked_until: string }): Promise<Attempt | null>;
	update(id: string, patch: Record<string, unknown>): Promise<void>;
}

export type Outcome = 'accepted' | 'captured' | 'skipped' | 'duplicate' | 'unknown';

export interface Built {
	message: Message;
	transport: Transport;
	/** Saved on the attempt: who it is to, what it says, where it is from. */
	record: Record<string, unknown>;
}

export interface DeliverOptions {
	log: AttemptLog;
	key: string;
	mailer: string;
	/**
	 * What to do when an earlier attempt may or may not have reached the mail
	 * server. `tolerate` sends again: the email arrives, perhaps twice.
	 * `never` holds it for a person.
	 */
	duplicates: 'tolerate' | 'never';
	/** How long an attempt may take before another may take over. Longer than any transport timeout. */
	lease: number;
	now?: () => number;
}

const DONE: Status[] = ['accepted', 'captured', 'skipped'];

export async function deliver(
	options: DeliverOptions,
	build: () => Promise<Built | null>
): Promise<{ status: Outcome; id?: string }> {
	const { log, key, mailer, duplicates, lease } = options;
	const now = options.now ?? Date.now;

	const attempts = await log.list(key);
	if (attempts.some((attempt) => DONE.includes(attempt.status))) return { status: 'duplicate' };

	const last = attempts.at(-1);
	if (last?.status === 'unknown' && duplicates === 'never') return { status: 'unknown', id: last.id };
	if (last && (last.status === 'claimed' || last.status === 'sending')) {
		if (new Date(last.locked_until).getTime() > now()) {
			throw new Busy(`Attempt ${last.attempt} at ${key} is still running`);
		}
		// Its lease ran out. Before the transport was called nothing can have
		// left; after, there is no telling.
		const status = last.status === 'claimed' ? 'failed' : 'unknown';
		await log.update(last.id, { status, error: 'The attempt did not finish' });
		if (status === 'unknown' && duplicates === 'never') return { status: 'unknown', id: last.id };
	}

	const mine = await log.create({
		key,
		attempt: attempts.length + 1,
		mailer,
		locked_until: new Date(now() + lease).toISOString()
	});
	if (!mine) throw new Busy(`Attempt ${attempts.length + 1} at ${key} was taken`);

	let built: Built | null;
	try {
		built = await build();
		if (!built) {
			await log.update(mine.id, { status: 'skipped' });
			return { status: 'skipped', id: mine.id };
		}
		await log.update(mine.id, { status: 'sending', transport: built.transport.name, ...built.record });
	} catch (error) {
		// The transport was never called: safe to try again.
		await log.update(mine.id, { status: 'failed', error: String(error) }).catch(() => {});
		throw error;
	}

	const { message, transport } = built;
	let result: { id?: string };
	try {
		result = await transport.send(message);
	} catch (error) {
		const known = error instanceof NotAccepted;
		await log
			.update(mine.id, { status: known ? 'failed' : 'unknown', error: String(error) })
			.catch(() => {});
		if (known || duplicates === 'tolerate') throw error;
		return { status: 'unknown', id: mine.id };
	}

	const status = transport.delivers ? 'accepted' : 'captured';
	// If this write is lost the attempt stays `sending` and is judged like a crash.
	await log
		.update(mine.id, {
			status,
			provider_id: result.id ?? '',
			sent: new Date(now()).toISOString(),
			...(transport.delivers ? {} : { html: message.html, text: message.text })
		})
		.catch(() => {});
	return { status, id: mine.id };
}
