/** Staff work: door scanning, check-in and out, the visitor list, pre-registration and the live stream. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { newBadgeCode, requireStaff, sha256 } from '../auth.js';
import {
  checkIn, checkOut, createVisit, getVisit, logEvent, nextAction, visitIdForBadge, VISIT_SELECT, type Visit,
} from '../services.js';
import { getSettings } from '../settings.js';
import { HttpError, parse } from '../validate.js';
import { openStream } from './sse.js';
import type { Ctx } from './context.js';

const idParam = z.object({ id: z.string().uuid('Not a visit id.') });

export async function visitRoutes(app: FastifyInstance, { db, bus }: Ctx) {
  const staff = { preHandler: requireStaff() };
  const admin = { preHandler: requireStaff('admin') };

  app.get('/api/stream', staff, async (req, reply) => {
    const send = openStream(req, reply, () => off());
    const off = bus.onChange((e) => send('change', e));
  });

  // Door phone: what is this badge, and what should happen?
  app.post('/api/scan', { ...staff, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const { code } = parse(z.object({ code: z.string().min(1).max(300) }), req.body);
    const id = await visitIdForBadge(db, code);
    if (!id) throw new HttpError(404, 'This QR code is not a visitor badge from this site.');
    const visit = await getVisit(db, id);
    return { visit, ...nextAction(visit, await getSettings(db)) };
  });

  const where = z.object({ where: z.string().trim().max(40).default('door') }).default({});

  app.post<{ Params: { id: string } }>('/api/visits/:id/check-in', staff, async (req) => {
    const { id } = parse(idParam, req.params);
    return checkIn(db, bus, id, req.staff!.displayName, parse(where, req.body ?? {}).where);
  });

  app.post<{ Params: { id: string } }>('/api/visits/:id/check-out', staff, async (req) => {
    const { id } = parse(idParam, req.params);
    return checkOut(db, bus, id, req.staff!.displayName, parse(where, req.body ?? {}).where);
  });

  app.get('/api/overview', staff, async () => {
    const lists = await db.query<Visit & { bucket: string }>(
      `${VISIT_SELECT.replace('SELECT', `SELECT CASE WHEN v.status = 'on_site' THEN 'onSite' WHEN v.status = 'registered' THEN 'waiting' ELSE 'expected' END AS bucket,`)}
        WHERE v.status = 'on_site'
           OR (v.status IN ('registered', 'expected') AND v.badge_expires_at > now())
        ORDER BY coalesce(v.checked_in_at, v.registered_at) DESC`,
    );
    const { rows: [t] } = await db.query<{ arrived: number; left: number; registered: number }>(
      `SELECT count(*) FILTER (WHERE checked_in_at >= date_trunc('day', now()))::int AS arrived,
              count(*) FILTER (WHERE status = 'left' AND checked_out_at >= date_trunc('day', now()))::int AS left,
              count(*) FILTER (WHERE registered_at >= date_trunc('day', now()))::int AS registered
         FROM visits`,
    );
    const pick = (b: string) => lists.rows.filter((r) => r.bucket === b).map(({ bucket: _b, ...v }) => v);
    const onSite = pick('onSite');
    return {
      siteName: (await getSettings(db)).siteName,
      serverTime: new Date().toISOString(),
      onSite,
      waiting: pick('waiting'),
      expected: pick('expected'),
      today: { ...t, onSite: onSite.length, overstaying: onSite.filter((v) => new Date(v.badgeExpiresAt) < new Date()).length },
    };
  });

  const listQuery = z.object({
    status: z.enum(['all', 'expected', 'registered', 'on_site', 'left', 'cancelled']).default('all'),
    q: z.string().trim().max(100).default(''),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100),
    offset: z.coerce.number().int().min(0).default(0),
  });

  function listWhere(q: z.infer<typeof listQuery>) {
    const cond: string[] = [];
    const args: unknown[] = [];
    if (q.status !== 'all') { args.push(q.status); cond.push(`v.status = $${args.length}`); }
    if (q.q) {
      const n = Number(q.q.replace(/^#/, ''));
      args.push(`%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      const like = `$${args.length}`;
      const num = Number.isInteger(n) && n > 0 ? (args.push(n), ` OR v.visit_no = $${args.length}`) : '';
      cond.push(`(v.visitor_name ILIKE ${like} OR v.company ILIKE ${like} OR v.host_name ILIKE ${like}${num})`);
    }
    if (q.from) { args.push(q.from); cond.push(`v.registered_at >= $${args.length}::date`); }
    if (q.to) { args.push(q.to); cond.push(`v.registered_at < $${args.length}::date + 1`); }
    return { where: cond.length ? `WHERE ${cond.join(' AND ')}` : '', args };
  }

  app.get('/api/visits', staff, async (req) => {
    const q = parse(listQuery, req.query);
    const { where: w, args } = listWhere(q);
    const { rows: [c] } = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM visits v ${w}`, args);
    const { rows } = await db.query<Visit>(
      `${VISIT_SELECT} ${w} ORDER BY v.registered_at DESC LIMIT ${q.limit} OFFSET ${q.offset}`, args,
    );
    return { total: c.n, visits: rows };
  });

  app.get('/api/visits.csv', admin, async (req, reply) => {
    const q = parse(listQuery, req.query);
    const { where: w, args } = listWhere(q);
    const { rows } = await db.query<Visit>(`${VISIT_SELECT} ${w} ORDER BY v.registered_at DESC LIMIT 50000`, args);
    const cols: (keyof Visit)[] = ['visitNo', 'visitorName', 'company', 'phone', 'email', 'purpose', 'hostName', 'status', 'source',
      'registeredAt', 'checkedInAt', 'checkedInBy', 'checkedOutAt', 'checkedOutBy', 'note'];
    const cell = (x: unknown) => {
      let s = x instanceof Date ? x.toISOString() : x == null ? '' : String(x);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // keep spreadsheets from running formulas
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
    await logEvent(db, req.staff!.displayName, 'visits_exported', null, { rows: rows.length });
    return reply.header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="visits-${new Date().toISOString().slice(0, 10)}.csv"`).send(csv);
  });

  app.get<{ Params: { id: string } }>('/api/visits/:id', staff, async (req) => {
    const { id } = parse(idParam, req.params);
    const visit = await getVisit(db, id);
    const { rows: events } = await db.query(
      'SELECT id, at, actor, action, detail FROM events WHERE visit_id = $1 ORDER BY at, id', [id],
    );
    return { visit, events, ...nextAction(visit, await getSettings(db)) };
  });

  app.get<{ Params: { id: string } }>('/api/visits/:id/photo', staff, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const { rows } = await db.query<{ photo: Buffer | null }>('SELECT photo FROM visits WHERE id = $1', [id]);
    if (!rows[0]?.photo) throw new HttpError(404, 'No photo.');
    return reply.header('content-type', 'image/jpeg').header('cache-control', 'private, max-age=300').send(rows[0].photo);
  });

  const preRegister = z.object({
    visitorName: z.string().trim().min(2, 'Enter the visitor’s full name.').max(100),
    company: z.string().trim().max(100).optional(),
    phone: z.string().trim().max(40).optional(),
    email: z.string().trim().max(200).optional(),
    purpose: z.string().trim().max(200).optional(),
    hostId: z.string().uuid().nullable().optional(),
    hostName: z.string().trim().max(100).optional(),
    note: z.string().trim().max(500).optional(),
    expectedAt: z.coerce.date().optional(),
  });

  // Reception or security registers someone ahead of time, or a walk-in without the tablet.
  app.post('/api/visits', staff, async (req) => {
    const body = parse(preRegister, req.body);
    return createVisit(db, bus, body, { actor: req.staff!.displayName, source: 'staff' });
  });

  app.post<{ Params: { id: string } }>('/api/visits/:id/cancel', staff, async (req) => {
    const { id } = parse(idParam, req.params);
    const { rowCount } = await db.query(`UPDATE visits SET status = 'cancelled' WHERE id = $1 AND status IN ('expected', 'registered')`, [id]);
    if (!rowCount) throw new HttpError(409, 'Only a visit that has not arrived yet can be cancelled.');
    await logEvent(db, req.staff!.displayName, 'visit_cancelled', id);
    bus.change({ kind: 'visit', id });
    return getVisit(db, id);
  });

  // A lost badge: make a new code, so the old QR stops working.
  app.post<{ Params: { id: string } }>('/api/visits/:id/reissue', staff, async (req) => {
    const { id } = parse(idParam, req.params);
    const settings = await getSettings(db);
    const code = newBadgeCode();
    const { rowCount } = await db.query(
      `UPDATE visits SET badge_hash = $2, badge_expires_at = greatest(badge_expires_at, now() + make_interval(hours => $3))
        WHERE id = $1 AND status <> 'cancelled'`,
      [id, sha256(code), settings.badgeHours],
    );
    if (!rowCount) throw new HttpError(409, 'A cancelled visit cannot get a new badge.');
    await logEvent(db, req.staff!.displayName, 'badge_reissued', id);
    bus.change({ kind: 'visit', id });
    return { visit: await getVisit(db, id), badgeCode: code };
  });

  app.patch<{ Params: { id: string } }>('/api/visits/:id', staff, async (req) => {
    const { id } = parse(idParam, req.params);
    const { note } = parse(z.object({ note: z.string().trim().max(500) }), req.body);
    await getVisit(db, id);
    await db.query('UPDATE visits SET note = $2 WHERE id = $1', [id, note]);
    await logEvent(db, req.staff!.displayName, 'visit_note', id);
    bus.change({ kind: 'visit', id });
    return getVisit(db, id);
  });

  // Erase a visitor's personal data entirely (e.g. on request).
  app.delete<{ Params: { id: string } }>('/api/visits/:id', admin, async (req) => {
    const { id } = parse(idParam, req.params);
    const v = await getVisit(db, id);
    await db.query('DELETE FROM visits WHERE id = $1', [id]);
    await logEvent(db, req.staff!.displayName, 'visit_deleted', null, { visitNo: v.visitNo });
    bus.change({ kind: 'visit', id });
    return { ok: true };
  });
}
