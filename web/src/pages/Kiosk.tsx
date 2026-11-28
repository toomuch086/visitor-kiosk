/** The reception tablet. Visitors sign themselves in here and get a QR badge. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, badgeUrl } from '../api';
import { QrImage, QrScanner, snapshot, useCamera } from '../camera';
import { fmtTime } from '../components';
import { useIdle, useNow } from '../hooks';

interface KioskInfo {
  device: { id: string; name: string };
  settings: { siteName: string; welcomeMessage: string; requirePhoto: boolean; askCompany: boolean; askPhone: boolean; kioskCheckout: boolean; privacyNotice: string; badgeHours: number };
}
interface HostOption { id: string; name: string; department: string }
interface Issued { badgeCode: string; visit: { id: string; visitNo: number; visitorName: string; company: string; hostName: string; badgeExpiresAt: string } }

type Step = 'welcome' | 'details' | 'host' | 'photo' | 'confirm' | 'badge' | 'checkout';
const blank = { visitorName: '', company: '', phone: '', purpose: '', hostId: null as string | null, hostName: '', photo: null as string | null, consent: false };

export function Kiosk() {
  const [info, setInfo] = useState<KioskInfo | null | undefined>(undefined);
  const [error, setError] = useState('');
  const load = () => api<KioskInfo>('GET', '/api/kiosk/me').then((i) => { setInfo(i); setError(''); }, (e: ApiError) => {
    if (e.status === 401) setInfo(null); else setError(e.message);
  });
  useEffect(() => { load(); }, []);
  // Pick up setting changes now and then.
  useEffect(() => { const t = window.setInterval(load, 5 * 60_000); return () => window.clearInterval(t); }, []);

  if (info === undefined) return <div className="kiosk"><div className="kcard center">{error || 'Loading…'}</div></div>;
  if (info === null) return <Pair onPaired={load} />;
  return <KioskFlow info={info} />;
}

function Pair({ onPaired }: { onPaired: () => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  return (
    <div className="kiosk">
      <form className="kcard narrow" onSubmit={async (e) => {
        e.preventDefault();
        try { await api('POST', '/api/kiosk/pair', { code }); onPaired(); } catch (err) { setError((err as Error).message); }
      }}>
        <h1>Set up this tablet</h1>
        <p>An admin can create a 6-digit code on the dashboard under <b>Kiosks</b>. Enter it here to turn this tablet into the reception kiosk.</p>
        <input className="big code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="000000" aria-label="Pairing code" autoFocus />
        {error && <div className="msg bad" role="alert">{error}</div>}
        <button className="primary big" disabled={code.length !== 6}>Pair tablet</button>
        <p className="hint">Admin on this tablet? <a href="/kiosks">Sign in and set it up from the dashboard</a>.</p>
      </form>
    </div>
  );
}

function KioskFlow({ info }: { info: KioskInfo }) {
  const s = info.settings;
  const [step, setStep] = useState<Step>('welcome');
  const [f, setF] = useState(blank);
  const [hosts, setHosts] = useState<HostOption[]>([]);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const reset = () => { setStep('welcome'); setF(blank); setIssued(null); setError(''); };
  // Walk-aways: back to the welcome screen after a quiet minute (or two on the badge screen).
  useIdle(step === 'badge' ? 120_000 : 60_000, reset, step !== 'welcome');

  const start = async () => {
    setError('');
    try { setHosts(await api<HostOption[]>('GET', '/api/kiosk/hosts')); } catch { /* the list is optional; free text still works */ }
    setStep('details');
  };

  const submit = async () => {
    setBusy(true); setError('');
    try {
      const r = await api<Issued>('POST', '/api/kiosk/visits', {
        visitorName: f.visitorName, company: f.company || undefined, phone: f.phone || undefined, purpose: f.purpose || undefined,
        hostId: f.hostId, hostName: f.hostId ? undefined : f.hostName, photo: f.photo, consent: f.consent,
      });
      setIssued(r);
      setStep('badge');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const steps: Step[] = ['details', 'host', 'photo', 'confirm'];
  const at = steps.indexOf(step);

  return (
    <div className="kiosk">
      {at >= 0 && (
        <div className="kprogress" aria-label={`Step ${at + 1} of ${steps.length}`}>
          {steps.map((x, i) => <i key={x} className={i <= at ? 'on' : ''} />)}
        </div>
      )}
      {step === 'welcome' && <Welcome info={info} onStart={start} onLeave={() => setStep('checkout')} />}
      {step === 'details' && (
        <form className="kcard" onSubmit={(e) => { e.preventDefault(); if (f.visitorName.trim().length >= 2) setStep('host'); }}>
          <h1>Your details</h1>
          <label className="kf">Full name<input className="big" autoFocus autoComplete="off" autoCapitalize="words" value={f.visitorName} onChange={(e) => setF({ ...f, visitorName: e.target.value })} /></label>
          {s.askCompany && <label className="kf">Company <small>(optional)</small><input className="big" autoComplete="off" value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></label>}
          {s.askPhone && <label className="kf">Phone <small>(optional)</small><input className="big" type="tel" autoComplete="off" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>}
          <div className="knav">
            <button type="button" className="ghost big" onClick={reset}>Cancel</button>
            <button className="primary big" disabled={f.visitorName.trim().length < 2}>Next</button>
          </div>
        </form>
      )}
      {step === 'host' && <HostStep hosts={hosts} value={f} onChange={(v) => setF({ ...f, ...v })} onBack={() => setStep('details')} onNext={() => setStep('photo')} />}
      {step === 'photo' && (
        <PhotoStep required={s.requirePhoto} photo={f.photo} onPhoto={(photo) => setF({ ...f, photo })} onBack={() => setStep('host')} onNext={() => setStep('confirm')} />
      )}
      {step === 'confirm' && (
        <div className="kcard">
          <h1>Check and confirm</h1>
          <div className="ksummary">
            {f.photo && <img src={f.photo} alt="Your photo" />}
            <dl>
              <dt>Name</dt><dd>{f.visitorName}</dd>
              {f.company && <><dt>Company</dt><dd>{f.company}</dd></>}
              <dt>Visiting</dt><dd>{f.hostId ? hosts.find((h) => h.id === f.hostId)?.name : f.hostName}</dd>
            </dl>
          </div>
          <p className="privacy">{s.privacyNotice}</p>
          <label className="kcheck"><input type="checkbox" checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} /> I understand and agree</label>
          {error && <div className="msg bad big" role="alert">{error}</div>}
          <div className="knav">
            <button className="ghost big" onClick={() => setStep('photo')}>Back</button>
            <button className="primary big" disabled={!f.consent || busy} onClick={submit}>{busy ? 'Printing your badge…' : 'Get my badge'}</button>
          </div>
        </div>
      )}
      {step === 'badge' && issued && <BadgeStep issued={issued} photo={f.photo} siteName={s.siteName} onDone={reset} />}
      {step === 'checkout' && <CheckoutStep onDone={reset} />}
    </div>
  );
}

