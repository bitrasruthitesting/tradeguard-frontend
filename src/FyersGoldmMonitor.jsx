import React, { useEffect, useRef, useState } from 'react';
import './fyersGoldm.css';

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
const empty = () => ({ expiry: '', strike: '', lots: '1', lotSize: '', high: '', low: '', targets: Array(7).fill(''), takeProfit: '' });
const headers = () => ({ 'Content-Type': 'application/json', 'X-App-CSRF': sessionStorage.getItem('tg-csrf-token') || '' });
const clock = value => value ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }).format(new Date(value)) + ' IST' : 'No successful read yet';
const label = state => String(state || 'DISARMED').replaceAll('_', ' ');
const gateLabels = [
  ['ordersFlag', 'FYERS_LIVE_ORDERS_ENABLED=true'],
  ['confirmationFlag', 'FYERS_LIVE_CONFIRMATION=true'],
  ['armKeyConfigured', 'FYERS_LIVE_ARM_KEY configured'],
  ['multiplierConfigured', 'FYERS_GOLDM_PRICE_MULTIPLIER configured'],
  ['appIdConfigured', 'FYERS_APP_ID configured'],
  ['tokenConfigured', 'FYERS access token configured']
];

export default function FyersGoldmMonitor({ api, privateFetch }) {
  const [date, setDate] = useState(today);
  const [form, setForm] = useState(empty);
  const [loaded, setLoaded] = useState(false);
  const [save, setSave] = useState('');
  const [catalog, setCatalog] = useState({ contracts: [] });
  const [status, setStatus] = useState(null);
  const [connection, setConnection] = useState(null);
  const [key, setKey] = useState('');
  const [consent, setConsent] = useState(false);
  const [reconciled, setReconciled] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const changed = useRef(false);
  async function request(path, options = {}) {
    const response = await privateFetch(api + path, { ...options, headers: { ...headers(), ...options.headers } });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body) throw new Error(body?.error || 'Backend returned an invalid response (HTTP ' + response.status + ').');
    return body;
  }
  const fy = (path, options) => request('/api/fyers' + path, options);
  async function refresh() {
    try { setStatus(await fy('/goldm/live')); } catch (e) { setError(e.message); }
  }
  async function loadCatalog() {
    try { setCatalog(await fy('/goldm/contracts')); } catch (e) { setError(e.message); }
  }
  useEffect(() => {
    let active = true;
    fy('/status').then(s => { if (active) { setConnection(s); if (s.connected) loadCatalog(); } }).catch(e => active && setError(e.message));
    refresh();
    const poll = setInterval(refresh, 15000);
    const midnight = setInterval(() => { const next = today(); setDate(prev => prev === next ? prev : next); }, 15000);
    return () => { active = false; clearInterval(poll); clearInterval(midnight); };
  }, [api]);
  useEffect(() => {
    let active = true;
    changed.current = false; setLoaded(false); setForm(empty()); setKey(''); setConsent(false);
    request('/api/storage/inputs?scope=fyers-live&market=GOLDM&date=' + date).then(body => {
      if (!active) return;
      if (body.input) setForm({ ...empty(), ...body.input, targets: [...(body.input.targets || []).slice(0, 7), ...Array(7).fill('')].slice(0, 7) });
      setLoaded(true); setSave('Inputs reset at midnight IST.');
    }).catch(e => { if (active) { setError('Could not load saved inputs: ' + e.message); setLoaded(true); } });
    return () => { active = false; };
  }, [date, api]);
  useEffect(() => {
    if (!loaded || !changed.current) return;
    setSave('Saving inputs…');
    const timer = setTimeout(() => {
      request('/api/storage/inputs', { method: 'PUT', body: JSON.stringify({ scope: 'fyers-live', market: 'GOLDM', date, input: form }) })
        .then(() => setSave('Saved to database · clears at midnight IST.'))
        .catch(e => setSave('Could not save inputs: ' + e.message));
    }, 500);
    return () => clearTimeout(timer);
  }, [form, loaded, date]);
  function update(field, value) { changed.current = true; setForm(old => ({ ...old, [field]: value })); }
  function selectPair(value) {
    const pair = catalog.contracts.find(p => p.expiry + ':' + p.strike === value);
    changed.current = true;
    setForm(old => ({ ...old, expiry: pair?.expiry || '', strike: pair?.strike || '', lotSize: pair?.CE.lotSize || '' }));
  }
  async function action(kind) {
    setBusy(true); setError('');
    try {
      if (kind === 'login') { const result = await fy('/login', { method: 'POST', body: '{}' }); window.location.assign(result.url); return; }
      const result = await fy('/goldm/live/' + kind, { method: 'POST', headers: { 'X-Live-Order-Key': key },
        body: JSON.stringify(kind === 'arm' ? { input: { ...form, date, underlying: 'GOLDM' }, confirmed: consent } : { reconciled }) });
      setStatus(result); setKey(''); setConsent(false); setReconciled(false);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const armed = Boolean(status?.armed);
  const missingGates = status?.liveGates ? gateLabels.filter(([id]) => !status.liveGates[id]) : [];
  const canArm = Boolean(status?.enabled && key.trim() && consent && !busy);
  const shown = armed && status?.plan?.levels ? status.plan.levels : form;
  const priceField = (name, field, value, onChange, optional = false) => <label key={field}>{name}{optional ? ' (optional)' : ''}
    <input type="number" min="0.01" step="0.01" value={value ?? ''} disabled={armed} onChange={e => onChange(e.target.value)} /></label>;
  return <section className="panel fy-goldm">
    <div className="panel-heading"><div><div className="eyebrow">LIVE STRATEGY · FYERS</div><h2>GOLDM · Gold Mini live</h2></div>
      <span className={'engine-state ' + (armed ? 'active' : 'needs-setup')}>{armed ? 'ARMED' : 'DISARMED'}</span></div>
    {!connection?.connected && <div className="catalog-missing">Connect FYERS to load GOLDM contracts.
      <button className="table-action" disabled={busy || !connection?.configured} onClick={() => action('login')}>Sign in to FYERS</button></div>}
    {connection?.connected && <button className="table-action" onClick={loadCatalog}>Refresh GOLDM contracts</button>}
    {error && <div className="form-error" role="alert">{error}</div>}
    <div className="fy-live-grid">
      <div className="fy-inputs">
        <div className="fy-fields">
          <label>Expiry · strike<select disabled={armed} value={shown.expiry && shown.strike ? shown.expiry + ':' + shown.strike : ''} onChange={e => selectPair(e.target.value)}>
            <option value="">Select GOLDM contract</option>
            {catalog.contracts.map(p => <option key={p.expiry + ':' + p.strike} value={p.expiry + ':' + p.strike}>{p.expiry} · {Number(p.strike).toLocaleString('en-IN')} · {p.step === 0 ? 'ATM' : Math.abs(p.step) + ' step ' + (p.step < 0 ? 'ITM CE / OTM PE' : 'OTM CE / ITM PE')}</option>)}
          </select><small>{catalog.reference ? 'ATM reference ₹' + catalog.reference.toLocaleString('en-IN') : 'Load FYERS contracts to select a strike.'}</small></label>
          <label>Lots<input type="number" min="1" step="1" disabled={armed} value={shown.lots} onChange={e => update('lots', e.target.value)} /></label>
          <label>Units per lot<input type="number" min="1" step="1" disabled={armed} value={shown.lotSize} onChange={e => update('lotSize', e.target.value)} /></label>
          {priceField('High · entry premium', 'high', shown.high, v => update('high', v))}
          {priceField('Low · stop premium', 'low', shown.low, v => update('low', v))}
          {(shown.targets || []).map((v, i) => priceField('T' + (i + 1), 'target' + i, v, value => {
            const targets = [...form.targets]; targets[i] = value; update('targets', targets);
          }, i === 6))}
          {priceField('Separate fixed TP premium', 'takeProfit', shown.takeProfit, v => update('takeProfit', v))}
        </div>
        {!armed && <div className="fy-save">{save}</div>}
        <label className="fy-key">FYERS live arm key<input type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} placeholder="Enter backend arm key" /></label>
        {!armed && <label className="fy-consent"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> I authorize GOLDM live orders and management today.</label>}
        {armed && status?.plan?.paused && <label className="fy-consent"><input type="checkbox" checked={reconciled} onChange={e => setReconciled(e.target.checked)} /> I have checked current FYERS orders, positions and protection.</label>}
        {!armed && status && !status.enabled && <div className="fy-gates" role="status">
          <b>Live execution is locked</b>
          {status.liveGates ? <><p>Missing VPS settings</p><ul>{missingGates.map(([id, text]) => <li key={id}>{text}</li>)}</ul></>
            : <p>The backend does not provide gate details. Deploy the latest backend and restart the service.</p>}
          <p>Update the service environment, restart the backend, then refresh the settings here.</p>
          <button type="button" className="table-action" onClick={refresh}>Refresh live settings</button>
        </div>}
        <button className="primary-button" disabled={armed ? busy || !key.trim() : !canArm} onClick={() => action(armed ? 'disarm' : 'arm')}>{armed ? 'Disarm plan' : 'Arm GOLDM live plan'}</button>
        {armed && status?.plan?.paused && <button className="table-action" disabled={busy || !key || !reconciled || !status?.enabled} onClick={() => action('resume')}>Resume after reconciliation</button>}
        {!armed && status?.enabled && !canArm && <small className="fy-muted">Enter the VPS arm key and tick the authorization box to arm.</small>}
        {!status && <small className="fy-muted">Loading backend live settings…</small>}
      </div>
      <aside className="fy-timeline">
        <div className="eyebrow">LIVE ORDER TIMELINE · GOLDM</div>
        <div className="fy-status"><div className="fy-status-head"><span className="eyebrow">CURRENT STRATEGY STATUS</span><small>Last FYERS read · {clock(status?.plan?.lastRead)}</small></div>
          <b>{label(status?.state)}</b><p>{status?.message || 'Loading plan status…'}</p></div>
        <div className="fy-events">{(status?.history || []).length ? status.history.map((event, i) => <div className="fy-event" key={event.at + ':' + i}>
          <small>{clock(event.at)}</small><div><b>{label(event.state)}</b><p>{event.message}</p></div></div>) : <p className="fy-muted">Strategy events appear after the plan is armed.</p>}</div>
      </aside>
    </div>
  </section>;
}
