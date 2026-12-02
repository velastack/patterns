import {
	POCKETBASE_URL,
	POCKETBASE_SUPERUSER_EMAIL,
	POCKETBASE_SUPERUSER_PASSWORD
} from '$app/env/private';
import { handlePocketbase } from '@velastack/pocketbase';
import type { ServerInit } from '@sveltejs/kit/hooks';
import { startWorker } from '#lib/server/workflows.js';
import { syncAuthEmails } from '#lib/server/mail/auth.js';

export const handle = handlePocketbase({
	pocketbaseUrl: POCKETBASE_URL,
	superuserEmail: POCKETBASE_SUPERUSER_EMAIL,
	superuserPassword: POCKETBASE_SUPERUSER_PASSWORD
});

// Runs once when the server starts: executes the workflows in src/lib/workflows.
export const init: ServerInit = async () => {
	// PocketBase's own emails, from the templates in src/lib/emails/auth.
	await syncAuthEmails();
	await startWorker();
};
