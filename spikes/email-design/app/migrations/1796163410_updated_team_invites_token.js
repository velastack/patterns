/// <reference path="../pb_data/types.d.ts" />
migrate(
	(app) => {
		const invites = app.findCollectionByNameOrId('team_invites');
		const users = app.findCollectionByNameOrId('users');
		invites.fields.add(new TextField({ name: 'token', hidden: true, max: 64 }));
		invites.fields.add(new DateField({ name: 'expires' }));
		invites.fields.add(new NumberField({ name: 'sends', onlyInt: true }));
		invites.fields.add(
			new RelationField({ name: 'invited_by', collectionId: users.id, maxSelect: 1 })
		);
		invites.indexes = ['CREATE UNIQUE INDEX `idx_team_invites_team_email` ON `team_invites` (`team`, `email`)'];
		const admins =
			"((team.team_memberships_via_team.role ?= 'owner' || team.team_memberships_via_team.role ?= 'admin') && team.team_memberships_via_team.user ?= @request.auth.id)";
		const invitee = '(@request.auth.verified = true && email:lower = @request.auth.email:lower)';
		invites.listRule = `${invitee} || ${admins}`;
		invites.viewRule = `${invitee} || ${admins}`;
		app.save(invites);

		const memberships = app.findCollectionByNameOrId('team_memberships');
		memberships.indexes = ['CREATE UNIQUE INDEX `idx_team_memberships_team_user` ON `team_memberships` (`team`, `user`)'];
		return app.save(memberships);
	},
	() => {}
);
