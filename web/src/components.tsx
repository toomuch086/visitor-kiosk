import { useState, type ReactNode } from 'react';
import type { VisitStatus } from './api';

const STATUS: Record<VisitStatus, [string, string]> = {
  expected: ['Expected', 'muted'],
  registered: ['At reception', 'warn'],
  on_site: ['On site', 'ok'],
  left: ['Left', 'muted'],
  cancelled: ['Cancelled', 'bad'],
};
export function StatusPill({ status }: { status: VisitStatus }) {
  const [label, cls] = STATUS[status] ?? [status, 'muted'];
  return <span className={`pill ${cls}`}>{label}</span>;
}

export function Dialog({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-modal="true" aria-label={title}>
      <div className={`dialog${wide ? ' wide' : ''}`}>
        <div className="pagehead"><h2>{title}</h2><button className="ghost small" onClick={onClose}>Close</button></div>
        {children}
      </div>
    </div>
  );
}

/** A button that asks "Are you sure?" inline instead of a browser dialog. */
export function ConfirmButton({ label, confirm, onConfirm, className = 'small danger' }: { label: string; confirm: string; onConfirm: () => void; className?: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button className={className} onClick={() => setAsking(true)}>{label}</button>;
  return (
    <span className="actions">
      <span className="msg">{confirm}</span>
      <button className="small danger" onClick={() => { setAsking(false); onConfirm(); }}>Yes</button>
      <button className="small ghost" onClick={() => setAsking(false)}>No</button>
    </span>
  );
}

export function CopyText({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState('');
  return (
    <button className="small" onClick={() => navigator.clipboard.writeText(text).then(() => setDone('Copied'), () => setDone('Select and copy it'))}>
      {done || label}
    </button>
  );
}

export const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '–');
export const fmtDateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–');
export const fmtDur = (ms: number) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
export const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

export const ACTIONS: Record<string, string> = {
  visitor_registered: 'Signed in at the kiosk',
  visitor_preregistered: 'Pre-registered',
  checked_in: 'Checked in',
  checked_in_again: 'Came back in',
  checked_out: 'Checked out',
  visit_cancelled: 'Visit cancelled',
  badge_reissued: 'New badge issued',
  visit_note: 'Note changed',
  visit_deleted: 'Visit deleted',
  visits_exported: 'Visits exported',
  kiosk_added: 'Kiosk added',
  kiosk_paired: 'Kiosk paired',
  kiosk_revoked: 'Kiosk switched off',
  kiosk_deleted: 'Kiosk deleted',
  host_added: 'Host added',
  host_updated: 'Host changed',
  host_deleted: 'Host deleted',
  hosts_imported: 'Hosts imported',
  user_added: 'User added',
  user_updated: 'User changed',
  password_changed: 'Password changed',
  settings_changed: 'Settings changed',
  retention_run: 'Old data cleaned up',
};

export function useMsg() {
  const [msg, setMsg] = useState<[string, string]>(['', '']);
  const run = async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
    try { const r = await fn(); setMsg(['ok', ok ?? '']); return r; } catch (e) { setMsg(['bad', (e as Error).message]); return undefined; }
  };
  const view = msg[1] ? <div className={`msg ${msg[0]}`} role={msg[0] === 'bad' ? 'alert' : 'status'}>{msg[1]}</div> : null;
  return { run, view, setMsg };
}
