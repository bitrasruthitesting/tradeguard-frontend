import React, { useEffect, useState } from 'react';

const formatTime = value => value ? new Date(value).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—';
const openOrder = order => /^(OPEN|OPENPENDING|TRIGGERPENDING|AMO|PENDING|PARTIALLYFILLED)$/i.test(String(order.status || order.order_status || '').replace(/[\s_-]/g, ''));

export default function SahiAttention({ api, privateFetch, onAlertsChange }) {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    let pending = false;
    const refresh = async () => {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const response = await privateFetch(`${api}/api/dashboard`, { cache: 'no-store' });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || `SAHI snapshot failed (HTTP ${response.status}).`);
        if (active) {
          setSnapshot(body); setError('');
          onAlertsChange?.((body.alerts || []).filter(alert => !alert.acknowledged).map(alert => ({
            id: alert.id, severity: alert.priority === 'P0' ? 'critical' : alert.priority === 'P1' ? 'warning' : 'info',
            title: alert.title, detail: `${alert.message || ''}${alert.action ? ` ${alert.action}` : ''}`.trim()
          })));
        }
      } catch (cause) { if (active) setError(cause.message || 'SAHI data is unavailable.'); }
      finally { pending = false; }
    };
    refresh();
    const timer = setInterval(() => {
      const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(p => [p.type, p.value]));
      const minute = Number(parts.hour) * 60 + Number(parts.minute);
      if (!['Sat', 'Sun'].includes(parts.weekday) && minute >= 555 && minute < 930) refresh();
    }, 30000);
    return () => { active = false; clearInterval(timer); };
  }, [api, privateFetch, onAlertsChange]);
  const available = Boolean(snapshot?.status?.fetchedAt);
  const paused = Boolean(snapshot?.readPause?.manualPaused || snapshot?.readPause?.cooldownActive);
  const stale = Boolean(snapshot?.status?.stale || paused);
  const positions = snapshot?.positions || [];
  const orders = snapshot?.orders || [];
  const alerts = (snapshot?.alerts || []).filter(a => !a.acknowledged && /NIFTY|GOLDM/i.test(`${a.title || ''} ${a.message || ''} ${a.action || ''}`));
  return <div className="attention-broker-column">
    <section className="panel">
      <div className="panel-heading"><div><div className="eyebrow">BROKER INTEGRATION</div><h2>SAHI API · NIFTY + GOLDM</h2></div><span className={`engine-state ${snapshot?.status?.connected && !stale ? 'active' : 'needs-setup'}`}>{paused ? 'PAUSED' : snapshot?.status?.connected && !stale ? 'CONNECTED' : 'UNVERIFIED'}</span></div>
      <p className="paper-intro">SAHI provides market data and account monitoring for NIFTY and GOLDM. NIFTY live order management uses SAHI; GOLDM is currently a read-only manual trading guide.</p>
      <div className="paper-summary"><div><span>CONNECTION</span><b>{paused ? 'Paused' : snapshot?.status?.connected && !stale ? 'Reachable' : 'Unverified'}</b></div><div><span>NIFTY LIVE PLAN</span><b>{snapshot?.readPause?.livePlanArmed ? 'Armed' : available ? 'Not armed' : '—'}</b></div><div><span>GOLDM MONITOR</span><b>SAHI read-only</b></div><div><span>LAST SNAPSHOT</span><b>{formatTime(snapshot?.status?.fetchedAt)}</b></div></div>
      {(error || snapshot?.status?.error) && <div className="form-error">{error || snapshot.status.error}</div>}
      {stale && <div className="catalog-missing">SAHI data is paused or stale. Verify positions and orders in SAHI.</div>}
    </section>
    <section className="panel"><div className="panel-heading"><div><div className="eyebrow">SAHI NOTIFICATIONS</div><h2>SAHI alerts</h2></div><span className="broker-count">{alerts.length} alerts</span></div>
      {alerts.map(a => <div className={`paper-event attention-event ${a.priority === 'P0' ? 'critical' : 'warning'}`} key={a.id}><time>{a.priority || 'RISK'}</time><b>{a.title}</b><span>{a.message} {a.action}</span></div>)}
      {!alerts.length && <div className="live-timeline-empty">{available && !stale ? 'No active SAHI alerts.' : 'Waiting for a fresh SAHI snapshot.'}</div>}
    </section>
    <section className="panel"><div className="panel-heading"><div><div className="eyebrow">SAHI ACCOUNT · NIFTY + GOLDM</div><h2>Positions and order activity</h2></div></div>
      <div className="paper-summary"><div><span>OPEN POSITIONS</span><b>{available ? positions.length : '—'}</b></div><div><span>OPEN ORDERS</span><b>{available ? orders.filter(openOrder).length : '—'}</b></div></div>
      <h3 className="attention-subheading">Open positions</h3>
      {positions.map((p, i) => <div className="paper-event" key={p.positionKey || i}><b>{p.symbol || 'Position'}</b><span>Qty {p.net_qty ?? '—'} · Avg {p.entryPrice ?? '—'} · P&amp;L {p.pnl ?? '—'}</span></div>)}
      {!positions.length && <div className="live-timeline-empty">{available ? 'No open SAHI positions.' : 'Waiting for positions.'}</div>}
      <h3 className="attention-subheading">Recent orders</h3>
      {orders.slice(0, 12).map((o, i) => <div className="paper-event" key={o.order_id || i}><time>{o.status || o.order_status || 'ORDER'}</time><b>{o.symbol || o.trading_symbol || 'Order'}</b><span>{o.txn_type || '—'} · {o.filled_qty ?? 0}/{o.qty ?? '—'} filled</span></div>)}
      {!orders.length && <div className="live-timeline-empty">{available ? 'No SAHI orders returned.' : 'Waiting for orders.'}</div>}
    </section>
  </div>;
}
