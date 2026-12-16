import React, { useEffect, useState } from 'react';

export default function BrokerStatus({ api, readPause, niftyOpen, goldmOpen }) {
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
  const isOpen = niftyOpen || goldmOpen;
  const status = !isOpen ? 'closed' : !health ? 'unknown' : !health.sahiPollingEnabled || health.sahiPaused || readPause?.manualPaused || readPause?.cooldownActive ? 'paused' : 'open';
  return <div className="sidebar-footer broker-status-footer">
    <div className="broker-status-row" title={`SAHI · ${status}`}>
      <i className={`broker-status-dot ${status}`} /><span>SAHI</span><small>{status}</small>
    </div>
  </div>;
}
