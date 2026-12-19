import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, Database, ShieldOff } from 'lucide-react';
import './styles.css';

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:4000' : 'https://api.nifty-dashboard.in');

function App() {
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState('');

  useEffect(() => {
    let active = true;
    fetch(`${API}/api/health`, { cache: 'no-store' })
      .then(response => response.json().then(body => {
        if (!response.ok) throw new Error(body.error || `Health request failed (${response.status}).`);
        return body;
      }))
      .then(body => { if (active) setHealth(body); })
      .catch(error => { if (active) setHealthError(error.message); });
    return () => { active = false; };
  }, []);

  return <main className="rebuild-page">
    <header className="rebuild-header">
      <div className="rebuild-mark"><Activity size={19} /></div>
      <div><div className="eyebrow">TRADE GUARDIAN</div><h1>Market tools are being rebuilt</h1></div>
    </header>
    <p className="rebuild-intro">The previous broker and market-data integration has been removed. This workspace is paused while a new data source and a fresh strategy workflow are prepared.</p>
    <section className="rebuild-grid">
      <article className="rebuild-card">
        <span className="rebuild-icon"><ShieldOff size={18} /></span>
        <h2>Live monitoring is off</h2>
        <p>This app is not reading market prices, watching open positions, or placing, changing, or cancelling broker orders.</p>
        <strong className="rebuild-state">DISCONNECTED</strong>
      </article>
      <article className="rebuild-card">
        <span className="rebuild-icon"><Activity size={18} /></span>
        <h2>Backtesting is paused</h2>
        <p>Run replay is unavailable until a new historical data source is connected. Saved paper run records remain in storage.</p>
        <strong className="rebuild-state">DISABLED</strong>
      </article>
      <article className="rebuild-card">
        <span className="rebuild-icon"><Database size={18} /></span>
        <h2>Workspace storage</h2>
        <p>{healthError ? `API status unavailable: ${healthError}` : health?.storage?.connected ? `Database connected${health.storage.database ? ` · ${health.storage.database}` : ''}.` : health ? 'Database is not connected. Existing saved records have not been deleted.' : 'Checking API and database status…'}</p>
        <strong className="rebuild-state">{healthError ? 'API UNAVAILABLE' : health?.storage?.connected ? 'CONNECTED' : health ? 'NOT CONNECTED' : 'CHECKING'}</strong>
      </article>
    </section>
    <footer className="rebuild-footer">No broker actions are available in this rebuild screen.</footer>
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
