import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api, type Me } from './api';
import { closeServerStream, useStreamStatus } from './hooks';
import { MeContext } from './me';
import { Login } from './pages/Login';
import { Kiosk } from './pages/Kiosk';
import { Scanner } from './pages/Scanner';
import { Badge } from './pages/Badge';
import { Live } from './admin/Live';
import { Visits } from './admin/Visits';
import { Hosts } from './admin/Hosts';
import { Kiosks } from './admin/Kiosks';
import { Users } from './admin/Users';
import { SettingsPage } from './admin/Settings';
import { Audit } from './admin/Audit';
import { Account } from './admin/Account';
import './styles.css';

const signOut = async (set: (m: null) => void) => {
  await api('POST', '/api/auth/logout').catch(() => {});
  closeServerStream();
  set(null);
};

/** Shows the sign-in form until a staff member is signed in. */
function Staff({ title, children }: { title?: string; children: (me: Me, out: () => void) => ReactNode }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => {
    api<Me>('GET', '/api/auth/me').then(setMe, () => setMe(null));
    const out = () => { closeServerStream(); setMe(null); };
    window.addEventListener('vk:signed-out', out);
    return () => window.removeEventListener('vk:signed-out', out);
  }, []);
  if (me === undefined) return null;
  if (!me) return <Login onSignedIn={setMe} title={title} />;
  return <MeContext.Provider value={me}>{children(me, () => signOut(setMe))}</MeContext.Provider>;
}

function Shell({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const live = useStreamStatus();
  const admin = me.role === 'admin';
  const loc = useLocation();
  // Door staff mostly use the scanner; send them there from the home page.
  if (!admin && loc.pathname === '/' && !sessionStorage.getItem('vk:dash')) return <Navigate to="/scan" replace />;
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><div className="vsign" aria-hidden="true">V</div><div><b>Visitor Kiosk</b><small>Reception desk</small></div></div>
        <nav className="nav">
          <NavLink to="/" end onClick={() => sessionStorage.setItem('vk:dash', '1')}>Live</NavLink>
          <NavLink to="/visits">Visits</NavLink>
          <NavLink to="/hosts">Hosts</NavLink>
          {admin && <NavLink to="/kiosks">Kiosks</NavLink>}
          {admin && <NavLink to="/staff">Staff</NavLink>}
          {admin && <NavLink to="/settings">Settings</NavLink>}
          {admin && <NavLink to="/audit">Audit log</NavLink>}
          <a href="/scan">Door scanner</a>
        </nav>
        <div className="foot">
          <span className={`live-dot${live ? '' : ' off'}`}><i />{live ? 'Live' : 'Reconnecting…'}</span>
          <NavLink to="/account" style={{ color: 'inherit' }}>{me.displayName} ({admin ? 'admin' : 'door'})</NavLink>
          <button className="small" onClick={onSignOut}>Sign out</button>
        </div>
      </aside>
      <main className="main">
        <Routes>
          <Route path="/" element={<Live />} />
          <Route path="/visits" element={<Visits />} />
          <Route path="/hosts" element={<Hosts />} />
          <Route path="/account" element={<Account />} />
          {admin && <Route path="/kiosks" element={<Kiosks />} />}
          {admin && <Route path="/staff" element={<Users />} />}
          {admin && <Route path="/settings" element={<SettingsPage />} />}
          {admin && <Route path="/audit" element={<Audit />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

function App() {
  return (
    <Routes>
      <Route path="/kiosk" element={<Kiosk />} />
      <Route path="/b/:code" element={<Badge />} />
      <Route path="/scan" element={<Staff title="Door sign-in">{(me, out) => <Scanner me={me} onSignOut={out} />}</Staff>} />
      <Route path="/*" element={<Staff>{(me, out) => <Shell me={me} onSignOut={out} />}</Staff>} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter><App /></BrowserRouter>
  </StrictMode>,
);
