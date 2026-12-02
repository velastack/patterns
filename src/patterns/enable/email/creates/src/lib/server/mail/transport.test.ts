import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { capture, smtp, type Message } from './transport';

const sendMail = vi.hoisted(() => vi.fn(async (_mail: Record<string, unknown>) => ({})));
const createTransport = vi.hoisted(() =>
	vi.fn((_options: Record<string, unknown>) => ({ sendMail }))
);
vi.mock('nodemailer', () => ({ default: { createTransport } }));

const message: Message = {
	id: 'run-123',
	mailer: 'welcome',
	from: '"Acme" <hello@example.com>',
	to: 'ada@example.com',
	subject: 'Welcome',
	html: '<p>Hello</p>',
	text: 'Hello'
};

beforeEach(() => {
	sendMail.mockClear();
	createTransport.mockClear();
});

// What code that sends, and a mail server that receives, rely on. A transport
// of your own for a provider's API has the same two promises to keep: the
// message's `id` names it on every try, and a failure throws.
describe('smtp', () => {
	it('reads the PB_SMTP_* values as they are in the environment', () => {
		smtp({ host: 'smtp.example.com', port: '465', tls: 'true', username: 'u', password: 'p' });
		expect(createTransport.mock.calls[0][0]).toMatchObject({
			host: 'smtp.example.com',
			port: 465,
			secure: true,
			auth: { user: 'u', pass: 'p' }
		});

		smtp({ host: 'relay.internal' });
		expect(createTransport.mock.calls[1][0]).toMatchObject({
			port: 587,
			secure: false,
			auth: undefined
		});
	});

	it('names the message by its id, so a second try is the same message', async () => {
		const transport = smtp({ host: 'smtp.example.com' });
		await transport.send(message);
		await transport.send(message);

		const [first, second] = sendMail.mock.calls.map(([mail]) => mail);
		expect(first.messageId).toBe('<run-123@example.com>');
		expect(second.messageId).toBe(first.messageId);
		expect(first.headers).toEqual({ 'Auto-Submitted': 'auto-generated' });
	});

	it('gives Resend the id as the key it drops a repeat by', async () => {
		await smtp({ host: 'smtp.resend.com' }).send(message);
		expect(sendMail.mock.calls[0][0].headers).toMatchObject({
			'Resend-Idempotency-Key': 'run-123'
		});
	});

	it('throws when the mail server refuses', async () => {
		sendMail.mockRejectedValueOnce(new Error('550 rejected'));
		await expect(smtp({ host: 'smtp.example.com' }).send(message)).rejects.toThrow('550');
	});
});

describe('capture', () => {
	let dir: string;
	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-'));
	});
	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	// The fields test/mail.ts reads.
	it('keeps the message as a file instead of sending it', async () => {
		const seen: Message[] = [];
		const transport = capture(dir, (kept) => seen.push(kept));
		expect(transport.sends).toBe(false);
		await transport.send(message);

		const [file] = fs.readdirSync(dir);
		const kept = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
		expect(kept).toMatchObject(message);
		expect(new Date(kept.at).getTime()).not.toBeNaN();
		expect(seen).toEqual([message]);
		expect(sendMail).not.toHaveBeenCalled();
	});

	it('removes what it kept more than a week ago', () => {
		const day = 86_400_000;
		fs.writeFileSync(path.join(dir, `${Date.now() - 8 * day}-old.json`), '{}');
		fs.writeFileSync(path.join(dir, `${Date.now() - 6 * day}-recent.json`), '{}');
		capture(dir);
		expect(fs.readdirSync(dir)).toHaveLength(1);
		expect(fs.readdirSync(dir)[0]).toContain('recent');
	});
});
