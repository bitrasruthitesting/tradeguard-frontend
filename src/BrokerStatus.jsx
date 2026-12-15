import React, { useEffect, useState } from 'react';

export default function BrokerStatus({ api, readPause, niftyOpen, dhanOpen }) {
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
    const timer = setInterval(refresh, 60000);
    return () => { active = false; clearInterval(timer); };
  }, [api]);
  const sahi = !niftyOpen ? 'closed' : !health ? 'unknown' : !health.sahiPollingEnabled || health.sahiPaused || readPause?.manualPaused || readPause?.cooldownActive ? 'paused' : 'open';
  const dhan = !dhanOpen ? 'closed' : !health ? 'unknown' : !health.dhan?.configured || health.dhanPaused || health.dhan?.rateLimit?.cooldownActive ? 'paused' : 'open';
  return <div className="sidebar-footer broker-status-footer">
    {[['SAHI', sahi], ['Dhan', dhan]].map(([name, status]) => <div className="broker-status-row" key={name} title={`${name} · ${status}`}>
      <i className={`broker-status-dot ${status}`} /><span>{name}</span><small>{status}</small>
    </div>)}
  </div>;
}
