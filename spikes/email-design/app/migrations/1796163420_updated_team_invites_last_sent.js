/// <reference path="../pb_data/types.d.ts" />
// SPIKE: the invite keeps no token of its own making; see the next migration.
migrate(
	(app) => {
		const invites = app.findCollectionByNameOrId('team_invites');
		invites.fields.removeByName('token');
		invites.fields.add(new DateField({ name: 'last_sent' }));
		return app.save(invites);
	},
	() => {}
);
