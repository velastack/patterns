import nodemailer from 'nodemailer';
import { NotAccepted, type Transport } from './deliver';

/**
 * How a message leaves. `smtp` works with every provider `vela enable email`
 * knows; a provider's own API is another function of this shape.
 */

export interface SmtpSettings {
	host: string;
	port: string;
	tls: string;
	username: string;
	password: string;
}

/** Stages at which an SMTP server has not yet been given the message. */
const BEFORE_DATA = new Set(['CONN', 'EHLO', 'HELO', 'STARTTLS', 'AUTH', 'MAIL FROM', 'RCPT TO']);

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
		delivers: true,
		async send(message) {
			try {
				const info = await transporter.sendMail({
					from: message.from,
					to: message.to,
					subject: message.subject,
					html: message.html,
					text: message.text,
					attachments: message.attachments,
					headers: {
						...message.headers,
						// Resend drops a second message with the same key for 24 hours.
						...(settings.host === 'smtp.resend.com' ? { 'Resend-Idempotency-Key': message.key } : {})
					},
					messageId: message.headers['Message-ID']
				});
				return { id: info.messageId };
			} catch (error: any) {
				const refused = typeof error?.responseCode === 'number' && error.responseCode >= 400;
				const early =
					BEFORE_DATA.has(error?.command) ||
					['ECONNECTION', 'EDNS', 'EAUTH', 'EENVELOPE', 'ECONNREFUSED'].includes(error?.code);
				if (refused || early) throw new NotAccepted(error.message);
				throw error;
			}
		}
	};
}

/** Sends nothing. The log keeps both parts, and `onCapture` sees the message. */
export function capture(onCapture?: (message: Parameters<Transport['send']>[0]) => void): Transport {
	return {
		name: 'capture',
		delivers: false,
		send: async (message) => {
			onCapture?.(message);
			return {};
		}
	};
}
