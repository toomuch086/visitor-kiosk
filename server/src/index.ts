import path from 'node:path';
import { httpsOn, loadConfig } from './config.js';
import { createPool, migrate } from './db.js';
import { ensureAdmin } from './auth.js';
import { buildApp, buildRedirectApp } from './app.js';
import { ensureTls } from './tls.js';
import { runRetention } from './services.js';

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
await migrate(db, (m) => console.log(m));

const tls = httpsOn(config) ? ensureTls(path.join(config.DATA_DIR, 'certs'), config.LAN_HOSTS, (m) => console.log(m)) : null;
const app = await buildApp(config, db, tls ? { https: { key: tls.key, cert: tls.cert }, caCert: tls.caCert } : {});
await ensureAdmin(db, config.ADMIN_USERNAME, config.ADMIN_PASSWORD, (m) => app.log.info(m));

let redirect: Awaited<ReturnType<typeof buildRedirectApp>> | null = null;
if (tls) {
  await app.listen({ port: config.HTTPS_PORT, host: config.HOST });
  redirect = await buildRedirectApp(config, tls.caCert);
  await redirect.listen({ port: config.PORT, host: config.HOST });
  // Suggest LAN_HOSTS first (inside Docker the container's own IP is no use to phones), then IP addresses.
  const given = config.LAN_HOSTS.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const lan = tls.names.filter((n) => n !== 'localhost' && n !== '127.0.0.1');
  const urls = [...new Set([...given, ...lan.filter((n) => /^\d/.test(n)), ...lan])].map((n) => `https://${n}:${config.HTTPS_PORT}`);
  app.log.info(`Visitor Kiosk is ready. Open ${urls[0] ?? `https://localhost:${config.HTTPS_PORT}`} on your devices.`);
  app.log.info(`Certificate covers: ${tls.names.join(', ')}. Devices can download the CA at http://<this-computer>:${config.PORT}/ca.crt`);
} else {
  await app.listen({ port: config.PORT, host: config.HOST });
}

// Delete old photos and records on the retention schedule: shortly after start, then hourly.
const sweep = () => runRetention(db).then(
  (r) => (r.photos || r.visits) && app.log.info(`Retention: removed ${r.photos} photos and ${r.visits} old visits.`),
  (e) => app.log.error(e),
);
setTimeout(sweep, 10_000);
const timer = setInterval(sweep, 3600_000);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    app.log.info(`${sig} received, shutting down`);
    clearInterval(timer);
    await redirect?.close();
    await app.close();
    await db.end();
    process.exit(0);
  });
}
