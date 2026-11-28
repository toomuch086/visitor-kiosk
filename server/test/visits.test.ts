import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, pairKiosk, PHOTO, setup, type Harness } from './helpers.js';
import { badgeCodeFrom } from '../src/services.js';

let h: Harness;
let kiosk: string;
let hostId: string;

beforeAll(async () => {
  h = await setup();
  kiosk = (await pairKiosk(h)).cookie;
  hostId = (await call(h, h.admin, 'POST', '/api/hosts', { name: 'Amaka Obi', department: 'Finance' })).body.id;
});
afterAll(() => h.close());

const register = (extra: Record<string, unknown> = {}) =>
  call(h, kiosk, 'POST', '/api/kiosk/visits', { visitorName: 'Jane Visitor', company: 'Acme', hostId, photo: PHOTO, consent: true, ...extra });

describe('kiosk', () => {
  it('needs pairing', async () => {
    expect((await call(h, '', 'GET', '/api/kiosk/hosts')).status).toBe(401);
    expect((await call(h, h.admin, 'GET', '/api/kiosk/hosts')).status).toBe(401);
    const hosts = await call(h, kiosk, 'GET', '/api/kiosk/hosts');
    expect(hosts.body.map((x: any) => x.name)).toEqual(['Amaka Obi']);
  });

  it('rejects a wrong or reused pairing code', async () => {
    const d = await call(h, h.admin, 'POST', '/api/devices', { name: 'Spare' });
    expect((await call(h, '', 'POST', '/api/kiosk/pair', { code: d.body.code === '000000' ? '000001' : '000000' })).status).toBe(400);
    expect((await call(h, '', 'POST', '/api/kiosk/pair', { code: d.body.code })).status).toBe(200);
    expect((await call(h, '', 'POST', '/api/kiosk/pair', { code: d.body.code })).status).toBe(400);
  });

  it('requires a photo, consent and a host', async () => {
    expect((await register({ photo: null })).body.error).toMatch(/photo/);
    expect((await register({ consent: false })).status).toBe(400);
    expect((await register({ hostId: null })).body.error).toMatch(/visiting/);
    expect((await register({ photo: 'data:image/png;base64,AAAA' })).body.error).toMatch(/JPEG/);
  });

  it('accepts a host who is not on the list by name', async () => {
    const r = await register({ hostId: null, hostName: 'Someone New' });
    expect(r.status).toBe(200);
    expect(r.body.visit.hostName).toBe('Someone New');
  });
});

describe('door scanning', () => {
  it('checks a visitor in and out, and allows re-entry', async () => {
    const r = await register();
    expect(r.status).toBe(200);
    const code = r.body.badgeCode as string;
    const id = r.body.visit.id as string;

    // The QR holds a badge link; the scanner accepts the link or the bare code.
    const scan1 = await call(h, h.guard, 'POST', '/api/scan', { code: `https://192.168.1.20:8443/b/${code}` });
    expect(scan1.body.action).toBe('check_in');
    expect(scan1.body.visit.visitorName).toBe('Jane Visitor');
    expect(scan1.body.visit.hasPhoto).toBe(true);

    const inn = await call(h, h.guard, 'POST', `/api/visits/${id}/check-in`, {});
    expect(inn.body.status).toBe('on_site');
    expect(inn.body.checkedInBy).toBe('Door Guard');
    expect((await call(h, h.guard, 'POST', `/api/visits/${id}/check-in`, {})).status).toBe(409);

    const ov = await call(h, h.admin, 'GET', '/api/overview');
    expect(ov.body.onSite.map((v: any) => v.id)).toContain(id);

    expect((await call(h, h.guard, 'POST', '/api/scan', { code })).body.action).toBe('check_out');
    expect((await call(h, h.guard, 'POST', `/api/visits/${id}/check-out`, {})).body.status).toBe('left');

    const again = await call(h, h.guard, 'POST', '/api/scan', { code });
    expect(again.body.action).toBe('check_in');
    expect((await call(h, h.guard, 'POST', `/api/visits/${id}/check-in`, {})).body.status).toBe('on_site');

    const detail = await call(h, h.admin, 'GET', `/api/visits/${id}`);
    expect(detail.body.events.map((e: any) => e.action)).toEqual(['visitor_registered', 'checked_in', 'checked_out', 'checked_in_again']);
  });

  it('refuses expired, cancelled and unknown badges', async () => {
    const r = await register();
    await h.db.query(`UPDATE visits SET badge_expires_at = now() - interval '1 minute' WHERE id = $1`, [r.body.visit.id]);
    const s = await call(h, h.guard, 'POST', '/api/scan', { code: r.body.badgeCode });
    expect(s.body.action).toBeNull();
    expect(s.body.problem).toMatch(/expired/);
    expect((await call(h, h.guard, 'POST', `/api/visits/${r.body.visit.id}/check-in`, {})).status).toBe(409);

    const c = await register();
    expect((await call(h, h.guard, 'POST', `/api/visits/${c.body.visit.id}/cancel`, {})).body.status).toBe('cancelled');
    expect((await call(h, h.guard, 'POST', '/api/scan', { code: c.body.badgeCode })).body.problem).toMatch(/cancelled/);

    expect((await call(h, h.guard, 'POST', '/api/scan', { code: 'not-a-real-badge-code-123' })).status).toBe(404);
    expect((await call(h, '', 'POST', '/api/scan', { code: c.body.badgeCode })).status).toBe(401);
  });

  it('a reissued badge replaces the old one', async () => {
    const r = await register();
    const re = await call(h, h.guard, 'POST', `/api/visits/${r.body.visit.id}/reissue`, {});
    expect((await call(h, h.guard, 'POST', '/api/scan', { code: r.body.badgeCode })).status).toBe(404);
    expect((await call(h, h.guard, 'POST', '/api/scan', { code: re.body.badgeCode })).body.action).toBe('check_in');
  });

  it('lets a visitor check out at the kiosk only once checked in', async () => {
    const r = await register();
    expect((await call(h, kiosk, 'POST', '/api/kiosk/checkout', { code: r.body.badgeCode })).status).toBe(409);
    await call(h, h.guard, 'POST', `/api/visits/${r.body.visit.id}/check-in`, {});
    const out = await call(h, kiosk, 'POST', '/api/kiosk/checkout', { code: r.body.badgeCode });
    expect(out.body.visitorName).toBe('Jane Visitor');
  });
});

