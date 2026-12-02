// SPIKE: `@velastack/mail/smtp` and the capture transport.
import nodemailer from 'nodemailer';
import { NotAccepted, type Transport } from './core';

export interface SmtpEnv {
	PB_SMTP_HOST: string;
	PB_SMTP_PORT: string;
	PB_SMTP_TLS: string;
	PB_SMTP_USERNAME: string;
	PB_SMTP_PASSWORD: string;
}

/** Stages at which an SMTP server has not yet been given the message body. */
const BEFORE_DATA = new Set(['CONN', 'EHLO', 'HELO', 'STARTTLS', 'AUTH', 'MAIL FROM', 'RCPT TO']);

/** SMTP through the settings `vela enable email` writes for PocketBase. */
export function smtp(env: SmtpEnv): Transport {
	const transporter = nodemailer.createTransport({
		host: env.PB_SMTP_HOST,
		port: Number(env.PB_SMTP_PORT || 587),
		secure: env.PB_SMTP_TLS === 'true',
		auth: env.PB_SMTP_USERNAME
			? { user: env.PB_SMTP_USERNAME, pass: env.PB_SMTP_PASSWORD }
			: undefined,
		connectionTimeout: 10_000,
		socketTimeout: 20_000
	});
	return {
		name: 'smtp',
		delivers: true,
		async send(message) {
			try {
				const info = await transporter.sendMail({
					from: message.from,
					to: message.to,
					subject: message.subject,
					html: message.html,
					text: message.text,
					headers: {
						...message.headers,
						// Resend drops a second message with the same key for 24 hours.
						...(env.PB_SMTP_HOST === 'smtp.resend.com'
							? { 'Resend-Idempotency-Key': message.key }
							: {})
					},
					messageId: message.headers['Message-ID']
				});
				return { id: info.messageId };
			} catch (error: any) {
				const refused = typeof error?.responseCode === 'number' && error.responseCode >= 400;
				const early =
					BEFORE_DATA.has(error?.command) ||
					['ECONNECTION', 'EDNS', 'EAUTH', 'EENVELOPE', 'ECONNREFUSED'].includes(error?.code);
				if (refused || early) throw new NotAccepted(error.message, error);
				throw error;
			}
		}
	};
}

/** Keeps every message in the `emails` collection, bodies included. Sends nothing. */
export function capture(): Transport {
	return { name: 'capture', delivers: false, send: async () => ({}) };
}
