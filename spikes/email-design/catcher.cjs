// Local SMTP sink for the spike. Appends one JSON line per message to inbox.jsonl.
// If the file ./hang exists, it accepts the message but never answers DATA.
const { SMTPServer } = require('./app/node_modules/smtp-server');
const { simpleParser } = require('./app/node_modules/mailparser');
const fs = require('fs');
const path = require('path');
const inbox = path.join(__dirname, 'inbox.jsonl');
new SMTPServer({
	authOptional: true,
	disabledCommands: ['STARTTLS'],
	onData(stream, session, callback) {
		simpleParser(stream).then((mail) => {
			fs.appendFileSync(
				inbox,
				JSON.stringify({
					at: new Date().toISOString(),
					to: mail.to?.text,
					from: mail.from?.text,
					subject: mail.subject,
					messageId: mail.messageId,
					hasText: !!mail.text,
					hasHtml: !!mail.html,
					xMailer: mail.headers.get('x-mailer') || null,
					text: (mail.text || '').slice(0, 400),
					htmlHead: (mail.html || '').slice(0, 160)
				}) + '\n'
			);
			if (fs.existsSync(path.join(__dirname, 'hang'))) return; // never reply
			callback();
		});
	}
}).listen(1025, '127.0.0.1', () => console.log('catcher on 1025'));
