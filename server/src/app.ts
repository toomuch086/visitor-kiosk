import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { EventBus } from './events.js';
import { HttpError } from './validate.js';
import { authRoutes } from './routes/auth.js';
import { kioskRoutes } from './routes/kiosk.js';
import { badgeRoutes } from './routes/badge.js';
import { visitRoutes } from './routes/visits.js';
import { adminRoutes } from './routes/admin.js';

export interface AppOptions {
  bus?: EventBus;
  /** Serve HTTPS with this key and certificate chain. */
  https?: { key: string; cert: string };
  /** The local CA certificate, offered for download at /ca.crt. */
  caCert?: string;
  /** Mark cookies Secure. Defaults to true when serving HTTPS. */
  secureCookies?: boolean;
}

export async function buildApp(config: Config, db: Db, opts: AppOptions = {}): Promise<FastifyInstance> {
  const bus = opts.bus ?? new EventBus();
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: config.LOG_LEVEL },
    trustProxy: true,
    // Kiosk photos arrive as JPEG data URLs of up to ~400 KB.
    bodyLimit: 1_000_000,
    ...(opts.https ? { https: opts.https } : {}),
  }) as unknown as FastifyInstance;

  app.decorate('db', db);
  await app.register(cookie);
  await app.register(jwt, { secret: config.JWT_SECRET });
  await app.register(rateLimit, { global: false });

  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('x-frame-options', 'DENY');
    // Camera for the kiosk and door scanner, from this site only.
    reply.header('permissions-policy', 'camera=(self), microphone=(), geolocation=()');
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.status(err.statusCode).send({ error: err.message });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.status(status).send({ error: err.message });
    app.log.error(err);
    return reply.status(500).send({ error: 'Something went wrong on the server. Check the server log.' });
  });

  app.get('/api/health', async () => {
    await db.query('SELECT 1');
    return { ok: true };
  });

  if (opts.caCert) {
    const ca = opts.caCert;
    app.get('/ca.crt', async (_req, reply) =>
      reply.header('content-type', 'application/x-x509-ca-cert')
        .header('content-disposition', 'attachment; filename="visitor-kiosk-ca.crt"').send(ca));
  }

  const ctx = { db, bus, config, secure: opts.secureCookies ?? Boolean(opts.https) };
  await app.register(async (a) => authRoutes(a, ctx));
  await app.register(async (a) => kioskRoutes(a, ctx));
  await app.register(async (a) => badgeRoutes(a, ctx));
  await app.register(async (a) => visitRoutes(a, ctx));
  await app.register(async (a) => adminRoutes(a, ctx));

  // Serve the built web app, with client-side routes falling back to index.html.
  const webDist = config.WEB_DIST ? path.resolve(config.WEB_DIST) : '';
  if (webDist && existsSync(path.join(webDist, 'index.html'))) {
    await app.register(fastifyStatic, { root: webDist, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.status(404).send({ error: 'Not found.' });
    });
  }
  return app;
}

/**
 * The plain-HTTP side when HTTPS is on: hands out the CA certificate (devices need it
 * before they trust HTTPS) and sends everything else to the HTTPS address.
 */
export async function buildRedirectApp(config: Config, caCert: string): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  app.get('/ca.crt', async (_req, reply) =>
    reply.header('content-type', 'application/x-x509-ca-cert')
      .header('content-disposition', 'attachment; filename="visitor-kiosk-ca.crt"').send(caCert));
  app.get('/api/health', async () => ({ ok: true }));
  app.all('/*', async (req, reply) => {
    const host = (req.headers.host ?? 'localhost').replace(/:\d+$/, '').replace(/[^A-Za-z0-9.\-[\]:]/g, '');
    const port = config.HTTPS_PORT === 443 ? '' : `:${config.HTTPS_PORT}`;
    return reply.redirect(`https://${host}${port}${req.url}`, 302);
  });
  return app;
}
