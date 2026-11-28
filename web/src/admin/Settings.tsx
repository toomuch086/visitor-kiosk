import { useEffect, useState } from 'react';
import { api, type Settings } from '../api';
import { useMsg } from '../components';

export function SettingsPage() {
  const [s, setS] = useState<Settings | null>(null);
  const { run, view } = useMsg();
  useEffect(() => { api<Settings>('GET', '/api/settings').then(setS); }, []);
  if (!s) return null;
  const bool = (k: keyof Settings, label: string) => (
    <label className="check"><input type="checkbox" checked={Boolean(s[k])} onChange={(e) => setS({ ...s, [k]: e.target.checked })} /> {label}</label>
  );
  const num = (k: keyof Settings) => (e: { target: { value: string } }) => setS({ ...s, [k]: Math.max(0, parseInt(e.target.value || '0', 10)) });
  return (
    <>
      <div className="pagehead"><h1>Settings</h1></div>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => setS(await api<Settings>('PUT', '/api/settings', s)), 'Saved. Kiosks pick this up within a few minutes, or when reloaded.'); }}>
        <section className="panel">
          <h2>Kiosk</h2>
          <div className="row">
            <label className="f">Site name<input value={s.siteName} onChange={(e) => setS({ ...s, siteName: e.target.value })} /></label>
            <label className="f">Welcome message<input value={s.welcomeMessage} onChange={(e) => setS({ ...s, welcomeMessage: e.target.value })} /></label>
          </div>
          {bool('requirePhoto', 'Visitors must take a photo')}
          {bool('askCompany', 'Ask for their company')}
          {bool('askPhone', 'Ask for their phone number')}
          {bool('kioskCheckout', 'Visitors can check themselves out at the kiosk')}
          <label className="f">Privacy notice shown before the badge is issued<textarea className="prose" value={s.privacyNotice} onChange={(e) => setS({ ...s, privacyNotice: e.target.value })} /></label>
        </section>
        <section className="panel">
          <h2>Badges</h2>
          <div className="row">
            <label className="f">A badge works for this many hours<input type="number" min={1} max={168} value={s.badgeHours} onChange={num('badgeHours')} /></label>
          </div>
          {bool('allowReentry', 'A visitor who checked out can come back in on the same badge while it is valid')}
        </section>
        <section className="panel">
          <h2>Keeping data</h2>
          <div className="row">
            <label className="f">Delete photos after (days, 0 = when they leave)<input type="number" min={0} value={s.photoRetentionDays} onChange={num('photoRetentionDays')} /></label>
            <label className="f">Delete visit records after (days, 0 = keep)<input type="number" min={0} value={s.recordRetentionDays} onChange={num('recordRetentionDays')} /></label>
          </div>
          <p className="hint">Clean-up runs every hour. Tell visitors how long you keep photos in the privacy notice above.</p>
          <div><button type="button" className="small" onClick={() => run(async () => {
            const r = await api<{ photos: number; visits: number }>('POST', '/api/retention/run', {});
            return r;
          }).then((r) => r && run(async () => r, `Removed ${r.photos} photos and ${r.visits} old visits.`))}>Clean up now</button></div>
        </section>
        {view}
        <div className="actions"><button className="primary">Save settings</button></div>
      </form>
    </>
  );
}
