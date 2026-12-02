import { json, error } from '@sveltejs/kit';
import { z } from 'zod';
import { mail } from '#lib/server/mail.js';
import PasswordReset from '#lib/emails/password-reset.svelte';

/**
 * Renders the emails PocketBase sends itself. data/hooks/mail.pb.js posts what
 * PocketBase knows (the kind, the record, the token) and puts the answer in
 * the message it is about to send. Nothing is sent from here and nothing is
 * read from the database, so the answer holds only what the caller gave.
 */
const body = z.object({
	kind: z.literal('password-reset'),
	token: z.string().min(1),
	record: z.object({ email: z.string(), name: z.string().optional() }),
	origin: z.string().optional()
});

const resetMailer = mail.defineMailer({
	name: 'auth-password-reset',
	schema: z.object({}),
	prepare: async () => null,
	subject: () => 'Reset your password',
	component: PasswordReset
});

export const POST = async ({ request }) => {
	const parsed = body.safeParse(await request.json());
	if (!parsed.success) error(400, 'Bad request');
	const { token, record, origin } = parsed.data;
	const resetUrl = new URL(`/confirm-reset/${token}`, mail.siteFor(origin).origin).href;
	return json(await resetMailer.render({ name: record.name ?? '', resetUrl }, { origin }));
};
