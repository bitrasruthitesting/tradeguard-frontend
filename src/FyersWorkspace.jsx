import React, { useEffect, useState } from 'react';

export default function FyersWorkspace({ api, privateFetch, dashboard, statistics }) {
  const [status, setStatus] = useState(null);
  const [contracts, setContracts] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function call(path, options = {}) {
    const response = await privateFetch(api + '/api/fyers' + path, { ...options, headers: { 'X-App-CSRF': sessionStorage.getItem('tg-csrf-token') || '', ...options.headers } });
    const text = await response.text();
    let body;
    try { body = text ? JSON.parse(text) : {}; }
    catch {
      throw new Error(response.status === 404
        ? 'FYERS routes are missing on the running backend. Deploy backend commit a1010b9 or newer and restart the service.'
        : `The backend returned HTML or an invalid response (HTTP ${response.status}). Check the backend deployment.`);
    }
    if (!response.ok) throw new Error(body.error || 'FYERS request failed.');
    return body;
  }
  async function check() {
    setBusy(true); setError('');
    try { setStatus(await call('/status')); } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  useEffect(() => { check(); }, [api]);
  async function login() {
    setBusy(true); setError('');
    try {
      const result = await call('/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      window.location.assign(result.url);
    } catch (e) { setError(e.message); setBusy(false); }
  }
  async function loadContracts() {
    setBusy(true); setError('');
    try { setContracts((await call('/goldm/contracts')).contracts); } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <section className="panel">
    <div className="panel-heading"><div><div className="eyebrow">FYERS · MCX</div><h2>{statistics ? 'GOLDM statistics' : 'GOLDM · FYERS connection'}</h2></div>
      <span className={'engine-state ' + (status?.connected ? 'active' : 'needs-setup')}>{status?.connected ? 'CONNECTED' : 'SETUP'}</span></div>
    <p className="paper-intro">FYERS supplies the GOLDM broker connection. NIFTY continues to use SAHI.</p>
    <div className="paper-summary"><div><span>APP CONFIGURATION</span><b>{status?.configured ? 'Configured' : 'Setup required'}</b></div>
      <div><span>CONNECTION</span><b>{status?.connected ? 'Reachable' : 'Not connected'}</b></div>
      <div><span>LIVE ORDERS</span><b>Locked</b></div></div>
    {error && <div className="form-error">{error}</div>}
    {status?.error && <div className="form-error">{status.error}</div>}
    {status && !status.configured && <div className="catalog-missing">Set FYERS_APP_ID, FYERS_SECRET_KEY and FYERS_REDIRECT_URI on the backend VPS, then restart the service.</div>}
    <div className="catalog-missing">Automated GOLDM execution is not enabled. Complete FYERS setup and strategy validation before trading.</div>
    <button className="table-action paper-reset-button" disabled={busy || !status?.configured} onClick={login}>Sign in to FYERS</button>
    <button className="table-action paper-reset-button" disabled={busy} onClick={check}>Check connection</button>
    {!dashboard && <button className="table-action paper-reset-button" disabled={busy} onClick={loadContracts}>Load GOLDM contracts</button>}
    {contracts && <div className="paper-events">{contracts.length ? contracts.map(c=><div className="paper-event" key={c.symbol}><b>{c.symbol}</b><span>Lot {c.lotSize} · tick {c.tickSize}</span></div>) : <p>No GOLDM options found in the current FYERS master.</p>}</div>}
  </section>;
}
