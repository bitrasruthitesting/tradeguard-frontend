import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, CalendarDays, Download, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import './niftyTrades.css';

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:4000' : 'https://api.nifty-dashboard.in');
const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const money = value => value == null || !Number.isFinite(Number(value)) ? '—' : `${Number(value) < 0 ? '−' : ''}₹${Math.abs(Number(value)).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const compactMoney = value => value == null || !Number.isFinite(Number(value)) ? '—' : `${Number(value) < 0 ? '−' : ''}₹${Math.abs(Number(value)).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const formatTime = value => value ? new Date(value).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
const formatDate = value => value ? new Date(`${value}T00:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const dataHeaders = () => ({ 'X-App-Data-Key': sessionStorage.getItem('trade-guardian-app-data-key') || '' });

function rangeFor(anchor, period) {
  const [year, month, day] = anchor.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  let start = new Date(date);
  let end = new Date(date);
  if (period === 'week') {
    start.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    end = new Date(start); end.setUTCDate(start.getUTCDate() + 6);
  } else if (period === 'month') {
    start = new Date(Date.UTC(year, month - 1, 1)); end = new Date(Date.UTC(year, month, 0));
  } else if (period === 'quarter') {
    const quarterMonth = Math.floor((month - 1) / 3) * 3;
    start = new Date(Date.UTC(year, quarterMonth, 1)); end = new Date(Date.UTC(year, quarterMonth + 3, 0));
  } else if (period === 'year') {
    start = new Date(Date.UTC(year, 0, 1)); end = new Date(Date.UTC(year, 11, 31));
  }
  const toIso = value => `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}-${String(value.getUTCDate()).padStart(2, '0')}`;
  return { from: toIso(start), to: toIso(end) };
}

function PnlBars({ period, days, matches }) {
  const points = period === 'day'
    ? matches.map((match, index) => ({ label: formatTime(match.exitTime), pnl: match.grossPnl, title: `${match.symbol} · ${match.quantity} units · ${money(match.grossPnl)}`, key: `${match.exitOrderId}-${index}` }))
    : days.map(day => ({ label: day.date.slice(5), pnl: day.realizedPnl, title: `${formatDate(day.date)} · ${money(day.realizedPnl)}`, key: day.date }));
  if (!points.length) return <div className="nifty-chart-empty">Realized P&amp;L will appear after SAHI reports filled entry and exit orders.</div>;
  const width = 900; const height = 230; const baseline = 146; const chartHeight = 105; const max = Math.max(1, ...points.map(point => Math.abs(point.pnl)));
  const step = width / points.length; const barWidth = Math.max(2, Math.min(28, step * .62));
  return <div className="nifty-chart-wrap"><svg className="nifty-pnl-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Gross realized NIFTY P and L chart">
    <line x1="0" x2={width} y1={baseline} y2={baseline} className="nifty-chart-zero"/>
    {points.map((point, index) => {
      const barHeight = Math.max(2, Math.abs(point.pnl) / max * chartHeight);
      const positive = point.pnl >= 0;
      const x = index * step + (step - barWidth) / 2;
      const y = positive ? baseline - barHeight : baseline;
      return <g key={point.key}><title>{point.title}</title><rect x={x} y={y} width={barWidth} height={barHeight} rx="2" className={positive ? 'nifty-chart-positive' : 'nifty-chart-negative'}/>{(points.length <= 14 || index === 0 || index === points.length - 1) && <text x={index * step + step / 2} y="204" textAnchor="middle" className="nifty-chart-label">{point.label}</text>}</g>;
    })}
  </svg></div>;
}

function NiftyTrades() {
  const [period, setPeriod] = useState('day');
  const [anchor, setAnchor] = useState(todayIST);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const range = useMemo(() => rangeFor(anchor, period), [anchor, period]);

  const load = useCallback(async signal => {
    setBusy(true); setError('');
    try {
      const query = new URLSearchParams(range);
      const response = await fetch(`${API}/api/storage/nifty-trades?${query}`, { headers: dataHeaders(), credentials: 'include', signal });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `NIFTY order history request failed (HTTP ${response.status}).`);
      setData(body);
    } catch (cause) {
      if (cause.name !== 'AbortError') setError(cause.message);
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, [range.from, range.to]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    const refresh = setInterval(() => load(), 60_000);
    return () => { controller.abort(); clearInterval(refresh); };
  }, [load]);

  const downloadCsv = () => {
    const rows = data?.orders || [];
    const columns = ['date', 'orderTime', 'orderId', 'symbol', 'side', 'status', 'qty', 'filledQty', 'avgPriceInr', 'realizedQty', 'realizedPnl', 'orderPriceInr', 'triggerPriceInr', 'orderType', 'product', 'exchangeSegment', 'exchangeOrderId', 'validity', 'rejectionReason', 'snapshots', 'rawOrder'];
    const quote = value => `"${String(value != null && typeof value === 'object' ? JSON.stringify(value) : value ?? '').replaceAll('"', '""')}"`;
    const csv = [columns.join(','), ...rows.map(row => columns.map(key => quote(row[key])).join(','))].join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `nifty-orders-${range.from}-to-${range.to}.csv`; link.click(); URL.revokeObjectURL(url);
  };

  const summary = data?.summary || {};
  const days = data?.days || [];
  const matches = data?.matches || [];
  const ordersByDate = useMemo(() => {
    const result = new Map();
    for (const order of data?.orders || []) {
      if (!result.has(order.date)) result.set(order.date, []);
      result.get(order.date).push(order);
    }
    return [...result.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [data?.orders]);

  return <section className="nifty-ledger-page">
    <div className="nifty-ledger-heading"><div><div className="eyebrow">LIVE ORDER JOURNAL · NIFTY</div><h1>Trades &amp; performance</h1><p>SAHI order records are saved to MongoDB as the broker order book is polled. Choose a date range to review executions, outcomes, and current exposure.</p></div><div className="nifty-ledger-actions"><button className="table-action" type="button" onClick={downloadCsv} disabled={!data?.orders?.length}><Download size={14}/> Export CSV</button><button className="table-action" type="button" onClick={() => load()} disabled={busy}><RefreshCw size={14} className={busy ? 'nifty-spin' : ''}/> Refresh</button></div></div>

    <section className="panel nifty-ledger-filters"><label><span>PERIOD</span><select value={period} onChange={event => setPeriod(event.target.value)}><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option><option value="quarter">Quarter</option><option value="year">Year</option></select></label><label><span>ANCHOR DATE</span><div className="nifty-date-input"><CalendarDays size={15}/><input type="date" value={anchor} max={todayIST()} onChange={event => setAnchor(event.target.value || todayIST())}/></div></label><div className="nifty-range-note">Showing {formatDate(range.from)}{range.from !== range.to ? ` – ${formatDate(range.to)}` : ''} · India time</div></section>

    {error && <div className="nifty-ledger-error"><b>Could not load NIFTY history</b><span>{error}</span>{/APP_DATA_KEY|database access key/i.test(error) && <span>Use the Data access button in the top bar to enter the database key configured on the backend.</span>}</div>}

    {data?.saveWarning && <div className="nifty-ledger-warning">Live order polling is active, but the latest order snapshot could not be saved: {data.saveWarning}</div>}

    <section className="nifty-stat-grid">
      <article className="nifty-stat-card"><span>GROSS REALIZED P&amp;L</span><b className={(summary.realizedPnl || 0) >= 0 ? 'positive' : 'negative'}>{money(summary.realizedPnl)}</b><small>FIFO estimate from filled SAHI orders</small></article>
      <article className="nifty-stat-card"><span>WIN RATE</span><b>{summary.winRate == null ? '—' : `${summary.winRate.toFixed(1)}%`}</b><small>{summary.wins || 0} wins · {summary.losses || 0} losses</small></article>
      <article className="nifty-stat-card"><span>ORDERS / FILLS</span><b>{summary.orderCount || 0} <small>/ {summary.filledOrders || 0}</small></b><small>{(summary.filledQty || 0).toLocaleString('en-IN')} units filled</small></article>
      <article className="nifty-stat-card"><span>PROFIT FACTOR</span><b>{summary.profitFactor == null ? '—' : Number(summary.profitFactor).toFixed(2)}</b><small>{summary.closedTrades || 0} matched round trips</small></article>
      <article className="nifty-stat-card"><span>AVERAGE WIN</span><b className="positive">{money(summary.averageWin)}</b><small>Gross per winning FIFO match</small></article>
      <article className="nifty-stat-card"><span>AVERAGE LOSS</span><b className="negative">{money(summary.averageLoss)}</b><small>Gross per losing FIFO match</small></article>
      <article className="nifty-stat-card"><span>WORKING / CANCELLED</span><b>{summary.openOrders || 0} <small>/ {summary.cancelledOrRejected || 0}</small></b><small>Pending orders / cancelled or rejected</small></article>
    </section>

    <section className="panel nifty-chart-panel"><div className="panel-heading"><div><div className="eyebrow">PERIOD PERFORMANCE</div><h2>Realized P&amp;L</h2></div><span className="quiet-label">{period === 'day' ? 'Closed FIFO matches' : 'Daily totals'}</span></div><PnlBars period={period} days={days} matches={matches}/><div className="nifty-pnl-note">Estimated gross P&amp;L uses SAHI filled quantity and average fill price, matched FIFO by symbol. Brokerage, taxes, and slippage are excluded unless reflected in the broker’s fill fields.</div></section>

    {Boolean(data?.currentPositions?.length) && <section className="panel nifty-open-positions"><div className="panel-heading"><div><div className="eyebrow">LIVE EXPOSURE · SAHI</div><h2>Open NIFTY positions</h2></div></div><div className="nifty-open-grid">{data.currentPositions.map((position, index) => <article key={`${position.symbol}-${index}`}><b>{position.symbol}</b><span>{position.quantity} units · {position.product || 'product unknown'}</span><span>Entry {money(position.entryPrice)} · LTP {money(position.lastPrice)}</span><strong className={position.openPnl == null ? '' : position.openPnl >= 0 ? 'positive' : 'negative'}>Open P&amp;L {money(position.openPnl)}</strong><span>SAHI realized today {money(position.brokerRealizedPnl)}</span></article>)}</div></section>}

    {days.length > 1 && <section className="panel nifty-day-summary"><div className="panel-heading"><div><div className="eyebrow">SESSION BREAKDOWN</div><h2>Daily results</h2></div></div><div className="nifty-table-scroll"><table><thead><tr><th>DATE</th><th>ORDERS</th><th>FILLED UNITS</th><th>ROUND TRIPS</th><th>WIN RATE</th><th>GROSS P&amp;L</th></tr></thead><tbody>{days.slice().reverse().map(day => <tr key={day.date}><td>{formatDate(day.date)}</td><td>{day.orderCount}</td><td>{day.filledQty.toLocaleString('en-IN')}</td><td>{day.closedTrades}</td><td>{day.closedTrades ? `${((day.wins / day.closedTrades) * 100).toFixed(1)}%` : '—'}</td><td className={day.realizedPnl >= 0 ? 'positive' : 'negative'}>{money(day.realizedPnl)}</td></tr>)}</tbody></table></div></section>}

    <section className="panel nifty-order-history"><div className="panel-heading"><div><div className="eyebrow">SAVED SAHI ORDER HISTORY</div><h2>Orders by trading day</h2></div><span className="quiet-label">{busy ? 'Syncing…' : `${summary.orderCount || 0} orders`}</span></div>
      {!ordersByDate.length ? <div className="nifty-ledger-empty"><Activity size={20}/><b>No saved NIFTY orders in this period</b><span>The ledger starts collecting broker orders after the backend with this feature is deployed. It cannot recover older order history unless SAHI returns it again in its current order book.</span></div> : ordersByDate.map(([date, orders]) => {
        const day = days.find(item => item.date === date);
        return <section className="nifty-order-day" key={date}><div className="nifty-order-day-heading"><div><CalendarDays size={15}/><b>{formatDate(date)}</b><span>{orders.length} orders · {day?.filledQty || 0} filled units</span></div><strong className={(day?.realizedPnl || 0) >= 0 ? 'positive' : 'negative'}>{money(day?.realizedPnl || 0)}</strong></div>
          <div className="nifty-table-scroll"><table><thead><tr><th>ORDER TIME</th><th>CONTRACT</th><th>SIDE</th><th>STATUS</th><th>FILLED / QTY</th><th>AVG. FILL</th><th>REALIZED P&amp;L</th><th>LIMIT / STOP</th><th>TYPE · PRODUCT</th><th>ORDER ID</th></tr></thead><tbody>{orders.slice().sort((a, b) => String(a.orderTime).localeCompare(String(b.orderTime))).map(order => <tr key={order.orderId}><td>{formatTime(order.orderTime)}</td><td className="nifty-symbol">{order.symbol}</td><td className={order.side === 'B' || order.side === 'BUY' ? 'positive' : 'negative'}>{order.side === 'B' ? 'BUY' : order.side === 'S' ? 'SELL' : order.side}</td><td><span className={`nifty-status ${/REJECT|CANCEL|EXPIRE/.test(order.status) ? 'bad' : (Number(order.filledQty) > 0 ? 'filled' : '')}`}>{order.status}</span></td><td>{order.filledQty} / {order.qty}</td><td>{money(order.avgPriceInr)}</td><td className={Number(order.realizedPnl || 0) >= 0 ? 'positive' : 'negative'}>{Number(order.realizedQty) > 0 ? money(order.realizedPnl) : '—'}</td><td>{order.triggerPriceInr != null ? `Trig ${money(order.triggerPriceInr)}` : money(order.orderPriceInr)}</td><td>{order.orderType || '—'} · {order.product || '—'}</td><td><details className="nifty-order-details"><summary>{order.orderId}</summary><div className="nifty-raw-details"><span>Exchange {order.exchangeSegment || '—'} · Exchange order {order.exchangeOrderId || '—'} · Validity {order.validity || '—'}</span>{order.rejectionReason && <b>Reason: {order.rejectionReason}</b>}{order.snapshots?.length > 0 && <div className="nifty-order-snapshots"><b>Broker status / fill history</b>{order.snapshots.map((item, snapshotIndex) => <span key={`${item.capturedAt}-${snapshotIndex}`}>{formatTime(item.capturedAt)} · {item.status} · {item.filledQty} filled · avg {money(item.avgPriceInr)}</span>)}</div>}<pre>{JSON.stringify(order.rawOrder || {}, null, 2)}</pre></div></details></td></tr>)}</tbody></table></div>
        </section>;
      })}
    </section>
    <p className="nifty-ledger-footnote">Historical rows are retained in the dedicated MongoDB <code>nifty_order_ledger</code> collection. SAHI order history is polled by the backend; the app only stores the order details SAHI returns. Use broker statements for official realized P&amp;L and charges.</p>
  </section>;
}

export default NiftyTrades;
