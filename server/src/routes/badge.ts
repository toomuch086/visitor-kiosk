/** The visitor's own badge page, opened from the QR code on their phone. The badge code is the key. */
import type { FastifyInstance } from 'fastify';
import { getSettings } from '../settings.js';
import { getVisit, visitIdForBadge } from '../services.js';
import { HttpError } from '../validate.js';
import type { Ctx } from './context.js';

export async function badgeRoutes(app: FastifyInstance, { db }: Ctx) {
  const limit = { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };

  app.get<{ Params: { code: string } }>('/api/badge/:code', limit, async (req, reply) => {
    const id = await visitIdForBadge(db, req.params.code);
    if (!id) throw new HttpError(404, 'This badge was not found. It may have been replaced or deleted.');
    const v = await getVisit(db, id);
    const s = await getSettings(db);
    reply.header('cache-control', 'no-store');
    return {
      siteName: s.siteName, visitNo: v.visitNo, visitorName: v.visitorName, company: v.company, hostName: v.hostName,
      status: v.status, badgeExpiresAt: v.badgeExpiresAt, hasPhoto: v.hasPhoto,
    };
  });

  app.get<{ Params: { code: string } }>('/api/badge/:code/photo', limit, async (req, reply) => {
    const id = await visitIdForBadge(db, req.params.code);
    const { rows } = id ? await db.query<{ photo: Buffer | null }>('SELECT photo FROM visits WHERE id = $1', [id]) : { rows: [] };
    if (!rows[0]?.photo) throw new HttpError(404, 'No photo.');
    return reply.header('content-type', 'image/jpeg').header('cache-control', 'private, no-store').send(rows[0].photo);
  });
}
