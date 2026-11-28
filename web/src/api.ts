export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check the Wi-Fi and that the server laptop is on.');
  }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (!res.ok) {
    if (res.status === 401 && url.startsWith('/api/') && !url.startsWith('/api/auth/') && !url.startsWith('/api/kiosk/') && !url.startsWith('/api/badge/')) {
      window.dispatchEvent(new Event('vk:signed-out'));
    }
    throw new ApiError(res.status, (data as any)?.error ?? `Request failed (${res.status}).`);
  }
  return data as T;
}

export type Role = 'admin' | 'guard';
export type VisitStatus = 'expected' | 'registered' | 'on_site' | 'left' | 'cancelled';
export type ScanAction = 'check_in' | 'check_out';

export interface Me { id: string; username: string; displayName: string; role: Role }

export interface Visit {
  id: string; visitNo: number; visitorName: string; company: string; phone: string; email: string; purpose: string;
  hostId: string | null; hostName: string; hostDepartment: string; status: VisitStatus; source: 'kiosk' | 'staff';
  deviceName: string | null; registeredAt: string; badgeExpiresAt: string; checkedInAt: string | null; checkedInBy: string | null;
  checkedOutAt: string | null; checkedOutBy: string | null; hasPhoto: boolean; note: string;
}
export interface ScanResult { visit: Visit; action: ScanAction | null; problem: string | null }
export interface VisitEvent { id: number; at: string; actor: string; action: string; detail: Record<string, unknown> }
export interface Overview {
  siteName: string; serverTime: string; onSite: Visit[]; waiting: Visit[]; expected: Visit[];
  today: { arrived: number; left: number; registered: number; onSite: number; overstaying: number };
}
export interface Host { id: string; name: string; department: string; email: string; phone: string; active: boolean; onSite: number }
export interface Device { id: string; name: string; pairedAt: string | null; revoked: boolean; lastSeenAt: string | null; createdAt: string; pairingOpen: boolean; pairingExpiresAt: string | null }
export interface User { id: string; username: string; displayName: string; role: Role; active: boolean; createdAt: string }
export interface Settings {
  siteName: string; welcomeMessage: string; badgeHours: number; requirePhoto: boolean; askCompany: boolean; askPhone: boolean;
  allowReentry: boolean; kioskCheckout: boolean; photoRetentionDays: number; recordRetentionDays: number; privacyNotice: string;
}
export interface AuditRow { id: number; at: string; actor: string; action: string; detail: Record<string, unknown>; visitId: string | null; visitorName: string | null; visitNo: number | null }

export const badgeUrl = (code: string) => `${location.origin}/b/${code}`;
