/** Admin setup: hosts, reception tablets, staff accounts, settings and the audit log. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hashPassword, newPairingCode, requireStaff, sha256 } from '../auth.js';
import { logEvent, runRetention } from '../services.js';
import { getSettings, saveSettings, settingsSchema } from '../settings.js';
import { HttpError, parse } from '../validate.js';
import type { Ctx } from './context.js';

const idParam = z.object({ id: z.string().uuid() });
const PAIRING_MINUTES = 15;

export async function adminRoutes(app: FastifyInstance, { db, bus }: Ctx) {
  const staff = { preHandler: requireStaff() };
  const admin = { preHandler: requireStaff('admin') };
  const who = (req: { staff?: { displayName: string } }) => req.staff!.displayName;

  // ---- Hosts (the people visitors come to see) ----
  const host = z.object({
    name: z.string().trim().min(1).max(100),
    department: z.string().trim().max(100).default(''),
    email: z.string().trim().max(200).default(''),
    phone: z.string().trim().max(40).default(''),
    active: z.boolean().default(true),
  });

  app.get('/api/hosts', staff, async () => {
    const { rows } = await db.query(
      `SELECT h.id, h.name, h.department, h.email, h.phone, h.active,
              (SELECT count(*)::int FROM visits v WHERE v.host_id = h.id AND v.status = 'on_site') AS "onSite"
         FROM hosts h ORDER BY h.active DESC, lower(h.name)`,
    );
    return rows;
  });

  app.post('/api/hosts', admin, async (req) => {
    const h = parse(host, req.body);
    const { rows } = await db.query(
      'INSERT INTO hosts (name, department, email, phone, active) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [h.name, h.department, h.email, h.phone, h.active],
    );
    await logEvent(db, who(req), 'host_added', null, { name: h.name });
    bus.change({ kind: 'host' });
    return rows[0];
  });

  app.put<{ Params: { id: string } }>('/api/hosts/:id', admin, async (req) => {
    const { id } = parse(idParam, req.params);
    const h = parse(host, req.body);
    const { rowCount } = await db.query(
      'UPDATE hosts SET name=$2, department=$3, email=$4, phone=$5, active=$6 WHERE id=$1',
      [id, h.name, h.department, h.email, h.phone, h.active],
    );
    if (!rowCount) throw new HttpError(404, 'Host not found.');
    await logEvent(db, who(req), 'host_updated', null, { name: h.name, active: h.active });
    bus.change({ kind: 'host' });
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/hosts/:id', admin, async (req) => {
    const { id } = parse(idParam, req.params);
    const { rows } = await db.query<{ name: string }>('DELETE FROM hosts WHERE id = $1 RETURNING name', [id]);
    if (!rows[0]) throw new HttpError(404, 'Host not found.');
    await logEvent(db, who(req), 'host_deleted', null, { name: rows[0].name });
    bus.change({ kind: 'host' });
    return { ok: true };
  });

  // Paste a list: one person per line, "Name, Department, Email, Phone" (only the name is required).
  app.post('/api/hosts/import', admin, async (req) => {
    const { text } = parse(z.object({ text: z.string().max(200_000) }), req.body);
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const existing = new Set((await db.query<{ n: string }>('SELECT lower(name) AS n FROM hosts')).rows.map((r) => r.n));
    let added = 0;
    let skipped = 0;
    for (const line of lines) {
      const [name = '', department = '', email = '', phone = ''] = line.split(/[,\t;]/).map((s) => s.trim().replace(/^"|"$/g, ''));
      if (!name || /^name$/i.test(name) || existing.has(name.toLowerCase())) { skipped++; continue; }
      await db.query('INSERT INTO hosts (name, department, email, phone) VALUES ($1,$2,$3,$4)',
        [name.slice(0, 100), department.slice(0, 100), email.slice(0, 200), phone.slice(0, 40)]);
      existing.add(name.toLowerCase());
      added++;
    }
    await logEvent(db, who(req), 'hosts_imported', null, { added, skipped });
    bus.change({ kind: 'host' });
    return { added, skipped };
  });

  // ---- Reception tablets ----
  app.get('/api/devices', admin, async () => {
    const { rows } = await db.query(
      `SELECT id, name, paired_at AS "pairedAt", revoked, last_seen_at AS "lastSeenAt", created_at AS "createdAt",
              (pairing_expires_at > now()) AS "pairingOpen", pairing_expires_at AS "pairingExpiresAt"
         FROM devices ORDER BY created_at`,
    );
    return rows;
  });

  async function openPairing(id: string) {
    const code = newPairingCode();
    await db.query(
      `UPDATE devices SET pairing_code_hash = $2, pairing_expires_at = now() + make_interval(mins => $3) WHERE id = $1`,
      [id, sha256(code), PAIRING_MINUTES],
    );
    return { code, minutes: PAIRING_MINUTES };
  }

  app.post('/api/devices', admin, async (req) => {
    const { name } = parse(z.object({ name: z.string().trim().min(1).max(60) }), req.body);
    const { rows } = await db.query<{ id: string }>('INSERT INTO devices (name) VALUES ($1) RETURNING id', [name]);
    await logEvent(db, who(req), 'kiosk_added', null, { name });
    bus.change({ kind: 'device' });
    return { id: rows[0].id, ...(await openPairing(rows[0].id)) };
  });

  app.post<{ Params: { id: string } }>('/api/devices/:id/pairing-code', admin, async (req) => {
    const { id } = parse(idParam, req.params);
    const { rowCount } = await db.query('SELECT 1 FROM devices WHERE id = $1', [id]);
    if (!rowCount) throw new HttpError(404, 'Device not found.');
    bus.change({ kind: 'device' });
    return openPairing(id);
  });

  app.post<{ Params: { id: string } }>('/api/devices/:id/revoke', admin, async (req) => {
    const { id } = parse(idParam, req.params);
    const { rows } = await db.query<{ name: string }>(
      `UPDATE devices SET revoked = true, token_version = token_version + 1, pairing_code_hash = NULL, pairing_expires_at = NULL
        WHERE id = $1 RETURNING name`, [id],
    );
    if (!rows[0]) throw new HttpError(404, 'Device not found.');
    await logEvent(db, who(req), 'kiosk_revoked', null, { name: rows[0].name });
    bus.change({ kind: 'device' });
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/devices/:id', admin, async (req) => {
    const { id } = parse(idParam, req.params);
    const { rows } = await db.query<{ name: string }>('DELETE FROM devices WHERE id = $1 RETURNING name', [id]);
    if (!rows[0]) throw new HttpError(404, 'Device not found.');
    await logEvent(db, who(req), 'kiosk_deleted', null, { name: rows[0].name });
    bus.change({ kind: 'device' });
    return { ok: true };
  });

  // ---- Staff accounts ----
  const role = z.enum(['admin', 'guard']);
  app.get('/api/users', admin, async () => {
    const { rows } = await db.query(
      `SELECT id, username, display_name AS "displayName", role, active, created_at AS "createdAt" FROM users ORDER BY lower(username)`,
    );
    return rows;
  });

  app.post('/api/users', admin, async (req) => {
    const u = parse(z.object({
      username: z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9._-]+$/, 'Use letters, numbers, dots, dashes or underscores.'),
      displayName: z.string().trim().max(80).default(''),
      role,
      password: z.string().min(10, 'Use at least 10 characters.'),
    }), req.body);
    try {
      const { rows } = await db.query<{ id: string }>(
        'INSERT INTO users (username, display_name, role, password_hash) VALUES ($1,$2,$3,$4) RETURNING id',
        [u.username, u.displayName || u.username, u.role, await hashPassword(u.password)],
      );
      await logEvent(db, who(req), 'user_added', null, { username: u.username, role: u.role });
      return rows[0];
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'That username is taken.');
      throw e;
    }
  });

  app.patch<{ Params: { id: string } }>('/api/users/:id', admin, async (req) => {
    const { id } = parse(idParam, req.params);
    const u = parse(z.object({
      displayName: z.string().trim().max(80).optional(),
      role: role.optional(),
      active: z.boolean().optional(),
      password: z.string().min(10, 'Use at least 10 characters.').optional(),
    }), req.body);
    if (id === req.staff!.id && (u.active === false || u.role === 'guard')) throw new HttpError(400, 'You cannot remove your own admin access.');
    const { rows } = await db.query<{ username: string }>(
      `UPDATE users SET display_name = coalesce($2, display_name), role = coalesce($3, role), active = coalesce($4, active),
              password_hash = coalesce($5, password_hash),
              token_version = token_version + (CASE WHEN $4 = false OR $5 IS NOT NULL OR ($3 IS NOT NULL AND $3 <> role) THEN 1 ELSE 0 END)
        WHERE id = $1 RETURNING username`,
      [id, u.displayName ?? null, u.role ?? null, u.active ?? null, u.password ? await hashPassword(u.password) : null],
    );
    if (!rows[0]) throw new HttpError(404, 'User not found.');
    await logEvent(db, who(req), 'user_updated', null, { username: rows[0].username, ...u, password: u.password ? 'reset' : undefined });
    return { ok: true };
  });

  // ---- Settings ----
  app.get('/api/settings', staff, async () => getSettings(db));
  app.put('/api/settings', admin, async (req) => {
    const s = await saveSettings(db, parse(settingsSchema, req.body));
    await logEvent(db, who(req), 'settings_changed', null);
    bus.change({ kind: 'settings' });
    return s;
  });

  app.post('/api/retention/run', admin, async (req) => {
    const r = await runRetention(db);
    await logEvent(db, who(req), 'retention_run', null, r);
    return r;
  });

  // ---- Audit log ----
  app.get('/api/audit', admin, async (req) => {
    const { limit } = parse(z.object({ limit: z.coerce.number().int().min(1).max(1000).default(200) }), req.query);
    const { rows } = await db.query(
      `SELECT e.id, e.at, e.actor, e.action, e.detail, e.visit_id AS "visitId", v.visitor_name AS "visitorName", v.visit_no AS "visitNo"
         FROM events e LEFT JOIN visits v ON v.id = e.visit_id ORDER BY e.at DESC, e.id DESC LIMIT $1`,
      [limit],
    );
    return rows;
  });
}
