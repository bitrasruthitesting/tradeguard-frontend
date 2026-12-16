import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import './sahiStatistics.css';

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:4000' : 'https://api.nifty-dashboard.in');
const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const money = value => value == null || !Number.isFinite(Number(value)) ? '—' : `${Number(value) < 0 ? '−' : ''}₹${Math.abs(Number(value)).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const dateLabel = value => value ? new Date(`${value}T00:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const timeLabel = value => value ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
const plusDays = (date, count) => { const result = new Date(`${date}T00:00:00Z`); result.setUTCDate(result.getUTCDate() + count); return result.toISOString().slice(0, 10); };
const mondayOf = date => { const day = new Date(`${date}T00:00:00Z`).getUTCDay(); return plusDays(date, -((day + 6) % 7)); };
const monthOf = date => `${date.slice(0, 7)}-01`;
const ORDER_PAGE_SIZE = 10;
const orderStatus = order => String(order.status || 'UNKNOWN').replaceAll('_', ' ');
const sideLabel = side => ['B', 'BUY'].includes(String(side).toUpperCase()) ? 'BUY' : ['S', 'SELL'].includes(String(side).toUpperCase()) ? 'SELL' : side || '—';

function aggregateDays(days, grain) {
  const grouped = new Map();
  for (const day of days) {
    const key = grain === 'day' ? day.date : grain === 'week' ? mondayOf(day.date) : monthOf(day.date);
    const item = grouped.get(key) || { key, pnl: 0, closedTrades: 0, orders: 0, wins: 0, losses: 0 };
    item.pnl += Number(day.realizedPnl) || 0;
    item.closedTrades += Number(day.closedTrades) || 0;
    item.orders += Number(day.orderCount) || 0;
    item.wins += Number(day.wins) || 0;
    item.losses += Number(day.losses) || 0;
    grouped.set(key, item);
  }
  return [...grouped.values()].sort((a, b) => a.key.localeCompare(b.key));
}

