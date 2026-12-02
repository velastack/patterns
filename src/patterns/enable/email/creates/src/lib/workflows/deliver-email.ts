import { z } from 'zod';
import { ow } from '#lib/server/workflows.js';
import { mailers } from '#lib/server/mail.js';

/**
 * What `mailer.deliverLater()` starts. The input is the mailer's name and its
 * arguments; the email is loaded and rendered when the step runs.
 *
 * A step that fails is tried again, so an email is sent at least once. In the
 * rare case that a run is interrupted after the mail server took the message,
 * it is sent again with the same Message-ID. Runs are listed under Workflows
 * in the PocketBase dashboard: that list is the record of what was sent.
 */
export const deliverEmail = ow.defineWorkflow(
	{
		name: 'deliver-email',
		schema: z.object({ mailer: z.string(), input: z.unknown(), origin: z.string().optional() })
	},
	async ({ input, step, run }) => {
		return await step.run(
			{ name: 'deliver', retryPolicy: { maximumAttempts: 8, initialInterval: '2s' } },
			async () => {
				const mailer = (await mailers()).get(input.mailer);
				if (!mailer) throw new Error(`No mailer named ${input.mailer} in src/lib/mailers`);
				// The run's id names the email, so a second try sends the same one.
				return await mailer.deliver(input.input, { origin: input.origin, id: run.id });
			}
		);
	}
);
