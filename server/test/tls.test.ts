import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { X509Certificate } from 'node:crypto';
import { ensureTls } from '../src/tls.js';

describe('local HTTPS', () => {
  it('makes a CA and a server certificate it signed, and reuses the CA', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'vk-tls-'));
    const a = ensureTls(dir, '192.168.50.7,kiosk.lan');
    const ca = new X509Certificate(a.caCert);
    const leaf = new X509Certificate(a.cert.split(/(?<=-----END CERTIFICATE-----)/)[0]);
    expect(leaf.verify(ca.publicKey)).toBe(true);
    expect(leaf.subjectAltName).toContain('IP Address:192.168.50.7');
    expect(leaf.subjectAltName).toContain('DNS:kiosk.lan');
    expect(ca.ca).toBe(true);
    const b = ensureTls(dir, '192.168.50.7,kiosk.lan,10.0.0.9');
    expect(b.caCert).toBe(a.caCert);
    expect(b.names).toContain('10.0.0.9');
  }, 60_000);
});
