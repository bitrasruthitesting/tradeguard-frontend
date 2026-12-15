import React, { useEffect, useState } from 'react';

export default function BrokerStatus({ api, readPause, niftyOpen, dhanOpen, onReviewDhan }) {
  const [health, setHealth] = useState(null);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch(`${api}/api/health`, { cache: 'no-store' });
        if (!response.ok) throw new Error('Health unavailable');
        const body = await response.json();
        if (active) setHealth(body);
      } catch { if (active) setHealth(null); }
    };
    refresh();
    const timer = setInterval(refresh, 30000);
    window.addEventListener('broker-status-refresh', refresh);
    return () => { active = false; clearInterval(timer); window.removeEventListener('broker-status-refresh', refresh); };
  }, [api]);
  const sahi = !niftyOpen ? 'closed' : !health ? 'unknown' : !health.sahiPollingEnabled || health.sahiPaused || readPause?.manualPaused || readPause?.cooldownActive ? 'paused' : 'open';
  const dhan = !dhanOpen ? 'closed' : !health ? 'unknown' : !health.dhan?.configured || health.dhanPaused || health.dhan?.rateLimit?.cooldownActive ? 'paused' : 'open';
  const dhanReason = health?.dhan?.rateLimit?.cooldownActive
    ? `Rate-limit cooldown · ${health.dhan.rateLimit.retryAfterSeconds}s`
    : !health?.dhan?.configured ? 'Credentials not configured'
    : health?.dhanPausedMarkets?.length ? `${health.dhanPausedMarkets.join(', ')} plan paused`
    : health?.dhanPaused ? 'A live plan is paused' : '';
  return <div className="sidebar-footer broker-status-footer">
    {[['SAHI', sahi], ['Dhan', dhan]].map(([name, status]) => <div className="broker-status-row" key={name} title={`${name} · ${status}`}>
      <i className={`broker-status-dot ${status}`} /><span>{name}</span><small>{status}</small>
    </div>)}
    {dhan === 'paused' && <div className="broker-status-reason"><span>{dhanReason}</span><button type="button" onClick={onReviewDhan}>Review GOLDM</button></div>}
  </div>;
}