function Welcome({ info, onStart, onLeave }: { info: KioskInfo; onStart: () => void; onLeave: () => void }) {
  const now = useNow(15_000);
  const full = () => document.documentElement.requestFullscreen?.().catch(() => {});
  return (
    <div className="kwelcome">
      <div className="kclock">{new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}<small>{new Date(now).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</small></div>
      <h1>{info.settings.siteName}</h1>
      <p className="lead">{info.settings.welcomeMessage}</p>
      <button className="primary huge" onClick={() => { full(); onStart(); }}>I’m visiting <span aria-hidden="true">→</span></button>
      {info.settings.kioskCheckout && <button className="ghost big" onClick={onLeave}>I’m leaving</button>}
      <span className="kdevice">{info.device.name}</span>
    </div>
  );
}

function HostStep({ hosts, value, onChange, onBack, onNext }: {
  hosts: HostOption[]; value: { hostId: string | null; hostName: string };
  onChange: (v: { hostId: string | null; hostName: string }) => void; onBack: () => void; onNext: () => void;
}) {
  const [q, setQ] = useState(value.hostId ? '' : value.hostName);
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (t ? hosts.filter((h) => `${h.name} ${h.department}`.toLowerCase().includes(t)) : hosts).slice(0, 30);
  }, [q, hosts]);
  const chosen = hosts.find((h) => h.id === value.hostId);
  const canNext = Boolean(value.hostId) || q.trim().length >= 2;
  return (
    <div className="kcard">
      <h1>Who are you visiting?</h1>
      <input className="big" placeholder="Start typing a name or department" value={q} autoFocus autoComplete="off"
        onChange={(e) => { setQ(e.target.value); onChange({ hostId: null, hostName: e.target.value }); }} aria-label="Search for the person you are visiting" />
      <div className="hostlist" role="listbox" aria-label="People">
        {matches.map((h) => (
          <button key={h.id} role="option" aria-selected={chosen?.id === h.id} className={`hostopt${chosen?.id === h.id ? ' on' : ''}`}
            onClick={() => { onChange({ hostId: h.id, hostName: h.name }); setQ(''); }}>
            <b>{h.name}</b>{h.department && <small>{h.department}</small>}
          </button>
        ))}
        {!matches.length && q.trim().length >= 2 && <p className="hint big">Not on the list? That’s fine, we’ll let <b>{q.trim()}</b> know you’re here.</p>}
      </div>
      {chosen && <p className="chosen">Visiting <b>{chosen.name}</b>{chosen.department && ` · ${chosen.department}`}</p>}
      <div className="knav">
        <button className="ghost big" onClick={onBack}>Back</button>
        <button className="primary big" disabled={!canNext} onClick={onNext}>Next</button>
      </div>
    </div>
  );
}

