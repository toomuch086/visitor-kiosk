import { z } from 'zod';
import type { Queryable } from './db.js';

export const settingsSchema = z.object({
  siteName: z.string().trim().min(1).max(80).default('Reception'),
  welcomeMessage: z.string().trim().max(200).default('Welcome! Please sign in here.'),
  /** How long a badge works after it is issued. */
  badgeHours: z.number().int().min(1).max(24 * 7).default(12),
  requirePhoto: z.boolean().default(true),
  askCompany: z.boolean().default(true),
  askPhone: z.boolean().default(true),
  /** Allow a visitor who left to come back in on the same badge (e.g. after lunch). */
  allowReentry: z.boolean().default(true),
  /** Let visitors check themselves out by showing their badge to the tablet. */
  kioskCheckout: z.boolean().default(true),
  /** Photos are deleted after this many days. 0 deletes them as soon as the visitor leaves. */
  photoRetentionDays: z.number().int().min(0).max(3650).default(30),
  /** Whole visit records are deleted after this many days. 0 keeps them. */
  recordRetentionDays: z.number().int().min(0).max(3650).default(365),
  privacyNotice: z.string().trim().max(1000).default(
    'We record your name, who you are visiting, your photo and the times you arrive and leave, so we know who is on site for safety and security. Photos are deleted after 30 days.',
  ),
});

export type Settings = z.infer<typeof settingsSchema>;

export async function getSettings(db: Queryable): Promise<Settings> {
  const { rows } = await db.query<{ data: unknown }>('SELECT data FROM settings WHERE id = 1');
  // Unknown or invalid stored keys fall back to defaults instead of breaking the app.
  const r = settingsSchema.safeParse(rows[0]?.data ?? {});
  return r.success ? r.data : settingsSchema.parse({});
}

export async function saveSettings(db: Queryable, data: Settings): Promise<Settings> {
  const clean = settingsSchema.parse(data);
  await db.query('UPDATE settings SET data = $1 WHERE id = 1', [JSON.stringify(clean)]);
  return clean;
}
