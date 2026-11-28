/**
 * Visit rules: registering a visitor, what a badge scan means, and checking in and out.
 */
import type { Db, Queryable } from './db.js';
import type { EventBus } from './events.js';
import { getSettings, type Settings } from './settings.js';
import { newBadgeCode, sha256 } from './auth.js';
import { HttpError } from './validate.js';

export type VisitStatus = 'expected' | 'registered' | 'on_site' | 'left' | 'cancelled';
export type ScanAction = 'check_in' | 'check_out';

export interface Visit {
  id: string;
  visitNo: number;
  visitorName: string;
  company: string;
  phone: string;
  email: string;
  purpose: string;
  hostId: string | null;
  hostName: string;
  hostDepartment: string;
  status: VisitStatus;
  source: 'kiosk' | 'staff';
  deviceName: string | null;
  registeredAt: string;
  badgeExpiresAt: string;
  checkedInAt: string | null;
  checkedInBy: string | null;
  checkedOutAt: string | null;
  checkedOutBy: string | null;
  hasPhoto: boolean;
  note: string;
}

/** Columns that make up a Visit. Use with `FROM visits v`. */
export const VISIT_SELECT = `
  SELECT v.id, v.visit_no AS "visitNo", v.visitor_name AS "visitorName", v.company, v.phone, v.email, v.purpose,
         v.host_id AS "hostId", v.host_name AS "hostName", coalesce(h.department, '') AS "hostDepartment",
         v.status, v.source, d.name AS "deviceName",
         v.registered_at AS "registeredAt", v.badge_expires_at AS "badgeExpiresAt",
         v.checked_in_at AS "checkedInAt", v.checked_in_by AS "checkedInBy",
         v.checked_out_at AS "checkedOutAt", v.checked_out_by AS "checkedOutBy",
         (v.photo IS NOT NULL) AS "hasPhoto", v.note
    FROM visits v
    LEFT JOIN hosts h ON h.id = v.host_id
    LEFT JOIN devices d ON d.id = v.device_id`;

