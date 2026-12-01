/// <reference path="../types.d.ts" />

// PocketBase sends its own auth emails; the app writes them. The hook asks the
// SvelteKit server for the subject and bodies and PocketBase sends the answer.
// If the app does not answer, PocketBase's built-in template goes out instead.
onMailerRecordPasswordResetSend((e) => {
	try {
		const res = $http.send({
			url: e.app.settings().meta.appURL.replace(/\/$/, '') + '/api/mail/auth',
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				kind: 'password-reset',
				token: e.meta.token,
				record: { email: e.record.email(), name: e.record.getString('name') }
			}),
			timeout: 5
		});
		if (res.statusCode === 200 && res.json && res.json.html) {
			e.message.subject = res.json.subject;
			e.message.html = res.json.html;
			e.message.text = res.json.text;
		} else {
			e.app.logger().warn('The app did not render the email', 'status', res.statusCode);
		}
	} catch (err) {
		e.app.logger().warn('The app did not render the email', 'error', String(err));
	}
	e.next();
}, 'users');
