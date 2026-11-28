/** The door phone: scan a badge, compare the photo, check the visitor in or out. */
import { useEffect, useRef, useState } from 'react';
import { api, type Me, type ScanResult, type Visit } from '../api';
import { Avatar, QrScanner } from '../camera';
import { fmtDur, fmtTime, StatusPill } from '../components';

type Flash = { kind: 'in' | 'out'; name: string } | null;

function buzz(pattern: number | number[]) {
  try { navigator.vibrate?.(pattern); } catch { /* not supported */ }
}

export function Scanner({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const [tab, setTab] = useState<'scan' | 'find'>('scan');
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState<Flash>(null);
  const [busy, setBusy] = useState(false);
  const looking = useRef(false);

  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(null), 1600);
    return () => window.clearTimeout(t);
  }, [flash]);

  const onCode = async (code: string) => {
    if (looking.current || result) return;
    looking.current = true;
    setError('');
    try {
      setResult(await api<ScanResult>('POST', '/api/scan', { code }));
      buzz(40);
    } catch (e) {
      setError((e as Error).message);
      buzz([80, 60, 80]);
      window.setTimeout(() => setError(''), 3500);
    } finally {
      looking.current = false;
    }
  };

  const act = async (v: Visit, action: 'check_in' | 'check_out') => {
    setBusy(true);
    try {
      await api('POST', `/api/visits/${v.id}/${action === 'check_in' ? 'check-in' : 'check-out'}`, { where: 'door' });
      setResult(null);
      setFlash({ kind: action === 'check_in' ? 'in' : 'out', name: v.visitorName });
      buzz(action === 'check_in' ? 120 : [60, 40, 60]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="door">
      <header className="doorbar">
        <b>Door</b>
        <div className="seg" role="tablist">
          <button role="tab" aria-selected={tab === 'scan'} className={tab === 'scan' ? 'on' : ''} onClick={() => setTab('scan')}>Scan</button>
          <button role="tab" aria-selected={tab === 'find'} className={tab === 'find' ? 'on' : ''} onClick={() => setTab('find')}>Find</button>
        </div>
        <span className="who">{me.displayName}</span>
        {me.role === 'admin' && <a className="small" href="/">Dashboard</a>}
        <button className="small ghost" onClick={onSignOut}>Sign out</button>
      </header>

      {tab === 'scan' ? (
        <div className="doorscan">
          <QrScanner onCode={onCode} paused={Boolean(result)} />
          {!result && !error && !flash && <p className="doorhint">Point the camera at the visitor’s QR badge</p>}
          {error && !result && <div className="toast bad" role="alert">{error}</div>}
        </div>
      ) : (
        <Find onPick={(r) => { setResult(r); setTab('scan'); }} />
      )}

      {result && <ResultCard r={result} busy={busy} error={error} onAct={act} onClose={() => { setResult(null); setError(''); }} />}
      {flash && (
        <div className={`flash ${flash.kind}`} role="status" onClick={() => setFlash(null)}>
          <div className="tick" aria-hidden="true">{flash.kind === 'in' ? '✓' : '↗'}</div>
          <div>{flash.kind === 'in' ? 'Checked in' : 'Checked out'}</div>
          <small>{flash.name}</small>
        </div>
      )}
    </div>
  );
}

function ResultCard({ r, busy, error, onAct, onClose }: {
  r: ScanResult; busy: boolean; error: string; onAct: (v: Visit, a: 'check_in' | 'check_out') => void; onClose: () => void;
}) {
  const v = r.visit;
  const expired = new Date(v.badgeExpiresAt) < new Date();
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label={`Visitor ${v.visitorName}`}>
      <div className={`sheetcard${r.problem ? ' stop' : ''}`}>
        <div className="sheetphoto">
          {v.hasPhoto ? <img src={`/api/visits/${v.id}/photo`} alt={`Photo of ${v.visitorName}`} /> : <Avatar src={null} name={v.visitorName} size={160} />}
        </div>
        <p className="hint center">{v.hasPhoto ? 'Check the face matches the person in front of you.' : 'No photo on file. Check their ID if unsure.'}</p>
        <div className="sheetname">{v.visitorName}</div>
        {v.company && <div className="sheetco">{v.company}</div>}
        <dl className="kv">
          <dt>Visiting</dt><dd>{v.hostName}{v.hostDepartment && ` · ${v.hostDepartment}`}</dd>
          <dt>Status</dt><dd><StatusPill status={v.status} /></dd>
          {v.checkedInAt && v.status === 'on_site' && <><dt>On site for</dt><dd>{fmtDur(Date.now() - new Date(v.checkedInAt).getTime())}</dd></>}
          <dt>Badge</dt><dd>#{v.visitNo} · {expired ? 'expired' : 'valid until'} {fmtTime(v.badgeExpiresAt)}</dd>
          {v.note && <><dt>Note</dt><dd>{v.note}</dd></>}
        </dl>
        {r.problem && <div className="stopmsg" role="alert">{r.problem}</div>}
        {error && <div className="msg bad" role="alert">{error}</div>}
        <div className="sheetacts">
          <button className="ghost big" onClick={onClose}>{r.action ? 'Cancel' : 'OK'}</button>
          {r.action === 'check_in' && <button className="go big" disabled={busy} onClick={() => onAct(v, 'check_in')}>{v.status === 'left' ? 'Let back in' : 'Check in'}</button>}
          {r.action === 'check_out' && <button className="primary big" disabled={busy} onClick={() => onAct(v, 'check_out')}>Check out</button>}
        </div>
      </div>
    </div>
  );
}

function Find({ onPick }: { onPick: (r: ScanResult) => void }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Visit[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const t = window.setTimeout(async () => {
      try {
        const qs = new URLSearchParams({ q: q.trim(), limit: '40' });
        const r = await api<{ visits: Visit[] }>('GET', `/api/visits?${qs}`);
        // Show people who are here or due today first.
        const order: Record<string, number> = { on_site: 0, registered: 1, expected: 2, left: 3, cancelled: 4 };
        setRows(r.visits.filter((v) => q.trim() || v.status !== 'cancelled').sort((a, b) => order[a.status] - order[b.status]));
        setError('');
      } catch (e) { setError((e as Error).message); }
    }, 200);
    return () => window.clearTimeout(t);
  }, [q]);
  return (
    <div className="doorfind">
      <input className="big" placeholder="Name, company, host or badge #" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search visitors" autoFocus />
      {error && <div className="msg bad">{error}</div>}
      <ul className="findlist">
        {rows?.map((v) => (
          <li key={v.id}>
            <button onClick={async () => onPick(await api<ScanResult>('GET', `/api/visits/${v.id}`))}>
              <Avatar src={v.hasPhoto ? `/api/visits/${v.id}/photo` : null} name={v.visitorName} size={44} />
              <span><b>{v.visitorName}</b><small>{v.hostName} · #{v.visitNo}</small></span>
              <StatusPill status={v.status} />
            </button>
          </li>
        ))}
        {rows && !rows.length && <li className="empty">No visitors found.</li>}
      </ul>
    </div>
  );
}
