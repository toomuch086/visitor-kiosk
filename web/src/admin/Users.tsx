import { useState } from 'react';
import { api, type Role, type User } from '../api';
import { Dialog, fmtDateTime, useMsg } from '../components';
import { useLive } from '../hooks';
import { useMe } from '../me';

export function Users() {
  const me = useMe();
  const { data, reload } = useLive<User[]>('/api/users');
  const [f, setF] = useState({ username: '', displayName: '', password: '', role: 'guard' as Role });
  const [reset, setReset] = useState<User | null>(null);
  const [pw, setPw] = useState('');
  const { run, view } = useMsg();
  const go = (fn: () => Promise<unknown>, ok: string) => run(fn, ok).then((r) => { reload(); return r; });
  return (
    <>
      <div className="pagehead"><h1>Staff</h1></div>
      <p className="hint"><b>Door</b> accounts scan badges on phones and can see who is on site. <b>Admins</b> can also manage hosts, kiosks, staff and settings.</p>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); go(() => api('POST', '/api/users', f), `${f.username} added.`).then((r) => r !== undefined && setF({ username: '', displayName: '', password: '', role: 'guard' })); }}>
        <h2>Add someone</h2>
        <div className="row">
          <label className="f">Username<input autoComplete="off" autoCapitalize="none" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></label>
          <label className="f">Full name<input value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></label>
          <label className="f">Password (10+ characters)<input type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
          <label className="f">Role<select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}><option value="guard">Door</option><option value="admin">Admin</option></select></label>
          <button className="primary" disabled={!f.username || f.password.length < 10}>Add</button>
        </div>
      </form>
      {view}
      <section className="panel">
        <div className="tablewrap"><table>
          <thead><tr><th>Username</th><th>Name</th><th>Role</th><th>Status</th><th>Added</th><th></th></tr></thead>
          <tbody>
            {data?.map((u) => (
              <tr key={u.id}>
                <td>{u.username}</td><td>{u.displayName}</td>
                <td><span className={`pill ${u.role === 'admin' ? 'warn' : 'muted'}`}>{u.role === 'admin' ? 'Admin' : 'Door'}</span></td>
                <td>{u.active ? <span className="pill ok">Active</span> : <span className="pill muted">Disabled</span>}</td>
                <td className="mono">{fmtDateTime(u.createdAt)}</td>
                <td className="actions">
                  {u.id !== me.id && <>
                    <button className="small" onClick={() => go(() => api('PATCH', `/api/users/${u.id}`, { role: u.role === 'admin' ? 'guard' : 'admin' }), 'Role changed.')}>Make {u.role === 'admin' ? 'door' : 'admin'}</button>
                    <button className="small" onClick={() => go(() => api('PATCH', `/api/users/${u.id}`, { active: !u.active }), u.active ? 'Disabled and signed out.' : 'Enabled.')}>{u.active ? 'Disable' : 'Enable'}</button>
                    <button className="small" onClick={() => { setReset(u); setPw(''); }}>Reset password</button>
                  </>}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>
      {reset && (
        <Dialog title={`New password for ${reset.username}`} onClose={() => setReset(null)}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); go(() => api('PATCH', `/api/users/${reset.id}`, { password: pw }), 'Password reset. They are signed out everywhere.').then((r) => r !== undefined && setReset(null)); }}>
            <label className="f">New password (10+ characters)<input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></label>
            <div className="actions"><button className="primary" disabled={pw.length < 10}>Set password</button></div>
          </form>
        </Dialog>
      )}
    </>
  );
}
