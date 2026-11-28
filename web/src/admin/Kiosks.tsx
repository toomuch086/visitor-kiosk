import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type Device } from '../api';
import { ConfirmButton, Dialog, fmtDateTime, useMsg } from '../components';
import { useLive } from '../hooks';

function state(d: Device): [string, string] {
  if (d.revoked) return ['muted', 'Switched off'];
  if (!d.pairedAt) return ['warn', d.pairingOpen ? 'Waiting for pairing' : 'Not paired'];
  if (d.lastSeenAt && Date.now() - new Date(d.lastSeenAt).getTime() < 10 * 60_000) return ['ok', 'Online'];
  return ['muted', d.lastSeenAt ? `Last seen ${fmtDateTime(d.lastSeenAt)}` : 'Paired'];
}

export function Kiosks() {
  const { data } = useLive<Device[]>('/api/devices');
  const [name, setName] = useState('Reception tablet');
  const [code, setCode] = useState<{ name: string; code: string; minutes: number } | null>(null);
  const [here, setHere] = useState(false);
  const { run, view } = useMsg();
  const nav = useNavigate();
  const kioskUrl = `${location.origin}/kiosk`;
  return (
    <>
      <div className="pagehead"><h1>Kiosks</h1></div>
      <p className="hint">A kiosk is a tablet at reception where visitors sign in. Pair a tablet once; it stays signed in as a kiosk until you switch it off here.</p>
      <div className="grid2">
        <form className="panel" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api<{ code: string; minutes: number }>('POST', '/api/devices', { name }); setCode({ name, ...r }); }); }}>
          <h2>Pair a tablet</h2>
          <ol className="steps">
            <li>Give it a name and press <b>Get code</b>.</li>
            <li>On the tablet, open <span className="mono">{kioskUrl}</span></li>
            <li>Type the 6-digit code on the tablet.</li>
          </ol>
          <div className="row">
            <label className="f">Name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
            <button className="primary" disabled={!name.trim()}>Get code</button>
          </div>
        </form>
        <div className="panel">
          <h2>Use this device</h2>
          <p className="hint">Signed in on the tablet itself? Turn this browser into the kiosk straight away. You will be signed out of the dashboard here.</p>
          <div><button onClick={() => setHere(true)}>Make this device a kiosk</button></div>
        </div>
      </div>
      {view}
      <section className="panel">
        <h2>Tablets</h2>
        {data && (data.length ? (
          <div className="tablewrap"><table>
            <thead><tr><th>Name</th><th>Status</th><th>Paired</th><th></th></tr></thead>
            <tbody>
              {data.map((d) => {
                const [cls, label] = state(d);
                return (
                  <tr key={d.id}>
                    <td><b>{d.name}</b></td>
                    <td><span className={`pill ${cls}`}>{label}</span></td>
                    <td className="mono">{fmtDateTime(d.pairedAt)}</td>
                    <td className="actions">
                      <button className="small" onClick={() => run(async () => { const r = await api<{ code: string; minutes: number }>('POST', `/api/devices/${d.id}/pairing-code`, {}); setCode({ name: d.name, ...r }); })}>{d.pairedAt ? 'Re-pair' : 'New code'}</button>
                      {!d.revoked && d.pairedAt && <ConfirmButton label="Switch off" confirm="The tablet stops working until re-paired." onConfirm={() => run(() => api('POST', `/api/devices/${d.id}/revoke`, {}), 'Kiosk switched off.')} />}
                      <ConfirmButton label="Delete" confirm="Delete this kiosk?" onConfirm={() => run(() => api('DELETE', `/api/devices/${d.id}`), 'Kiosk deleted.')} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        ) : <div className="empty">No kiosks yet.</div>)}
      </section>
      {code && (
        <Dialog title={`Pairing code for ${code.name}`} onClose={() => setCode(null)}>
          <div className="paircode" aria-label="Pairing code">{code.code.slice(0, 3)} {code.code.slice(3)}</div>
          <p className="hint">On the tablet, open <b className="mono">{kioskUrl}</b> and enter this code within {code.minutes} minutes.</p>
        </Dialog>
      )}
      {here && (
        <Dialog title="Make this device a kiosk" onClose={() => setHere(false)}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => {
            await api('POST', '/api/kiosk/this-device', { name });
            await api('POST', '/api/auth/logout');
            nav('/kiosk');
            window.location.reload();
          }); }}>
            <label className="f">Kiosk name<input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></label>
            {view}
            <div className="actions"><button className="primary" disabled={!name.trim()}>Start kiosk mode</button></div>
          </form>
        </Dialog>
      )}
    </>
  );
}
