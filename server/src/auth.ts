import { createHash, randomBytes, randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from './db.js';
import { HttpError } from './validate.js';

export const STAFF_COOKIE = 'vk_session';
export const KIOSK_COOKIE = 'vk_kiosk';
export type Role = 'admin' | 'guard';

export interface StaffToken { kind: 'staff'; id: string; role: Role; ver: number }
export interface KioskToken { kind: 'kiosk'; id: string; ver: number }

export interface StaffUser { id: string; username: string; displayName: string; role: Role }
export interface KioskDevice { id: string; name: string }

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: StaffToken | KioskToken;
    user: StaffToken | KioskToken;
  }
}
declare module 'fastify' {
  interface FastifyRequest {
    staff?: StaffUser;
    kiosk?: KioskDevice;
  }
}

export const hashPassword = (pw: string) => bcrypt.hash(pw, 12);
export const checkPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** A badge code: 128 random bits, URL-safe. Only its hash is stored. */
export const newBadgeCode = () => randomBytes(16).toString('base64url');
/** A pairing code for a reception tablet: 6 digits, valid for a few minutes. */
export const newPairingCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

export function requireStaff(role?: Role) {
  return async (req: FastifyRequest) => {
    const raw = req.cookies[STAFF_COOKIE];
    let tok: StaffToken | KioskToken;
    try {
      if (!raw) throw new Error('none');
      tok = req.server.jwt.verify<StaffToken | KioskToken>(raw);
    } catch {
      throw new HttpError(401, 'Please sign in.');
    }
    if (tok.kind !== 'staff') throw new HttpError(401, 'Please sign in.');
    const db = (req.server as FastifyInstance & { db: Db }).db;
    const { rows } = await db.query<{ id: string; username: string; display_name: string; role: Role; active: boolean; token_version: number }>(
      'SELECT id, username, display_name, role, active, token_version FROM users WHERE id = $1', [tok.id],
    );
    const u = rows[0];
    if (!u || !u.active || u.token_version !== tok.ver) throw new HttpError(401, 'Please sign in again.');
    if (role === 'admin' && u.role !== 'admin') throw new HttpError(403, 'Only an admin can do this.');
    req.staff = { id: u.id, username: u.username, displayName: u.display_name || u.username, role: u.role };
  };
}

export async function requireKiosk(req: FastifyRequest) {
  const raw = req.cookies[KIOSK_COOKIE];
  let tok: StaffToken | KioskToken;
  try {
    if (!raw) throw new Error('none');
    tok = req.server.jwt.verify<StaffToken | KioskToken>(raw);
  } catch {
    throw new HttpError(401, 'This tablet is not set up as a kiosk yet.');
  }
  if (tok.kind !== 'kiosk') throw new HttpError(401, 'This tablet is not set up as a kiosk yet.');
  const db = (req.server as FastifyInstance & { db: Db }).db;
  const { rows } = await db.query<{ id: string; name: string; revoked: boolean; token_version: number }>(
    `UPDATE devices SET last_seen_at = now() WHERE id = $1 RETURNING id, name, revoked, token_version`, [tok.id],
  );
  const d = rows[0];
  if (!d || d.revoked || d.token_version !== tok.ver) throw new HttpError(401, 'This kiosk was switched off by an admin. Pair it again.');
  req.kiosk = { id: d.id, name: d.name };
}

export async function ensureAdmin(db: Db, username: string, password: string | undefined, log: (m: string) => void) {
  const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM users');
  if (rows[0].n > 0) return;
  if (!password) {
    log('No users exist yet. Set ADMIN_PASSWORD to create the first admin account.');
    return;
  }
  await db.query(
    `INSERT INTO users (username, display_name, password_hash, role) VALUES ($1, 'Administrator', $2, 'admin')`,
    [username, await hashPassword(password)],
  );
  log(`Created admin user "${username}".`);
}

export function setCookie(reply: FastifyReply, name: string, token: string, secure: boolean, maxAgeSeconds: number) {
  reply.setCookie(name, token, { path: '/', httpOnly: true, sameSite: 'strict', secure, maxAge: maxAgeSeconds });
}
