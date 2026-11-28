// Print this computer's local network addresses, to put in LAN_HOSTS and to type on phones.
import os from 'node:os';
const rows = [];
for (const [name, list] of Object.entries(os.networkInterfaces())) {
  for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) rows.push([name, a.address]);
}
if (!rows.length) console.log('No network address found. Is this computer on Wi-Fi?');
for (const [name, ip] of rows) console.log(`${ip.padEnd(16)} (${name})  ->  https://${ip}:8443`);
