/** The reception tablet: pairing, the host list, registering a visitor and self check-out. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { KIOSK_COOKIE, requireKiosk, requireStaff, setCookie, sha256 } from '../auth.js';
import { checkOut, createVisit, getVisit, logEvent, visitIdForBadge } from '../services.js';
import { getSettings } from '../settings.js';
import { HttpError, parse } from '../validate.js';
import type { Ctx } from './context.js';

const KIOSK_COOKIE_SECONDS = 365 * 86400;

export async function kioskRoutes(app: FastifyInstance, { db, bus, secure }: Ctx) {
  const issue = (reply: import('fastify').FastifyReply, id: string, ver: number) =>
    setCookie(reply, KIOSK_COOKIE, app.jwt.sign({ kind: 'kiosk', id, ver }, { expiresIn: '365d' }), secure, KIOSK_COOKIE_SECONDS);

  // Pair this tablet with the code an admin created on the Devices page.
  app.post('/api/kiosk/pair', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { code } = parse(z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.') }), req.body);
    const { rows } = await db.query<{ id: string; name: string; token_version: number }>(
      `UPDATE devices SET pairing_code_hash = NULL, pairing_expires_at = NULL, paired_at = now(), revoked = false,
              token_version = token_version + 1, last_seen_at = now()
        WHERE pairing_code_hash = $1 AND pairing_expires_at > now()
        RETURNING id, name, token_version`,
      [sha256(code)],
    );
    const d = rows[0];
    if (!d) throw new HttpError(400, 'That code is wrong or has expired. Make a new one on the Devices page.');
    issue(reply, d.id, d.token_version);
    await logEvent(db, `Kiosk ${d.name}`, 'kiosk_paired', null, { deviceId: d.id });
    bus.change({ kind: 'device', id: d.id });
    return { id: d.id, name: d.name };
  });

  // Shortcut for an admin who is signed in on the tablet itself.
  app.post('/api/kiosk/this-device', { preHandler: requireStaff('admin') }, async (req, reply) => {
    const { name } = parse(z.object({ name: z.string().trim().min(1).max(60) }), req.body);
    const { rows } = await db.query<{ id: string; token_version: number }>(
      `INSERT INTO devices (name, paired_at, last_seen_at) VALUES ($1, now(), now()) RETURNING id, token_version`, [name],
    );
    issue(reply, rows[0].id, rows[0].token_version);
    await logEvent(db, req.staff!.displayName, 'kiosk_paired', null, { deviceId: rows[0].id, name });
    bus.change({ kind: 'device', id: rows[0].id });
    return { id: rows[0].id, name };
  });

  app.get('/api/kiosk/me', { preHandler: requireKiosk }, async (req) => {
    const s = await getSettings(db);
    return {
      device: req.kiosk,
      settings: {
        siteName: s.siteName, welcomeMessage: s.welcomeMessage, requirePhoto: s.requirePhoto, askCompany: s.askCompany,
        askPhone: s.askPhone, kioskCheckout: s.kioskCheckout, privacyNotice: s.privacyNotice, badgeHours: s.badgeHours,
      },
    };
  });

  app.get('/api/kiosk/hosts', { preHandler: requireKiosk }, async () => {
    const { rows } = await db.query('SELECT id, name, department FROM hosts WHERE active ORDER BY lower(name)');
    return rows;
  });

  const newVisit = z.object({
    visitorName: z.string().trim().min(2, 'Please enter your full name.').max(100),
    company: z.string().trim().max(100).optional(),
    phone: z.string().trim().max(40).optional(),
    purpose: z.string().trim().max(200).optional(),
    hostId: z.string().uuid().nullable().optional(),
    hostName: z.string().trim().max(100).optional(),
    photo: z.string().max(600_000).nullable().optional(),
    consent: z.literal(true, { errorMap: () => ({ message: 'Please accept the privacy notice.' }) }),
  });

  app.post('/api/kiosk/visits', { preHandler: requireKiosk, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const body = parse(newVisit, req.body);
    const k = req.kiosk!;
    const { visit, badgeCode } = await createVisit(db, bus, body, { actor: `Kiosk ${k.name}`, source: 'kiosk', deviceId: k.id });
    return {
      badgeCode,
      visit: { id: visit.id, visitNo: visit.visitNo, visitorName: visit.visitorName, company: visit.company, hostName: visit.hostName, badgeExpiresAt: visit.badgeExpiresAt },
    };
  });

  // A visitor holds their badge up to the tablet camera on the way out.
  app.post('/api/kiosk/checkout', { preHandler: requireKiosk, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { code } = parse(z.object({ code: z.string().min(1).max(300) }), req.body);
    if (!(await getSettings(db)).kioskCheckout) throw new HttpError(403, 'Please check out with security at the door.');
    const id = await visitIdForBadge(db, code);
    if (!id) throw new HttpError(404, 'That badge was not recognised.');
    const v = await getVisit(db, id);
    if (v.status === 'registered' || v.status === 'expected') {
      throw new HttpError(409, 'You have not been checked in at the door yet, so there is nothing to check out.');
    }
    const done = await checkOut(db, bus, id, `Kiosk ${req.kiosk!.name}`, 'kiosk');
    return { visitorName: done.visitorName, checkedOutAt: done.checkedOutAt };
  });

  app.post('/api/kiosk/unpair', async (_req, reply) => {
    reply.clearCookie(KIOSK_COOKIE, { path: '/' });
    return { ok: true };
  });
}
