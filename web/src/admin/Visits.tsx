import { useEffect, useState } from 'react';
import { api, type Host, type Visit, type VisitStatus } from '../api';
import { Avatar } from '../camera';
import { Dialog, fmtDateTime, StatusPill, useMsg } from '../components';
import { useLive } from '../hooks';
import { useMe } from '../me';
import { BadgeReveal, VisitDialog } from './VisitDialog';

const PAGE = 50;

export function Visits() {
  const me = useMe();
  const [status, setStatus] = useState<'all' | VisitStatus>('all');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [debounced, setDebounced] = useState('');
  useEffect(() => { const t = window.setTimeout(() => { setDebounced(q.trim()); setPage(0); }, 250); return () => window.clearTimeout(t); }, [q]);
  const params = new URLSearchParams({ status, q: debounced, limit: String(PAGE), offset: String(page * PAGE) });
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const { data, error } = useLive<{ total: number; visits: Visit[] }>(`/api/visits?${params}`);
  const csv = new URLSearchParams(params); csv.delete('limit'); csv.delete('offset');
  return (
    <>
      <div className="pagehead">
        <h1>Visits</h1>
        <div className="actions">
          <button onClick={() => setAdding(true)}>Pre-register a visitor</button>
          {me.role === 'admin' && <a className="button" href={`/api/visits.csv?${csv}`}>Export CSV</a>}
        </div>
      </div>
      <div className="panel">
        <div className="row">
          <label className="f">Search<input placeholder="Name, company, host or #" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <label className="f">Status
            <select value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(0); }}>
              <option value="all">All</option><option value="on_site">On site</option><option value="registered">At reception</option>
              <option value="expected">Expected</option><option value="left">Left</option><option value="cancelled">Cancelled</option>
            </select>
          </label>
          <label className="f">From<input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} /></label>
          <label className="f">To<input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(0); }} /></label>
        </div>
        {error && <div className="msg bad">{error}</div>}
        {data && (data.visits.length ? (
          <div className="tablewrap"><table>
            <thead><tr><th>#</th><th>Visitor</th><th>Visiting</th><th>Status</th><th>Registered</th><th>In</th><th>Out</th></tr></thead>
            <tbody>
              {data.visits.map((v) => (
                <tr key={v.id} className="click" onClick={() => setOpen(v.id)}>
                  <td className="mono">{v.visitNo}</td>
                  <td><span className="who-cell"><Avatar src={v.hasPhoto ? `/api/visits/${v.id}/photo` : null} name={v.visitorName} size={32} /><span><b>{v.visitorName}</b><small>{v.company}</small></span></span></td>
                  <td>{v.hostName}</td>
                  <td><StatusPill status={v.status} /></td>
                  <td className="mono">{fmtDateTime(v.registeredAt)}</td>
                  <td className="mono">{fmtDateTime(v.checkedInAt)}</td>
                  <td className="mono">{fmtDateTime(v.checkedOutAt)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        ) : <div className="empty">No visits match.</div>)}
        {data && data.total > PAGE && (
          <div className="actions">
            <button className="small" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
            <span className="hint">{page * PAGE + 1}–{Math.min(data.total, (page + 1) * PAGE)} of {data.total}</span>
            <button className="small" disabled={(page + 1) * PAGE >= data.total} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        )}
      </div>
      {open && <VisitDialog id={open} onClose={() => setOpen(null)} />}
      {adding && <PreRegister onClose={() => setAdding(false)} />}
    </>
  );
}

export function PreRegister({ onClose }: { onClose: () => void }) {
  const { data: hosts } = useLive<Host[]>('/api/hosts');
  const [f, setF] = useState({ visitorName: '', company: '', email: '', phone: '', hostId: '', hostName: '', purpose: '', expectedAt: '' });
  const [done, setDone] = useState<{ visit: Visit; badgeCode: string } | null>(null);
  const { run, view } = useMsg();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog title="Pre-register a visitor" onClose={onClose}>
      {done ? (
        <>
          <p className="msg ok">{done.visit.visitorName} is expected. They can skip the kiosk and show this badge at the door.</p>
          <BadgeReveal visit={done.visit} code={done.badgeCode} />
        </>
      ) : (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => setDone(await api('POST', '/api/visits', {
          visitorName: f.visitorName, company: f.company, email: f.email, phone: f.phone, purpose: f.purpose,
          hostId: f.hostId || null, hostName: f.hostId ? undefined : f.hostName,
          expectedAt: f.expectedAt ? new Date(f.expectedAt).toISOString() : undefined,
        }))); }}>
          <div className="row">
            <label className="f">Visitor’s full name<input value={f.visitorName} onChange={set('visitorName')} autoFocus /></label>
            <label className="f">Company<input value={f.company} onChange={set('company')} /></label>
          </div>
          <div className="row">
            <label className="f">Email<input type="email" value={f.email} onChange={set('email')} /></label>
            <label className="f">Phone<input type="tel" value={f.phone} onChange={set('phone')} /></label>
          </div>
          <div className="row">
            <label className="f">Visiting
              <select value={f.hostId} onChange={set('hostId')}>
                <option value="">Someone not on the list…</option>
                {hosts?.filter((h) => h.active).map((h) => <option key={h.id} value={h.id}>{h.name}{h.department && ` (${h.department})`}</option>)}
              </select>
            </label>
            {!f.hostId && <label className="f">Host’s name<input value={f.hostName} onChange={set('hostName')} /></label>}
          </div>
          <div className="row">
            <label className="f">Arriving (badge is valid from now until this time plus the badge hours)<input type="datetime-local" value={f.expectedAt} onChange={set('expectedAt')} /></label>
          </div>
          <label className="f">Purpose<input value={f.purpose} onChange={set('purpose')} /></label>
          {view}
          <div className="actions"><button className="primary" disabled={f.visitorName.trim().length < 2 || (!f.hostId && f.hostName.trim().length < 1)}>Create badge</button></div>
        </form>
      )}
    </Dialog>
  );
}