function PhotoStep({ required, photo, onPhoto, onBack, onNext }: { required: boolean; photo: string | null; onPhoto: (p: string | null) => void; onBack: () => void; onNext: () => void }) {
  const { videoRef, error, ready } = useCamera('user', !photo);
  const [count, setCount] = useState(0);
  const timer = useRef(0);
  useEffect(() => () => window.clearInterval(timer.current), []);
  const shoot = () => {
    let n = 3;
    setCount(n);
    timer.current = window.setInterval(() => {
      n -= 1;
      if (n > 0) { setCount(n); return; }
      window.clearInterval(timer.current);
      setCount(0);
      if (videoRef.current) onPhoto(snapshot(videoRef.current));
    }, 800);
  };
  return (
    <div className="kcard">
      <h1>Smile for your badge</h1>
      <div className="photobox">
        {photo ? <img src={photo} alt="Your photo" /> : <video ref={videoRef} className="mirror" playsInline muted />}
        {!photo && <div className="facering" aria-hidden="true" />}
        {count > 0 && <div className="countdown" aria-live="assertive">{count}</div>}
        {!photo && error && <div className="camerr" role="alert">{error}</div>}
      </div>
      <div className="knav">
        <button className="ghost big" onClick={onBack}>Back</button>
        {photo ? (
          <>
            <button className="big" onClick={() => onPhoto(null)}>Retake</button>
            <button className="primary big" onClick={onNext}>Use this photo</button>
          </>
        ) : (
          <>
            {!required && <button className="big" onClick={onNext}>Skip</button>}
            <button className="primary big" disabled={!ready || count > 0} onClick={shoot}>Take photo</button>
          </>
        )}
      </div>
    </div>
  );
}

function BadgeStep({ issued, photo, siteName, onDone }: { issued: Issued; photo: string | null; siteName: string; onDone: () => void }) {
  const url = badgeUrl(issued.badgeCode);
  const v = issued.visit;
  return (
    <div className="kcard badge-screen">
      <h1>You’re signed in, {v.visitorName.split(' ')[0]}</h1>
      <p className="lead">Show this badge to security at the door. Scan it with your phone camera to keep a copy, or take a photo of this screen.</p>
      <div className="badge printable">
        <div className="badge-top"><b>{siteName}</b><span>VISITOR</span></div>
        <div className="badge-body">
          {photo && <img className="badge-photo" src={photo} alt="" />}
          <div>
            <div className="badge-name">{v.visitorName}</div>
            {v.company && <div className="badge-co">{v.company}</div>}
            <div className="badge-host">Visiting {v.hostName}</div>
            <div className="badge-meta">#{v.visitNo} · valid until {fmtTime(v.badgeExpiresAt)}</div>
          </div>
        </div>
        <QrImage text={url} size={240} />
      </div>
      <div className="knav">
        <button className="big" onClick={() => window.print()}>Print badge</button>
        <button className="primary big" onClick={onDone}>Done</button>
      </div>
    </div>
  );
}

function CheckoutStep({ onDone }: { onDone: () => void }) {
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const busy = useRef(false);
  useEffect(() => {
    if (!result?.ok) return;
    const t = window.setTimeout(onDone, 5000);
    return () => window.clearTimeout(t);
  }, [result, onDone]);
  return (
    <div className="kcard">
      <h1>Leaving? Show your badge</h1>
      <p className="lead">Hold the QR code on your phone or printed badge up to the camera.</p>
      {result?.ok ? (
        <div className="bigresult ok" role="status">{result.text}</div>
      ) : (
        <>
          <QrScanner facing="user" mirror paused={Boolean(result)} onCode={async (code) => {
            if (busy.current) return;
            busy.current = true;
            try {
              const r = await api<{ visitorName: string }>('POST', '/api/kiosk/checkout', { code });
              setResult({ ok: true, text: `Goodbye, ${r.visitorName.split(' ')[0]}. Thanks for visiting!` });
            } catch (e) {
              setResult({ ok: false, text: (e as Error).message });
              window.setTimeout(() => setResult(null), 3500);
            } finally {
              busy.current = false;
            }
          }} />
          {result && <div className="msg bad big" role="alert">{result.text}</div>}
        </>
      )}
      <div className="knav"><button className="ghost big" onClick={onDone}>Back</button></div>
    </div>
  );
}
