import { useState } from 'react';
import { api } from '../api';
import { useMsg } from '../components';
import { useMe } from '../me';

export function Account() {
  const me = useMe();
  const [f, setF] = useState({ current: '', next: '' });
  const { run, view } = useMsg();
  return (
    <>
      <div className="pagehead"><h1>Your account</h1></div>
      <form className="panel narrowpanel" onSubmit={(e) => { e.preventDefault(); run(() => api('POST', '/api/auth/password', f), 'Password changed. Other devices are signed out.').then((r) => r && setF({ current: '', next: '' })); }}>
        <p>Signed in as <b>{me.username}</b> ({me.role === 'admin' ? 'admin' : 'door'}).</p>
        <label className="f">Current password<input type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></label>
        <label className="f">New password (10+ characters)<input type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></label>
        {view}
        <div><button className="primary" disabled={!f.current || f.next.length < 10}>Change password</button></div>
      </form>
    </>
  );
}
