/** The visitor's badge on their own phone, opened from the QR code. */
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, badgeUrl, type VisitStatus } from '../api';
import { QrImage } from '../camera';
import { fmtDateTime, StatusPill } from '../components';

interface BadgeInfo { siteName: string; visitNo: number; visitorName: string; company: string; hostName: string; status: VisitStatus; badgeExpiresAt: string; hasPhoto: boolean }

export function Badge() {
  const { code = '' } = useParams();
  const [b, setB] = useState<BadgeInfo | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const load = () => api<BadgeInfo>('GET', `/api/badge/${encodeURIComponent(code)}`).then((x) => { setB(x); setError(''); }, (e) => setError(e.message));
    load();
    const t = window.setInterval(load, 30_000);
    return () => window.clearInterval(t);
  }, [code]);
  if (error) return <div className="guest"><div className="badge"><p className="center">{error}</p></div></div>;
  if (!b) return <div className="guest"><p className="center hint">Loading your badge…</p></div>;
  const expired = new Date(b.badgeExpiresAt) < new Date();
  const done = b.status === 'cancelled' || (expired && b.status !== 'on_site');
  return (
    <div className="guest">
      <div className={`badge${done ? ' void' : ''}`}>
        <div className="badge-top"><b>{b.siteName}</b><span>VISITOR</span></div>
        <div className="badge-body">
          {b.hasPhoto && <img className="badge-photo" src={`/api/badge/${encodeURIComponent(code)}/photo`} alt="" />}
          <div>
            <div className="badge-name">{b.visitorName}</div>
            {b.company && <div className="badge-co">{b.company}</div>}
            <div className="badge-host">Visiting {b.hostName}</div>
            <div className="badge-meta">#{b.visitNo} · <StatusPill status={b.status} /></div>
          </div>
        </div>
        {done ? <p className="stopmsg">{b.status === 'cancelled' ? 'This badge was cancelled.' : 'This badge has expired.'}</p> : <QrImage text={badgeUrl(code)} size={260} />}
        <p className="hint center">{done ? 'Please see reception.' : `Show this at the door. Valid until ${fmtDateTime(b.badgeExpiresAt)}.`}</p>
      </div>
      {!done && <p className="hint center">Tip: add this page to your home screen or keep it open so you can show it on the way out.</p>}
    </div>
  );
}
