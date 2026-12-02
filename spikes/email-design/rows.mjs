import PocketBase from './app/node_modules/pocketbase/dist/pocketbase.es.mjs';
import fs from 'node:fs';
const meta = JSON.parse(fs.readFileSync('./app/node_modules/.vite/_pocketbase_metadata.json', 'utf8'));
const env = Object.fromEntries(fs.readFileSync('./app/.env', 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const admin = new PocketBase(meta.pocketbaseUrl);
await admin.collection('_superusers').authWithPassword(env.POCKETBASE_SUPERUSER_EMAIL, env.POCKETBASE_SUPERUSER_PASSWORD);
const rows = await admin.collection('emails').getFullList({ sort: 'created,attempt', filter: `mailer ~ "spike-ping"` });
for (const r of rows) console.log(r.mailer.padEnd(16), r.key.slice(0, 8), 'attempt', r.attempt, '|', r.status.padEnd(8), '|', r.to || '(not prepared)', '|', r.site, '|', r.error.slice(0, 50));
