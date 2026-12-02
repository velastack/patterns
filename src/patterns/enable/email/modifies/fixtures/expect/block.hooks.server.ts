import type { ServerInit } from '@sveltejs/kit/hooks';
import {
	POCKETBASE_URL,
	POCKETBASE_SUPERUSER_EMAIL,
	POCKETBASE_SUPERUSER_PASSWORD
} from '$app/env/private';
import { handlePocketbase } from '@velastack/pocketbase';
import { startWorker } from '#lib/server/workflows.js';
import { warmCache } from '#lib/server/cache.js';
import { syncAuthEmails } from '#lib/server/mail/auth.js';

export const handle = handlePocketbase({
	pocketbaseUrl: POCKETBASE_URL,
	superuserEmail: POCKETBASE_SUPERUSER_EMAIL,
	superuserPassword: POCKETBASE_SUPERUSER_PASSWORD
});

export const init: ServerInit = async () => {
	await warmCache();
	// PocketBase's own emails, from the templates in src/lib/emails/auth.
	await syncAuthEmails();
	// the worker last
	await startWorker();
};