export async function getVisit(db: Queryable, id: string): Promise<Visit> {
  const { rows } = await db.query<Visit>(`${VISIT_SELECT} WHERE v.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, 'That visit was not found.');
  return rows[0];
}

export async function logEvent(db: Queryable, actor: string, action: string, visitId: string | null, detail: Record<string, unknown> = {}) {
  await db.query('INSERT INTO events (actor, action, visit_id, detail) VALUES ($1, $2, $3, $4)', [actor, action, visitId, JSON.stringify(detail)]);
}

const MAX_PHOTO_BYTES = 400_000;

/** Accept a JPEG data URL from the kiosk camera. */
export function decodePhoto(dataUrl: string): Buffer {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new HttpError(400, 'The photo must be a JPEG image.');
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length < 500 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) throw new HttpError(400, 'The photo could not be read. Please take it again.');
  if (buf.length > MAX_PHOTO_BYTES) throw new HttpError(400, 'The photo is too large.');
  return buf;
}

export interface NewVisit {
  visitorName: string;
  company?: string;
  phone?: string;
  email?: string;
  purpose?: string;
  hostId?: string | null;
  /** Used when the host is not on the list. */
  hostName?: string;
  photo?: string | null;
  note?: string;
  /** Staff pre-registration: when the visitor is due. The badge works from now until the end of that day's validity. */
  expectedAt?: Date;
}

export async function createVisit(
  db: Db, bus: EventBus, input: NewVisit,
  by: { actor: string; source: 'kiosk' | 'staff'; deviceId?: string | null },
): Promise<{ visit: Visit; badgeCode: string }> {
  const settings = await getSettings(db);
  let hostId: string | null = null;
  let hostName = (input.hostName ?? '').trim();
  if (input.hostId) {
    const { rows } = await db.query<{ id: string; name: string }>('SELECT id, name FROM hosts WHERE id = $1 AND active', [input.hostId]);
    if (!rows[0]) throw new HttpError(400, 'That person is no longer on the host list.');
    hostId = rows[0].id;
    hostName = rows[0].name;
  }
  if (!hostName) throw new HttpError(400, 'Choose who you are visiting.');

  const photo = input.photo ? decodePhoto(input.photo) : null;
  if (!photo && by.source === 'kiosk' && settings.requirePhoto) throw new HttpError(400, 'Please take a photo.');

  const code = newBadgeCode();
  const status: VisitStatus = by.source === 'kiosk' ? 'registered' : 'expected';
  const from = input.expectedAt && input.expectedAt.getTime() > Date.now() ? input.expectedAt : new Date();
  const expires = new Date(from.getTime() + settings.badgeHours * 3600_000);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO visits (badge_hash, visitor_name, company, phone, email, purpose, host_id, host_name, photo, status, source, device_id, badge_expires_at, note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    [sha256(code), input.visitorName.trim(), (input.company ?? '').trim(), (input.phone ?? '').trim(), (input.email ?? '').trim(),
      (input.purpose ?? '').trim(), hostId, hostName, photo, status, by.source, by.deviceId ?? null, expires, (input.note ?? '').trim()],
  );
  const id = rows[0].id;
  await logEvent(db, by.actor, by.source === 'kiosk' ? 'visitor_registered' : 'visitor_preregistered', id, { host: hostName });
  bus.change({ kind: 'visit', id });
  return { visit: await getVisit(db, id), badgeCode: code };
}

/** Pull the badge code out of whatever the QR held: a bare code or a badge link. */
export function badgeCodeFrom(scanned: string): string {
  const s = scanned.trim();
  const m = /\/b\/([A-Za-z0-9_-]{16,64})(?:[/?#].*)?$/.exec(s);
  return m ? m[1] : s;
}

export async function visitIdForBadge(db: Queryable, scanned: string): Promise<string | null> {
  const code = badgeCodeFrom(scanned);
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(code)) return null;
  const { rows } = await db.query<{ id: string }>('SELECT id FROM visits WHERE badge_hash = $1', [sha256(code)]);
  return rows[0]?.id ?? null;
}

/** What a door scan should offer for this visit, or why it should not let them through. */
export function nextAction(v: Pick<Visit, 'status' | 'badgeExpiresAt'>, s: Settings, now = new Date()): { action: ScanAction | null; problem: string | null } {
  const expired = new Date(v.badgeExpiresAt).getTime() < now.getTime();
  switch (v.status) {
    case 'cancelled':
      return { action: null, problem: 'This badge was cancelled.' };
    case 'expected':
    case 'registered':
      return expired
        ? { action: null, problem: 'This badge has expired. Please register again at reception.' }
        : { action: 'check_in', problem: null };
    case 'on_site':
      return { action: 'check_out', problem: null };
    case 'left':
      if (!s.allowReentry) return { action: null, problem: 'This visitor has already checked out.' };
      if (expired) return { action: null, problem: 'This visitor has checked out and the badge has expired.' };
      return { action: 'check_in', problem: null };
  }
}

export async function checkIn(db: Db, bus: EventBus, id: string, actor: string, where: string): Promise<Visit> {
  const v = await getVisit(db, id);
  const settings = await getSettings(db);
  const { action, problem } = nextAction(v, settings);
  if (action !== 'check_in') throw new HttpError(409, problem ?? 'This visitor is already checked in.');
  const reentry = v.status === 'left';
  const { rowCount } = await db.query(
    `UPDATE visits SET status = 'on_site',
            checked_in_at = coalesce(checked_in_at, now()), checked_in_by = coalesce(checked_in_by, $2),
            checked_out_at = NULL, checked_out_by = NULL
      WHERE id = $1 AND status = $3`,
    [id, actor, v.status],
  );
  if (!rowCount) throw new HttpError(409, 'Someone else just changed this visit. Scan again.');
  await logEvent(db, actor, reentry ? 'checked_in_again' : 'checked_in', id, { where });
  bus.change({ kind: 'visit', id });
  return getVisit(db, id);
}

export async function checkOut(db: Db, bus: EventBus, id: string, actor: string, where: string): Promise<Visit> {
  const { rowCount } = await db.query(
    `UPDATE visits SET status = 'left', checked_out_at = now(), checked_out_by = $2 WHERE id = $1 AND status = 'on_site'`,
    [id, actor],
  );
  if (!rowCount) {
    const v = await getVisit(db, id);
    throw new HttpError(409, v.status === 'left' ? 'This visitor has already checked out.' : 'This visitor is not checked in.');
  }
  await logEvent(db, actor, 'checked_out', id, { where });
  // With photo retention of 0 days, the photo goes as soon as the visitor leaves.
  const s = await getSettings(db);
  if (s.photoRetentionDays === 0) await db.query('UPDATE visits SET photo = NULL WHERE id = $1', [id]);
  bus.change({ kind: 'visit', id });
  return getVisit(db, id);
}

/** Delete old photos and old visit records according to the retention settings. */
export async function runRetention(db: Db): Promise<{ photos: number; visits: number }> {
  const s = await getSettings(db);
  const photos = await db.query(
    `UPDATE visits SET photo = NULL
      WHERE photo IS NOT NULL AND registered_at < now() - make_interval(days => $1)
        AND (status IN ('left', 'cancelled') OR (status <> 'on_site' AND badge_expires_at < now()))`,
    [s.photoRetentionDays],
  );
  let visits = 0;
  if (s.recordRetentionDays > 0) {
    const r = await db.query(
      `DELETE FROM visits WHERE status <> 'on_site' AND registered_at < now() - make_interval(days => $1)`,
      [s.recordRetentionDays],
    );
    visits = r.rowCount ?? 0;
    await db.query(`DELETE FROM events WHERE at < now() - make_interval(days => $1)`, [s.recordRetentionDays]);
  }
  return { photos: photos.rowCount ?? 0, visits };
}