describe('badge page', () => {
  it('shows the visitor their own badge without signing in', async () => {
    const r = await register();
    const b = await call(h, '', 'GET', `/api/badge/${r.body.badgeCode}`);
    expect(b.body).toMatchObject({ visitorName: 'Jane Visitor', hostName: 'Amaka Obi', status: 'registered' });
    expect((await call(h, '', 'GET', `/api/badge/${r.body.badgeCode}/photo`)).res.headers['content-type']).toBe('image/jpeg');
    expect((await call(h, '', 'GET', '/api/badge/AAAAAAAAAAAAAAAAAAAAAA')).status).toBe(404);
  });
});

describe('staff and admin', () => {
  it('pre-registers an expected visitor', async () => {
    const r = await call(h, h.guard, 'POST', '/api/visits', { visitorName: 'Expected Person', hostId });
    expect(r.body.visit.status).toBe('expected');
    expect((await call(h, h.admin, 'GET', '/api/overview')).body.expected.map((v: any) => v.visitorName)).toContain('Expected Person');
    expect((await call(h, h.guard, 'POST', '/api/scan', { code: r.body.badgeCode })).body.action).toBe('check_in');
  });

  it('keeps admin pages from guards', async () => {
    for (const url of ['/api/users', '/api/devices', '/api/audit', '/api/visits.csv']) {
      expect((await call(h, h.guard, 'GET', url)).status).toBe(403);
    }
    expect((await call(h, h.guard, 'PUT', '/api/settings', {})).status).toBe(403);
  });

  it('searches and exports visits', async () => {
    const list = await call(h, h.guard, 'GET', '/api/visits?q=jane&status=on_site');
    expect(list.body.total).toBeGreaterThan(0);
    const csv = await call(h, h.admin, 'GET', '/api/visits.csv');
    expect(String(csv.body).split('\r\n')[0]).toMatch(/^visitNo,visitorName/);
  });

  it('cuts off a revoked kiosk', async () => {
    const k = await pairKiosk(h, 'Temp');
    expect((await call(h, k.cookie, 'GET', '/api/kiosk/me')).status).toBe(200);
    await call(h, h.admin, 'POST', `/api/devices/${k.id}/revoke`, {});
    expect((await call(h, k.cookie, 'GET', '/api/kiosk/me')).status).toBe(401);
  });

  it('signs a user out when deactivated', async () => {
    const u = await call(h, h.admin, 'POST', '/api/users', { username: 'temp', role: 'guard', password: 'temp-password-1' });
    const login = await call(h, '', 'POST', '/api/auth/login', { username: 'temp', password: 'temp-password-1' });
    const c = String(login.res.headers['set-cookie']).split(';')[0];
    expect((await call(h, c, 'GET', '/api/auth/me')).status).toBe(200);
    await call(h, h.admin, 'PATCH', `/api/users/${u.body.id}`, { active: false });
    expect((await call(h, c, 'GET', '/api/auth/me')).status).toBe(401);
  });

  it('imports hosts from pasted text', async () => {
    const r = await call(h, h.admin, 'POST', '/api/hosts/import', { text: 'Name,Department\nTunde Bakare,IT\nAmaka Obi,Finance\n' });
    expect(r.body).toEqual({ added: 1, skipped: 2 });
  });

  it('deletes photos on the retention schedule', async () => {
    const s = (await call(h, h.admin, 'GET', '/api/settings')).body;
    await call(h, h.admin, 'PUT', '/api/settings', { ...s, photoRetentionDays: 0 });
    const r = await register();
    await call(h, h.guard, 'POST', `/api/visits/${r.body.visit.id}/check-in`, {});
    await call(h, h.guard, 'POST', `/api/visits/${r.body.visit.id}/check-out`, {});
    expect((await call(h, h.admin, 'GET', `/api/visits/${r.body.visit.id}`)).body.visit.hasPhoto).toBe(false);
  });
});

describe('badge codes', () => {
  it('reads links and bare codes', () => {
    expect(badgeCodeFrom('https://x:8443/b/abcdefghijklmnopqrstuv')).toBe('abcdefghijklmnopqrstuv');
    expect(badgeCodeFrom(' abcdefghijklmnopqrstuv ')).toBe('abcdefghijklmnopqrstuv');
  });
});
