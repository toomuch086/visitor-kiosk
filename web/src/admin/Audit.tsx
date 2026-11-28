import { type AuditRow } from '../api';
import { ACTIONS, fmtDateTime } from '../components';
import { useLive } from '../hooks';

function detailText(d: Record<string, unknown>) {
  return Object.entries(d).filter(([k, v]) => v !== undefined && v !== null && k !== 'deviceId').map(([k, v]) => `${k}: ${String(v)}`).join(', ');
}

export function Audit() {
  const { data } = useLive<AuditRow[]>('/api/audit?limit=300');
  return (
    <>
      <div className="pagehead"><h1>Audit log</h1></div>
      <p className="hint">Every sign-in at the kiosk, door scan and admin change, newest first.</p>
      <section className="panel">
        <div className="tablewrap"><table>
          <thead><tr><th>When</th><th>Who</th><th>What</th><th>Visitor</th><th>Details</th></tr></thead>
          <tbody>
            {data?.map((e) => (
              <tr key={e.id}>
                <td className="mono">{fmtDateTime(e.at)}</td><td>{e.actor}</td><td>{ACTIONS[e.action] ?? e.action}</td>
                <td>{e.visitorName ? `${e.visitorName} (#${e.visitNo})` : ''}</td>
                <td className="wrap">{detailText(e.detail)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>
    </>
  );
}
