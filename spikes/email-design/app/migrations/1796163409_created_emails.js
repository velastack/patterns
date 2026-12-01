/// <reference path="../pb_data/types.d.ts" />
migrate(
	(app) => {
		const collection = new Collection({
			type: 'base',
			name: 'emails',
			listRule: null,
			viewRule: null,
			createRule: null,
			updateRule: null,
			deleteRule: null,
			fields: [
				{ name: 'key', type: 'text', required: true, max: 300 },
				{ name: 'mailer', type: 'text', required: true, max: 100 },
				{
					name: 'status',
					type: 'select',
					required: true,
					maxSelect: 1,
					values: ['sending', 'sent', 'captured', 'skipped', 'failed', 'unknown']
				},
				{ name: 'to', type: 'text', max: 320 },
				{ name: 'subject', type: 'text', max: 1000 },
				{ name: 'locale', type: 'text', max: 20 },
				{ name: 'transport', type: 'text', max: 50 },
				{ name: 'provider_id', type: 'text', max: 500 },
				{ name: 'error', type: 'text', max: 5000 },
				{ name: 'sent', type: 'date' },
				{ name: 'html', type: 'text', max: 2000000 },
				{ name: 'text', type: 'text', max: 2000000 },
				{ name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
				{ name: 'updated', type: 'autodate', onCreate: true, onUpdate: true }
			],
			indexes: ['CREATE UNIQUE INDEX `idx_emails_key` ON `emails` (`key`)']
		});
		return app.save(collection);
	},
	(app) => app.delete(app.findCollectionByNameOrId('emails'))
);
