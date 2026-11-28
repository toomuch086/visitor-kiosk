import { useState } from 'react';
import { api, type Overview, type Visit } from '../api';
import { Avatar } from '../camera';
import { fmtDur, fmtTime } from '../components';
import { useLive, useNow } from '../hooks';
import { VisitDialog } from './VisitDialog';
import { PreRegister } from './Visits';

function Row({ v, now, onOpen, onOut }: { v: Visit; now: number; onOpen: () => void; onOut?: () => void }) {
  const over = v.status === 'on_site' && new Date(v.badgeExpiresAt).getTime() < now;
  return (
    <tr className="click" onClick={onOpen}>
      <td><span className="who-cell"><Avatar src={v.hasPhoto ? `/api/visits/${v.id}/photo` : null} name={v.visitorName} size={36} /><span><b>{v.visitorName}</b><small>{v.company}</small></span></span></td>
      <td>{v.hostName}</td>
      {v.status === 'on_site' ? (
        <>
          <td className="mono">{fmtTime(v.checkedInAt)}</td>
          <td className="mono">{fmtDur(now - new Date(v.checkedInAt!).getTime())}{over && <span className="over"> · badge expired</span>}</td>
        </>
      ) : (
        <><td className="mono">{fmtTime(v.registeredAt)}</td><td className="mono">until {fmtTime(v.badgeExpiresAt)}</td></>
      )}
      <td className="actions" onClick={(e) => e.stopPropagation()}>{onOut && <button className="small" onClick={onOut}>Check out</button>}</td>
    </tr>
  );
}

function Table({ rows, now, empty, open, out, cols }: { rows: Visit[]; now: number; empty: string; open: (id: string) => void; out?: (v: Visit) => void; cols: [string, string] }) {
  if (!rows.length) return <div className="empty">{empty}</div>;
  return (
    <div className="tablewrap"><table>
      <thead><tr><th>Visitor</th><th>Visiting</th><th>{cols[0]}</th><th>{cols[1]}</th><th></th></tr></thead>
      <tbody>{rows.map((v) => <Row key={v.id} v={v} now={now} onOpen={() => open(v.id)} onOut={out ? () => out(v) : undefined} />)}</tbody>
    </table></div>
  );
}

export function Live() {
  const { data, error } = useLive<Overview>('/api/overview');
  const now = useNow(30_000);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState('');
  if (!data) return <p className="hint">{error ?? 'Loading…'}</p>;
  const t = data.today;
  const out = (v: Visit) => api('POST', `/api/visits/${v.id}/check-out`, { where: 'dashboard' }).then(() => setMsg(''), (e) => setMsg(e.message));
  return (
    <>
      <div className="pagehead">
        <h1>{data.siteName}</h1>
        <div className="actions noprint">
          <button onClick={() => setAdding(true)}>Pre-register a visitor</button>
          <button className="primary" onClick={() => window.print()}>Print roll call</button>
        </div>
      </div>
      {msg && <div className="msg bad">{msg}</div>}
      <div className="stats">
        <div className="stat big"><div className="k">On site now</div><div className="v">{t.onSite}</div></div>
        <div className="stat"><div className="k">Arrived today</div><div className="v">{t.arrived}</div></div>
        <div className="stat"><div className="k">Left today</div><div className="v">{t.left}</div></div>
        <div className={`stat${data.waiting.length ? ' alert' : ''}`}><div className="k">At reception</div><div className="v">{data.waiting.length}</div></div>
        <div className="stat"><div className="k">Expected</div><div className="v">{data.expected.length}</div></div>
        <div className={`stat${t.overstaying ? ' alert' : ''}`}><div className="k">Badge expired, still in</div><div className="v">{t.overstaying}</div></div>
      </div>
      <section className="panel rollcall">
        <h2>On site <span className="count">{data.onSite.length}</span><span className="printonly"> · {new Date(now).toLocaleString()}</span></h2>
        <Table rows={data.onSite} now={now} empty="Nobody is checked in right now." open={setOpen} out={out} cols={['In at', 'On site for']} />
      </section>
      <div className="grid2 noprint">
        <section className="panel">
          <h2>Signed in, not through the door yet <span className="count">{data.waiting.length}</span></h2>
          <Table rows={data.waiting} now={now} empty="No one waiting." open={setOpen} cols={['Signed in', 'Badge']} />
        </section>
        <section className="panel">
          <h2>Expected <span className="count">{data.expected.length}</span></h2>
          <Table rows={data.expected} now={now} empty="No pre-registered visitors." open={setOpen} cols={['Added', 'Badge']} />
        </section>
      </div>
      {open && <VisitDialog id={open} onClose={() => setOpen(null)} />}
      {adding && <PreRegister onClose={() => setAdding(false)} />}
    </>
  );
}
