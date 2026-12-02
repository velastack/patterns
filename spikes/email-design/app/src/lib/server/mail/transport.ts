import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';

/**
 * How a message leaves. `smtp` works with every provider `vela enable email`
 * knows; a provider's own API is another function of this shape.
 */

export interface Message {
	/** The same every time one email is tried. It becomes the Message-ID. */
	id: string;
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
	send(message: Message): Promise<void>;
}

export interface SmtpSettings {
	host: string;
	port: string;
	tls: string;
	username: string;
	password: string;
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
			const domain = message.from.slice(message.from.lastIndexOf('@') + 1).replace(/>$/, '');
			await transporter.sendMail({
				from: message.from,
				to: message.to,
				subject: message.subject,
				html: message.html,
				text: message.text,
				attachments: message.attachments,
				// The same id on every try, so a mail client can tell a repeat.
				messageId: `<${message.id}@${domain}>`,
				headers: {
					'Auto-Submitted': 'auto-generated',
					...message.headers,
					// Resend drops a second message with the same key for 24 hours.
					...(settings.host === 'smtp.resend.com' ? { 'Resend-Idempotency-Key': message.id } : {})
				}
			});
		}
	};
}

/**
 * Sends nothing. Each message is written as a JSON file in `dir`, where a
 * test reads it, and `onCapture` sees it.
 */
export function capture(dir: string, onCapture?: (message: Message) => void): Transport {
	return {
		name: 'capture',
		sends: false,
		async send(message) {
			fs.mkdirSync(dir, { recursive: true });
			const name = `${Date.now()}-${message.id.replace(/[^a-zA-Z0-9-]/g, '')}.json`;
			fs.writeFileSync(path.join(dir, name), JSON.stringify({ at: new Date().toISOString(), ...message }));
			onCapture?.(message);
		}
	};
}
