/// <reference path="../pb_data/types.d.ts" />
// SPIKE, second pass: a row per attempt with a lease, and no stored invite token.
migrate(
	(app) => {
		const emails = app.findCollectionByNameOrId('emails');
		emails.fields.add(new NumberField({ name: 'attempt', onlyInt: true }));
		emails.fields.add(new DateField({ name: 'locked_until' }));
		emails.fields.add(new TextField({ name: 'site', max: 200 }));
		const status = emails.fields.getByName('status');
		status.values = ['claimed', 'sending', 'accepted', 'captured', 'skipped', 'failed', 'unknown'];
		emails.indexes = [
			'CREATE UNIQUE INDEX `idx_emails_key_attempt` ON `emails` (`key`, `attempt`)',
			'CREATE INDEX `idx_emails_to_created` ON `emails` (`to`, `created`)'
		];
		app.save(emails);

		const invites = app.findCollectionByNameOrId('team_invites');
		invites.fields.removeByName('token');
		invites.fields.add(new DateField({ name: 'last_sent' }));
		return app.save(invites);
	},
	() => {}
);
