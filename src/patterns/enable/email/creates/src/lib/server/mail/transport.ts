import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';

/**
 * How a message leaves. `smtp` works with every provider `vela enable email`
 * knows. To call a provider's own API instead, write another function that
 * returns a `Transport` and use it in src/lib/server/mail.ts.
 */

/** One email, ready to go: what a transport is handed. */
export interface Message {
	/** The same every time one email is tried. It becomes the Message-ID. */
	id: string;
	/** The name of the mailer it came from. */
	mailer: string;
	from: string;
	to: string;
	subject: string;
	html: string;
	text: string;
	headers?: Record<string, string>;
	attachments?: { filename: string; content: Uint8Array | string; contentType?: string }[];
}

export interface Transport {
	name: string;
	/** False for a transport that keeps the message instead of sending it. */
	sends: boolean;
	/** Resolves once the message is handed over; throws when it was not. */
	send(message: Message): Promise<void>;
}

/** The PB_SMTP_* values, as they are in the environment. */
export interface SmtpSettings {
	host: string;
	port?: string;
	/** `true` to connect with TLS from the start (port 465). */
	tls?: string;
	username?: string;
	password?: string;
}

export function smtp(settings: SmtpSettings): Transport {
	const transporter = nodemailer.createTransport({
		host: settings.host,
		port: Number(settings.port || 587),
		secure: settings.tls === 'true',
		auth: settings.username ? { user: settings.username, pass: settings.password } : undefined,
		connectionTimeout: 10_000,
		socketTimeout: 20_000
	});
	return {
		name: 'smtp',
		sends: true,
		async send(message) {
			const domain = message.from.slice(message.from.lastIndexOf('@') + 1).replace(/>\s*$/, '');
			await transporter.sendMail({
				from: message.from,
				to: message.to,
				subject: message.subject,
				html: message.html,
				text: message.text,
				attachments: message.attachments?.map((attachment) => ({
					...attachment,
					content:
						typeof attachment.content === 'string'
							? attachment.content
							: Buffer.from(attachment.content)
				})),
				// The same id on every try, so a mail client can tell a repeat.
				messageId: `<${message.id}@${domain}>`,
				headers: {
					// Says a program sent this, so an out-of-office reply is not sent back.
					'Auto-Submitted': 'auto-generated',
					...message.headers,
					// Resend drops a second message with the same key for 24 hours.
					...(settings.host === 'smtp.resend.com' ? { 'Resend-Idempotency-Key': message.id } : {})
				}
			});
		}
	};
}

/** How long a message that was not sent is kept. */
const KEEP_DAYS = 7;

/**
 * Sends nothing. Each message is written as a JSON file in `dir`, where
 * test/mail.ts reads it, and `onCapture` sees it. Files older than a week are
 * removed when the transport is made.
 */
export function capture(dir: string, onCapture?: (message: Message) => void): Transport {
	prune(dir);
	return {
		name: 'capture',
		sends: false,
		async send(message) {
			fs.mkdirSync(dir, { recursive: true });
			const name = `${Date.now()}-${message.id.replace(/[^a-zA-Z0-9-]/g, '')}.json`;
			fs.writeFileSync(
				path.join(dir, name),
				JSON.stringify({ at: new Date().toISOString(), ...message })
			);
			onCapture?.(message);
		}
	};
}

function prune(dir: string) {
	const oldest = Date.now() - KEEP_DAYS * 86_400_000;
	try {
		for (const name of fs.readdirSync(dir)) {
			// The name starts with the time the message was written.
			const written = Number(name.split('-')[0]);
			if (name.endsWith('.json') && written < oldest) fs.rmSync(path.join(dir, name));
		}
	} catch {
		// no directory yet: nothing was captured
	}
}
