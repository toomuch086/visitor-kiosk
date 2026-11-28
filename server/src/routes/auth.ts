import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { checkPassword, hashPassword, requireStaff, setCookie, STAFF_COOKIE, type Role } from '../auth.js';
import { logEvent } from '../services.js';
import { HttpError, parse } from '../validate.js';
import type { Ctx } from './context.js';

export async function authRoutes(app: FastifyInstance, { db, config, secure }: Ctx) {
  app.post('/api/auth/login', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = parse(z.object({ username: z.string().min(1), password: z.string().min(1) }), req.body);
    const { rows } = await db.query<{ id: string; username: string; role: Role; password_hash: string; active: boolean; display_name: string; token_version: number }>(
      'SELECT * FROM users WHERE lower(username) = lower($1)', [body.username.trim()],
    );
    const u = rows[0];
    if (!u || !u.active || !(await checkPassword(body.password, u.password_hash))) {
      throw new HttpError(401, 'Wrong username or password.');
    }
    const hours = config.SESSION_HOURS;
    const token = app.jwt.sign({ kind: 'staff', id: u.id, role: u.role, ver: u.token_version }, { expiresIn: `${hours}h` });
    setCookie(reply, STAFF_COOKIE, token, secure, hours * 3600);
    return { id: u.id, username: u.username, displayName: u.display_name || u.username, role: u.role };
  });

  app.post('/api/auth/logout', async (_req, reply) => {
    reply.clearCookie(STAFF_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: requireStaff() }, async (req) => req.staff);

  app.post('/api/auth/password', { preHandler: requireStaff(), config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = parse(z.object({ current: z.string(), next: z.string().min(10, 'Use at least 10 characters.') }), req.body);
    const me = req.staff!;
    const { rows } = await db.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [me.id]);
    if (!rows[0] || !(await checkPassword(body.current, rows[0].password_hash))) throw new HttpError(400, 'Your current password is wrong.');
    // Changing the password signs out every other device; this one gets a fresh cookie.
    const { rows: upd } = await db.query<{ token_version: number }>(
      'UPDATE users SET password_hash = $2, token_version = token_version + 1 WHERE id = $1 RETURNING token_version',
      [me.id, await hashPassword(body.next)],
    );
    const hours = config.SESSION_HOURS;
    setCookie(reply, STAFF_COOKIE, app.jwt.sign({ kind: 'staff', id: me.id, role: me.role, ver: upd[0].token_version }, { expiresIn: `${hours}h` }), secure, hours * 3600);
    await logEvent(db, me.displayName, 'password_changed', null);
    return { ok: true };
  });
}
