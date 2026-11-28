/** Add sample hosts and a door guard account so you can try the app straight away. */
import { loadConfig } from './config.js';
import { createPool, migrate } from './db.js';
import { hashPassword } from './auth.js';

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
await migrate(db);
const hosts = [
  ['Amaka Obi', 'Finance'], ['Tunde Bakare', 'IT'], ['Grace Mensah', 'Human Resources'],
  ['David Okafor', 'Operations'], ['Sarah Johnson', 'Sales'], ['Front desk', 'Reception'],
];
for (const [name, dept] of hosts) {
  await db.query(
    'INSERT INTO hosts (name, department) SELECT $1, $2 WHERE NOT EXISTS (SELECT 1 FROM hosts WHERE lower(name) = lower($1))',
    [name, dept],
  );
}
const pw = process.env.GUARD_PASSWORD ?? 'door-guard-1234';
await db.query(
  `INSERT INTO users (username, display_name, role, password_hash) VALUES ('guard', 'Door guard', 'guard', $1)
   ON CONFLICT DO NOTHING`,
  [await hashPassword(pw)],
);
console.log(`Added ${hosts.length} sample hosts and a door account: username "guard", password "${pw}".`);
await db.end();
