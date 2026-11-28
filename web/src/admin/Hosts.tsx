import { useState } from 'react';
import { api, type Host } from '../api';
import { ConfirmButton, Dialog, useMsg } from '../components';
import { useLive } from '../hooks';
import { useMe } from '../me';

const empty = { name: '', department: '', email: '', phone: '', active: true };

export function Hosts() {
  const me = useMe();
  const admin = me.role === 'admin';
  const { data } = useLive<Host[]>('/api/hosts');
  const [edit, setEdit] = useState<(typeof empty & { id?: string }) | null>(null);
  const [importing, setImporting] = useState(false);
  const [text, setText] = useState('');
  const { run, view } = useMsg();
  return (
    <>
      <div className="pagehead">
        <h1>Hosts</h1>
        {admin && <div className="actions"><button onClick={() => setImporting(true)}>Paste a list</button><button className="primary" onClick={() => setEdit({ ...empty })}>Add a host</button></div>}
      </div>
      <p className="hint">The people visitors can choose on the kiosk. Visitors can also type a name that is not on the list.</p>
      {view}
      <section className="panel">
        {data && (data.length ? (
          <div className="tablewrap"><table>
            <thead><tr><th>Name</th><th>Department</th><th>Email</th><th>Phone</th><th>Visitors on site</th><th>Shown on kiosk</th>{admin && <th></th>}</tr></thead>
            <tbody>
              {data.map((h) => (
                <tr key={h.id}>
                  <td><b>{h.name}</b></td><td>{h.department}</td><td>{h.email}</td><td>{h.phone}</td>
                  <td className="num">{h.onSite || ''}</td>
                  <td>{h.active ? <span className="pill ok">Yes</span> : <span className="pill muted">Hidden</span>}</td>
                  {admin && <td className="actions">
                    <button className="small" onClick={() => setEdit({ ...h })}>Edit</button>
                    <ConfirmButton label="Delete" confirm="Delete this host?" onConfirm={() => run(() => api('DELETE', `/api/hosts/${h.id}`), 'Host deleted.')} />
                  </td>}
                </tr>
              ))}
            </tbody>
          </table></div>
        ) : <div className="empty">No hosts yet. Add the people visitors come to see.</div>)}
      </section>
      {edit && (
        <Dialog title={edit.id ? 'Edit host' : 'Add a host'} onClose={() => setEdit(null)}>
          <form className="stack" onSubmit={(e) => {
            e.preventDefault();
            const { id, ...body } = edit;
            run(() => (id ? api('PUT', `/api/hosts/${id}`, body) : api('POST', '/api/hosts', body)), 'Saved.').then((r) => r !== undefined && setEdit(null));
          }}>
            <div className="row">
              <label className="f">Name<input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus /></label>
              <label className="f">Department<input value={edit.department} onChange={(e) => setEdit({ ...edit, department: e.target.value })} /></label>
            </div>
            <div className="row">
              <label className="f">Email<input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></label>
              <label className="f">Phone<input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></label>
            </div>
            <label className="check"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Show on the kiosk</label>
            <div className="actions"><button className="primary" disabled={!edit.name.trim()}>Save</button></div>
          </form>
        </Dialog>
      )}
      {importing && (
        <Dialog title="Paste a list of hosts" onClose={() => setImporting(false)}>
          <p className="hint">One person per line: <code>Name, Department, Email, Phone</code>. Only the name is needed. You can paste straight from a spreadsheet. Names already on the list are skipped.</p>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={'Amaka Obi, Finance, amaka@example.com\nTunde Bakare, IT'} />
          <div className="actions"><button className="primary" disabled={!text.trim()} onClick={() => run(async () => {
            const r = await api<{ added: number; skipped: number }>('POST', '/api/hosts/import', { text });
            setImporting(false); setText('');
            return r;
          }).then((r) => r && run(async () => r, `Added ${r.added}, skipped ${r.skipped}.`))}>Import</button></div>
        </Dialog>
      )}
    </>
  );
}
