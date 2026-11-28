/**
 * Local HTTPS for the office network. Phones and tablets only allow the camera on
 * HTTPS pages, so on first start the server makes its own small certificate
 * authority (CA) and a server certificate signed by it. Install the CA on each
 * device once (download it from http://<server>:8080/ca.crt) and the browser
 * warning goes away. The CA is kept, so re-issuing the server certificate (for a
 * new IP address, or when it nears expiry) needs nothing on the devices.
 */
import forge from 'node-forge';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface TlsFiles { key: string; cert: string; caCert: string; names: string[] }

const isIp = (s: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) || s.includes(':');

/** Names and addresses this server can be reached at on the local network. */
export function localNames(extra: string): string[] {
  const names = new Set<string>(['localhost', '127.0.0.1']);
  const host = os.hostname();
  if (host && /^[A-Za-z0-9.-]+$/.test(host)) {
    names.add(host.toLowerCase());
    if (!host.includes('.')) names.add(`${host.toLowerCase()}.local`);
  }
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) names.add(a.address);
  }
  for (const n of extra.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)) names.add(n);
  return [...names];
}

function serial() {
  return '01' + forge.util.bytesToHex(forge.random.getBytesSync(15));
}

function makeCa() {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = serial();
  cert.validity.notBefore = new Date(Date.now() - 86400_000);
  cert.validity.notAfter = new Date(Date.now() + 10 * 365 * 86400_000);
  const attrs = [{ name: 'commonName', value: `Visitor Kiosk Local CA (${os.hostname().slice(0, 30)})` }, { name: 'organizationName', value: 'Visitor Kiosk' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: true, critical: true, pathLenConstraint: 0 },
    { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true },
    { name: 'subjectKeyIdentifier' },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return { key: forge.pki.privateKeyToPem(keys.privateKey), cert: forge.pki.certificateToPem(cert) };
}

function makeServerCert(caKeyPem: string, caCertPem: string, names: string[]) {
  const caKey = forge.pki.privateKeyFromPem(caKeyPem);
  const caCert = forge.pki.certificateFromPem(caCertPem);
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = serial();
  cert.validity.notBefore = new Date(Date.now() - 86400_000);
  // Apple devices reject server certificates valid for longer than 825 days; stay well under.
  cert.validity.notAfter = new Date(Date.now() + 397 * 86400_000);
  cert.setSubject([{ name: 'commonName', value: names.find((n) => !isIp(n) && n !== 'localhost') ?? 'visitor-kiosk' }]);
  cert.setIssuer(caCert.subject.attributes);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, critical: true },
    { name: 'extKeyUsage', serverAuth: true },
    { name: 'subjectAltName', altNames: names.map((n) => (isIp(n) ? { type: 7, ip: n } : { type: 2, value: n })) },
    { name: 'authorityKeyIdentifier', keyIdentifier: caCert.generateSubjectKeyIdentifier().getBytes() },
  ]);
  cert.sign(caKey, forge.md.sha256.create());
  return { key: forge.pki.privateKeyToPem(keys.privateKey), cert: forge.pki.certificateToPem(cert) };
}

/** Load the certificates from `dir`, creating or renewing them as needed. */
export function ensureTls(dir: string, extraNames: string, log: (m: string) => void = () => {}): TlsFiles {
  mkdirSync(dir, { recursive: true });
  const f = (n: string) => path.join(dir, n);
  if (!existsSync(f('ca.key')) || !existsSync(f('ca.crt'))) {
    log('Creating a local certificate authority for HTTPS (one time)…');
    const ca = makeCa();
    writeFileSync(f('ca.key'), ca.key, { mode: 0o600 });
    writeFileSync(f('ca.crt'), ca.cert);
  }
  const caKey = readFileSync(f('ca.key'), 'utf8');
  const caCert = readFileSync(f('ca.crt'), 'utf8');
  const names = localNames(extraNames);

  let renew = !existsSync(f('server.key')) || !existsSync(f('server.crt')) || !existsSync(f('names.json'));
  if (!renew) {
    const had: string[] = JSON.parse(readFileSync(f('names.json'), 'utf8'));
    const cert = forge.pki.certificateFromPem(readFileSync(f('server.crt'), 'utf8'));
    const nearExpiry = cert.validity.notAfter.getTime() - Date.now() < 30 * 86400_000;
    const missing = names.filter((n) => !had.includes(n));
    renew = nearExpiry || missing.length > 0;
    if (missing.length) log(`New network address ${missing.join(', ')}; re-issuing the server certificate.`);
  }
  if (renew) {
    const s = makeServerCert(caKey, caCert, names);
    writeFileSync(f('server.key'), s.key, { mode: 0o600 });
    writeFileSync(f('server.crt'), s.cert);
    writeFileSync(f('names.json'), JSON.stringify(names));
  }
  return {
    key: readFileSync(f('server.key'), 'utf8'),
    cert: readFileSync(f('server.crt'), 'utf8') + caCert,
    caCert,
    names: JSON.parse(readFileSync(f('names.json'), 'utf8')),
  };
}