function PnlBars({ data, grain }) {
  if (!data.length) return <div className="stats-empty"><Activity size={19}/><b>No closed trades in this period</b><span>Gross realized P&amp;L will appear after SAHI reports filled buy and sell orders.</span></div>;
  const max = Math.max(1, ...data.map(item => Math.abs(item.pnl)));
  return <div className="stats-bars" role="img" aria-label={`Gross realized P and L by ${grain}`}>
    {data.slice(-24).map(item => <div className="stats-bar-item" key={item.key} title={`${dateLabel(item.key)} · ${money(item.pnl)} · ${item.closedTrades} closed trades`}>
      <div className="stats-bar-value">{money(item.pnl)}</div>
      <div className="stats-bar-track"><i className={item.pnl >= 0 ? 'up' : 'down'} style={{ width: `${Math.max(2, Math.abs(item.pnl) / max * 100)}%` }}/></div>
      <small>{grain === 'month' ? new Date(`${item.key}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' }) : grain === 'week' ? dateLabel(item.key).replace(/, \d{4}$/, '') : dateLabel(item.key).replace(/, \d{4}$/, '')}</small>
    </div>)}
  </div>;
}

export default function SahiStatistics() {
  const [market, setMarket] = useState('ALL');
  const [grain, setGrain] = useState('day');
  const [daysBack, setDaysBack] = useState('365');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [orderPage, setOrderPage] = useState(1);
  const today = todayIST();
  const from = plusDays(today, -Number(daysBack));

  const refresh = useCallback(async (signal) => {
    setBusy(true); setError('');
    try {
      const query = new URLSearchParams({ from, to: today, market });
      const response = await fetch(`${API}/api/storage/sahi-trades?${query}`, { credentials: 'include', headers: { 'X-App-CSRF': sessionStorage.getItem('tg-csrf-token') || '' }, cache: 'no-store', signal });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `SAHI statistics request failed (HTTP ${response.status}).`);
      setData(body);
    } catch (cause) {
      if (cause.name !== 'AbortError') setError(cause.message || 'Could not load SAHI order statistics.');
    } finally { if (!signal?.aborted) setBusy(false); }
  }, [from, today, market]);

  useEffect(() => {
    const controller = new AbortController();
    refresh(controller.signal);
    const timer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 60000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [refresh]);

  const summary = data?.summary || {};
  const days = data?.days || [];
  const matches = data?.matches || [];
  const todayPnl = days.filter(item => item.date === today).reduce((sum, item) => sum + Number(item.realizedPnl || 0), 0);
  const weekStart = mondayOf(today);
  const weekPnl = days.filter(item => item.date >= weekStart && item.date <= today).reduce((sum, item) => sum + Number(item.realizedPnl || 0), 0);
  const monthStart = monthOf(today);
  const monthPnl = days.filter(item => item.date >= monthStart && item.date <= today).reduce((sum, item) => sum + Number(item.realizedPnl || 0), 0);
  const openPositions = data?.currentPositions || [];
  const openOrders = data?.openOrders || [];
  const openPnl = openPositions.some(item => item.openPnl == null) ? null : openPositions.reduce((sum, item) => sum + Number(item.openPnl || 0), 0);
  const chartData = useMemo(() => aggregateDays(days, grain), [days, grain]);
  const dailyRows = days.slice().sort((a, b) => b.date.localeCompare(a.date));
  const realizedByOrder = new Map();
  for (const match of matches) {
    const item = realizedByOrder.get(match.exitOrderId) || { pnl: 0, quantity: 0 };
    item.pnl += Number(match.grossPnl) || 0;
    item.quantity += Number(match.quantity) || 0;
    realizedByOrder.set(match.exitOrderId, item);
  }
  const recentOrders = (data?.orders || []).map(order => ({ ...order, realizedPnl: realizedByOrder.get(order.orderId)?.pnl || 0, realizedQty: realizedByOrder.get(order.orderId)?.quantity || 0 }));
  const orderPageCount = Math.max(1, Math.ceil(recentOrders.length / ORDER_PAGE_SIZE));
  const activeOrderPage = Math.min(orderPage, orderPageCount);
  const visibleOrders = recentOrders.slice((activeOrderPage - 1) * ORDER_PAGE_SIZE, activeOrderPage * ORDER_PAGE_SIZE);
  const bestDay = days.length ? days.reduce((best, item) => Number(item.realizedPnl) > Number(best.realizedPnl) ? item : best, days[0]) : null;
  const worstDay = days.length ? days.reduce((worst, item) => Number(item.realizedPnl) < Number(worst.realizedPnl) ? item : worst, days[0]) : null;

  useEffect(() => { setOrderPage(1); }, [market, daysBack]);

  return <div className="sahi-stats-page">
    <div className="sahi-stats-heading">
      <div><div className="eyebrow">SAHI · NIFTY + GOLDM</div><h1>Trading statistics</h1><p>Order fills, estimated gross realized P&amp;L, open exposure and performance by day, week and month.</p></div>
      <div className="sahi-stats-controls">
        <label><span>MARKET</span><select value={market} onChange={event => setMarket(event.target.value)}><option value="ALL">NIFTY + GOLDM</option><option value="NIFTY">NIFTY</option><option value="GOLDM">GOLDM</option></select></label>
        <label><span>HISTORY</span><select value={daysBack} onChange={event => setDaysBack(event.target.value)}><option value="30">30 days</option><option value="90">90 days</option><option value="365">12 months</option></select></label>
        <button className="table-action" type="button" onClick={() => refresh()} disabled={busy}><RefreshCw size={14} className={busy ? 'stats-spin' : ''}/> Refresh SAHI</button>
      </div>
    </div>
    {error && <div className="nifty-ledger-error"><b>Could not load SAHI statistics</b><span>{error}</span></div>}
    {data?.orderReadError && <div className="nifty-ledger-error"><b>SAHI order book could not be refreshed</b><span>{data.orderReadError}</span><span>Last attempt: {timeLabel(data.lastOrderAttempt)}. The order count below may be stale; use Refresh SAHI after checking the connection.</span></div>}
    {data?.saveWarning && <div className="nifty-ledger-warning">SAHI order history is available, but a recent snapshot could not be saved: {data.saveWarning}</div>}
    <div className="sahi-stats-meta">{data?.dataAvailableSince ? `Saved order history available from ${dateLabel(data.dataAvailableSince)}` : data?.orderReadError ? 'SAHI order history is unconfirmed until the read succeeds' : 'No matching SAHI orders in the saved history for this range'} · Last order-book read {timeLabel(data?.lastOrderSync)} · Last attempt {timeLabel(data?.lastOrderAttempt)} · Auto refresh every minute</div>

    <section className="stats-kpi-grid">
      <article className="stats-kpi"><span>TODAY · CLOSED P&amp;L</span><b className={todayPnl >= 0 ? 'positive' : 'negative'}>{money(todayPnl)}</b><small>Matched SAHI fills · gross</small></article>
      <article className="stats-kpi"><span>THIS WEEK · CLOSED P&amp;L</span><b className={weekPnl >= 0 ? 'positive' : 'negative'}>{money(weekPnl)}</b><small>Since Monday · gross</small></article>
      <article className="stats-kpi"><span>THIS MONTH · CLOSED P&amp;L</span><b className={monthPnl >= 0 ? 'positive' : 'negative'}>{money(monthPnl)}</b><small>Month to date · gross</small></article>
      <article className="stats-kpi"><span>OPEN P&amp;L · BROKER MTM</span><b className={openPnl == null ? '' : openPnl >= 0 ? 'positive' : 'negative'}>{money(openPnl)}</b><small>{openPositions.length} open position{openPositions.length === 1 ? '' : 's'}</small></article>
    </section>
    <section className="stats-kpi-grid stats-kpi-grid-secondary">
      <article className="stats-kpi"><span>CLOSED TRADES</span><b>{summary.closedTrades ?? 0}</b><small>{summary.wins ?? 0} wins · {summary.losses ?? 0} losses</small></article>
      <article className="stats-kpi"><span>WIN RATE</span><b>{summary.winRate == null ? '—' : `${Number(summary.winRate).toFixed(1)}%`}</b><small>Based on matched completed fills</small></article>
      <article className="stats-kpi"><span>PROFIT FACTOR</span><b>{summary.profitFactor == null ? '—' : Number(summary.profitFactor).toFixed(2)}</b><small>Gross wins ÷ gross losses</small></article>
      <article className="stats-kpi"><span>ORDERS · OPEN NOW</span><b>{summary.orderCount ?? 0} · {openOrders.length}</b><small>{summary.filledOrders ?? 0} with fills · {summary.cancelledOrRejected ?? 0} cancelled/rejected</small></article>
    </section>
    <section className="stats-kpi-grid stats-kpi-grid-secondary">
      <article className="stats-kpi"><span>AVERAGE WIN</span><b className="positive">{money(summary.averageWin)}</b><small>Per winning matched close</small></article>
      <article className="stats-kpi"><span>AVERAGE LOSS</span><b className="negative">{money(summary.averageLoss)}</b><small>Per losing matched close</small></article>
      <article className="stats-kpi"><span>BEST SESSION</span><b className="positive">{money(bestDay?.realizedPnl)}</b><small>{bestDay ? dateLabel(bestDay.date) : 'No closed trades yet'}</small></article>
      <article className="stats-kpi"><span>WORST SESSION</span><b className="negative">{money(worstDay?.realizedPnl)}</b><small>{worstDay ? dateLabel(worstDay.date) : 'No closed trades yet'}</small></article>
    </section>

    <section className="panel stats-panel">
      <div className="panel-heading"><div><div className="eyebrow">REALIZED PERFORMANCE</div><h2>Closed-trade P&amp;L</h2></div><div className="stats-grain-tabs">{[['day','Daily'],['week','Weekly'],['month','Monthly']].map(([value,label])=><button type="button" key={value} className={grain === value ? 'selected' : ''} onClick={() => setGrain(value)}>{label}</button>)}</div></div>
      <PnlBars data={chartData} grain={grain}/>
      <div className="stats-small-note">Gross P&amp;L is estimated by matching SAHI filled buy/sell quantities at average fill prices. It excludes brokerage, taxes and other charges.</div>
    </section>

    <div className="stats-detail-grid">
      <section className="panel stats-panel"><div className="panel-heading"><div><div className="eyebrow">CURRENT SAHI EXPOSURE</div><h2>Open positions · {openPositions.length}</h2></div></div>
        {openPositions.length ? <div className="stats-table-scroll stats-exposure-table-scroll"><table className="stats-exposure-table"><thead><tr><th>MARKET</th><th>CONTRACT</th><th>NET QTY</th><th>AVG FILL</th><th>LAST PRICE</th><th>OPEN P&amp;L</th></tr></thead><tbody>{openPositions.map((row,index)=><tr key={`${row.market}:${row.symbol}:${index}`}><td data-label="Market">{row.market}</td><td data-label="Contract">{row.symbol}</td><td data-label="Net qty">{row.quantity}</td><td data-label="Avg fill">{money(row.entryPrice)}</td><td data-label="Last price">{money(row.lastPrice)}</td><td data-label="Open P&amp;L" className={row.openPnl == null ? '' : row.openPnl >= 0 ? 'positive' : 'negative'}>{money(row.openPnl)}</td></tr>)}</tbody></table></div> : <div className="stats-empty"><b>No open NIFTY or GOLDM position</b><span>Positions are read from your current SAHI account snapshot.</span></div>}
        <h3 className="stats-subheading">Pending orders · {openOrders.length}</h3>
        {openOrders.length ? <div className="stats-order-list">{openOrders.slice(0,10).map((row,index)=><article key={row.order_id || index}><time>{orderStatus(row)}</time><b>{row.symbol || row.trading_symbol || 'SAHI order'}</b><span>{sideLabel(row.txn_type || row.transaction_type)} · {row.filled_qty ?? 0}/{row.qty ?? row.quantity ?? '—'} filled · {row.order_id || ''}</span></article>)}</div> : <div className="stats-muted">No pending orders in the latest SAHI order book.</div>}
      </section>
      <section className="panel stats-panel"><div className="panel-heading"><div><div className="eyebrow">RECENT SESSIONS</div><h2>Daily results</h2></div></div>
        {dailyRows.length ? <div className="stats-table-scroll stats-daily-table-scroll"><table><thead><tr><th>DATE</th><th>ORDERS</th><th>FILLED QTY</th><th>CLOSED TRADES</th><th>W / L</th><th>GROSS P&amp;L</th></tr></thead><tbody>{dailyRows.map(day=><tr key={day.date}><td>{dateLabel(day.date)}</td><td>{day.orderCount}</td><td>{day.filledQty}</td><td>{day.closedTrades}</td><td>{day.wins} / {day.losses}</td><td className={day.realizedPnl >= 0 ? 'positive' : 'negative'}>{money(day.realizedPnl)}</td></tr>)}</tbody></table></div> : <div className="stats-empty"><b>No saved sessions yet</b><span>SAHI order polling will build this history from the time the ledger is enabled.</span></div>}
      </section>
    </div>

    <section className="panel stats-panel"><div className="panel-heading"><div><div className="eyebrow">SAHI ORDER BOOK · SAVED HISTORY</div><h2>Orders and fills · {recentOrders.length}</h2></div></div>
      {recentOrders.length ? <><div className="stats-table-scroll"><table><thead><tr><th>TIME</th><th>MARKET</th><th>CONTRACT</th><th>SIDE</th><th>STATUS</th><th>FILLED / QTY</th><th>AVG FILL</th><th>REALIZED GROSS</th><th>ORDER ID</th></tr></thead><tbody>{visibleOrders.map((order,index)=><tr key={order.orderId || index}><td>{timeLabel(order.orderTime)}</td><td>{order.market || (order.symbol?.startsWith('GOLDM') ? 'GOLDM' : 'NIFTY')}</td><td>{order.symbol}</td><td>{sideLabel(order.side)}</td><td><span className={`stats-order-status ${/REJECT|CANCEL|EXPIRE/i.test(order.status) ? 'bad' : Number(order.filledQty) > 0 ? 'filled' : ''}`}>{order.status}</span></td><td>{order.filledQty} / {order.qty}</td><td>{money(order.avgPriceInr)}</td><td className={Number(order.realizedPnl || 0) >= 0 ? 'positive' : 'negative'}>{Number(order.realizedQty) ? money(order.realizedPnl) : '—'}</td><td>{order.orderId}</td></tr>)}</tbody></table></div><div className="stats-pagination"><button type="button" onClick={() => setOrderPage(page => Math.max(1, page - 1))} disabled={activeOrderPage <= 1}>Previous</button><span>Page {activeOrderPage} of {orderPageCount} · {recentOrders.length} orders</span><button type="button" onClick={() => setOrderPage(page => Math.min(orderPageCount, page + 1))} disabled={activeOrderPage >= orderPageCount}>Next</button></div></> : <div className="stats-empty"><b>{data?.orderReadError ? 'Unable to confirm SAHI orders' : 'No matching orders found'}</b><span>{data?.orderReadError ? 'The broker read failed, so this empty result is not proof that your account has no orders.' : `SAHI currently returns today’s order book. Older NIFTY/GOLDM orders appear here only if the app saved them to its history while they were available. Last successful read: ${timeLabel(data?.lastOrderSync)}.`}</span></div>}
      <div className="stats-small-note">History shown from {dateLabel(from)} to {dateLabel(today)}{busy ? ' · refreshing…' : ''}. Closed P&amp;L is gross and estimated from fills; use SAHI statements for official net P&amp;L and charges.</div>
    </section>
  </div>;
}
