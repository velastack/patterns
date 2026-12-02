/// <reference path="../pb_data/types.d.ts" />
// SPIKE, fourth pass: the invite link's secret is a hidden field PocketBase
// fills in itself, the way it keeps a `tokenKey` on every auth record.
migrate(
	(app) => {
		const invites = app.findCollectionByNameOrId('team_invites');
		invites.fields.add(
			new TextField({ name: 'secret', hidden: true, autogeneratePattern: '[a-zA-Z0-9]{40}', min: 40, max: 40 })
		);
		return app.save(invites);
	},
	() => {}
);
