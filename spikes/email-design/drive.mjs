// Creates an owner and a team as superuser, then posts the invite form to the app as that owner.
import PocketBase from './app/node_modules/pocketbase/dist/pocketbase.es.mjs';
import fs from 'node:fs';
const [, , cmd, arg] = process.argv;
const meta = JSON.parse(fs.readFileSync('./app/node_modules/.vite/_pocketbase_metadata.json', 'utf8'));
const env = Object.fromEntries(fs.readFileSync('./app/.env', 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const admin = new PocketBase(meta.pocketbaseUrl);
await admin.collection('_superusers').authWithPassword(env.POCKETBASE_SUPERUSER_EMAIL, env.POCKETBASE_SUPERUSER_PASSWORD);
const app = 'http://localhost:5173';
if (cmd === 'invite') {
	const r = Math.random().toString(36).slice(2);
	const owner = await admin.collection('users').create({ email: `owner-${r}@example.com`, name: 'Ada Lovelace', password: 'password', passwordConfirm: 'password', verified: true });
	const team = await admin.collection('teams').create({ name: 'Acme Design', owner: owner.id });
	await admin.collection('team_memberships').create({ team: team.id, user: owner.id, role: 'owner' });
	const pb = new PocketBase(meta.pocketbaseUrl);
	await pb.collection('users').authWithPassword(owner.email, 'password');
	const cookie = pb.authStore.exportToCookie().split(';')[0] + (process.env.LOCALE ? `; locale=${process.env.LOCALE}` : '');
	const to = arg || `invitee-${r}@example.com`;
	const res = await fetch(`${app}/teams/${team.id}/invite`, { method: 'POST', redirect: 'manual', headers: { cookie, origin: app, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email: to }) });
	console.log('POST invite ->', res.status, 'to', to);
} else if (cmd === 'emails') {
	const rows = await admin.collection('emails').getFullList({ sort: 'created' });
	for (const r of rows) console.log(r.key, '|', r.status, '|', r.transport, '|', r.to, '| html stored:', r.html.length, '| error:', r.error.slice(0, 80));
} else if (cmd === 'reset') {
	const pb = new PocketBase(meta.pocketbaseUrl);
	const r = Math.random().toString(36).slice(2);
	const u = await admin.collection('users').create({ email: `reset-${r}@example.com`, name: 'Grace Hopper', password: 'password', passwordConfirm: 'password' });
	await pb.collection('users').requestPasswordReset(u.email);
	console.log('requested reset for', u.email);
} else if (cmd === 'runs') {
	const res = await admin.send('/api/collections/_superusers/auth-refresh', { method: 'POST' }).catch(() => null);
	console.log('ok', !!res);
}
