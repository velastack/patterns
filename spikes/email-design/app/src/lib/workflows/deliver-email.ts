import { z } from 'zod';
import { ow } from '#lib/server/workflows.js';
import { mailers } from '#lib/server/mail.js';

/**
 * What `mailer.deliverLater()` starts. The input is the mailer's name, its
 * arguments and the key made when it was queued; the email is loaded and
 * rendered when the step runs. The step can run more than once (a restart, a
 * lost lease, a mail server that was down): each run is one attempt in the
 * `emails` collection, and an email already accepted is not sent again.
 */
export const deliverEmail = ow.defineWorkflow(
	{
		name: 'deliver-email',
		schema: z.object({
			mailer: z.string(),
			input: z.unknown(),
			key: z.string(),
			origin: z.string().optional()
		})
	},
	async ({ input, step }) => {
		return await step.run(
			{ name: 'deliver', retryPolicy: { maximumAttempts: 8, initialInterval: '2s' } },
			async () => {
				const mailer = (await mailers()).get(input.mailer);
				if (!mailer) throw new Error(`No mailer named ${input.mailer}`);
				return await mailer.deliver(input.input, { key: input.key, origin: input.origin });
			}
		);
	}
);
