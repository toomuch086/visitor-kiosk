import { loadConfig } from '../src/config.js';
import { createPool, migrate, type Db } from '../src/db.js';
import { buildApp } from '../src/app.js';
import { ensureAdmin, hashPassword } from '../src/auth.js';
import { EventBus } from '../src/events.js';
import type { FastifyInstance } from 'fastify';

export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/kiosk_test';

// A tiny valid-looking JPEG: SOI marker, padding, EOI marker.
export const PHOTO = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1000, 1), Buffer.from([0xff, 0xd9])]).toString('base64')}`;

export interface Harness {
  app: FastifyInstance;
  db: Db;
  bus: EventBus;
  admin: string;
  guard: string;
  close: () => Promise<void>;
}

export const cookieOf = (res: { headers: Record<string, unknown> }, name: string) => {
  const all = ([] as string[]).concat((res.headers['set-cookie'] as string | string[]) ?? []);
  return all.find((c) => c.startsWith(`${name}=`))?.split(';')[0] ?? '';
};

export async function setup(): Promise<Harness> {
  const db = createPool(TEST_DB);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(db);
  const config = loadConfig({
    NODE_ENV: 'test', DATABASE_URL: TEST_DB, JWT_SECRET: 'test-secret-test-secret-test-secret-123',
  } as NodeJS.ProcessEnv);
  const bus = new EventBus();
  const app = await buildApp(config, db, { bus });
  await ensureAdmin(db, 'admin', 'admin-password-1', () => {});
  await db.query(`INSERT INTO users (username, display_name, role, password_hash) VALUES ('guard', 'Door Guard', 'guard', $1)`, [await hashPassword('guard-password-1')]);
  const login = async (username: string, password: string) =>
    cookieOf(await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password } }), 'vk_session');
  return {
    app, db, bus,
    admin: await login('admin', 'admin-password-1'),
    guard: await login('guard', 'guard-password-1'),
    close: async () => { await app.close(); await db.end(); },
  };
}

export async function call(h: Harness, cookie: string, method: string, url: string, payload?: unknown) {
  const res = await h.app.inject({ method: method as any, url, payload: payload as any, headers: cookie ? { cookie } : {} });
  return { status: res.statusCode, body: res.headers['content-type']?.includes('json') ? res.json() : res.body, res };
}

/** Add a kiosk through the pairing flow and return its cookie. */
export async function pairKiosk(h: Harness, name = 'Lobby tablet') {
  const d = await call(h, h.admin, 'POST', '/api/devices', { name });
  const res = await call(h, '', 'POST', '/api/kiosk/pair', { code: d.body.code });
  return { id: d.body.id as string, cookie: cookieOf(res.res, 'vk_kiosk') };
}
