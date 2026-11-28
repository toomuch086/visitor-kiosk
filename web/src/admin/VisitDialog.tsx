import { useEffect, useState } from 'react';
import { api, badgeUrl, type ScanResult, type Visit, type VisitEvent } from '../api';
import { Avatar, QrImage } from '../camera';
import { ACTIONS, ConfirmButton, CopyText, Dialog, fmtDateTime, fmtDur, StatusPill, useMsg } from '../components';
import { useMe } from '../me';

export function BadgeReveal({ visit, code }: { visit: Pick<Visit, 'visitorName' | 'hostName' | 'visitNo' | 'badgeExpiresAt'>; code: string }) {
  const url = badgeUrl(code);
  return (
    <div className="reveal">
      <div className="badge printable compact">
        <div className="badge-top"><b>{visit.visitorName}</b><span>#{visit.visitNo}</span></div>
        <div className="badge-host">Visiting {visit.hostName} · valid until {fmtDateTime(visit.badgeExpiresAt)}</div>
        <QrImage text={url} size={200} />
      </div>
      <p className="hint">Send this link to the visitor (the link is their badge, so only send it to them), or print it. It is shown only now.</p>
      <div className="keybox">{url}</div>
      <div className="actions"><CopyText text={url} label="Copy link" /><button className="small" onClick={() => window.print()}>Print</button></div>
    </div>
  );
}

export function VisitDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const me = useMe();
  const [d, setD] = useState<(ScanResult & { events: VisitEvent[] }) | null>(null);
  const [note, setNote] = useState('');
  const [badge, setBadge] = useState<string | null>(null);
  const { run, view } = useMsg();
  const load = () => api<ScanResult & { events: VisitEvent[] }>('GET', `/api/visits/${id}`).then((x) => { setD(x); setNote(x.visit.note); });
  useEffect(() => { load().catch(() => onClose()); }, [id]);
  if (!d) return null;
  const v = d.visit;
  const post = (path: string, ok: string) => run(async () => { await api('POST', `/api/visits/${v.id}/${path}`, {}); await load(); }, ok);
  return (
    <Dialog title={`Visit #${v.visitNo}`} onClose={onClose} wide>
      <div className="vhead">
        {v.hasPhoto ? <img className="vphoto" src={`/api/visits/${v.id}/photo`} alt={`Photo of ${v.visitorName}`} /> : <Avatar src={null} name={v.visitorName} size={120} />}
        <div className="vinfo">
          <h3>{v.visitorName}</h3>
          {v.company && <div>{v.company}</div>}
          <div className="actions"><StatusPill status={v.status} />{d.problem && <span className="msg bad">{d.problem}</span>}</div>
          <dl className="kv left">
            <dt>Visiting</dt><dd>{v.hostName}{v.hostDepartment && ` · ${v.hostDepartment}`}</dd>
            {v.phone && <><dt>Phone</dt><dd>{v.phone}</dd></>}
            {v.email && <><dt>Email</dt><dd>{v.email}</dd></>}
            {v.purpose && <><dt>Purpose</dt><dd>{v.purpose}</dd></>}
            <dt>Registered</dt><dd>{fmtDateTime(v.registeredAt)} {v.source === 'kiosk' ? `at ${v.deviceName ?? 'kiosk'}` : 'by staff'}</dd>
            <dt>Badge valid until</dt><dd>{fmtDateTime(v.badgeExpiresAt)}</dd>
            {v.checkedInAt && <><dt>In</dt><dd>{fmtDateTime(v.checkedInAt)} by {v.checkedInBy}</dd></>}
            {v.checkedOutAt && <><dt>Out</dt><dd>{fmtDateTime(v.checkedOutAt)} by {v.checkedOutBy}</dd></>}
            {v.checkedInAt && <><dt>Time on site</dt><dd>{fmtDur((v.checkedOutAt ? new Date(v.checkedOutAt).getTime() : Date.now()) - new Date(v.checkedInAt).getTime())}</dd></>}
          </dl>
        </div>
      </div>
      <div className="actions">
        {d.action === 'check_in' && <button className="go" onClick={() => post('check-in', 'Checked in.')}>{v.status === 'left' ? 'Check in again' : 'Check in'}</button>}
        {d.action === 'check_out' && <button className="primary" onClick={() => post('check-out', 'Checked out.')}>Check out</button>}
        {(v.status === 'expected' || v.status === 'registered') && <ConfirmButton label="Cancel visit" confirm="Cancel this visit?" onConfirm={() => post('cancel', 'Visit cancelled.')} />}
        {v.status !== 'cancelled' && <ConfirmButton className="small" label="New badge" confirm="The old QR code will stop working. Continue?" onConfirm={() => run(async () => {
          const r = await api<{ badgeCode: string }>('POST', `/api/visits/${v.id}/reissue`, {}); setBadge(r.badgeCode); await load();
        }, 'New badge issued.')} />}
        {me.role === 'admin' && <ConfirmButton label="Delete record" confirm="Erase this visitor’s data for good?" onConfirm={() => run(async () => { await api('DELETE', `/api/visits/${v.id}`); onClose(); })} />}
      </div>
      {view}
      {badge && <BadgeReveal visit={v} code={badge} />}
      <label className="f">Note for staff
        <div className="row"><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          <button className="small" disabled={note === v.note} onClick={() => run(async () => { await api('PATCH', `/api/visits/${v.id}`, { note }); await load(); }, 'Note saved.')}>Save</button></div>
      </label>
      <h2>History</h2>
      <ol className="timeline">
        {d.events.map((e) => <li key={e.id}><span className="mono">{fmtDateTime(e.at)}</span> {ACTIONS[e.action] ?? e.action} <small>by {e.actor}</small></li>)}
      </ol>
    </Dialog>
  );
}
