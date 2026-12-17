import SahiAttention from './SahiAttention';
import BrokerStatus from './BrokerStatus';
import SahiStatisticsView from './SahiStatistics';
import { isOrderTimelineEvent } from './orderTimeline';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, ArrowDownRight, ArrowUpRight, Bell, Check, ChevronDown, CircleAlert, Clock3, Coins, Database, Eye, Gauge, Home, Landmark, LockKeyhole, PanelLeftClose, PanelLeftOpen, Pause, Play, Radio, Shield, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles, TrendingUp, Volume2, VolumeX, Waves } from 'lucide-react';
import './styles.css';
import './paper.css';
import './paperArchive.css';
import './paperArchiveControls.css';
import './mobile.css';
import './niftyTrades.css';

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:4000' : 'https://api.nifty-dashboard.in');
const money = v => v == null ? '—' : `${v < 0 ? '−' : ''}₹${Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const time = v => v ? new Date(v).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
const goldmPollSeconds = status => Math.round((Number(status?.pollIntervalMs) || 30000) / 1000);
const nearestStrike = (contracts, expiry, spot) => {
  const strikes = [...new Set(contracts.filter(item => item.expiry === expiry).map(item => Number(item.strike)).filter(Number.isFinite))].sort((a, b) => a - b);
  return strikes.length && Number.isFinite(Number(spot)) ? strikes.reduce((best, strike) => Math.abs(strike - spot) < Math.abs(best - spot) ? strike : best, strikes[0]) : null;
};
const strikesNearAtm = (contracts, expiry, spot) => {
  const strikes = [...new Set(contracts.filter(item => item.expiry === expiry).map(item => Number(item.strike)).filter(Number.isFinite))].sort((a, b) => a - b);
  const atmStrike = nearestStrike(contracts, expiry, spot);
  if (!strikes.length || atmStrike == null) return [];
  const atmIndex = strikes.indexOf(atmStrike);
  return strikes.slice(Math.max(0, atmIndex - 2), atmIndex + 3);
};
const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const fixedPrice = value => value === '' || !Number.isFinite(Number(value)) ? value : Number(value).toFixed(2);
const durationLabel = seconds => {
  const value = Math.max(0, Math.ceil(seconds));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const remainder = value % 60;
  if (hours) return `${hours}h ${minutes}m`;
  if (minutes) return `${minutes}m ${remainder}s`;
  return `${remainder}s`;
};
const paperInputPrefix = 'trade-guardian-paper-inputs:';
const liveNiftyInputPrefix = 'trade-guardian-live-nifty:';
const liveGoldmInputPrefix = 'trade-guardian-live-goldm:';
const goldmSoundPreference = 'trade-guardian-goldm-sound-muted';
const niftyTimelinePrefix = 'trade-guardian-nifty-live-timeline:';
const goldmTimelinePrefix = 'trade-guardian-goldm-live-timeline:';
const storageHeaders = () => ({'content-type':'application/json','X-App-CSRF':sessionStorage.getItem('tg-csrf-token')||''});
const privateFetch = (url, options = {}) => fetch(url, { ...options, credentials: 'include' });
const storageInputUrl = (scope,market,date) => `${API}/api/storage/inputs?scope=${encodeURIComponent(scope)}&market=${encodeURIComponent(market)}&date=${encodeURIComponent(date)}`;
const saveStoredInput = (scope,market,date,input) => privateFetch(`${API}/api/storage/inputs`,{method:'PUT',headers:storageHeaders(),body:JSON.stringify({scope,market,date,input})});
const deleteStoredInput = (scope,market,date) => privateFetch(storageInputUrl(scope,market,date),{method:'DELETE',headers:storageHeaders()});
const saveStoredTimeline = (market,date,events) => privateFetch(`${API}/api/storage/timeline/${encodeURIComponent(market)}`,{method:'PUT',headers:storageHeaders(),body:JSON.stringify({date,events})});
const storageResponse = async response => { response=await response; let body={}; try{body=await response.json();}catch{} if(!response.ok)throw new Error(body.error||`MongoDB storage request failed (HTTP ${response.status}).`); return body; };
const restoreTargets = (saved, empty) => Array.isArray(saved) && [5, 6, 7].includes(saved.length) ? [...saved.slice(0, 7), ...Array(Math.max(0, 7 - saved.length)).fill('')] : empty;
const targetsForRequest = values => [...values.slice(0, 6).map(Number), ...(values[6] === '' || values[6] == null ? [] : [Number(values[6])])];
const validTargetInputs = (high, values) => {
  const required = values.slice(0, 6);
  if (required.length !== 6 || required.some(value => value === '' || !Number.isFinite(Number(value)))) return false;
  const active = [...required.map(Number), ...(values[6] === '' || values[6] == null ? [] : [Number(values[6])])];
  return active.every((value, index) => Number.isFinite(value) && value > Number(high) && (index === 0 || value > active[index - 1]));
};
const hasStrategyInputs = form => Boolean(form?.expiry||form?.strike||form?.high||form?.low||form?.targets?.some(Boolean));
const collectLegacyStrategyInputs = () => {
  const records=[];
  for(let index=0;index<localStorage.length;index+=1){
    const key=localStorage.key(index);if(!key)continue;
    let scope='',market='',date='';
    if(key.startsWith(paperInputPrefix)){scope='paper';const parts=key.slice(paperInputPrefix.length).split(':');date=parts[0]||'';market=(parts[1]||'').toUpperCase();}
    else if(key.startsWith(liveNiftyInputPrefix)){scope='live';market='NIFTY';date=key.slice(liveNiftyInputPrefix.length);}
    else if(key.startsWith(liveGoldmInputPrefix)){scope='live';market='GOLDM';date=key.slice(liveGoldmInputPrefix.length);}
    if(!scope||!['NIFTY','GOLDM'].includes(market)||!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;
    try{const input=JSON.parse(localStorage.getItem(key)||'null');if(input&&typeof input==='object'&&!Array.isArray(input))records.push({key,scope,market,date,input});}catch{}
  }
  return records;
};
const loadLiveTimeline = (prefix,date) => { try { const value=JSON.parse(localStorage.getItem(`${prefix}${date}`)||'[]'); return Array.isArray(value)?value:[]; } catch { return []; } };
const mergeLiveTimeline = (existing,incoming) => {
  const keyOf=item=>`${item.state||item.type}:${item.at||item.timestamp||''}:${item.message||''}`;
  const known=new Set(existing.map(keyOf));
  const additions=(incoming||[]).filter(item=>!known.has(keyOf(item)));
  return additions.length?[...existing,...additions].sort((a,b)=>Number(a.at||a.timestamp||0)-Number(b.at||b.timestamp||0)).slice(-500):existing;
};
const emptyPaperForm = (underlying, date) => ({ underlying, date, expiry: '', strike: '', high: '', low: '', targets: ['', '', '', '', '', '', ''], lots: '1', lotSize: '' });
const loadPaperForm = (date, underlying) => {
  const empty = emptyPaperForm(underlying, date);
  try {
    const stored = localStorage.getItem(`${paperInputPrefix}${date}:${underlying}`);
    const candidate = JSON.parse(stored || 'null');
    const saved = candidate?.date === date ? candidate : null;
    if (!saved || typeof saved !== 'object') return empty;
    return { ...empty, ...saved, underlying, targets: restoreTargets(saved.targets, empty.targets) };
  } catch { return empty; }
};
const emptyLiveNiftyForm = () => ({ expiry: '', strike: '', lots: '1', lotSize: '', high: '', low: '', targets: ['', '', '', '', '', '', ''] });
const loadLiveNiftyForm = date => {
  const empty = emptyLiveNiftyForm();
  try {
    const saved = JSON.parse(localStorage.getItem(`${liveNiftyInputPrefix}${date}`) || 'null');
    if (!saved || typeof saved !== 'object') return empty;
    return { ...empty, ...saved, targets: restoreTargets(saved.targets, empty.targets) };
  } catch { return empty; }
};
const emptyLiveGoldmForm = () => ({ expiry: '', strike: '', lots: '1', lotSize: '', high: '', low: '', targets: ['', '', '', '', '', '', ''] });
const loadLiveGoldmForm = date => {
  const empty = emptyLiveGoldmForm();
  try {
    const saved = JSON.parse(localStorage.getItem(`${liveGoldmInputPrefix}${date}`) || 'null');
    if (!saved || typeof saved !== 'object') return empty;
    return { ...empty, ...saved, targets: restoreTargets(saved.targets, empty.targets) };
  } catch { return empty; }
};
const goldmSessionOpenNow = () => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number);
  const minute = parts[0] * 60 + parts[1];
  // Keep the read-only monitor alive briefly beyond the entry cutoff so it can
  // display the cutoff state and continue showing status without suggesting entries.
  return minute >= 9 * 60 && minute < 23 * 60 + 20;
};
const niftySessionOpenNow = () => {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now).split(':').map(Number);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short' }).format(now);
  const minute = parts[0] * 60 + parts[1];
  return weekday !== 'Sat' && weekday !== 'Sun' && minute >= 9 * 60 + 15 && minute < 15 * 60 + 30;
};
const niftySessionMessage = 'NIFTY read-only monitoring is available during regular market hours, 09:15–15:30 IST, on trading days. Check the exchange holiday calendar; live signals are unavailable outside the session.';
let goldmAudioContext;
const prepareGoldmAudio = () => {
  if (typeof window === 'undefined') return null;
  const AudioContextType = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextType) return null;
  goldmAudioContext ||= new AudioContextType();
  if (goldmAudioContext.state === 'suspended') goldmAudioContext.resume().catch(() => {});
  return goldmAudioContext;
};
const playGoldmAlertSound = () => {
  const context = prepareGoldmAudio();
  if (!context) return;
  const now = context.currentTime;
  [880,1175].forEach((frequency,index)=>{
    const oscillator=context.createOscillator();const gain=context.createGain();const start=now+index*0.16;
    oscillator.type='sine';oscillator.frequency.value=frequency;gain.gain.setValueAtTime(0.0001,start);gain.gain.exponentialRampToValueAtTime(0.13,start+0.025);gain.gain.exponentialRampToValueAtTime(0.0001,start+0.13);oscillator.connect(gain);gain.connect(context.destination);oscillator.start(start);oscillator.stop(start+0.14);
  });
};
const demoPositions = [
  { positionKey: 'NFO:NIFTY27DEC26000CE:I', symbol: 'NIFTY 27 DEC 26000 CE', exchange_segment: 'NFO', net_qty: 65, entryPrice: 124.5, ltp: 163.2, pnl: 2515.5, quote: { open_interest: 182300, average_price: 15120, best_buys: [{price:16300}], best_sells:[{price:16320}] }, protection: { stopLoss: 145, target: 190 }, quoteTime: Date.now() },
  { positionKey: 'MCX:GOLDM27DECFUT:I', symbol: 'GOLD MINI DEC FUT', exchange_segment: 'MCX', net_qty: 1, entryPrice: 71520, ltp: 71320, pnl: -200, quote: { open_interest: 7460, average_price: 71410, best_buys: [{price:71318}], best_sells:[{price:71325}] }, protection: null, quoteTime: Date.now() }
];
const demoAlerts = [
  { id: 'demo-1', priority: 'P1', type: 'WARNING', title: 'Momentum deterioration', message: 'NIFTY CE premium is losing momentum as the underlying approaches resistance.', action: 'Maintain your existing protective SL. Do not increase risk. Watch for a confirmed structural breakdown.', createdAt: Date.now() - 150000, acknowledged: false, positionKey: demoPositions[0].positionKey },
  { id: 'demo-2', priority: 'P2', type: 'PROFIT', title: 'Profit is running', message: 'Trend remains constructive. Your position has room to continue.', action: 'Maintain the trailing stop. Avoid premature profit booking.', createdAt: Date.now() - 600000, acknowledged: false, positionKey: demoPositions[0].positionKey }
];

function App() {
  const [data, setData] = useState(null);
  const [engines, setEngines] = useState([]);
  const [tab, setTab] = useState(() => {
    try {
      const stored = localStorage.getItem('trade-guardian-current-page');
      return ['dashboard', 'backtest', 'niftyLiveSahi', 'goldmMonitorSahi', 'statistics'].includes(stored) ? stored : 'dashboard';
    } catch { return 'dashboard'; }
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { if (window.innerWidth <= 640) return true; const saved = localStorage.getItem('trade-guardian-sidebar-collapsed'); return saved == null ? window.innerWidth <= 780 : saved === 'true'; }
    catch { return window.innerWidth <= 780; }
  });
  const [editing, setEditing] = useState(null);
  const [samplePositions, setSamplePositions] = useState(demoPositions);
  const [sampleAlerts, setSampleAlerts] = useState(demoAlerts);
  const [toast, setToast] = useState('');
  const [alertToast, setAlertToast] = useState(null);
  const [brokerAlerts, setBrokerAlerts] = useState([]);
  const [goldmMonitorStatus, setGoldmMonitorStatus] = useState(null);
  const [giftNiftyLive, setGiftNiftyLive] = useState(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [sahiAlertToast, setSahiAlertToast] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [demo, setDemo] = useState(false);
  const [readPause, setReadPause] = useState({ manualPaused: false, cooldownActive: false, cooldownUntil: 0, retryAfterSeconds: 0, endpoints: [] });
  const [authState, setAuthState] = useState('checking');
  const [authError, setAuthError] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerBusy, setOwnerBusy] = useState(false);
  const [ownerCsrf, setOwnerCsrf] = useState(() => { try { return sessionStorage.getItem('tg-csrf-token') || ''; } catch { return ''; } });
  useEffect(() => { try { localStorage.setItem('trade-guardian-current-page', tab); } catch {} }, [tab]);
  const loadRef = useRef(null);
  const seenAlertIdsRef = useRef(null);
  const alertToastTimerRef = useRef(null);
  const seenBrokerAlertsRef = useRef(null);
  const sahiAlertToastTimerRef = useRef(null);
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(clock);
  }, []);
  useEffect(() => {
    let active = true;
    privateFetch(`${API}/api/auth/session`, { cache: 'no-store' }).then(async response => {
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `Owner sign-in check failed (HTTP ${response.status}).`);
      if (!active) return;
      if (body.authenticated && body.csrfToken) {
        sessionStorage.setItem('tg-csrf-token', body.csrfToken); setOwnerCsrf(body.csrfToken); setAuthState('authenticated');
      } else { sessionStorage.removeItem('tg-csrf-token'); setAuthState(body.configured === false ? 'unconfigured' : 'signed-out'); if (body.error) setAuthError(body.error); }
    }).catch(error => { if (active) { setAuthError(error.message); setAuthState('error'); } });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (authState !== 'authenticated') return undefined;
    let active = true;
    const refreshReadPause = () => fetch(`${API}/api/health`, { cache: 'no-store' }).then(response => response.json()).then(body => {
      if (active && body.readPause) setReadPause(body.readPause);
    }).catch(() => {});
    refreshReadPause();
    const cooldownTimer = readPause.cooldownUntil > Date.now()
      ? setTimeout(refreshReadPause, readPause.cooldownUntil - Date.now() + 100)
      : null;
    return () => { active = false; if (cooldownTimer) clearTimeout(cooldownTimer); };
  }, [authState, readPause.cooldownUntil]);
  useEffect(() => {
    if (authState !== 'authenticated') return undefined;
    let active = true; let timer; let inFlight = false;
    const refresh = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const response = await privateFetch(`${API}/api/sahi/goldm/live-monitor/status`, { headers: { 'X-App-CSRF': ownerCsrf }, cache: 'no-store' });
        const body = await response.json().catch(() => ({}));
        if (active && response.ok) setGoldmMonitorStatus(body);
        else if (active) setGoldmMonitorStatus(previous => ({ ...(previous || {}), statusError: body.error || `Monitor status request failed (HTTP ${response.status}).` }));
      } catch {}
      finally { inFlight = false; if (active) timer = setTimeout(refresh, goldmMonitorStatus?.active ? 8000 : 45000); }
    };
    refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [authState, ownerCsrf, goldmMonitorStatus?.active]);
  useEffect(() => {
    let active = true; let timer;
    const refresh = async () => {
      try { const response = await fetch(`${API}/api/gift-nifty/live`, { cache: 'no-store' }); const body = await response.json(); if (active && response.ok) setGiftNiftyLive(body); }
      catch { if (active) setGiftNiftyLive({ marketState: 'UNKNOWN', feedStatus: 'UNAVAILABLE' }); }
      finally { if (active) timer = setTimeout(refresh, 30000); }
    };
    refresh(); return () => { active = false; clearTimeout(timer); };
  }, []);
  const signInOwner = async event => {
    event.preventDefault(); setOwnerBusy(true); setAuthError('');
    try {
      const response = await privateFetch(`${API}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: ownerPassword }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `Sign-in failed (HTTP ${response.status}).`);
      sessionStorage.setItem('tg-csrf-token', body.csrfToken); setOwnerCsrf(body.csrfToken); setOwnerPassword(''); setAuthState('authenticated');
    } catch (error) { setAuthError(error.message); }
    finally { setOwnerBusy(false); }
  };
  const signOutOwner = async () => {
    try { await privateFetch(`${API}/api/auth/logout`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-App-CSRF': ownerCsrf } }); } catch {}
    sessionStorage.removeItem('tg-csrf-token'); setOwnerCsrf(''); setAuthState('signed-out'); setData(null);
  };
  const sample = demo || !data;
  const positions = sample ? samplePositions : (data.positions || []);
  const alerts = sample ? sampleAlerts.filter(a => !a.acknowledged) : (data.alerts || []).filter(a => !a.acknowledged);
  useEffect(() => {
    if (sample || !data) return;
    const currentAlerts = alerts.filter(alert => !alert.acknowledged);
    if (seenAlertIdsRef.current === null) {
      seenAlertIdsRef.current = new Set(currentAlerts.map(alert => alert.id));
      return;
    }
    const freshAlerts = currentAlerts.filter(alert => !seenAlertIdsRef.current.has(alert.id));
    currentAlerts.forEach(alert => seenAlertIdsRef.current.add(alert.id));
    if (!freshAlerts.length) return;
    clearTimeout(alertToastTimerRef.current);
    setAlertToast({ alert: freshAlerts[0], additionalCount: freshAlerts.length - 1 });
    alertToastTimerRef.current = setTimeout(() => setAlertToast(null), 12000);
  }, [alerts, data, sample]);
  useEffect(() => () => clearTimeout(alertToastTimerRef.current), []);
  useEffect(() => {
    const currentIds = brokerAlerts.map(alert => alert.id);
    if (seenBrokerAlertsRef.current === null) {
      seenBrokerAlertsRef.current = new Set(currentIds);
      return;
    }
    const next = brokerAlerts.filter(alert => !seenBrokerAlertsRef.current.has(alert.id));
    currentIds.forEach(id => seenBrokerAlertsRef.current.add(id));
    if (!next.length) return;
    const newest = next.find(alert => alert.severity === 'critical') || next.find(alert => alert.severity === 'warning') || next[0];
    clearTimeout(sahiAlertToastTimerRef.current);
    setSahiAlertToast(newest);
    sahiAlertToastTimerRef.current = setTimeout(() => setSahiAlertToast(null), 12000);
  }, [brokerAlerts]);
  useEffect(() => () => clearTimeout(sahiAlertToastTimerRef.current), []);
  const openPnl = sample ? positions.reduce((a,p)=>a+p.pnl,0) : data.dailyOpenPnl || 0;
  const connected = !sample && data.status?.connected && !data.status?.stale;
  const critical = alerts.filter(a => a.priority === 'P0').length;
  const activePosition = positions.find(p => p.ltp != null) || positions[0];
  const onAlert = async id => { if (sample) setSampleAlerts(list => list.map(a => a.id === id ? { ...a, acknowledged: true } : a)); else { await fetch(`${API}/api/alerts/${id}/acknowledge`, { method: 'POST' }); setData(d => d && ({ ...d, alerts: d.alerts.map(a => a.id === id ? { ...a, acknowledged: true } : a) })); } if (alertToast?.alert.id === id) setAlertToast(null); };
  const saveProtection = async (position, values) => {
    if (sample) { setSamplePositions(list => list.map(p => p.positionKey === position.positionKey ? { ...p, protection: { stopLoss: values.stopLoss ? Number(values.stopLoss) : null, target: values.target ? Number(values.target) : null } } : p)); setEditing(null); setToast('Preview protection saved'); setTimeout(()=>setToast(''),2500); return true; }
    const r = await fetch(`${API}/api/protections/${encodeURIComponent(position.positionKey)}`, { method:'PUT', headers:{'content-type':'application/json'}, body:JSON.stringify(values) });
    const body = await r.json(); if (!r.ok) { setToast(body.error || 'Could not save your plan.'); setTimeout(()=>setToast(''),3500); return body.error || 'Could not save your plan.'; }
    setData(d => d && ({ ...d, positions: d.positions.map(p => p.positionKey === position.positionKey ? { ...p, protection: body.protection } : p) })); setEditing(null); setToast('Protection plan saved'); setTimeout(()=>setToast(''),2500); return true;
  };
  const sendDiscipline = async type => { if (!sample) await fetch(`${API}/api/discipline/event`, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({type}) }); setToast('Discipline reminder added'); setTimeout(()=>setToast(''),2500); };
  const enginesOn = engines.filter(e => e.state === 'active').length;
  const cooldownSeconds = readPause.cooldownUntil > now ? Math.ceil((readPause.cooldownUntil - now) / 1000) : 0;
  const toggleReadPause = async (requestedPause) => {
    if (requestedPause && typeof requestedPause === 'object') { setReadPause(requestedPause); return; }
    const paused = typeof requestedPause === 'boolean' ? requestedPause : !readPause.manualPaused;
    if (paused && (cooldownSeconds || (readPause.livePlanArmed && !readPause.manualPaused))) return;
    try {
      const response = await fetch(`${API}/api/control/read-pause`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ paused }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not change API polling state.');
      setReadPause(body);
      if (!body.manualPaused) loadRef.current?.();
    } catch (error) { setToast(error.message); setTimeout(() => setToast(''), 4000); }
  };

  const toggleSidebar = () => setSidebarCollapsed(value => { const next = !value; try { localStorage.setItem('trade-guardian-sidebar-collapsed', String(next)); } catch {} return next; });
  const navigate = value => { setTab(value); if(window.innerWidth <= 640){ setSidebarCollapsed(true); try { localStorage.setItem('trade-guardian-sidebar-collapsed', 'true'); } catch {} } };
  const goldmMonitorEvents = goldmMonitorStatus?.snapshot?.run?.events || [];
  const latestGoldmDiagnosticEvent = [...goldmMonitorEvents].reverse().find(event => event.type === 'NO_TRADE_DIAGNOSTIC');
  const latestGoldmDiagnostic = latestGoldmDiagnosticEvent?.message;
  const goldmRecommendation = goldmMonitorStatus?.snapshot?.recommendation;
  const goldmToastEvent = goldmMonitorStatus?.statusError || goldmMonitorStatus?.error ? null
    : goldmMonitorStatus?.state === 'PAUSED' ? { type: 'MONITORING_PAUSED' }
    : goldmMonitorStatus?.state === 'STALE' ? { type: 'MARKET_DATA_STALE' }
    : goldmMonitorStatus?.state === 'OUTSIDE_SESSION' ? { type: 'OUTSIDE_SESSION' }
    : goldmRecommendation?.state === 'NO_TRADE' ? latestGoldmDiagnosticEvent
    : [...goldmMonitorEvents].reverse().find(event => event.type && !['CANDLE_SCAN','INFO'].includes(event.type));
  const goldmToastHeading = goldmMonitorStatus?.statusError || goldmMonitorStatus?.error ? 'SAHI data issue'
    : goldmMonitorStatus?.state === 'PAUSED' ? 'Monitoring paused'
    : goldmMonitorStatus?.state === 'STALE' ? 'Market data is stale'
    : goldmMonitorStatus?.state === 'OUTSIDE_SESSION' ? 'Outside GOLDM session'
    : goldmRecommendation?.state === 'NO_TRADE' ? 'No entry signal · keep monitoring'
    : goldmRecommendation?.nextStep?.startsWith('Manual SAHI action:') ? 'Manual order review suggested'
    : String(goldmRecommendation?.state || goldmMonitorStatus?.state || 'MONITORING').replaceAll('_',' ');
  const goldmMonitorMessage = goldmMonitorStatus?.state === 'PAUSED' ? 'SAHI market-data reads are paused. Resume them to continue GOLDM monitoring.'
    : goldmMonitorStatus?.state === 'OUTSIDE_SESSION' ? 'Monitoring remains active. SAHI market-data checks resume at the next GOLDM session.'
    : goldmMonitorStatus?.state === 'STALE' ? 'No successful SAHI market-data refresh for over 90 seconds. Check backend logs.'
    : goldmMonitorStatus?.statusError || goldmMonitorStatus?.error || (goldmMonitorStatus?.snapshot?.recommendation?.state === 'NO_TRADE' ? latestGoldmDiagnostic : null) || goldmMonitorStatus?.snapshot?.recommendation?.nextStep || latestGoldmDiagnostic
    || (goldmMonitorStatus?.state === 'MONITORING' ? (goldmMonitorStatus?.lastAttemptAt ? 'SAHI poll was attempted, but no successful market-data response is available. Check the latest poll error.' : 'Monitor is active and waiting for its first scheduled SAHI market-data poll.') : 'Background monitor status is unavailable.');
  if (authState !== 'authenticated') return <OwnerSignIn state={authState} error={authError} password={ownerPassword} setPassword={setOwnerPassword} busy={ownerBusy} onSubmit={signInOwner}/>;
  return <div className={`app-shell ${sidebarCollapsed?'sidebar-collapsed':''}`}>
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Landmark size={19}/></div><div><b>TRADE</b><span>TRADE GUARDIAN</span></div></div>
      <div className="side-label">WORKSPACE</div>
      <button className={`nav-item ${tab==='dashboard'?'selected':''}`} onClick={()=>navigate('dashboard')} title="SAHI dashboard"><Home size={17}/><span>Dashboard</span></button>
      <button className={`nav-item ${tab==='niftyLiveSahi'?'selected':''}`} onClick={()=>navigate('niftyLiveSahi')} title="NIFTY live strategy through SAHI"><Radio size={17}/><span>NIFTY Live · SAHI</span></button>
      <button className={`nav-item ${tab==='goldmMonitorSahi'?'selected':''}`} onClick={()=>navigate('goldmMonitorSahi')} title="GOLDM live monitor through SAHI"><Coins size={17}/><span>GOLDM Live · SAHI</span></button>
      <button className={`nav-item ${tab==='backtest'?'selected':''}`} onClick={()=>navigate('backtest')} title="Backtest strategy"><Activity size={17}/><span>Backtest</span></button>
      <button className={`nav-item ${tab==='statistics'?'selected':''}`} onClick={()=>navigate('statistics')} title="Trading statistics"><TrendingUp size={17}/><span>Statistics</span></button>
      <div className="side-spacer"/>
      <div className="sidebar-gift-status" title={`GIFT Nifty · ${giftNiftyLive?.source||'NSE India'} · ${giftNiftyLive?.error||`Last quote refresh ${time(giftNiftyLive?.lastUpdatedAt)}`}`}><span className={`broker-status-dot ${giftNiftyLive?.feedStatus==='LIVE'?'open':giftNiftyLive?.marketState==='CLOSED'?'closed':'unknown'}`}/><span>GIFT Nifty</span><div className="sidebar-gift-quote"><b>{Number(giftNiftyLive?.quote?.lastPrice)>0?`₹${Number(giftNiftyLive.quote.lastPrice).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}`:giftNiftyLive?.marketState==='OPEN'?'No quote':'—'}</b><small>{giftNiftyLive?.marketState==='OPEN'?(giftNiftyLive?.feedStatus==='LIVE'?'Live':giftNiftyLive?.feedStatus==='STALE'?'Stale':'Open'):giftNiftyLive?.marketState==='CLOSED'?'Closed':'Checking'} · {time(giftNiftyLive?.lastUpdatedAt||giftNiftyLive?.checkedAt)}</small></div></div>
      <BrokerStatus api={API} readPause={readPause} niftyOpen={niftySessionOpenNow()} goldmOpen={goldmSessionOpenNow()}/>
    </aside>
    {!sidebarCollapsed&&<button className="mobile-nav-scrim" aria-label="Close navigation menu" onClick={()=>{setSidebarCollapsed(true);try{localStorage.setItem('trade-guardian-sidebar-collapsed','true');}catch{}}}/>}
    <main className="main">
      <header className="topbar"><div className="topbar-start"><button className="sidebar-toggle" onClick={toggleSidebar} aria-label={sidebarCollapsed?'Expand sidebar':'Collapse sidebar'} title={sidebarCollapsed?'Expand sidebar':'Collapse sidebar'}>{sidebarCollapsed?<PanelLeftOpen size={17}/>:<PanelLeftClose size={17}/>}</button><div className="breadcrumb">Trade Guardian <span>/</span> <b>{{dashboard:'Dashboard',backtest:'Backtest',niftyLiveSahi:'NIFTY Live · SAHI',goldmMonitorSahi:'GOLDM Live · SAHI',statistics:'Statistics'}[tab]}</b></div></div><div className="top-actions"><div className="notification-wrap"><button className="notification-bell" type="button" aria-label={`Notifications${brokerAlerts.length?`, ${brokerAlerts.length} active`:''}`} aria-expanded={notificationsOpen} onClick={()=>setNotificationsOpen(open=>!open)}><Bell size={17}/>{brokerAlerts.length>0&&<span className="notification-count">{brokerAlerts.length>9?'9+':brokerAlerts.length}</span>}</button>{notificationsOpen&&<div className="notification-popover" role="dialog" aria-label="Notifications"><div className="notification-popover-head"><div><b>Notifications</b><span>{brokerAlerts.length?`${brokerAlerts.length} active alerts`:'No active alerts'}</span></div><button type="button" onClick={()=>{setNotificationsOpen(false);navigate('dashboard');}}>View Dashboard</button></div><div className="notification-list">{brokerAlerts.slice(0,10).map(alert=><button type="button" className={`notification-item ${alert.severity||'info'}`} key={alert.id} onClick={()=>{setNotificationsOpen(false);navigate('dashboard');}}><span className="notification-item-mark"><CircleAlert size={15}/></span><span><b>{alert.title}</b><small>{alert.detail}</small></span></button>)}{!brokerAlerts.length&&<div className="notification-empty">SAHI risk, protection, and order alerts will appear here.</div>}</div></div>}</div><button className="table-action" type="button" onClick={signOutOwner}><LockKeyhole size={13}/> Sign out</button></div></header>      <div className="content">
        {tab === 'niftyLiveSahi' ? <NiftyLiveMonitor onReadPause={toggleReadPause} readPause={readPause}/> : tab === 'goldmMonitorSahi' ? <GoldmLiveMonitor readPause={readPause} monitorStatus={goldmMonitorStatus} onMonitorStatus={setGoldmMonitorStatus}/> : tab === 'backtest' ? <PaperTrading/> : tab === 'dashboard' ? <SahiDashboard onAlertsChange={setBrokerAlerts}/> : <SahiStatistics/>}
        <footer className="footer"><span>Trade Guardian</span><span>Strategy, live monitoring and statistics</span><span>Personal risk tool · No guarantee of results</span></footer>
      </div>    </main>
    {editing&&<ProtectionModal position={editing} onClose={()=>setEditing(null)} onSave={saveProtection}/>}
    {toast&&<div className="toast"><Check size={16}/>{toast}</div>}
    {goldmMonitorStatus?.active&&<div className={`global-monitor-toast ${['ERROR','PAUSED','STALE'].includes(goldmMonitorStatus.state)||goldmMonitorStatus.statusError?'attention':''}`} role="status"><span className="global-monitor-dot"/><span className="global-monitor-copy"><span className="global-monitor-heading"><b>GOLDM SAHI · {goldmToastHeading}</b><time>{goldmMonitorStatus.lastAttemptAt?new Date(goldmMonitorStatus.lastAttemptAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'Waiting for first refresh'}</time></span><span className="global-monitor-message-row"><span className="global-monitor-message">{goldmMonitorMessage}</span>{goldmToastEvent?.type&&<span className="global-monitor-chip">{String(goldmToastEvent.type).replaceAll('_',' ')}</span>}</span></span></div>}
    {sahiAlertToast&&<div className={`global-alert-toast ${sahiAlertToast.severity==='critical'?'critical':''}`} role="alert"><span className="global-alert-icon"><CircleAlert size={18}/></span><span className="global-alert-copy"><span className="global-alert-label">SAHI · {sahiAlertToast.severity==='critical'?'URGENT':sahiAlertToast.severity==='warning'?'RISK ALERT':'ORDER UPDATE'}</span><b>{sahiAlertToast.title}</b><span>{sahiAlertToast.detail}</span></span><button className="global-alert-review" type="button" onClick={()=>navigate('dashboard')}>Review alerts</button><button className="global-alert-dismiss" type="button" aria-label="Dismiss alert" onClick={()=>setSahiAlertToast(null)}>×</button></div>}
  </div>;
}

function OwnerSignIn({ state, error, password, setPassword, busy, onSubmit }) {
  const checking = state === 'checking';
  return <main className="owner-auth-page"><form className="owner-auth-card" onSubmit={onSubmit}>
    <div className="brand-mark owner-auth-mark"><Landmark size={21}/></div>
    <div className="eyebrow">PRIVATE SAHI WORKSPACE</div><h1>Trade Guardian</h1>
    <p>Sign in to load your saved strategy inputs, SAHI account data, and alerts. Your database key stays on the VPS.</p>
    {checking ? <div className="owner-auth-message">Checking your remembered sign-in…</div> : <>
      {state === 'unconfigured' && <div className="form-error">Owner sign-in is not configured. Add <code>APP_OWNER_PASSWORD</code> and <code>APP_SESSION_SECRET</code> to the backend environment.</div>}
      {state === 'error' && <div className="form-error">{error} Check that the API is reachable and supports owner sign-in.</div>}
      {state === 'signed-out' && <label>Owner password<input type="password" value={password} onChange={event=>setPassword(event.target.value)} autoComplete="current-password" required autoFocus/></label>}
      {error && state === 'signed-out' && <div className="form-error">{error}</div>}
      {state === 'signed-out' && <button className="primary-button" disabled={busy||!password}>{busy?'Signing in…':'Sign in securely'} <LockKeyhole size={15}/></button>}
      {(state === 'error' || state === 'unconfigured') && <button className="primary-button" type="button" onClick={()=>window.location.reload()}>Check again</button>}
    </>}
  </form></main>;
}

function AlertCard({alert:a,position,onAcknowledge}) {
  const kind = a.priority==='P0'?'critical':a.priority==='P1'?'warning':a.priority==='P2'?'profit':'system';
  return <article className={`alert-card ${kind}`}><div className="alert-top"><div className="alert-type"><span className="alert-glyph">{kind==='critical'?<ShieldAlert size={16}/>:kind==='profit'?<ArrowUpRight size={16}/>:kind==='system'?<CircleAlert size={16}/>:<Activity size={16}/>}</span><b>{a.type==='EMOTIONAL'?'EMOTIONAL ALERT':a.type==='SYSTEM'?'SYSTEM ALERT':a.type==='PROFIT'?'PROFIT PROTECTION':kind==='warning'?'RISK INCREASING':'CAPITAL PROTECTION'}</b></div><div className="alert-meta"><span className={`priority ${kind}`}>{a.priority}</span><span>{time(a.createdAt)}</span></div></div><h3>{a.title}</h3><div className="alert-instrument">{position?.symbol || (a.positionKey ? a.positionKey.split(':')[1] : 'Account discipline')}</div><p className="alert-message">{a.message}</p><div className="recommendation"><div className="rec-label">SAHI RECOMMENDATION</div><b>{a.action || 'Follow your written trade plan. Avoid increasing risk.'}</b></div><div className="alert-bottom"><span><Shield size={13}/> No automatic orders</span><button onClick={()=>onAcknowledge(a.id)}>Acknowledge <Check size={14}/></button></div></article>;
}
function PositionCard({position:p,onEdit}) {
  if(!p) return <div className="panel position-card no-position"><div className="eyebrow">ACTIVE POSITION</div><div className="empty-icon"><Activity size={21}/></div><b>No live position to display</b><span>Your current risk appears here after SAHI connects.</span></div>;
  const q=p.quote||{}; const spread=q.best_sells?.[0]?.price!=null&&q.best_buys?.[0]?.price!=null?(q.best_sells[0].price-q.best_buys[0].price)/100:null;
  const brokerStops=p.brokerStops||[]; const brokerStop=brokerStops.find(order=>order.stopLoss!=null);
  const pnlBasis=p.priceMultiplier==null?'P&L multiplier unavailable':`P&L: (${money(p.ltp)} − ${money(p.entryPrice)}) × ${Number(p.net_qty)} units × ${p.priceMultiplier} contract multiplier`;
  return <div className="panel position-card"><div className="panel-heading compact"><div><div className="eyebrow">ACTIVE POSITION</div><h2>{p.symbol}</h2></div><span className="monitoring-pill"><span className="tiny-dot green"/> MONITORING</span></div><div className="position-line"><div><span>LAST PRICE</span><strong>₹{Number(p.ltp||0).toLocaleString('en-IN',{minimumFractionDigits:2})}</strong></div><div className={`pnl-chip ${(p.pnl||0)>=0?'up':'down'}`}>{(p.pnl||0)>=0?<ArrowUpRight size={13}/>:<ArrowDownRight size={13}/>} {money(p.pnl)}</div></div><div className="protect-help">{pnlBasis}</div><div className="position-facts"><div><span>Entry price</span><b>₹{Number(p.entryPrice||0).toLocaleString('en-IN',{minimumFractionDigits:2})}</b></div><div><span>Net quantity</span><b>{p.net_qty} units</b></div><div><span>Open interest</span><b>{q.open_interest?.toLocaleString('en-IN')||'—'}</b></div><div><span>Bid / ask spread</span><b>{spread==null?'—':`₹${spread.toFixed(2)}`}</b></div></div><div className="protect-block"><div className="protect-head"><span><ShieldCheck size={14}/> BROKER STOP</span></div><div className="protection-levels"><div><span>{brokerStop?'SAHI order detected':'SAHI order status'}</span><b>{brokerStop?`₹${brokerStop.stopLoss.toFixed(2)}`:brokerStops.length?'Active stop · trigger unavailable':'Not detected'}</b></div><div className="level-track"><i/></div><div className="target"><span>Coverage</span><b>{brokerStop?.remainingQty!=null?`${brokerStop.remainingQty} units`:brokerStops.length?'Check order':'—'}</b></div></div><div className="protect-help">{brokerStop?`Matched to an active ${brokerStop.status||'SAHI'} order.`:'Read-only order snapshot · verify the stop in SAHI if missing.'}</div></div><div className="protect-block"><div className="protect-head"><span><ShieldCheck size={14}/> LOCAL ALERT PLAN</span><button onClick={()=>onEdit(p)}><SlidersHorizontal size={13}/> Edit</button></div><div className="protection-levels"><div><span>Stop reminder</span><b>{p.protection?.stopLoss?`₹${p.protection.stopLoss}`:'Not set'}</b></div><div className="level-track"><i/></div><div className="target"><span>Target reminder</span><b>{p.protection?.target?`₹${p.protection.target}`:'Not set'}</b></div></div><div className="protect-help">Separate dashboard alerts · do not create broker orders</div></div></div>;
}
function PositionRow({position:p,onEdit}) { return <div className="table-row"><div className="instrument-cell"><span className="instrument-badge">{p.exchange_segment?.slice(0,3)}</span><b>{p.symbol}</b></div><span>{p.net_qty}</span><span>{money(p.entryPrice)}</span><span>{money(p.ltp)}</span><span className={(p.pnl||0)>=0?'positive':'negative'}>{money(p.pnl)}</span><button className="table-action" onClick={()=>onEdit(p)}>{p.protection?.stopLoss?'Review alert':'Set alert'}</button></div>; }
function ProtectionModal({position:p,onClose,onSave}) {
  const [stopLoss,setStop]=useState(p.protection?.stopLoss||''); const [target,setTarget]=useState(p.protection?.target||''); const [error,setError]=useState('');
  return <div className="modal-backdrop" onClick={onClose}><form className="modal" onSubmit={async e=>{e.preventDefault();setError('');const ok=await onSave(p,{stopLoss,target});if(ok===false)setError('The stop cannot be widened or cleared while this position is open.');}} onClick={e=>e.stopPropagation()}><button type="button" className="modal-close" onClick={onClose}>×</button><div className="eyebrow">POSITION PROTECTION</div><h2>Set your boundaries</h2><p>{p.symbol} · This saves alert levels in your browser dashboard only. It will not create or alter broker orders.</p><label>Stop-loss alert level (₹)<input type="number" step="0.05" min="0" value={stopLoss} onChange={e=>setStop(e.target.value)} placeholder="Set your pre-defined stop"/></label><label>Target alert level (₹)<input type="number" step="0.05" min="0" value={target} onChange={e=>setTarget(e.target.value)} placeholder="Optional target"/></label>{error&&<div className="form-error">{error}</div>}<div className="modal-warning"><ShieldAlert size={15}/>A saved stop cannot be widened or removed while this position stays open.</div><button className="primary-button">Save alert levels <Check size={15}/></button></form></div>;
}
function Orders({data,sample}) {
  if(sample) return <div className="empty"><div className="empty-icon"><Radio size={20}/></div><b>Sample order activity</b><span>Order updates will appear here when the read-only SAHI connection is set up.</span></div>;
  const orders=data?.orders||[];
  const orderTime=order=>{for(const value of [order.created_at,order.placed_at,order.last_modified_at]){if(value==null)continue;const numeric=Number(value);if(Number.isFinite(numeric)&&numeric>0)return numeric;const parsed=Date.parse(value);if(Number.isFinite(parsed))return parsed;}return 0;};
  const newestFirst=[...orders].sort((a,b)=>orderTime(b)-orderTime(a)||String(b.order_id||'').localeCompare(String(a.order_id||''),undefined,{numeric:true}));
  return newestFirst.length?<div className="position-table"><div className="table-head order-head"><span>INSTRUMENT</span><span>SIDE</span><span>QUANTITY</span><span>AVG. PRICE</span><span>STATUS</span><span>ORDER TIME</span></div>{newestFirst.slice(0,50).map(o=><div className="table-row order-row" key={o.order_id}><b>{o.symbol}</b><span>{o.txn_type==='B'?'BUY':'SELL'}</span><span>{o.filled_qty}/{o.qty}</span><span>{money(o.avg_price/100)}</span><span className="order-status">{o.status}</span><span>{time(o.created_at??o.placed_at??o.last_modified_at)}</span></div>)}</div>:<div className="empty"><b>No orders found today</b><span>Today's broker order activity will be shown here.</span></div>;
}

function SahiDashboard({ onAlertsChange }) {
  return <div className="paper-layout sahi-workspace-layout">
    <SahiAttention api={API} privateFetch={privateFetch} onAlertsChange={onAlertsChange}/>
  </div>;
}

function SahiAccountOverview() {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const refresh = async () => {
    if (document.visibilityState === 'hidden') return;
    setLoading(true);
    try {
      const response = await privateFetch(`${API}/api/dashboard`, { cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `SAHI account refresh failed (HTTP ${response.status}).`);
      setSnapshot(body); setError('');
    } catch (cause) { setError(cause.message || 'Could not load SAHI account data.'); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    refresh();
    const timer = setInterval(() => { if (niftySessionOpenNow()) refresh(); }, 30000);
    return () => clearInterval(timer);
  }, []);
  const isSupportedMarket = row => /(^|[^A-Z])(NIFTY|GOLDM)([^A-Z]|$)/i.test(String(row.symbol || row.tradingSymbol || ''));
  const isOpenOrder = row => /^(OPEN|OPENPENDING|TRIGGERPENDING|AMO|PENDING|PARTIALLYFILLED|OPENPARTIAL)$/i.test(String(row.status || row.order_status || '').replace(/[\\s_-]/g, ''));
  const positions = (snapshot?.positions || []).filter(row => isSupportedMarket(row) && Number(row.net_qty || 0) !== 0);
  const orders = (snapshot?.orders || []).filter(row => isSupportedMarket(row));
  const openOrders = orders.filter(isOpenOrder);
  const openPnl = positions.some(row => row.pnl == null) ? null : positions.reduce((sum, row) => sum + Number(row.pnl || 0), 0);
  const realizedPnl = positions.some(row => row.realized_pnl == null) ? null : positions.reduce((sum, row) => sum + Number(row.realized_pnl || 0), 0);
  const fetchedAt = snapshot?.status?.fetchedAt;
  return <section className="panel">
    <div className="panel-heading"><div><div className="eyebrow">SAHI ACCOUNT · NIFTY + GOLDM</div><h2>Positions, orders and P&amp;L</h2></div><span className="quiet-label">{fetchedAt ? `Updated ${time(fetchedAt)}` : loading ? 'Refreshing…' : 'Waiting for SAHI data'}</span></div>
    <p className="paper-intro">Account data is read from SAHI. This page does not create or modify broker orders.</p>
    {error && <div className="form-error">{error}</div>}
    <div className="paper-summary"><div><span>OPEN POSITIONS</span><b>{fetchedAt ? positions.length : '—'}</b></div><div><span>OPEN ORDERS</span><b>{fetchedAt ? openOrders.length : '—'}</b></div><div><span>OPEN P&amp;L</span><b className={openPnl == null ? '' : openPnl >= 0 ? 'positive' : 'negative'}>{openPnl == null ? '—' : money(openPnl)}</b></div><div><span>REALIZED P&amp;L</span><b className={realizedPnl == null ? '' : realizedPnl >= 0 ? 'positive' : 'negative'}>{realizedPnl == null ? '—' : money(realizedPnl)}</b></div></div>
    <div className="statistics-account-activity"><div><h3>Open positions · {positions.length}</h3>{positions.length ? positions.map((row, index) => <div className="paper-event" key={row.positionKey || index}><b>{row.symbol}</b><span>Qty {row.net_qty} · Avg {money(row.entryPrice)} · P&amp;L {row.pnl == null ? '—' : money(row.pnl)}</span></div>) : <div className="empty"><b>No open SAHI positions</b></div>}</div><div><h3>Recent orders · {orders.length} · {openOrders.length} open</h3>{orders.length ? orders.slice(0, 20).map((row, index) => <div className="paper-event" key={row.order_id || index}><time>{row.status || row.order_status || 'ORDER'}</time><b>{row.symbol || 'SAHI order'}</b><span>{row.txn_type === 'B' ? 'BUY' : row.txn_type === 'S' ? 'SELL' : row.txn_type || '—'} · {row.filled_qty ?? 0}/{row.qty ?? '—'} filled · {row.order_id || ''}</span></div>) : <div className="empty"><b>No NIFTY or GOLDM orders returned</b></div>}</div></div>
    <button className="table-action paper-reset-button" type="button" onClick={refresh} disabled={loading}>{loading ? 'Refreshing SAHI…' : 'Refresh SAHI account'}</button>
  </section>;
}

function SahiStatistics() {
  return <SahiStatisticsView/>;
}
function PaperTrading() {
  return <div className="paper-backtest-grid"><PaperBacktestMarket market="NIFTY"/><PaperBacktestMarket market="GOLDM"/></div>;
}

function PaperBacktestMarket({market}) {
  const [catalog, setCatalog] = useState({ contracts: [], expiries: [], archived: false, message: '' });
  const [runs, setRuns] = useState([]);
  const [run, setRun] = useState(null);
  const [busy, setBusy] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveKey, setArchiveKey] = useState('');
  const [giftImport, setGiftImport] = useState(null);
  const [giftImportBusy, setGiftImportBusy] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState(() => emptyPaperForm(market, todayIST()));
  const [storageLoadedKey, setStorageLoadedKey] = useState('');
  const paperStorageKey = `${form.underlying}:${form.date}`;
  useEffect(() => {
    let active=true;setStorageLoadedKey('');
    const load=async()=>{try{
      const body=await storageResponse(await privateFetch(storageInputUrl('paper',form.underlying,form.date),{headers:storageHeaders()}));
      if(!active)return;
      if(body?.input)setForm({...emptyPaperForm(form.underlying,form.date),...body.input,underlying:form.underlying,date:form.date,targets:restoreTargets(body.input.targets,emptyPaperForm(form.underlying,form.date).targets)});
      else {
        const legacy=loadPaperForm(form.date,form.underlying);
        if(hasStrategyInputs(legacy)){
          await storageResponse(await saveStoredInput('paper',form.underlying,form.date,legacy));
          try{localStorage.removeItem(`${paperInputPrefix}${form.date}:${form.underlying}`);}catch{}
          setForm(legacy);
        } else setForm(emptyPaperForm(form.underlying,form.date));
      }
      setError('');setStorageLoadedKey(`${form.underlying}:${form.date}`);
    }catch(error){if(active)setError(`Strategy inputs could not be loaded from MongoDB: ${error.message}`);}};
    load();
    return()=>{active=false;};
  },[form.underlying,form.date]);
  useEffect(()=>{if(storageLoadedKey!==paperStorageKey||!hasStrategyInputs(form))return;const timer=setTimeout(()=>storageResponse(saveStoredInput('paper',form.underlying,form.date,form)).then(()=>setError('')).catch(error=>setError(`Strategy inputs were not saved to MongoDB: ${error.message}`)),500);return()=>clearTimeout(timer);},[form,storageLoadedKey,paperStorageKey]);
  useEffect(() => {
    let mounted = true;
    setCatalogLoading(true);
    setCatalog({ contracts: [], expiries: [], archived: false, message: '', spotReference: null, spotMessage: '' });
    fetch(`${API}/api/paper/contracts?underlying=${encodeURIComponent(form.underlying)}&date=${encodeURIComponent(form.date)}`).then(r => r.json()).then(contracts => {
      if (!mounted) return;
      setCatalog(contracts);
      setForm(old => {
        const strikeChoices = contracts.underlying === 'NIFTY'
          ? strikesNearAtm(contracts.contracts || [], old.expiry, contracts.spotReference?.price)
          : [];
        const stillExists = contracts.contracts?.find(item => item.expiry === old.expiry && Number(item.strike) === Number(old.strike) && (contracts.underlying === 'GOLDM' || strikeChoices.includes(Number(item.strike))));
        const expiry = stillExists ? old.expiry : (contracts.expiries?.[0] || '');
        const firstForExpiry = contracts.contracts?.find(item => item.expiry === expiry);
        return { ...old, expiry, strike: stillExists ? old.strike : '', lotSize: stillExists ? old.lotSize : (firstForExpiry?.lotSize ? String(firstForExpiry.lotSize) : '') };
      });
      setCatalogLoading(false);
    }).catch(() => { if (mounted) { setError(`Could not load ${form.underlying} contracts. Check the backend connection.`); setCatalogLoading(false); } });
    return () => { mounted = false; };
  }, [form.date, form.underlying]);
  useEffect(() => {
    if (form.underlying !== 'GOLDM' || !catalog.archived || catalog.requestedDate !== form.date || !form.expiry) return undefined;
    let mounted = true;
    setCatalog(old => ({ ...old, spotReference: null, spotMessage: 'Loading the selected GOLDM expiry’s futures reference…' }));
    fetch(`${API}/api/paper/contracts?underlying=GOLDM&date=${encodeURIComponent(form.date)}&expiry=${encodeURIComponent(form.expiry)}`)
      .then(response => response.json())
      .then(result => {
        if (!mounted) return;
        setCatalog(old => ({ ...old, spotReference: result.spotReference || null, spotMessage: result.spotMessage || result.error || '' }));
        if (result.spotReference?.price != null) setForm(old => {
          if (old.underlying !== 'GOLDM' || old.date !== form.date || old.expiry !== form.expiry) return old;
          const choices = strikesNearAtm(catalog.contracts, form.expiry, result.spotReference.price);
          if (choices.includes(Number(old.strike))) return old;
          const strike = nearestStrike(catalog.contracts, form.expiry, result.spotReference.price);
          const selected = catalog.contracts.find(item => item.expiry === form.expiry && Number(item.strike) === Number(strike));
          return { ...old, strike: strike == null ? '' : String(strike), lotSize: selected?.lotSize ? String(selected.lotSize) : old.lotSize };
        });
      })
      .catch(() => { if (mounted) setCatalog(old => ({ ...old, spotReference: null, spotMessage: 'Could not load the selected GOLDM futures reference.' })); });
    return () => { mounted = false; };
  }, [form.underlying, form.date, form.expiry, catalog.archived]);
  useEffect(() => {
    fetch(`${API}/api/paper/runs`).then(r => r.json()).then(saved => setRuns((saved.runs || []).filter(item => (item.underlying || 'NIFTY') === market))).catch(() => {});
  }, [market]);
  useEffect(() => {
    let active = true;
    setGiftImport(null);
    if (market !== 'NIFTY' || form.underlying !== 'NIFTY') return () => { active = false; };
    privateFetch(`${API}/api/paper/gift-nifty/${encodeURIComponent(form.date)}`, { headers: storageHeaders(), cache: 'no-store' })
      .then(response => response.json().then(body => ({ response, body })))
      .then(({ response, body }) => { if (active && response.ok) setGiftImport(body); })
      .catch(() => {});
    return () => { active = false; };
  }, [form.date, form.underlying, market]);
  const available = catalog.contracts.filter(item => item.expiry === form.expiry);
  const atmStrike = nearestStrike(available, form.expiry, catalog.spotReference?.price);
  const strikeOptions = strikesNearAtm(catalog.contracts, form.expiry, catalog.spotReference?.price);
  const chosen = available.find(item => Number(item.strike) === Number(form.strike));
  const update = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const changeDate = value => { setForm(emptyPaperForm(form.underlying, value)); setRun(null); setError(''); };
  const resetCurrentInputs = async () => {
    if (!window.confirm(`Reset saved ${form.underlying} inputs for ${form.date}? Other dates and markets will be kept.`)) return;
    try {
      await storageResponse(await deleteStoredInput('paper',form.underlying,form.date));
      try { localStorage.removeItem(`${paperInputPrefix}${form.date}:${form.underlying}`); } catch {}
      setForm(emptyPaperForm(form.underlying, form.date));setStorageLoadedKey(`${form.underlying}:${form.date}`);
      setRun(null);setError('');
    } catch(error) { setError(`Could not reset the MongoDB inputs: ${error.message}`); }
  };
  const changeExpiry = value => {
    const next = catalog.contracts.find(item => item.expiry === value);
    if (form.underlying === 'GOLDM') setCatalog(old => ({ ...old, spotReference: null, spotMessage: 'Loading the selected GOLDM expiry’s futures reference…' }));
    setForm(old => ({ ...old, expiry: value, strike: '', lotSize: next?.lotSize ? String(next.lotSize) : '' }));
  };
  const changeStrike = value => {
    const next = available.find(item => Number(item.strike) === Number(value));
    setForm(old => ({ ...old, strike: value, lotSize: next?.lotSize ? String(next.lotSize) : old.lotSize }));
  };
  const changeTarget = (index, value) => setForm(old => ({ ...old, targets: old.targets.map((target, i) => i === index ? value : target) }));
  const uploadArchive = async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    setArchiveBusy(true); setError('');
    try {
      const response = await fetch(`${API}/api/paper/contracts/archive/${form.date}`, { method: 'PUT', headers: { 'content-type': 'text/csv', 'x-paper-archive-key': archiveKey }, body: await file.text() });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not import the scrip-master file.');
      const next = await fetch(`${API}/api/paper/contracts?underlying=${encodeURIComponent(form.underlying)}&date=${encodeURIComponent(form.date)}`).then(r => r.json());
      setCatalog(next);
      setForm(old => ({ ...old, expiry: next.expiries?.[0] || '', strike: '', lotSize: '' }));
    } catch (e) { setError(e.message); }
    finally { setArchiveBusy(false); event.target.value = ''; }
  };
  const uploadGiftCsv = async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    setGiftImportBusy(true); setError('');
    try {
      const response = await privateFetch(`${API}/api/paper/gift-nifty/${encodeURIComponent(form.date)}`, { method: 'PUT', headers: { ...storageHeaders(), 'content-type': 'text/csv' }, body: await file.text() });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'Could not save the GIFT Nifty CSV.');
      setGiftImport({ ...body, uploaded: true });
    } catch (e) { setError(e.message); }
    finally { setGiftImportBusy(false); event.target.value = ''; }
  };
  const runBacktest = async event => {
    event.preventDefault(); setBusy(true); setError(''); setRun(null);
    try {
      const response = await fetch(`${API}/api/paper/backtest`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...form, strike: Number(form.strike), lots: Number(form.lots), lotSize: Number(form.lotSize), high: Number(form.high), low: Number(form.low), targets: targetsForRequest(form.targets) }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Backtest request failed.');
      setRun(body.run); setRuns(old => [body.run, ...old.filter(item => item.id !== body.run.id)].slice(0, 25));
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const statusLabel = value => String(value || '').replaceAll('_', ' ');
  const riskEstimate = run?.events?.find(item => item.type === 'TRADE_RISK_ESTIMATE');
  return <div className="paper-backtest-market">
    <section className="panel paper-form-panel">
      <div className="panel-heading"><div><div className="eyebrow">HISTORICAL REPLAY · SIMULATED ONLY</div><h2>{form.underlying === 'NIFTY' ? 'Nifty' : form.underlying === 'GOLDM' ? 'Gold Mini' : 'Gold'} option backtest</h2></div><span className="engine-state paper-state">NO BROKER ORDERS</span></div>
      <p className="paper-intro">Replays SAHI’s completed 5-minute candles. Inputs save automatically to your database, separately for this market and replay date; returning to a date restores its values.</p>
      <form onSubmit={runBacktest}>
        <div className="paper-fields">
          <label>Backtest date<input type="date" value={form.date} max={todayIST()} onChange={e => changeDate(e.target.value)} required/></label>
          <label>Option expiry<select value={form.expiry} onChange={e => changeExpiry(e.target.value)} required disabled={catalogLoading||!catalog.archived}><option value="">{catalogLoading?'Loading date contracts…':'Select expiry'}</option>{catalog.expiries.map(expiry => <option value={expiry} key={expiry}>{expiry}</option>)}</select></label>
          <label>{form.underlying === 'NIFTY' ? 'NIFTY strike' : 'GOLDM option strike'}<select value={form.strike} onChange={e => changeStrike(e.target.value)} required disabled={catalogLoading||!strikeOptions.length}><option value="">{strikeOptions.length?'Select strike':form.underlying === 'GOLDM' && form.expiry && !catalog.spotReference ? catalog.spotMessage?.startsWith('Loading') ? 'Loading Gold Mini ATM strikes…' : 'GOLDM reference unavailable' : `No ${form.underlying} strikes for this date`}</option>{strikeOptions.map(strike => {const indexDistance = strikeOptions.indexOf(atmStrike) - strikeOptions.indexOf(strike); const label = strike === atmStrike ? '· ATM' : indexDistance > 0 ? `· ITM for CE / OTM for PE (${indexDistance} step${indexDistance===1?'':'s'})` : `· OTM for CE / ITM for PE (${Math.abs(indexDistance)} step${Math.abs(indexDistance)===1?'':'s'})`; return <option value={strike} key={strike}>{Number(strike).toLocaleString('en-IN')} {label}</option>;})}</select><small>{form.underlying === 'NIFTY' ? catalog.spotReference ? `Five strikes centered on ${time(catalog.spotReference.timestamp)} NIFTY spot close ₹${catalog.spotReference.price.toLocaleString('en-IN')}.` : catalog.spotMessage || 'The selected date’s NIFTY spot reference is not available yet.' : catalog.spotReference ? `Five strikes centered on ${time(catalog.spotReference.timestamp)} GOLDM futures close ₹${catalog.spotReference.price.toLocaleString('en-IN')}.` : catalog.spotMessage || 'Load the selected expiry’s GOLDM futures price to locate ATM.'}</small></label>
          <label>Number of lots<input type="number" min="1" step="1" value={form.lots} onChange={e => update('lots', e.target.value)} required/></label>
          <label>Units per lot<input type="number" min="1" step="1" value={form.lotSize} onChange={e => update('lotSize', e.target.value)} required/><small>{chosen ? `SAHI master: ${chosen.lotSize} units · editable for this paper run` : 'Choose an expiry and strike to load the contract lot size.'}</small></label>
          <label>High · option premium<input type="number" inputMode="decimal" min="0.01" step="0.01" value={form.high} onChange={e => update('high', e.target.value)} onBlur={() => update('high', fixedPrice(form.high))} required placeholder="e.g. 120.00"/></label>
          <label>Low · option premium<input type="number" inputMode="decimal" min="0.01" step="0.01" value={form.low} onChange={e => update('low', e.target.value)} onBlur={() => update('low', fixedPrice(form.low))} required placeholder="e.g. 100.00"/></label>
          {form.targets.map((target, index) => <label key={index}>{index < 6 ? `T${index + 1}` : 'T7 (optional)'}<input type="number" inputMode="decimal" min="0.01" step="0.01" value={target} onChange={e => changeTarget(index, e.target.value)} onBlur={() => changeTarget(index, fixedPrice(target))} required={index < 6} placeholder={index < 6 ? 'Premium price · 0.00' : 'Optional premium price · 0.00'}/></label>)}
        </div>
        {!catalogLoading&&catalog.archived&&catalog.exactSnapshot!==false&&<div className="catalog-status">Contract dropdown is loaded from the SAHI scrip master for {catalog.catalogDate}.</div>}
        {!catalogLoading&&catalog.archived&&catalog.exactSnapshot===false&&<div className="catalog-status">No exact scrip snapshot was saved for {form.date}. Showing unexpired contracts from the nearest saved SAHI master ({catalog.catalogDate}); the backtest will still request candles for {form.date} and stop if they are unavailable.</div>}
        {!catalogLoading&&!catalog.archived&&<div className="catalog-missing"><b>No archived contract list for {form.date}.</b><span>{catalog.message || 'Import the SAHI scrip-master CSV saved for that trading date to show its expired contracts.'}</span><label className="archive-key-label">Archive import key<input type="password" value={archiveKey} onChange={e=>setArchiveKey(e.target.value)} autoComplete="off" placeholder="Set by the backend administrator"/></label><label className="archive-file-label">{archiveBusy?'Importing scrip master…':'Import that date’s SAHI instruments CSV'}<input type="file" accept=".csv,text/csv" onChange={uploadArchive} disabled={archiveBusy}/></label></div>}
        {market==='NIFTY'&&form.underlying==='NIFTY'&&<div className="gift-upload-card"><div><b>GIFT NIFTY · HISTORICAL 5-MINUTE DATA</b><span>{giftImport?.uploaded ? `${giftImport.symbol||'GIFT NIFTY'} · ${giftImport.candleCount} candles saved for ${form.date}` : `No CSV saved for ${form.date}`}</span><small>{giftImport?.alignedNiftySessionCandles != null ? `${giftImport.alignedNiftySessionCandles} candles overlap NIFTY cash hours.` : 'Upload one date at a time. Evening bars are not treated as same-day NIFTY-session data.'}</small></div><label className="table-action">{giftImportBusy?'Saving CSV…':'Upload GIFT 5-minute CSV'}<input type="file" accept=".csv,text/csv" onChange={uploadGiftCsv} disabled={giftImportBusy}/></label></div>}
        {error&&<div className="form-error paper-error">{error}</div>}
        <button className="table-action paper-reset-button" type="button" onClick={resetCurrentInputs}>Reset this market and date’s inputs</button>
        <button className="primary-button" disabled={busy||catalogLoading||!catalog.archived||!form.expiry}>{busy?'Loading candles and replaying…':'Run paper backtest'} <Activity size={15}/></button>
      </form>
    </section>
    <section className="panel paper-result-panel">
      <div className="panel-heading"><div><div className="eyebrow">RESULT</div><h2>{run ? statusLabel(run.status) : 'Today’s replay'}</h2></div>{run&&<span className={`paper-pnl ${run.grossPnl>=0?'positive':'negative'}`}>{money(run.grossPnl)}</span>}</div>
      {run ? <>
        <div className="paper-summary"><div><span>CONTRACT</span><b>{run.underlying || 'NIFTY'} {run.expiry} {Number(run.strike).toLocaleString('en-IN')} · {run.ce} / {run.pe}</b></div><div><span>CANDLES</span><b>{run.candleCount} aligned 5m bars</b></div><div><span>LOTS</span><b>{run.requestedLots} × {run.lotSize} units</b></div><div><span>PRICE MULTIPLIER</span><b>{run.priceMultiplier ?? 1}×</b></div><div><span>ENTRY</span><b>{run.entry?`${run.entry.optionType} @ ₹${run.entry.price.toFixed(2)}`:'—'}</b></div>{riskEstimate&&<div><span>EST. LOSS TO INITIAL STOP</span><b className="negative">{money(riskEstimate.risk)}</b></div>}<div><span>EXIT</span><b>{run.exit?`${run.exit.reason.replaceAll('_',' ')} @ ₹${run.exit.price.toFixed(2)}`:'—'}</b></div></div>
        <GiftNiftyReplayInfo gift={run.giftNiftyContext}/>
        {run.underlying==='NIFTY'&&<NiftyEarlyExitInfo run={run}/>}
        <div className="paper-events">{(run.events||[]).length?run.events.map((item,index)=><div className="paper-event" key={`${item.timestamp||'x'}-${index}`}><time>{item.timestamp?<><span>{time(item.timestamp)} candle</span><small>close {time(item.timestamp+5*60_000)}</small></>:'—'}</time><b>{statusLabel(item.type)}</b><span>{item.message}{item.pnl!=null?` · ${money(item.pnl)}`:''}</span></div>):<div className="paper-event"><time>—</time><b>NO TRADE DETAILS</b><span>{run.status==='NO_TRADE'?'This saved run has no diagnostic message. Run it again after updating the backend to see why no entry qualified.':'No event details were saved for this run.'}</span></div>}</div>
        <small className="paper-footnote">Each event shows the candle start and its 5-minute close time. The initial stop is checked intrabar; breakeven protection and structural trails apply from following candles. OHLC bars cannot reveal exact intrabar price order, so ambiguous initial stop/target candles use stop-first handling. Same-signal re-entry can repeat while the breakout remains valid and another target is ahead; every entry repeats the risk checks. Gross simulated P&amp;L excludes brokerage, taxes and slippage.</small>
      </> : <div className="empty"><div className="empty-icon"><Activity size={20}/></div><b>Enter your levels to replay the session</b><span>Choose NIFTY or GOLDM (Gold Mini), then select a date, expiry and strike and enter High, Low and targets.</span></div>}
      <div className="paper-history"><div className="eyebrow">RECENT PAPER RUNS</div>{runs.length?runs.slice(0,6).map(item=><button key={item.id} onClick={()=>setRun(item)}><span>{item.date} · {item.underlying || 'NIFTY'} {item.strike} · {statusLabel(item.status)}</span><b className={item.grossPnl>=0?'positive':'negative'}>{money(item.grossPnl)}</b></button>):<span className="paper-empty-history">Saved backtests will appear here.</span>}</div>
    </section>
  </div>;
}

function GiftNiftyReplayInfo({gift}) {
  if (!gift) return null;
  const tone = gift.status === 'ALIGNED' ? 'available' : 'unavailable';
  return <section className={`gift-nifty-context ${tone}`}><div className="gift-nifty-heading"><b>GIFT NIFTY · {gift.status === 'ALIGNED' ? 'CSV ALIGNED' : gift.status === 'OUTSIDE_SESSION' ? 'OUTSIDE NIFTY SESSION' : 'NO CSV'}</b><span>{gift.symbol || 'NIFTY1! · NSEIX'}{gift.uploadedAt ? ` · saved ${time(gift.uploadedAt)}` : ''}</span></div><p>{gift.message}</p><small>{gift.availableForExitConfirmation?`GIFT was available as an extra confirmation across ${gift.guardAlignedCandles} aligned SAHI replay candles.${gift.exitTriggeredWithGiftConfirmation?' The early exit used an adverse GIFT confirmation.':' No early exit was confirmed with GIFT during this replay.'}`:'GIFT was not applied to an early-exit decision because there were not two aligned same-session candles.'} GIFT never changes entries.</small></section>;
}

function NiftyEarlyExitInfo({run}) {
  const rules=run.earlyExitRules||{}; const feeds=run.earlyExitMarketData||{};
  const available=feeds.available||[]; const errors=feeds.errors||[];
  return <section className="gift-nifty-context available"><div className="gift-nifty-heading"><b>NIFTY EARLY-LOSS GUARD · SAME LIVE AND BACKTEST RULES</b><span>{available.length?`SAHI feeds · ${available.join(' / ')}`:'SAHI index feeds unavailable'}</span></div><p>Two completed held-option candles must close below the entry reference; NIFTY spot must move at least {rules.adverseMoveBps??5} bps against the trade; at least 2 of Bank Nifty, Fin Nifty and Sensex must confirm across both candles; and estimated option loss must reach {Math.round((rules.lossCapFraction??0.5)*100)}% of the NIFTY per-trade risk cap. Fresh aligned GIFT candles must also confirm. The hard stop is checked first and remains the last-resort rule; live exits reconcile SAHI orders and restore protection for any remaining quantity.</p>{errors.length>0&&<small>Some SAHI confirmation data was unavailable for this replay: {errors.join(' · ')}. Those feeds were not treated as confirmations; check that the date’s SAHI scrip master and index history are available.</small>}</section>;
}

function LiveActivityTimeline({title,history=[],ordersOnly=false,readOnlyMonitor=false}) {
  const visibleHistory=ordersOnly?history.filter(isOrderTimelineEvent):history;
  return <section className="live-timeline"><div className="panel-heading"><div><div className="eyebrow">{readOnlyMonitor?'LIVE STRATEGY TIMELINE':'LIVE ORDER TIMELINE'}</div><h2>{title}</h2></div><span className="quiet-label">{visibleHistory.length} events · newest first</span></div><p className="live-timeline-help">{readOnlyMonitor?'Each completed poll is timestamped with the current strategy guidance for manual review in SAHI. Market data only; no orders are placed.':ordersOnly?'Shows completed-candle signals and blocks, NIFTY entries, stop protection, exits and execution issues. Check SAHI for current order status and fills.':'Shows order submissions, protection changes, exits and execution issues. Check SAHI for current order status and fills.'}</p>{visibleHistory.length?<div className="live-timeline-list">{visibleHistory.slice(0,40).map((item,index)=><article className="live-timeline-item" key={`${item.at||item.timestamp||item.state}-${index}`}><time>{time(item.at||item.timestamp)}</time><div><b>{String(item.state||item.type||'UPDATE').replaceAll('_',' ')}</b><p>{item.message||'Status updated.'}</p>{item.event?.orderIds?.length>0&&<small>SAHI order ID(s): {item.event.orderIds.join(', ')}</small>}</div></article>)}</div>:<div className="live-timeline-empty">{readOnlyMonitor?'Waiting for the first GOLDM strategy poll. Start the monitor to record strategy guidance here.':'No order activity recorded today. Order submissions, protection changes and exits will appear here.'}</div>}</section>;
}

function NiftyLiveMonitor({onReadPause,readPause}) {
  const [catalog,setCatalog]=useState({contracts:[],expiries:[],archived:false,message:'',spotReference:null,spotMessage:''});
  const [liveDay,setLiveDay]=useState(()=>todayIST()); const liveDayRef=useRef(liveDay);
  const [form,setForm]=useState(()=>emptyLiveNiftyForm());
  const [monitoring,setMonitoring]=useState(false); const [monitorSince,setMonitorSince]=useState(null); const [snapshot,setSnapshot]=useState(null); const [error,setError]=useState(''); const [checkedAt,setCheckedAt]=useState(null);
  const [livePlan,setLivePlan]=useState({enabled:false,armed:false,state:'DISARMED',message:'Loading live execution status…'}); const [liveStatusCheckedAt,setLiveStatusCheckedAt]=useState(null); const [liveStatusError,setLiveStatusError]=useState(''); const [armKey,setArmKey]=useState(''); const [confirmLive,setConfirmLive]=useState(false); const [liveBusy,setLiveBusy]=useState(false);
  const [recoveryOrders,setRecoveryOrders]=useState(null); const [orderReviewBusy,setOrderReviewBusy]=useState(false);
  const [niftyTimeline,setNiftyTimeline]=useState([]);
  const [inputLoaded,setInputLoaded]=useState(false); const [timelineLoaded,setTimelineLoaded]=useState(false);
  const [inputSaveStatus,setInputSaveStatus]=useState('loading');
  const [sessionOpen,setSessionOpen]=useState(()=>niftySessionOpenNow());
  const cooldownSeconds=readPause.cooldownUntil>Date.now()?Math.ceil((readPause.cooldownUntil-Date.now())/1000):0;
  const apiReadsStopped=readPause.manualPaused||cooldownSeconds>0;
  const previewReadPauseMessage=()=>readPause.manualPaused
    ? 'SAHI market-data reads are paused. Resume them to load today’s NIFTY spot and strikes.'
    : `SAHI is cooling down after a rate limit. Strike loading will retry in ${durationLabel(cooldownSeconds)}.`;
  useEffect(()=>{let active=true;setInputLoaded(false);setInputSaveStatus('loading');privateFetch(storageInputUrl('live','NIFTY',liveDay),{headers:storageHeaders()}).then(storageResponse).then(async body=>{if(!active)return;if(body?.input){setForm({...emptyLiveNiftyForm(),...body.input,targets:restoreTargets(body.input.targets,emptyLiveNiftyForm().targets)});setInputSaveStatus('saved');}else{const legacy=loadLiveNiftyForm(liveDay);if(hasStrategyInputs(legacy)){await storageResponse(await saveStoredInput('live','NIFTY',liveDay,legacy));try{localStorage.removeItem(`${liveNiftyInputPrefix}${liveDay}`);}catch{}setForm(legacy);setInputSaveStatus('saved');}else{setForm(emptyLiveNiftyForm());setInputSaveStatus('ready');}}setInputLoaded(true);setError('');}).catch(error=>{if(active){setInputSaveStatus(`error:${error.message}`);setError(`NIFTY inputs could not be loaded from MongoDB: ${error.message}`);}});return()=>{active=false;};},[liveDay]);
  useEffect(()=>{if(!inputLoaded)return;if(!hasStrategyInputs(form)){setInputSaveStatus('ready');return;}setInputSaveStatus('saving');const timer=setTimeout(()=>storageResponse(saveStoredInput('live','NIFTY',liveDay,form)).then(()=>{setInputSaveStatus('saved');setError('');}).catch(error=>{setInputSaveStatus(`error:${error.message}`);setError(`NIFTY inputs were not saved to MongoDB: ${error.message}`);}),500);return()=>clearTimeout(timer);},[form,liveDay,inputLoaded]);
  useEffect(()=>{let active=true;setTimelineLoaded(false);privateFetch(`${API}/api/storage/timeline/NIFTY?date=${encodeURIComponent(liveDay)}`,{headers:storageHeaders()}).then(storageResponse).then(async body=>{if(!active)return;let events=Array.isArray(body?.events)?body.events:[];if(!events.length){const legacy=loadLiveTimeline(niftyTimelinePrefix,liveDay);if(legacy.length){await storageResponse(await saveStoredTimeline('NIFTY',liveDay,legacy));try{localStorage.removeItem(`${niftyTimelinePrefix}${liveDay}`);}catch{}events=legacy;}}setNiftyTimeline(events);setTimelineLoaded(true);}).catch(error=>{if(active)setError(`NIFTY timeline could not be loaded from MongoDB: ${error.message}`);});return()=>{active=false;};},[liveDay]);
  useEffect(()=>{if(timelineLoaded)storageResponse(saveStoredTimeline('NIFTY',liveDay,niftyTimeline.slice(-500))).then(()=>setError('')).catch(error=>setError(`NIFTY timeline was not saved to MongoDB: ${error.message}`));},[niftyTimeline,liveDay,timelineLoaded]);
  useEffect(()=>{if(livePlan.history?.length)setNiftyTimeline(previous=>mergeLiveTimeline(previous,livePlan.history));},[livePlan.history]);
  useEffect(()=>{let timer;const scheduleMidnight=()=>{const midnight=new Date(`${todayIST()}T00:00:00+05:30`).getTime();timer=setTimeout(()=>{const nextDay=todayIST();if(nextDay!==liveDayRef.current){liveDayRef.current=nextDay;setLiveDay(nextDay);setForm(emptyLiveNiftyForm());setMonitoring(false);setSnapshot(null);setNiftyTimeline([]);setError('');setConfirmLive(false);}scheduleMidnight();},Math.max(1000,midnight+24*60*60*1000-Date.now()+100));};scheduleMidnight();return()=>clearTimeout(timer);},[]);
  useEffect(()=>{const refreshSession=()=>setSessionOpen(niftySessionOpenNow());refreshSession();const timer=setInterval(refreshSession,15000);return()=>clearInterval(timer);},[]);
  useEffect(()=>{if(apiReadsStopped)return;let mounted=true;fetch(`${API}/api/paper/contracts?date=${encodeURIComponent(todayIST())}`).then(r=>r.json()).then(result=>{if(!mounted)return;if(result.readPause)onReadPause(result.readPause);setCatalog(result);setForm(old=>{const expiry=result.expiries?.includes(old.expiry)?old.expiry:(result.expiries?.[0]||'');const choices=strikesNearAtm(result.contracts||[],expiry,result.spotReference?.price);const strike=choices.includes(Number(old.strike))?Number(old.strike):nearestStrike(result.contracts||[],expiry,result.spotReference?.price);const selected=result.contracts?.find(item=>item.expiry===expiry&&Number(item.strike)===Number(strike));return {...old,expiry,strike:strike==null?'':String(strike),lotSize:selected?.lotSize?String(selected.lotSize):old.lotSize};});}).catch(()=>mounted&&setError('Could not load today’s SAHI NIFTY contracts.'));return()=>{mounted=false;};},[apiReadsStopped]);
  useEffect(()=>{
    let mounted=true,inFlight=false;
    const refresh=async()=>{
      if(inFlight||document.visibilityState==='hidden')return;
      inFlight=true;
      try {
        const response=await fetch(API+'/api/nifty/live-plan',{cache:'no-store'});
        if(!response.ok)throw new Error('NIFTY live status unavailable (HTTP '+response.status+').');
        const value=await response.json();
        if(mounted){setLivePlan(value);setLiveStatusCheckedAt(Date.now());setLiveStatusError('');}
      }catch(error){if(mounted)setLiveStatusError(error.message||'NIFTY live status is unavailable.');}
      finally{inFlight=false;}
    };
    refresh();const timer=setInterval(refresh,10000);
    return()=>{mounted=false;clearInterval(timer);};
  },[]);
  const contracts=catalog.contracts.filter(item=>item.expiry===form.expiry); const atmStrike=nearestStrike(contracts,form.expiry,catalog.spotReference?.price); const strikeOptions=strikesNearAtm(catalog.contracts,form.expiry,catalog.spotReference?.price); const chosen=contracts.find(item=>Number(item.strike)===Number(form.strike));
  const setValue=(key,value)=>setForm(old=>({...old,[key]:value}));
  const chooseExpiry=value=>{const strike=nearestStrike(catalog.contracts,value,catalog.spotReference?.price);const next=catalog.contracts.find(item=>item.expiry===value&&Number(item.strike)===Number(strike));setForm(old=>({...old,expiry:value,strike:strike==null?'':String(strike),lotSize:next?.lotSize?String(next.lotSize):''}));};
  const chooseStrike=value=>{const next=contracts.find(item=>Number(item.strike)===Number(value));setForm(old=>({...old,strike:value,lotSize:next?.lotSize?String(next.lotSize):old.lotSize}));};
  const setTarget=(index,value)=>setForm(old=>({...old,targets:old.targets.map((target,i)=>i===index?value:target)}));
  const levelsValid=Number(form.high)>0&&Number(form.low)>0&&Number(form.low)<Number(form.high)&&validTargetInputs(form.high,form.targets);
  const contractValid=Boolean(chosen?.ce?.id&&chosen?.pe?.id&&Number(form.lotSize)===Number(chosen.lotSize));
  const canStart=Boolean(catalog.archived&&form.expiry&&Number(form.strike)>0&&levelsValid&&Number(form.lots)>0&&Number.isInteger(Number(form.lots))&&contractValid);
  const liveLocked=monitoring||livePlan.armed||Boolean(livePlan.manualTracking);
  const allTrackedOrders=recoveryOrders?.orders||[];
  const trackedOrders=allTrackedOrders.filter(order=>order.active);
  const exactTrackedProtectiveStop=trackedOrders.length===1&&trackedOrders[0].symbol?.toUpperCase()===recoveryOrders?.position?.symbol?.toUpperCase()&&['S','SELL'].includes(String(trackedOrders[0].side||'').toUpperCase())&&/^(SL|TSL)/.test(String(trackedOrders[0].type||'').toUpperCase())&&Number(trackedOrders[0].triggerPrice)>0&&Number(trackedOrders[0].qty)-Number(trackedOrders[0].filledQty)===Number(recoveryOrders?.position?.qty);
  const hasBlockingRecoveryOrders=trackedOrders.length>0&&!exactTrackedProtectiveStop;
  const startReadOnlyPreview=event=>{event.preventDefault();if(!sessionOpen){setError('');return;}if(apiReadsStopped){setError(previewReadPauseMessage());return;}if(!canStart){setError('Complete the NIFTY expiry, strike, lot size, High/Low, and rising T1–T6 inputs before starting the preview.');return;}setError('');setSnapshot(null);setMonitorSince(Date.now()-60_000);setMonitoring(true);};
  useEffect(()=>{if(monitoring&&(!sessionOpen||apiReadsStopped)){setMonitoring(false);setSnapshot(null);setError(sessionOpen?previewReadPauseMessage():'');}},[monitoring,sessionOpen,apiReadsStopped,readPause.manualPaused]);
  const protectionNeedsRestore=livePlan.armed&&['PROTECTION_FAILED','PROTECTION_UNCONFIRMED'].includes(livePlan.state);
  const livePayload=()=>({...form,date:todayIST(),strike:Number(form.strike),lots:Number(form.lots),lotSize:Number(form.lotSize),high:Number(form.high),low:Number(form.low),targets:targetsForRequest(form.targets)});
  const armLive=async()=>{setLiveBusy(true);setError('');try{const response=await fetch(`${API}/api/nifty/live-plan/arm`,{method:'POST',headers:{'content-type':'application/json','X-Live-Order-Key':armKey.trim()},body:JSON.stringify(livePayload())});const body=await response.json();if(body.readPause)onReadPause(body.readPause);if(!response.ok)throw new Error(body.error||'Could not arm the NIFTY plan.');setLivePlan(body);setArmKey('');setMonitoring(false);setConfirmLive(false);}catch(e){setError(e.message);}finally{setLiveBusy(false);}};
  const refreshTrackedEntryOrder=async()=>{setLiveBusy(true);setError('');try{const response=await fetch(`${API}/api/nifty/live-plan/refresh-order-status`,{method:'POST',headers:{'X-Live-Order-Key':armKey.trim()}});const body=await response.json();if(!response.ok)throw new Error(body.error||'Could not refresh the tracked SAHI order.');setLivePlan(body);setLiveStatusCheckedAt(Date.now());}catch(e){setError(e.message||'Could not refresh the tracked SAHI order.');}finally{setLiveBusy(false);}};
  const disarmLive=async()=>{setLiveBusy(true);setError('');try{const response=await fetch(`${API}/api/nifty/live-plan/disarm`,{method:'POST',headers:{'X-Live-Order-Key':armKey.trim()}});const body=await response.json();if(!response.ok)throw new Error(body.error||'Could not disarm the plan.');setLivePlan(body);setArmKey('');}catch(e){setError(e.message);}finally{setLiveBusy(false);}};
  const restoreProtection=async()=>{setLiveBusy(true);setError('');try{const headers={'X-Live-Order-Key':armKey.trim()};const previewResponse=await fetch(`${API}/api/nifty/live-plan/protection/preview`,{method:'POST',headers});const previewBody=await previewResponse.json();if(previewBody.readPause)onReadPause(previewBody.readPause);if(previewBody.livePlan)setLivePlan(previewBody.livePlan);if(!previewResponse.ok)throw new Error(previewBody.error||'Protection preflight failed.');if(previewBody.protectionRestore?.alreadyProtected){setLivePlan(previewBody);return;}const p=previewBody.protectionRestore;if(!p?.previewId)throw new Error('Backend did not return a valid protection preview.');const confirmed=window.confirm(`Restore NIFTY protection with a SAHI SL-LMT?\n\nContract: ${p.symbol}\nOpen quantity: ${p.qty}\nTrigger: ₹${Number(p.trigger).toFixed(2)}\nLimit: ₹${Number(p.stopLimit).toFixed(2)}\nEstimated stop risk: ₹${Number(p.risk).toFixed(2)} (limit ₹${Number(p.riskLimit).toFixed(2)})\n\nThe app will recheck position, orders, and price before submitting. Verify the accepted stop in SAHI.`);if(!confirmed)return;const response=await fetch(`${API}/api/nifty/live-plan/protection/restore`,{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({previewId:p.previewId})});const body=await response.json();if(body.readPause)onReadPause(body.readPause);if(body.livePlan)setLivePlan(body.livePlan);if(!response.ok)throw new Error(body.error||'Could not restore NIFTY protection.');setLivePlan(body);setArmKey('');}catch(e){setError(e.message);}finally{setLiveBusy(false);}};
  const recoverExistingPosition=async()=>{setLiveBusy(true);setError('');try{const headers={'X-Live-Order-Key':armKey.trim(),'content-type':'application/json'};const previewResponse=await fetch(`${API}/api/nifty/live-plan/recovery/preview`,{method:'POST',headers,body:JSON.stringify(livePayload())});const previewBody=await previewResponse.json();if(previewBody.readPause)onReadPause(previewBody.readPause);if(!previewResponse.ok)throw new Error(previewBody.error||'Could not inspect the existing NIFTY position.');const p=previewBody.preview;if(!p?.previewId)throw new Error('Backend did not return a valid position recovery preview.');const stopAction=p.action==='PLACE'?'place a new':p.action==='MODIFY'?'tighten the existing':'keep the existing';const confirmed=window.confirm(`Recover and track this existing NIFTY position?\n\nContract: ${p.symbol}\nOpen quantity: ${p.qty} units\nAverage fill: ₹${Number(p.avgPrice).toFixed(2)}\nCurrent quote: ₹${Number(p.ltp).toFixed(2)}\nProtection: ${stopAction} SL-LMT at ₹${Number(p.trigger).toFixed(2)} trigger / ₹${Number(p.stopLimit).toFixed(2)} limit\nEstimated stop risk: ₹${Number(p.estimatedRisk).toFixed(2)} (per-trade limit ₹${Number(p.maxLoss).toFixed(2)})\nLatest completed candle has confirmed ${p.targetProgress} target(s).\n\nNo entry order will be sent. After confirmation, the VPS tracks this open position and manages its stop/target exits; it will not open a new trade after this position closes.`);if(!confirmed)return;const response=await fetch(`${API}/api/nifty/live-plan/recovery/confirm`,{method:'POST',headers,body:JSON.stringify({previewId:p.previewId})});const body=await response.json();if(body.readPause)onReadPause(body.readPause);if(body.livePlan)setLivePlan(body.livePlan);if(!response.ok)throw new Error(body.error||'Could not recover the existing NIFTY position.');setLivePlan(body);setArmKey('');setError(body.state==='PROTECTION_FAILED'?body.message:'');setMonitoring(false);setSnapshot(null);}catch(e){setError(e.message);}finally{setLiveBusy(false);}};
  useEffect(()=>{setRecoveryOrders(null);},[form.expiry,form.strike]);
  const syncManualSahiOrder=async order=>{if(!window.confirm(`Sync SAHI order ${order.orderId} and authorize strategy takeover? The VPS will track it in the background. It will not edit this order while it is active. When the order is no longer active, if a matching position remains open, the app may place or adjust its protective stop and manage targets/trailing exits from your saved strategy inputs. No new entry order will be sent. Please confirm the selected contract and quantities in SAHI.`))return;setLiveBusy(true);setError('');try{const response=await fetch(`${API}/api/nifty/live-plan/manual-order/start`,{method:'POST',headers:{'content-type':'application/json','X-Live-Order-Key':armKey.trim()},body:JSON.stringify({...livePayload(),orderId:order.orderId,autoManage:true})});const body=await response.json().catch(()=>({error:response.status===404?'The backend on the VPS is out of date and does not have the manual-order sync endpoint yet. Deploy the latest tradeguard-backend main branch, then restart tradeguard-backend.':'The backend returned a non-JSON response (HTTP '+response.status+'). Check the VPS deployment and backend logs.'}));if(body.readPause)onReadPause(body.readPause);if(!response.ok)throw new Error(body.error||'Could not sync the SAHI order.');setLivePlan(body);}catch(e){setError(e.message);}finally{setLiveBusy(false);}};
  const stopManualSahiTracking=async()=>{if(!window.confirm('Stop app tracking for this order? This does not change the order or position in SAHI.'))return;setLiveBusy(true);setError('');try{const response=await fetch(`${API}/api/nifty/live-plan/manual-order/stop`,{method:'POST',headers:{'X-Live-Order-Key':armKey.trim()}});const body=await response.json();if(!response.ok)throw new Error(body.error||'Could not stop read-only tracking.');setLivePlan(body);}catch(e){setError(e.message);}finally{setLiveBusy(false);}};
  const reviewRecoveryOrders=async()=>{setOrderReviewBusy(true);setError('');try{const response=await fetch(`${API}/api/nifty/live-plan/recovery/orders`,{method:'POST',headers:{'content-type':'application/json','X-Live-Order-Key':armKey.trim()},body:JSON.stringify(livePayload())});const body=await response.json();if(body.readPause)onReadPause(body.readPause);if(!response.ok)throw new Error(body.error||'Could not read the active NIFTY orders.');setRecoveryOrders({...body,checkedAt:Date.now()});}catch(e){setError(e.message);}finally{setOrderReviewBusy(false);}};
  useEffect(()=>{if(!recoveryOrders)return;const timer=setInterval(()=>{if(!orderReviewBusy)reviewRecoveryOrders();},30000);return()=>clearInterval(timer);},[Boolean(recoveryOrders),orderReviewBusy,armKey,form]);
  useEffect(()=>{
    if(!monitoring||apiReadsStopped)return;let mounted=true;let inFlight=false;
    const refresh=async()=>{if(inFlight)return;inFlight=true;const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),12000);try{const response=await fetch(`${API}/api/nifty/live-monitor`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...form,monitorSince,strike:Number(form.strike),lots:Number(form.lots),lotSize:Number(form.lotSize),high:Number(form.high),low:Number(form.low),targets:targetsForRequest(form.targets)}),signal:controller.signal});const body=await response.json();if(!response.ok)throw new Error(body.error||'NIFTY preview request failed.');if(mounted){setSnapshot(body);setError('');setCheckedAt(Date.now());}}catch(e){if(mounted)setError(e.name==='AbortError'?'The NIFTY preview timed out while waiting for the backend. Check VPS health and try again.':e instanceof TypeError?'Could not reach the NIFTY preview service. Check VPS health and your browser connection, then try again.':e.message||'NIFTY preview failed. Check the backend status and try again.');}finally{clearTimeout(timeout);inFlight=false;}};
    refresh();const timer=setInterval(refresh,30000);return()=>{mounted=false;clearInterval(timer);};
  },[monitoring,form,monitorSince,apiReadsStopped]);
  const ltp=side=>{const paise=snapshot?.liveQuotes?.[side]?.last_trade_price;return paise==null?null:paise/100;};
  const rec=snapshot?.recommendation; const stateLabel=rec?.state?.replaceAll('_',' ')||'Waiting for setup';
  return <div className="paper-layout nifty-live-layout"><section className="panel nifty-live-card"><div className="panel-heading"><div><div className="eyebrow">NIFTY LIVE PLAN · SAHI ORDERS</div><h2>Today’s strategy inputs</h2></div><span className={`engine-state ${livePlan.armed?'active-state':'paper-state'}`}>{livePlan.armed?'PLAN ARMED':livePlan.enabled?'LIVE LOCKED':'LIVE DISABLED'}</span></div><div className="nifty-live-inputs">{livePlan.armed&&<><div className="paper-summary"><div><span>STATE</span><b>{livePlan.state?.replaceAll('_',' ')}</b></div><div><span>CONTRACT</span><b>{livePlan.plan?.expiry} · NIFTY {livePlan.plan?.strike}</b></div><div><span>LOTS</span><b>{livePlan.plan?.lots}</b></div><div><span>ORDER IDS</span><b>{livePlan.plan?.entryOrderIds?.join(', ')||'—'}</b></div><div><span>PROTECTIVE STOP</span><b>{livePlan.plan?.stopOrderId||'—'}</b></div></div>{livePlan.plan?.entryOrder&&<div className="paper-rules" style={{marginTop:10}}><b>TRACKED SAHI ENTRY ORDER</b><span>{livePlan.plan.entryOrder.symbol} · {livePlan.plan.entryOrder.orderType} · {livePlan.plan.entryOrder.status} · {livePlan.plan.entryOrder.filledQty}/{livePlan.plan.entryOrder.qty} filled · {livePlan.plan.entryOrder.remainingQty} remaining</span><span>{livePlan.plan.entryOrder.triggerPrice!=null?'Trigger ₹'+Number(livePlan.plan.entryOrder.triggerPrice).toFixed(2):''}{livePlan.plan.entryOrder.triggerPrice!=null&&livePlan.plan.entryOrder.limitPrice!=null?' · ':''}{livePlan.plan.entryOrder.limitPrice!=null?'Limit ₹'+Number(livePlan.plan.entryOrder.limitPrice).toFixed(2):''}</span><small>Last checked {livePlan.plan.entryOrder.lastCheckedAt?new Date(livePlan.plan.entryOrder.lastCheckedAt).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata'}):'—'}. Values are read from SAHI; the app does not modify this order.</small></div>}</>}<form onSubmit={startReadOnlyPreview}><div className="paper-fields"><label>Option expiry<select value={form.expiry} onChange={e=>chooseExpiry(e.target.value)} required disabled={liveLocked||!catalog.archived}><option value="">Select expiry</option>{catalog.expiries.map(expiry=><option key={expiry} value={expiry}>{expiry}</option>)}</select></label><label>NIFTY strike<select value={form.strike} onChange={e=>chooseStrike(e.target.value)} required disabled={liveLocked||!strikeOptions.length}><option value="">{strikeOptions.length?'Select strike':'Waiting for today’s NIFTY spot'}</option>{strikeOptions.map(strike=>{const distance=strikeOptions.indexOf(atmStrike)-strikeOptions.indexOf(strike);const label=strike===atmStrike?'· ATM':distance>0?'· ITM for CE / OTM for PE ('+distance+' step'+(distance===1?'':'s')+')':'· OTM for CE / ITM for PE ('+Math.abs(distance)+' step'+(Math.abs(distance)===1?'':'s')+')';return <option key={strike} value={strike}>{Number(strike).toLocaleString('en-IN')} {label}</option>;})}</select><small>{catalog.spotReference?'Five strikes centered on '+time(catalog.spotReference.timestamp)+' NIFTY spot close ₹'+catalog.spotReference.price.toLocaleString('en-IN')+'.':catalog.spotMessage||'The current NIFTY spot reference is not available yet.'}</small></label>{apiReadsStopped&&<div className="catalog-status" role="status"><span>{previewReadPauseMessage()}</span>{readPause.manualPaused&&<button className="table-action" type="button" style={{marginTop:8}} onClick={()=>onReadPause(false)}>Resume SAHI reads</button>}</div>}<label>Lots<input type="number" min="1" step="1" value={form.lots} onChange={e=>setValue('lots',e.target.value)} required disabled={liveLocked}/></label><label>Units per lot<input type="number" min="1" step="1" value={form.lotSize} onChange={e=>setValue('lotSize',e.target.value)} required disabled={liveLocked}/><small>{chosen?`SAHI master: ${chosen.lotSize} units`:'Enter strike to load its units per lot.'}</small></label><label>High · entry premium<input type="number" min="0.01" step="0.01" value={form.high} onChange={e=>setValue('high',e.target.value)} onBlur={()=>setValue('high',fixedPrice(form.high))} required disabled={liveLocked}/></label><label>Low · stop premium<input type="number" min="0.01" step="0.01" value={form.low} onChange={e=>setValue('low',e.target.value)} onBlur={()=>setValue('low',fixedPrice(form.low))} required disabled={liveLocked}/></label>{form.targets.map((target,index)=><label key={index}>{index < 6 ? 'T' + (index + 1) : 'T7 (optional)'}<input type="number" min="0.01" step="0.01" value={target} onChange={e=>setTarget(index,e.target.value)} onBlur={()=>setTarget(index,fixedPrice(target))} required={index<6} disabled={liveLocked}/></label>)}</div>{!catalog.archived&&<div className="form-error">{catalog.message||'SAHI contracts are not available.'}</div>}{!sessionOpen&&<div className="form-error">{niftySessionMessage}</div>}{error&&<div className="form-error">{error}</div>}<button className="primary-button" type="submit" disabled={!canStart||liveLocked||!sessionOpen}>{monitoring?'Monitoring preview…':'Start read-only preview'} <Activity size={15}/></button>{monitoring&&<button className="table-action" type="button" style={{width:'100%',marginTop:8}} onClick={()=>setMonitoring(false)}>Stop preview</button>}</form>
    <div className={inputSaveStatus.startsWith('error:')?'form-error':'catalog-status'} style={{marginTop:12}}>{inputSaveStatus==='loading'?'Loading NIFTY inputs from your database…':inputSaveStatus==='ready'?'Inputs will save to your database as you edit them; they clear at midnight IST.':inputSaveStatus==='saving'?'Saving NIFTY inputs to your database…':inputSaveStatus==='saved'?'NIFTY live inputs are saved to your database · clears at midnight IST.':inputSaveStatus.slice(6)}</div><div className="paper-rules" style={{marginTop:16}}><b>LIVE ORDER CONTROL</b>{livePlan.manualTracking&&<div className="paper-rules" style={{marginTop:10}}><b>{livePlan.manualTracking.autoManage?"BACKGROUND SAHI SYNC · STRATEGY TAKEOVER AUTHORIZED":"BACKGROUND SAHI ORDER SYNC · READ ONLY"}</b><span>{livePlan.manualTracking.type} {livePlan.manualTracking.side} · {livePlan.manualTracking.status} · order {livePlan.manualTracking.orderId} · {livePlan.manualTracking.filledQty}/{livePlan.manualTracking.qty} filled</span><span>{livePlan.manualTracking.position?`Open position ${livePlan.manualTracking.position.qty} units · average ₹${Number(livePlan.manualTracking.position.avgPrice).toFixed(2)}`:'No matching open position reported by SAHI.'}</span><small>Last checked {livePlan.manualTracking.lastCheckedAt?new Date(livePlan.manualTracking.lastCheckedAt).toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata"}):"waiting for first check"}. Background tracking continues after navigation. {livePlan.manualTracking.autoManage?"After this order becomes terminal, the app will preflight and manage a matching open position using your strategy settings.":"No broker orders are changed."}</small><button className="table-action" type="button" style={{width:"100%",marginTop:8}} disabled={liveBusy||!armKey} onClick={stopManualSahiTracking}>Stop app tracking only</button>{!livePlan.manualTracking.active&&livePlan.manualTracking.position&&<button className="primary-button" type="button" style={{width:"100%",marginTop:8}} disabled={liveBusy||!armKey} onClick={recoverExistingPosition}>{liveBusy?"Preparing takeover…":"Review protection and take over position"}</button>}</div>}{livePlan.armed?<><span><strong>{livePlan.state?.replaceAll('_',' ')}:</strong> {livePlan.message}</span><span>{livePlan.plan?.ce} / {livePlan.plan?.pe} · {livePlan.plan?.lots} lot(s) · expiry {livePlan.plan?.expiry}</span>{livePlan.plan?.entryOrderIds?.length>0&&<span>Entry order ID(s): {livePlan.plan.entryOrderIds.join(', ')}</span>}{livePlan.plan?.stopOrderId&&<span>Protective stop ID: {livePlan.plan.stopOrderId}</span>}<label style={{display:'block',marginTop:10}}>Live-order arm key<input type="password" autoComplete="new-password" value={armKey} onChange={e=>setArmKey(e.target.value)} placeholder="Enter backend key to refresh or disarm"/></label>{livePlan.plan?.entryOrderIds?.length>0&&<button className="table-action" type="button" style={{width:'100%',marginTop:8}} disabled={liveBusy||!armKey} onClick={refreshTrackedEntryOrder}>{liveBusy?'Reading SAHI…':'Refresh tracked order from SAHI'}</button>}<button className="table-action" type="button" style={{width:'100%',marginTop:8}} disabled={liveBusy||!armKey} onClick={disarmLive}>{liveBusy?'Working…':'Disarm new automation'}</button>{livePlan.plan?.manualPosition&&!livePlan.plan.manualPosition.ambiguous&&<div className="paper-rules" style={{marginTop:10}}><b>SAHI MANUAL POSITION DETECTED</b><span>{livePlan.plan.manualPosition.symbol} · {livePlan.plan.manualPosition.qty} units · average ₹{Number(livePlan.plan.manualPosition.avgPrice).toFixed(2)}. It is detected but not managed until you confirm handover.</span><button className="primary-button" type="button" style={{width:'100%',marginTop:8}} disabled={liveBusy||!armKey} onClick={recoverExistingPosition}>{liveBusy?'Preparing handover…':'Hand over manual position to app'} <ShieldCheck size={15}/></button></div>}{protectionNeedsRestore&&<button className="primary-button" type="button" style={{width:'100%',marginTop:8}} disabled={liveBusy||!armKey} onClick={restoreProtection}>{liveBusy?'Checking SAHI…':'Restore protective stop'} <ShieldCheck size={15}/></button>}</>:<><span>{livePlan.message||'The backend must have live orders enabled before arming.'}</span><label style={{display:'block',marginTop:10}}>Live-order arm key<input type="password" autoComplete="new-password" value={armKey} onChange={e=>setArmKey(e.target.value)} placeholder="Set privately as LIVE_ORDER_ARM_KEY on VPS" disabled={!livePlan.enabled||!canStart}/></label><label style={{display:'flex',gap:8,alignItems:'flex-start',marginTop:10}}><input type="checkbox" checked={confirmLive} onChange={e=>setConfirmLive(e.target.checked)} disabled={!livePlan.enabled||!canStart}/><span>I authorize automated SAHI NIFTY orders for these inputs today, including entries, protective stop changes, and exits.</span></label><button className="primary-button" type="button" style={{width:'100%',marginTop:10}} disabled={!canStart||!livePlan.enabled||!confirmLive||!armKey||liveBusy||monitoring} onClick={armLive}>{liveBusy?'Arming…':'Arm live NIFTY plan'} <ShieldCheck size={15}/></button><button className="table-action" type="button" style={{width:'100%',marginTop:10}} disabled={!canStart||!livePlan.enabled||!armKey||liveBusy||monitoring||orderReviewBusy} onClick={reviewRecoveryOrders}>{orderReviewBusy?'Refreshing SAHI orders…':recoveryOrders?'Refresh SAHI order status':'Track existing SAHI orders'}</button>{recoveryOrders&&<div className="paper-rules" style={{marginTop:8}}><b>SAHI ORDER TRACKER · {recoveryOrders.position?.symbol} · POSITION {recoveryOrders.position?.qty} UNITS</b>{recoveryOrders.orders.length===0?<span>No CE/PE orders returned by SAHI for this contract pair.</span>:recoveryOrders.orders.map(order=><div key={order.orderId} style={{borderTop:'1px solid var(--line, #263b43)',paddingTop:8,marginTop:8}}><span><strong>{order.type} {order.side} · {order.status}</strong> · {order.symbol} · {order.active?'ACTIVE':'CLOSED'}</span><span>Order {order.orderId} · {Math.max(0,order.qty-order.filledQty)} open of {order.qty} units · filled {order.filledQty}{order.price?` · limit ₹${Number(order.price).toFixed(2)}`:''}{order.triggerPrice?` · trigger ₹${Number(order.triggerPrice).toFixed(2)}`:''}</span><small>{order.active?(order.editableAtBroker?'This order is Open/OpenPartial. Sync it to track in the background and authorize strategy takeover after it finishes.':'SAHI reports this order as active but not editable yet. This app continues tracking it.'): 'SAHI reports this order is no longer active; filled quantity and final status are shown above.'}</small>{order.active&&<button className="table-action" type="button" style={{width:"100%",marginTop:6}} disabled={liveBusy||!armKey||Boolean(livePlan.manualTracking)} onClick={()=>syncManualSahiOrder(order)}>{livePlan.manualTracking?.orderId===order.orderId?"Tracking in background":livePlan.manualTracking?"Another order is already synced":"Sync & manage with app"}</button>}</div>)}</div>}{recoveryOrders&&<small className="paper-footnote">SAHI order status last refreshed {new Date(recoveryOrders.checkedAt).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata'})} · auto-refresh every 30 seconds while this panel is open. Showing active and completed CE/PE orders.</small>}<div className="paper-footnote" style={{marginTop:10}}>Position takeover never sends a new entry. Strategy management may place or adjust protective orders after its preflight; active conflicting orders must be reconciled first.</div><button className="table-action" type="button" style={{width:'100%',marginTop:6}} disabled={!canStart||!livePlan.enabled||!armKey||liveBusy||monitoring||hasBlockingRecoveryOrders} onClick={recoverExistingPosition}>{hasBlockingRecoveryOrders?'Reconcile active SAHI orders before recovery':liveBusy?'Checking SAHI…':'Recover existing NIFTY position'} <ShieldCheck size={15}/></button></>}</div></div><div className="nifty-live-status">{(monitoring||snapshot)&&!livePlan.armed&&<><div className="panel-heading"><div><div className="eyebrow">{livePlan.armed?'VPS EXECUTION STATUS':'READ-ONLY SIGNAL STATUS'}</div><h2>{livePlan.armed?livePlan.state?.replaceAll('_',' '):stateLabel}</h2></div>{(monitoring||livePlan.armed)&&<span className="quiet-label"><span className="tiny-dot green"/> LIVE</span>}</div>{livePlan.armed?null:snapshot?<><div className="paper-summary"><div><span>CE LTP</span><b>{ltp('ce')==null?'—':money(ltp('ce'))}</b></div><div><span>PE LTP</span><b>{ltp('pe')==null?'—':money(ltp('pe'))}</b></div><div><span>SIGNAL</span><b>{rec.breakSide||'Waiting for full-range break'}</b></div><div><span>OPPOSITE LEG</span><b>{rec.entrySide||'—'}</b></div><div><span>ENTRY REFERENCE</span><b>{rec.suggestedEntry!=null?money(rec.suggestedEntry):rec.simulatedEntry!=null?money(rec.simulatedEntry):money(form.high)}</b></div><div><span>STOP / TRAIL</span><b>{rec.simulatedStop==null?'—':money(rec.simulatedStop)}</b></div>{rec.simulatedExit!=null&&<div><span>EXIT REFERENCE</span><b>{money(rec.simulatedExit)}</b></div>}{rec.unrealizedPnl!=null&&<div><span>SIMULATED OPEN P&amp;L</span><b className={rec.unrealizedPnl>=0?'positive':'negative'}>{money(rec.unrealizedPnl)}</b></div>}</div><div className="paper-rules"><b>NEXT STEP</b><span>{rec.nextStep}</span></div><div className="paper-events">{snapshot.run.events.slice(-8).map((event,index)=><div className="paper-event" key={`${event.timestamp||'x'}-${index}`}><time>{event.timestamp?<><span>{time(event.timestamp)} candle</span><small>close {time(event.timestamp+5*60_000)}</small></>:'—'}</time><b>{event.type.replaceAll('_',' ')}</b><span>{event.message}</span></div>)}</div>{checkedAt&&<small className="paper-footnote">Last checked {time(checkedAt)} · monitor page must remain open.</small>}</>:monitoring?<div className="empty"><div className="empty-icon"><Activity size={20}/></div><b>Starting NIFTY read-only preview…</b><span>Checking live SAHI prices and candles. If the request fails or times out, a clear error will appear below the inputs.</span></div>:<div className="empty"><div className="empty-icon"><Activity size={20}/></div><b>Enter levels to begin monitoring</b><span>No orders will be submitted by this monitor.</span></div>}</>}<div className="live-current-status">
    <div className="live-status-heading">
      <div className="eyebrow">CURRENT STRATEGY STATUS</div>
      <span>{livePlan.lastBrokerCheckAt && livePlan.lastBrokerCheckAt >= (livePlan.lastAccountReadAt || 0)
        ? `Last successful SAHI monitor read · ${new Date(livePlan.lastBrokerCheckAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'})} IST`
        : livePlan.lastAccountReadAt
          ? `Last successful SAHI account read · ${new Date(livePlan.lastAccountReadAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'})} IST`
          : 'No successful SAHI read this session'}</span>
    </div>
    <strong aria-live="polite">{String(livePlan.state||'UNKNOWN').replaceAll('_',' ')}</strong>
    <p>{livePlan.message||'Waiting for the backend status.'}</p>
    {liveStatusError&&<div className="form-error">Status refresh failed. Showing the last known status. {liveStatusError}</div>}
  </div><LiveActivityTimeline title="NIFTY order timeline" ordersOnly history={niftyTimeline.slice().reverse()}/></div></section></div>;
}

function GoldmLiveMonitor({readPause,monitorStatus,onMonitorStatus}) {
  const [catalog,setCatalog]=useState({contracts:[],expiries:[],archived:false,message:'',spotReference:null,spotMessage:''});
  const [liveDay,setLiveDay]=useState(()=>todayIST()); const liveDayRef=useRef(liveDay);
  const [form,setForm]=useState(()=>emptyLiveGoldmForm());
  const [monitoring,setMonitoring]=useState(false); const [monitorBusy,setMonitorBusy]=useState(false); const [snapshot,setSnapshot]=useState(null); const [error,setError]=useState(''); const [checkedAt,setCheckedAt]=useState(null);
  const [soundMuted,setSoundMuted]=useState(()=>localStorage.getItem(goldmSoundPreference)==='true');
  const [manualTimeline,setManualTimeline]=useState([]);
  const [sessionOpen,setSessionOpen]=useState(()=>goldmSessionOpenNow());
  const [inputLoaded,setInputLoaded]=useState(false); const [timelineLoaded,setTimelineLoaded]=useState(false);
  const [notificationPermission,setNotificationPermission]=useState(()=>typeof Notification==='undefined'?'unsupported':Notification.permission);
  const seenAlertIds=useRef(new Set()); const lastAlertState=useRef('');
  const apiReadsStopped=readPause.manualPaused||readPause.cooldownActive;
  useEffect(()=>{let active=true;setInputLoaded(false);privateFetch(storageInputUrl('live','GOLDM',liveDay),{headers:storageHeaders()}).then(storageResponse).then(async body=>{if(!active)return;if(body?.input)setForm({...emptyLiveGoldmForm(),...body.input,targets:restoreTargets(body.input.targets,emptyLiveGoldmForm().targets)});else{const legacy=loadLiveGoldmForm(liveDay);if(hasStrategyInputs(legacy)){await storageResponse(await saveStoredInput('live','GOLDM',liveDay,legacy));try{localStorage.removeItem(`${liveGoldmInputPrefix}${liveDay}`);}catch{}setForm(legacy);}else setForm(emptyLiveGoldmForm());}setInputLoaded(true);setError('');}).catch(error=>{if(active)setError(`GOLDM monitor inputs could not be loaded: ${error.message}`);});return()=>{active=false;};},[liveDay]);
  useEffect(()=>{if(!inputLoaded||!hasStrategyInputs(form))return;const timer=setTimeout(()=>storageResponse(saveStoredInput('live','GOLDM',liveDay,form)).then(()=>setError('')).catch(error=>setError(`GOLDM inputs were not saved to MongoDB: ${error.message}`)),500);return()=>clearTimeout(timer);},[form,liveDay,inputLoaded]);
  useEffect(()=>{let timer;const scheduleMidnight=()=>{const midnight=new Date(`${todayIST()}T00:00:00+05:30`).getTime();timer=setTimeout(()=>{const nextDay=todayIST();if(nextDay!==liveDayRef.current){liveDayRef.current=nextDay;setLiveDay(nextDay);setForm(emptyLiveGoldmForm());setMonitoring(false);setSnapshot(null);setManualTimeline([]);setError('');}scheduleMidnight();},Math.max(1000,midnight+24*60*60*1000-Date.now()+100));};scheduleMidnight();return()=>clearTimeout(timer);},[]);
  useEffect(()=>{const refreshSession=()=>setSessionOpen(goldmSessionOpenNow());refreshSession();const timer=setInterval(refreshSession,15000);return()=>clearInterval(timer);},[]);
  useEffect(()=>{let active=true;setTimelineLoaded(false);privateFetch(`${API}/api/storage/timeline/GOLDM?date=${encodeURIComponent(liveDay)}`,{headers:storageHeaders()}).then(storageResponse).then(async body=>{if(!active)return;let events=Array.isArray(body?.events)?body.events:[];if(!events.length){let legacy=[];try{legacy=JSON.parse(localStorage.getItem(`${goldmTimelinePrefix}${liveDay}`)||'[]');if(!Array.isArray(legacy))legacy=[];}catch{}if(legacy.length){await storageResponse(await saveStoredTimeline('GOLDM',liveDay,legacy));try{localStorage.removeItem(`${goldmTimelinePrefix}${liveDay}`);}catch{}events=legacy;}}setManualTimeline(events);setTimelineLoaded(true);}).catch(error=>{if(active)setError(`GOLDM monitor history could not be loaded: ${error.message}`);});return()=>{active=false;};},[liveDay]);
  useEffect(()=>{if(!monitorStatus?.active||!monitorStatus.lastAttemptAt)return undefined;let active=true;privateFetch(`${API}/api/storage/timeline/GOLDM?date=${encodeURIComponent(liveDay)}`,{headers:storageHeaders(),cache:'no-store'}).then(storageResponse).then(body=>{if(!active||!Array.isArray(body?.events))return;setManualTimeline(previous=>{const known=new Set(previous.map(item=>`${item.type||item.state}:${item.timestamp||item.at||''}:${item.target||''}:${item.price||''}`));const additions=body.events.filter(item=>!known.has(`${item.type||item.state}:${item.timestamp||item.at||''}:${item.target||''}:${item.price||''}`));return additions.length?[...previous,...additions].slice(-500):previous;});}).catch(()=>{});return()=>{active=false;};},[monitorStatus?.active,monitorStatus?.lastAttemptAt,liveDay]);
  useEffect(()=>{if(timelineLoaded)storageResponse(saveStoredTimeline('GOLDM',liveDay,manualTimeline.slice(-500))).then(()=>setError('')).catch(error=>setError(`GOLDM monitor history was not saved: ${error.message}`));},[manualTimeline,liveDay,timelineLoaded]);
  useEffect(()=>{if(apiReadsStopped)return;let mounted=true;privateFetch(`${API}/api/paper/contracts?underlying=GOLDM&date=${encodeURIComponent(todayIST())}`,{headers:storageHeaders(),cache:'no-store'}).then(r=>r.json()).then(result=>{if(!mounted)return;setCatalog(result);setForm(old=>{const expiry=result.expiries?.includes(old.expiry)?old.expiry:(result.expiries?.[0]||'');const choices=strikesNearAtm(result.contracts||[],expiry,result.spotReference?.price);const strike=choices.includes(Number(old.strike))?Number(old.strike):nearestStrike(result.contracts||[],expiry,result.spotReference?.price);const selected=result.contracts?.find(item=>item.expiry===expiry&&Number(item.strike)===Number(strike));return {...old,expiry,strike:strike==null?'':String(strike),lotSize:selected?.lotSize?String(selected.lotSize):old.lotSize};});}).catch(()=>mounted&&setError('Could not load today’s SAHI GOLDM contracts.'));return()=>{mounted=false;};},[apiReadsStopped]);
  useEffect(()=>{if(apiReadsStopped||!catalog.archived||!form.expiry)return undefined;let mounted=true;setCatalog(old=>({...old,spotReference:null,spotMessage:'Loading the selected GOLDM expiry futures reference…'}));privateFetch(`${API}/api/paper/contracts?underlying=GOLDM&date=${encodeURIComponent(todayIST())}&expiry=${encodeURIComponent(form.expiry)}`,{headers:storageHeaders(),cache:'no-store'}).then(r=>r.json()).then(result=>{if(!mounted)return;setCatalog(old=>({...old,spotReference:result.spotReference||null,spotMessage:result.spotMessage||result.error||''}));if(result.spotReference?.price!=null)setForm(old=>{if(old.expiry!==form.expiry)return old;const strikes=strikesNearAtm(catalog.contracts,form.expiry,result.spotReference.price);const strike=strikes.includes(Number(old.strike))?Number(old.strike):nearestStrike(catalog.contracts,form.expiry,result.spotReference.price);const selected=catalog.contracts.find(item=>item.expiry===form.expiry&&Number(item.strike)===Number(strike));return {...old,strike:strike==null?'':String(strike),lotSize:selected?.lotSize?String(selected.lotSize):old.lotSize};});}).catch(error=>mounted&&setCatalog(old=>({...old,spotReference:null,spotMessage:error.message||'Could not load GOLDM futures reference.'})));return()=>{mounted=false;};},[apiReadsStopped,form.expiry,catalog.archived]);
  const contracts=catalog.contracts.filter(item=>item.expiry===form.expiry); const atmStrike=nearestStrike(contracts,form.expiry,catalog.spotReference?.price); const strikeOptions=strikesNearAtm(catalog.contracts,form.expiry,catalog.spotReference?.price); const chosen=contracts.find(item=>Number(item.strike)===Number(form.strike));
  const setValue=(key,value)=>setForm(old=>({...old,[key]:value}));
  const chooseExpiry=value=>{const strike=nearestStrike(catalog.contracts,value,catalog.spotReference?.price);const next=catalog.contracts.find(item=>item.expiry===value&&Number(item.strike)===Number(strike));setForm(old=>({...old,expiry:value,strike:strike==null?'':String(strike),lotSize:next?.lotSize?String(next.lotSize):''}));};
  const chooseStrike=value=>{const next=contracts.find(item=>Number(item.strike)===Number(value));setForm(old=>({...old,strike:value,lotSize:next?.lotSize?String(next.lotSize):old.lotSize}));};
  const setTarget=(index,value)=>setForm(old=>({...old,targets:old.targets.map((target,i)=>i===index?value:target)}));
  const levelsValid=Number(form.high)>0&&Number(form.low)>0&&Number(form.low)<Number(form.high)&&validTargetInputs(form.high,form.targets);
  const contractValid=Boolean(chosen?.ce?.id&&chosen?.pe?.id&&Number(form.lotSize)===Number(chosen.lotSize));
  const canStart=Boolean(catalog.archived&&form.expiry&&Number(form.strike)>0&&levelsValid&&Number(form.lots)>0&&Number.isInteger(Number(form.lots))&&contractValid);
  const liveLocked=monitoring;
  const toggleGoldmSound=()=>{const muted=!soundMuted;localStorage.setItem(goldmSoundPreference,String(muted));setSoundMuted(muted);if(!muted)playGoldmAlertSound();};
  const enableGoldmNotifications=async()=>{if(typeof Notification==='undefined'){setNotificationPermission('unsupported');return;}const permission=Notification.permission==='default'?await Notification.requestPermission():Notification.permission;setNotificationPermission(permission);};
  useEffect(()=>{if(!monitorStatus)return;setMonitoring(Boolean(monitorStatus.active));if(monitorStatus.snapshot){setSnapshot(monitorStatus.snapshot);setCheckedAt(monitorStatus.lastSuccessAt||null);}else if(!monitorStatus.active){setSnapshot(null);setCheckedAt(null);}if(monitorStatus.error)setError(monitorStatus.error);else if(monitorStatus.lastSuccessAt)setError('');},[monitorStatus?.active,monitorStatus?.lastAttemptAt,monitorStatus?.lastSuccessAt,monitorStatus?.state,monitorStatus?.error]);
  const startBackgroundMonitor=async()=>{setMonitorBusy(true);setError('');try{const response=await privateFetch(API+'/api/sahi/goldm/live-monitor/start',{method:'POST',headers:storageHeaders(),body:JSON.stringify({...form,strike:Number(form.strike),lots:Number(form.lots),lotSize:Number(form.lotSize),high:Number(form.high),low:Number(form.low),targets:targetsForRequest(form.targets)})});const body=await response.json();if(!response.ok)throw new Error(body.error||'Could not start the background GOLDM monitor.');onMonitorStatus(body);setMonitoring(Boolean(body.active));setSnapshot(body.snapshot||null);if(body.startedEvent)setManualTimeline(previous=>[...previous,body.startedEvent].slice(-500));setError('');}catch(e){setError(e.message||'Could not start the GOLDM background monitor.');}finally{setMonitorBusy(false);}};
  const stopBackgroundMonitor=async()=>{setMonitorBusy(true);setError('');try{const response=await privateFetch(API+'/api/sahi/goldm/live-monitor/stop',{method:'POST',headers:storageHeaders()});const body=await response.json();if(!response.ok)throw new Error(body.error||'Could not stop the GOLDM monitor.');onMonitorStatus(body);setMonitoring(false);setSnapshot(null);}catch(e){setError(e.message||'Could not stop the GOLDM monitor.');}finally{setMonitorBusy(false);}};

  const ltp=side=>{const paise=snapshot?.liveQuotes?.[side]?.last_trade_price;return paise==null?null:paise/100;};
  const rec=snapshot?.recommendation; const stateLabel=rec?.state?.replaceAll('_',' ')||'Waiting for setup';
  useEffect(()=>{const fresh=snapshot?.run?.events||[];if(!fresh.length)return;setManualTimeline(previous=>{const known=new Set(previous.map(item=>`${item.type}:${item.timestamp||'na'}:${item.target||''}:${item.price||''}`));const additions=fresh.filter(item=>!known.has(`${item.type}:${item.timestamp||'na'}:${item.target||''}:${item.price||''}`));return additions.length?[...previous,...additions].sort((a,b)=>Number(a.timestamp||0)-Number(b.timestamp||0)).slice(-500):previous;});},[snapshot]);
  const goldmTimeline=[...manualTimeline].sort((a,b)=>Number(b.at||b.timestamp||0)-Number(a.at||a.timestamp||0));
  useEffect(()=>{
    if(!monitoring||!snapshot)return;
    const importantTypes=new Set(['SIGNAL','FRESH_SIGNAL','BREAK_REENTRY_SIGNAL','BREAK_REENTRY_ENTRY','BREAK_REENTRY_WAIT','MOMENTUM_REENTRY_SIGNAL','MOMENTUM_REENTRY_WAIT','ENTRY','CONTINUATION_ENTRY','CONTINUATION_SIGNAL','TARGET_REENTRY_SIGNAL','TARGET_REENTRY_WAIT','TARGET_REENTRY_SKIPPED','TARGET_BOOK','TARGET_CONFIRMED','STOP_MOVE','STOP_EXIT','TRAIL_EXIT','PER_TRADE_RISK_EXIT','RISK_STOP_TIGHTENED','OPPOSITE_LEG_REVERSAL_EXIT','TARGET_REJECTION_EXIT','TARGET_TRAIL_ARMED','SESSION_EXIT','TRADE_RISK_ESTIMATE','RISK_BUDGET_TOO_SMALL','FRESH_SIGNAL_BLOCKED_TRADE_RISK','FRESH_SIGNAL_BLOCKED_DAILY_RISK','GOLDM_ENTRY_BLOCKED_T5']);
    const fresh=(snapshot.run?.events||[]).filter(event=>importantTypes.has(event.type)).filter(event=>{const id=`${event.type}:${event.timestamp||'na'}:${event.target||''}:${event.price||''}`;if(seenAlertIds.current.has(id))return false;seenAlertIds.current.add(id);return true;});
    const state=snapshot.recommendation?.state||'';const alertStates=new Set(['WAITING_FOR_ENTRY','ENTRY_REVIEW','SIMULATED_POSITION_OPEN','EXIT_REVIEW','FRESH_ENTRY_REVIEW','MOMENTUM_REENTRY_REVIEW','WAITING_FOR_MOMENTUM_REENTRY','MANUAL_POSITION_OPEN','FRESH_SIGNAL_WAITING','RISK_BLOCKED','RISK_DATA_UNAVAILABLE','RISK_RESERVATION_BLOCKED','DAILY_RISK_LOCK','RISK_BUDGET_TOO_SMALL']);
    const stateChanged=Boolean(state&&state!==lastAlertState.current&&alertStates.has(state));if(state)lastAlertState.current=state;
    if(!fresh.length&&!stateChanged)return;
    if(!soundMuted)playGoldmAlertSound();
    if(notificationPermission==='granted'){
      const messages=[...fresh.map(event=>event.message),stateChanged?snapshot.recommendation.nextStep:null].filter(Boolean);
      try{new Notification(`GOLDM · ${stateChanged?state.replaceAll('_',' '):fresh[0].type.replaceAll('_',' ')}`,{body:messages.slice(0,2).join('\n').slice(0,240),tag:`goldm-${fresh.at(-1)?.timestamp||state}`});}catch{}
    }
  },[monitoring,snapshot,soundMuted,notificationPermission]);
  return <div className="paper-layout"><section className="panel paper-form-panel"><div className="panel-heading"><div><div className="eyebrow">GOLDM MANUAL LIVE SIGNALS</div><h2>Today’s strategy inputs</h2></div><span className="engine-state read-only">MANUAL ORDERS ONLY</span></div><p className="paper-intro">Enter today’s option levels and start the monitor. Trade Guardian keeps checking GOLDM market data in the backend after you navigate away or reload; place, change, or exit every GOLDM order yourself in SAHI.</p>
    <div className="boundary-note"><Eye size={18}/><div><b>Read-only SAHI market monitor</b><span>Runs on the backend every {goldmPollSeconds(monitorStatus)} seconds while active, even if you reload or leave this page. It reads market data only and never places, modifies, or cancels orders.</span></div></div>
    <div className="goldm-alert-controls"><button className={`table-action ${soundMuted?'is-muted':''}`} type="button" onClick={toggleGoldmSound} aria-pressed={!soundMuted}>{soundMuted?<VolumeX size={14}/>:<Volume2 size={14}/>} Sound {soundMuted?'muted':'on'}</button><button className="table-action" type="button" onClick={enableGoldmNotifications} disabled={notificationPermission==='unsupported'||notificationPermission==='granted'}><Bell size={14}/>{notificationPermission==='granted'?'Browser alerts enabled':notificationPermission==='denied'?'Allow alerts in browser settings':notificationPermission==='unsupported'?'Browser alerts unsupported':'Enable browser alerts'}</button><span>{notificationPermission==='granted'?'Alerts will appear even when this tab is in the background.':'Allow notifications in your browser for desktop alerts.'}</span></div>
    <form onSubmit={event=>{event.preventDefault();if(!sessionOpen||apiReadsStopped)return;setError('');seenAlertIds.current.clear();lastAlertState.current='';prepareGoldmAudio();startBackgroundMonitor();}}><div className="paper-fields"><label>Option expiry<select value={form.expiry} onChange={e=>chooseExpiry(e.target.value)} required disabled={liveLocked||!catalog.archived}><option value="">Select expiry</option>{catalog.expiries.map(expiry=><option key={expiry} value={expiry}>{expiry}</option>)}</select></label><label>GOLDM option strike<select value={form.strike} onChange={e=>chooseStrike(e.target.value)} required disabled={liveLocked||!strikeOptions.length}><option value="">{strikeOptions.length?'Select strike':'Waiting for today’s GOLDM spot'}</option>{strikeOptions.map(strike=>{const distance=strikeOptions.indexOf(atmStrike)-strikeOptions.indexOf(strike);const label=strike===atmStrike?'· ATM':distance>0?`· ITM for CE / OTM for PE (${distance} step${distance===1?'':'s'})`:`· OTM for CE / ITM for PE (${Math.abs(distance)} step${Math.abs(distance)===1?'':'s'})`;return <option key={strike} value={strike}>{Number(strike).toLocaleString('en-IN')} {label}</option>;})}</select><small>{catalog.spotReference?`Five strikes centered on ${time(catalog.spotReference.timestamp)} GOLDM futures close ₹${catalog.spotReference.price.toLocaleString('en-IN')}.`:catalog.spotMessage||'The current GOLDM futures reference is not available yet.'}</small></label><label>Lots<input type="number" min="1" step="1" value={form.lots} onChange={e=>setValue('lots',e.target.value)} required disabled={liveLocked}/></label><label>Units per lot<input type="number" min="1" step="1" value={form.lotSize} onChange={e=>setValue('lotSize',e.target.value)} required disabled={liveLocked}/><small>{chosen?`SAHI master: ${chosen.lotSize} units`:'Select expiry and strike to load lot size.'}</small></label><label>High · entry premium<input type="number" min="0.01" step="0.01" value={form.high} onChange={e=>setValue('high',e.target.value)} onBlur={()=>setValue('high',fixedPrice(form.high))} required disabled={liveLocked}/></label><label>Low · stop premium<input type="number" min="0.01" step="0.01" value={form.low} onChange={e=>setValue('low',e.target.value)} onBlur={()=>setValue('low',fixedPrice(form.low))} required disabled={liveLocked}/></label>{form.targets.map((target,index)=><label key={index}>{index < 6 ? 'T' + (index + 1) : 'T7 (optional)'}<input type="number" min="0.01" step="0.01" value={target} onChange={e=>setTarget(index,e.target.value)} onBlur={()=>setTarget(index,fixedPrice(target))} required={index<6} disabled={liveLocked}/></label>)}</div>
    <div className="paper-rules"><b>GOLDM READ-ONLY STRATEGY RULES</b><span>This page reads SAHI GOLDM options and applies the saved entry, risk, re-entry, target, and trailing rules to completed 5-minute candles. Entry signals stop at 11:15 pm IST. The monitor only displays suggested actions and market information; it cannot place, modify, or cancel an order.</span></div>{!catalog.archived&&<div className="form-error">{catalog.message||'SAHI GoldM contracts are not available.'}</div>}{!sessionOpen&&<div className="form-error">GoldM monitoring is available from 09:00 until 23:20 IST; no new entry is recommended after 23:15 IST.</div>}{error&&<div className="form-error">{error}</div>}<button className="primary-button" type="submit" disabled={!canStart||liveLocked||apiReadsStopped||!sessionOpen}>{monitorBusy?'Starting…':monitoring?'GOLDM background monitoring active':'Start GOLDM SAHI monitor'} <Activity size={15}/></button>{monitoring&&<button className="table-action" type="button" style={{width:'100%',marginTop:8}} onClick={stopBackgroundMonitor} disabled={monitorBusy}>Stop GOLDM background monitor</button>}{apiReadsStopped&&<div className="paper-footnote" style={{marginTop:8}}>SAHI reads are paused. Resume API reads before starting or continuing signal monitoring.</div>}</form>
    </section><div className="goldm-monitor-right-column"><section className="panel paper-result-panel"><div className="panel-heading"><div><div className="eyebrow">GOLDM · SAHI READ-ONLY MONITOR</div><h2>{monitoring&&!snapshot?"Starting first SAHI refresh":stateLabel}</h2></div><div style={{display:"grid",justifyItems:"end",gap:5,textAlign:"right"}}>{monitoring&&<span className="quiet-label"><span className="tiny-dot green"/>READ ONLY</span>}<span className="quiet-label">Last refresh · {monitorStatus?.lastAttemptAt?new Date(monitorStatus.lastAttemptAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit"}):checkedAt?new Date(checkedAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit"}):"Waiting for first poll"}</span></div></div>{monitorStatus?.statusError&&<div className="form-error">Monitor status request failed · {monitorStatus.statusError}</div>}{monitorStatus?.error&&<div className="form-error">SAHI market-data poll failed · {monitorStatus.error}</div>}{monitorStatus?.state==="STALE"&&!monitorStatus?.error&&<div className="form-error">No successful SAHI market-data response for more than 90 seconds. The chart data is not current; inspect the backend service logs before relying on strategy guidance.</div>}{snapshot?<><div className="paper-summary"><div><span>CE LTP</span><b>{ltp('ce')==null?'—':money(ltp('ce'))}</b></div><div><span>PE LTP</span><b>{ltp('pe')==null?'—':money(ltp('pe'))}</b></div><div><span>BREAK LEG</span><b>{rec.breakSide||'Waiting for full-range break'}</b></div><div><span>BUY LEG</span><b>{rec.entrySide||'—'}</b></div><div><span>ENTRY REFERENCE</span><b>{rec.suggestedEntry!=null?money(rec.suggestedEntry):rec.simulatedEntry!=null?money(rec.simulatedEntry):money(form.high)}</b></div><div><span>STOP / TRAIL</span><b>{rec.suggestedStop!=null?money(rec.suggestedStop):rec.simulatedStop==null?'—':money(rec.simulatedStop)}</b></div>{rec.estimatedRisk!=null&&<div><span>EST. LOSS TO INITIAL STOP</span><b className="negative">{money(rec.estimatedRisk)}</b></div>}{rec.simulatedExit!=null&&<div><span>EXIT REFERENCE</span><b>{money(rec.simulatedExit)}</b></div>}{rec.unrealizedPnl!=null&&<div><span>MODEL P&amp;L · SAHI PRICE</span><b className={rec.unrealizedPnl>=0?'positive':'negative'}>{money(rec.unrealizedPnl)}</b></div>}</div><div className="paper-rules goldm-next-step"><b>STRATEGY MESSAGE</b><span>{rec.nextStep}</span>{rec.suggestedTrigger!=null&&<span>Trigger ₹{money(rec.suggestedTrigger)} · limit ₹{money(rec.suggestedLimit)}</span>}</div><div className="paper-events">{(snapshot.run.events||[]).slice(-10).map((event,index)=><div className="paper-event" key={`${event.timestamp||'x'}-${event.type}-${index}`}><time>{event.timestamp?<><span>{time(event.timestamp)} bar</span><small>close {time(event.timestamp+5*60_000)}</small></>:'—'}</time><b>{event.type.replaceAll('_',' ')}</b><span>{event.message}</span></div>)}</div></>:<div className="empty"><div className="empty-icon"><Activity size={20}/></div><b>{monitorStatus?.error?"SAHI data request failed":monitoring?"First market-data refresh is pending":"Configure GOLDM levels to start monitoring"}</b><span>{monitorStatus?.error?monitorStatus.error:monitoring?<>The backend checks every {goldmPollSeconds(monitorStatus)} seconds during the GOLDM session. “No successful read yet” means the backend has not completed its first successful SAHI market-data response yet. The timeline will add a timestamp and strategy guidance after each successful poll.</>:"SAHI market data only. This page does not place or manage orders."}</span></div>}</section><LiveActivityTimeline title="GOLDM strategy updates · manual SAHI guide" history={goldmTimeline} readOnlyMonitor/></div></div>;
}
createRoot(document.getElementById('root')).render(<App/>);
