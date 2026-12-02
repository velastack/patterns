import { describe, expect, it } from 'vitest';
import {
	Busy,
	NotAccepted,
	deliver,
	type Attempt,
	type AttemptLog,
	type Built,
	type Status,
	type Transport
} from './deliver';

// The delivery rules, with nothing real behind them: a log in memory, a
// transport that does as it is told, and a clock the test moves.

function memoryLog() {
	const rows: (Attempt & Record<string, unknown>)[] = [];
	const log: AttemptLog = {
		list: async (key) => rows.filter((row) => row.key === key).sort((a, b) => a.attempt - b.attempt),
		create: async (row) => {
			// What the unique index on (key, attempt) does.
			await Promise.resolve();
			if (rows.some((r) => r.key === row.key && r.attempt === row.attempt)) return null;
			const created = { id: `row${rows.length + 1}`, status: 'claimed' as Status, ...row };
			rows.push(created);
			return created;
		},
		update: async (id, patch) => {
			Object.assign(rows.find((row) => row.id === id)!, patch);
		}
	};
	return { log, rows, statuses: () => rows.map((row) => row.status) };
}

function setup(behaviour: 'accept' | 'refuse' | 'break' = 'accept') {
	const sent: string[] = [];
	let mode = behaviour;
	const transport: Transport = {
		name: 'fake',
		delivers: true,
		send: async (message) => {
			if (mode === 'refuse') throw new NotAccepted('550 no');
			sent.push(message.key);
			if (mode === 'break') throw new Error('socket closed');
			return { id: 'provider-1' };
		}
	};
	const build = async (): Promise<Built> => ({
		transport,
		record: { to: 'ada@example.com' },
		message: { from: 'a@x', to: 'ada@example.com', subject: 's', html: '<p>h</p>', text: 'h', headers: {}, key: 'k' }
	});
	const memory = memoryLog();
	let time = 1_000_000;
	const options = (duplicates: 'tolerate' | 'never' = 'tolerate') => ({
		log: memory.log,
		key: 'k',
		mailer: 'test',
		duplicates,
		lease: 60_000,
		now: () => time
	});
	return {
		...memory,
		sent,
		build,
		options,
		become: (next: typeof mode) => (mode = next),
		pass: (ms: number) => (time += ms),
		/** An attempt whose process died: the row is there and nothing will finish it. */
		abandon: async (status: 'claimed' | 'sending') => {
			const row = await memory.log.create({
				key: 'k',
				attempt: memory.rows.length + 1,
				mailer: 'test',
				locked_until: new Date(time + 60_000).toISOString()
			});
			await memory.log.update(row!.id, { status });
		}
	};
}

describe('delivery', () => {
	it('sends once, and a second call with the same key sends nothing', async () => {
		const t = setup();
		expect((await deliver(t.options(), t.build)).status).toBe('accepted');
		expect((await deliver(t.options(), t.build)).status).toBe('duplicate');
		expect(t.sent).toHaveLength(1);
	});

	it('tries again after the mail server refuses', async () => {
		const t = setup('refuse');
		await expect(deliver(t.options(), t.build)).rejects.toBeInstanceOf(NotAccepted);
		t.become('accept');
		expect((await deliver(t.options(), t.build)).status).toBe('accepted');
		expect(t.statuses()).toEqual(['failed', 'accepted']);
		expect(t.sent).toHaveLength(1);
	});

	it('waits while another attempt holds the lease', async () => {
		const t = setup();
		await t.abandon('claimed');
		await expect(deliver(t.options(), t.build)).rejects.toBeInstanceOf(Busy);
		expect(t.sent).toHaveLength(0);
	});

	it('takes over an attempt that died before the transport was called', async () => {
		const t = setup();
		await t.abandon('claimed');
		t.pass(61_000);
		// Even an email that must never arrive twice: nothing can have left.
		expect((await deliver(t.options('never'), t.build)).status).toBe('accepted');
		expect(t.statuses()).toEqual(['failed', 'accepted']);
		expect(t.sent).toHaveLength(1);
	});

	it('sends again after an attempt that died mid-send', async () => {
		const t = setup();
		await t.abandon('sending');
		t.pass(61_000);
		expect((await deliver(t.options(), t.build)).status).toBe('accepted');
		expect(t.statuses()).toEqual(['unknown', 'accepted']);
	});

	it('holds an email that must not arrive twice after an attempt that died mid-send', async () => {
		const t = setup();
		await t.abandon('sending');
		t.pass(61_000);
		expect((await deliver(t.options('never'), t.build)).status).toBe('unknown');
		// And keeps holding it, however often the step runs.
		expect((await deliver(t.options('never'), t.build)).status).toBe('unknown');
		expect(t.statuses()).toEqual(['unknown']);
		expect(t.sent).toHaveLength(0);
	});

	it('retries a send whose outcome is unknown, unless duplicates are forbidden', async () => {
		const tolerant = setup('break');
		await expect(deliver(tolerant.options(), tolerant.build)).rejects.toThrow('socket closed');
		tolerant.become('accept');
		expect((await deliver(tolerant.options(), tolerant.build)).status).toBe('accepted');
		expect(tolerant.sent).toHaveLength(2);

		const strict = setup('break');
		expect((await deliver(strict.options('never'), strict.build)).status).toBe('unknown');
		strict.become('accept');
		expect((await deliver(strict.options('never'), strict.build)).status).toBe('unknown');
		expect(strict.sent).toHaveLength(1);
	});

	it('sends one email when ten attempts start together', async () => {
		const t = setup();
		const results = await Promise.allSettled(
			Array.from({ length: 10 }, () => deliver(t.options(), t.build))
		);
		expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
		expect(results.filter((r) => r.status === 'rejected' && r.reason instanceof Busy)).toHaveLength(9);
		expect(t.sent).toHaveLength(1);
	});

	it('sends nothing when there is nothing to say, and does not ask again', async () => {
		const t = setup();
		expect((await deliver(t.options(), async () => null)).status).toBe('skipped');
		expect((await deliver(t.options(), t.build)).status).toBe('duplicate');
		expect(t.sent).toHaveLength(0);
	});
});
