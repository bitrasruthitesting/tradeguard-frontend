import React, { useEffect, useState } from "react";
import "./niftyScalper.css";

interface Props {
  request: (path: string, init?: RequestInit) => Promise<any>;
  csrfHeaders: () => Record<string, string>;
  todayIST: () => string;
  strikeWindow: (contracts: any[], expiry: string, atmReference: number | null) => { rows: any[]; atmStrike: number | null };
  strikeLabel: (item: any, window: any) => string;
}

const money = (v: unknown) =>
  v == null || !Number.isFinite(Number(v))
    ? "—"
    : `${Number(v) < 0 ? "−" : ""}₹${Math.abs(Number(v)).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const signedMoney = (v: unknown) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  return `${n > 0 ? "+" : ""}${money(n)}`;
};
const fmtTime = (ms: number | null | undefined) =>
  ms
    ? new Date(ms).toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "—";
const fmtDateShort = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(`${iso}T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
  });
};
const fmtDateFull = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(`${iso}T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const TF_PRESETS: Record<"5m" | "1m", Record<string, number>> = {
  "5m": {
    stopLossPts: 7,
    breakevenPts: 8,
    breakevenOffsetPts: 1,
    targetPts: 0,
    adverseFlipPts: 5,
    timeStopMinutes: 10,
    minVolRatio: 1.35,
    maxTradesPerDay: 5,
    parentFlipPts: 15,
  },
  "1m": {
    stopLossPts: 6,
    breakevenPts: 7,
    breakevenOffsetPts: 1,
    targetPts: 0,
    adverseFlipPts: 5,
    timeStopMinutes: 5,
    minVolRatio: 1.35,
    maxTradesPerDay: 6,
    parentFlipPts: 12,
  },
};
const autoChargesForLots = (lots: number) => Math.round(50 + Math.max(1, lots || 1) * 22);

const DEFAULT_RISK_SETTINGS = {
  scalperMaxLossPerLotInr: 1200,
  scalperProfitFloorPerLotInr: 1500,
  scalperProfitFloorPct: 0.5,
  scalperMaxConsecutiveLosses: 3,
  scalperMinAutoMaxLossInr: 2000,
};

const DEFAULT_CFG = {
  candleSize: "5m",
  lots: 1,
  ...TF_PRESETS["5m"],
  breakoutLookback: 3,
  maxSpreadPts: 1.0,
  maxConsecutiveLosses: 3,
  maxDailyLossInr: 0,
  profitFloorActivationInr: 0,
  profitFloorPct: 0.5,
  roundTripChargesPerTradeInr: 0,
  useParentIndex: true,
  autoTune: true,
  usePatterns: true,
  enableRollover: true,
  maxRolloversPerDay: 2,
  useBreakoutCandleSl: false,
};

export default function NiftyScalper({
  request,
  csrfHeaders,
  todayIST,
  strikeWindow,
  strikeLabel,
}: Props) {
  const [tab, setTab] = useState<"live" | "backtest" | "lab">("live");
  const [d10Cfg, setD10Cfg] = useState({
    lots: 1,
    stopLossPts: 7,
    breakevenPts: 8,
    targetPts: 0,
    maxTradesPerDay: 4,
    roundTripChargesPerTradeInr: 0,
  });
  const [d10Result, setD10Result] = useState<any>(null);
  const [d10Busy, setD10Busy] = useState(false);
  const [labCfg, setLabCfg] = useState({
    lots: 1,
    stopLossPts: 7,
    breakevenPts: 8,
    targetPts: 0,
    maxTradesPerDay: 4,
    s1TargetPts: 15,
    s1MinSlPts: 15,
    roundTripChargesPerTradeInr: 0,
  });
  const [labResult, setLabResult] = useState<any>(null);
  const [labBusy, setLabBusy] = useState(false);
  const [expandedStrat, setExpandedStrat] = useState<string>("");
  const [s1Cfg, setS1Cfg] = useState({
    lots: 1,
    targetPts: 15,
    minSlPts: 15,
    largeCandlePts: 50,
    maxTradesPerDay: 3,
    minBodyRatio: 0.45,
    roundTripChargesPerTradeInr: 0,
  });
  const [s1Result, setS1Result] = useState<any>(null);
  const [s1Busy, setS1Busy] = useState(false);
  const [date, setDate] = useState(todayIST());
  const [catalog, setCatalog] = useState<any>(null);
  const [expiry, setExpiry] = useState("");
  const [strike, setStrike] = useState("");
  const [cfg, setCfg] = useState<any>(DEFAULT_CFG);
  const [armKey, setArmKey] = useState("");
  const [dynamicStrike, setDynamicStrike] = useState(true);
  const [recommendation, setRecommendation] = useState<any>(null);
  const [liveStatus, setLiveStatus] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [btResult, setBtResult] = useState<any>(null);
  const [btBusy, setBtBusy] = useState(false);
  const [lookbackDays, setLookbackDays] = useState(5);
  const [selectedMonth, setSelectedMonth] = useState(() => todayIST().slice(0, 7));
  const [rangeFromDate, setRangeFromDate] = useState(() => {
    const d = new Date(`${todayIST()}T12:00:00+05:30`);
    d.setUTCDate(d.getUTCDate() - 6);
    return d.toISOString().slice(0, 10);
  });
  const [rangeToDate, setRangeToDate] = useState(todayIST());
  const [expResult, setExpResult] = useState<any>(null);

  const monthToRange = (ym: string) => {
    const [y, m] = String(ym || "").split("-").map(Number);
    if (!y || !m) return null;
    const from = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-01`;
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const rawTo = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    const today = todayIST();
    return { from, to: rawTo > today ? today : rawTo };
  };
  const [expBusy, setExpBusy] = useState(false);
  const [expandedDay, setExpandedDay] = useState<string>("");
  const [savedReports, setSavedReports] = useState<any[]>([]);
  const [selectedReportIds, setSelectedReportIds] = useState<string[]>([]);
  const [reportsBusy, setReportsBusy] = useState(false);
  const [riskDefaults, setRiskDefaults] = useState<any>(DEFAULT_RISK_SETTINGS);

  const autoMaxLossForLots = (lots: number) =>
    Math.max(
      Number(riskDefaults?.scalperMinAutoMaxLossInr || 2000),
      Math.max(1, lots || 1) * Number(riskDefaults?.scalperMaxLossPerLotInr || 1200),
    );

  useEffect(() => {
    request("/api/settings/risk")
      .then((res) => {
        if (res?.defaults) {
          setRiskDefaults(res.defaults);
          setCfg((prev: any) => ({
            ...prev,
            maxConsecutiveLosses: res.defaults.scalperMaxConsecutiveLosses ?? prev.maxConsecutiveLosses,
            profitFloorPct: res.defaults.scalperProfitFloorPct ?? prev.profitFloorPct,
          }));
        }
      })
      .catch(() => {});
  }, []);

  const loadSavedReports = async (kind: "SCALPER_DONCHIAN10" | "SCALPER_LAB") => {
    try {
      const data = await request(`/api/reports?kind=${kind}&limit=20`);
      setSavedReports(data.reports || []);
    } catch {
      setSavedReports([]);
    }
  };

  const openSavedReport = async (id: string, kind: "SCALPER_DONCHIAN10" | "SCALPER_LAB") => {
    setErr("");
    try {
      const data = await request(`/api/reports/${encodeURIComponent(id)}`);
      const payload = { ...(data.report?.result || {}), cached: true, reportId: data.report?.id, savedAt: data.report?.createdAt };
      if (kind === "SCALPER_LAB") {
        setLabResult(payload);
        setExpandedStrat("");
      } else {
        setD10Result(payload);
        setExpandedDay("");
      }
    } catch (e: any) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    setSelectedReportIds([]);
    if (tab === "backtest") void loadSavedReports("SCALPER_DONCHIAN10");
    else if (tab === "lab") void loadSavedReports("SCALPER_LAB");
  }, [tab]);

  const toggleReportSelect = (id: string) => {
    setSelectedReportIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const deleteOneReport = async (id: string, kind: "SCALPER_DONCHIAN10" | "SCALPER_LAB") => {
    if (!window.confirm("Delete this saved report from MongoDB?")) return;
    setReportsBusy(true);
    setErr("");
    try {
      await request(`/api/reports/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: csrfHeaders(),
      });
      setSelectedReportIds((prev) => prev.filter((x) => x !== id));
      if (kind === "SCALPER_LAB" && labResult?.reportId === id) setLabResult(null);
      if (kind === "SCALPER_DONCHIAN10" && d10Result?.reportId === id) setD10Result(null);
      await loadSavedReports(kind);
    } catch (e: any) {
      setErr(e.message || "Could not delete saved report.");
    } finally {
      setReportsBusy(false);
    }
  };

  const bulkDeleteReports = async (
    kind: "SCALPER_DONCHIAN10" | "SCALPER_LAB",
    clearAll = false,
    explicitIds: string[] | null = null,
    groupLabel = "",
  ) => {
    const targetIds = explicitIds || selectedReportIds;
    const label = kind === "SCALPER_LAB" ? "All 20 Lab" : "Donchian-10 Backtest";
    const confirmMsg = clearAll
      ? `Delete ALL saved ${label} reports from MongoDB? This cannot be undone.`
      : groupLabel
        ? `Delete all ${targetIds.length} report(s) in "${groupLabel}" from MongoDB?`
        : `Delete ${targetIds.length} selected ${label} report(s) from MongoDB?`;
    if (!window.confirm(confirmMsg)) return;
    setReportsBusy(true);
    setErr("");
    try {
      const body = clearAll ? { kind } : { ids: targetIds };
      const res = await request("/api/reports/bulk-delete", {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify(body),
      });
      if (clearAll) {
        if (kind === "SCALPER_LAB") setLabResult(null);
        else setD10Result(null);
      } else {
        if (kind === "SCALPER_LAB" && labResult?.reportId && targetIds.includes(labResult.reportId)) {
          setLabResult(null);
        }
        if (kind === "SCALPER_DONCHIAN10" && d10Result?.reportId && targetIds.includes(d10Result.reportId)) {
          setD10Result(null);
        }
      }
      setSelectedReportIds((prev) => (clearAll ? [] : prev.filter((id) => !targetIds.includes(id))));
      setMsg(`Deleted ${res.deletedCount ?? 0} saved report(s).`);
      await loadSavedReports(kind);
    } catch (e: any) {
      setErr(e.message || "Could not delete saved reports.");
    } finally {
      setReportsBusy(false);
    }
  };

  const loadContracts = async (targetDate: string) => {
    try {
      const data = await request(`/api/market/contracts?market=NIFTY&date=${targetDate}`);
      setCatalog(data);
      const nextExp = data.expiries?.includes(expiry) ? expiry : data.expiries?.[0] || "";
      setExpiry(nextExp);
      const win = strikeWindow(data.contracts || [], nextExp, data.atmReference ?? null);
      if (!strike && win.atmStrike != null) setStrike(String(win.atmStrike));
    } catch (e: any) {
      setErr(e.message || "Could not load NIFTY contracts.");
    }
  };

  useEffect(() => {
    void loadContracts(tab === "live" ? todayIST() : date);
  }, [tab, date]);

  const fetchStatus = async () => {
    try {
      setLiveStatus(await request("/api/scalper/status"));
    } catch {
      // Keep previous status cleanly
    }
  };

  useEffect(() => {
    void fetchStatus();
    const timer = window.setInterval(fetchStatus, liveStatus?.armed ? 2500 : 10000);
    return () => window.clearInterval(timer);
  }, [Boolean(liveStatus?.armed)]);

  const win = strikeWindow(catalog?.contracts || [], expiry, catalog?.atmReference ?? null);
  const allRows = (catalog?.contracts || [])
    .filter((x: any) => x.expiry === expiry && x.CE && x.PE)
    .sort((a: any, b: any) => a.strike - b.strike);
  const strikeOptions = win.rows.length ? win.rows : allRows;
  const selectedContract =
    tab === "live" && liveStatus?.armed && liveStatus?.contract
      ? liveStatus.contract
      : strikeOptions.find((x: any) => String(x.strike) === String(strike)) ||
        allRows.find((x: any) => String(x.strike) === String(strike)) ||
        null;

  useEffect(() => {
    if (tab !== "live" || !liveStatus?.armed || !liveStatus?.contract) return;
    const armedStrike = liveStatus.contract.strike ?? liveStatus.contract.CE?.strike;
    if (armedStrike != null && String(armedStrike) !== String(strike)) {
      setStrike(String(armedStrike));
    }
    const armedExp = liveStatus.contract.expiry ?? liveStatus.contract.CE?.expiry;
    if (armedExp && armedExp !== expiry) {
      setExpiry(armedExp);
    }
  }, [tab, liveStatus?.armed, liveStatus?.contract?.CE?.symbol]);

  const setField = (k: string, v: any) => {
    if (k === "candleSize" && (v === "5m" || v === "1m")) {
      setCfg((prev: any) => ({ ...prev, candleSize: v, ...TF_PRESETS[v] }));
      return;
    }
    setCfg((prev: any) => ({ ...prev, [k]: v }));
  };

  useEffect(() => {
    if (tab !== "live" || !dynamicStrike || liveStatus?.armed || !expiry) return;
    let active = true;
    request(`/api/scalper/recommend?expiry=${encodeURIComponent(expiry)}`)
      .then((rec) => {
        if (active) setRecommendation(rec);
      })
      .catch(() => {
        if (active) setRecommendation(null);
      });
    return () => {
      active = false;
    };
  }, [tab, dynamicStrike, liveStatus?.armed, expiry]);

  const armLiveScalper = async () => {
    if (!dynamicStrike && !selectedContract) {
      setErr("Select a NIFTY expiry and strike first, or enable Dynamic Greeks selection.");
      return;
    }
    if (!liveStatus?.globalArmed && !armKey) {
      setErr("Enter today’s LIVE_ORDER_ARM_KEY to arm Live Scalper.");
      return;
    }
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const body = await request("/api/scalper/arm", {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({
          key: armKey,
          expiry,
          dynamicStrike,
          contract: dynamicStrike ? null : selectedContract,
          config: cfg,
        }),
      });
      setLiveStatus(body);
      setArmKey("");
      setMsg(
        body.strikeSelection
          ? `LIVE Scalper armed on auto-selected strike ${body.strikeSelection.strike} (score ${body.strikeSelection.score} · ${body.strikeSelection.reason})${body.strikeSelection.skippedV1?.length ? ` · skipped V1 strike(s): ${body.strikeSelection.skippedV1.join(", ")}` : ""}.`
          : "LIVE Scalper armed. Real SAHI orders enabled with hard SL-LMT protection.",
      );
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const disarmLiveScalper = async () => {
    setBusy(true);
    setErr("");
    try {
      const body = await request("/api/scalper/arm", {
        method: "DELETE",
        headers: csrfHeaders(),
      });
      setLiveStatus(body);
      setMsg("Live Scalper disarmed.");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const exitNow = async () => {
    setBusy(true);
    setErr("");
    try {
      const body = await request("/api/scalper/exit", {
        method: "POST",
        headers: csrfHeaders(),
      });
      setLiveStatus(body.status);
      setMsg("Emergency exit submitted.");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const syncScalperOrders = async () => {
    if (!selectedContract) {
      setErr("Select a NIFTY expiry and strike first.");
      return;
    }
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const body = await request("/api/scalper/sync", {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({ contract: selectedContract }),
      });
      if (body.status) setLiveStatus(body.status);
      setMsg(body.message || "Scalper synced with SAHI.");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const runStrategyLab = async (forceRefresh = false) => {
    const useMonth = lookbackDays === -1;
    const useCustom = lookbackDays === 0;
    const mRange = useMonth ? monthToRange(selectedMonth) : null;
    const effFrom = useMonth ? mRange?.from || "" : useCustom ? rangeFromDate : "";
    const effTo = useMonth ? mRange?.to || "" : useCustom ? rangeToDate : "";
    if ((useCustom || useMonth) && (!effFrom || !effTo || effFrom > effTo)) {
      setErr(useMonth ? "Pick a valid month (not in the future)." : "Choose a valid From and To date range (From ≤ To).");
      return;
    }
    setLabBusy(true);
    setErr("");
    if (forceRefresh) setLabResult(null);
    setExpandedStrat("");
    try {
      const res = await request("/api/scalper/backtest-lab", {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({
          expiry: expiry || null,
          days: useCustom || useMonth ? undefined : lookbackDays,
          fromDate: useCustom || useMonth ? effFrom : null,
          toDate: useCustom || useMonth ? effTo : null,
          config: labCfg,
          forceRefresh,
        }),
      });
      setLabResult(res);
      void loadSavedReports("SCALPER_LAB");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLabBusy(false);
    }
  };

  const runDonchian10Backtest = async (forceRefresh = false) => {
    const useMonth = lookbackDays === -1;
    const useCustom = lookbackDays === 0;
    const mRange = useMonth ? monthToRange(selectedMonth) : null;
    const effFrom = useMonth ? mRange?.from || "" : useCustom ? rangeFromDate : "";
    const effTo = useMonth ? mRange?.to || "" : useCustom ? rangeToDate : "";
    if ((useCustom || useMonth) && (!effFrom || !effTo || effFrom > effTo)) {
      setErr(useMonth ? "Pick a valid month (not in the future)." : "Choose a valid From and To date range (From ≤ To).");
      return;
    }
    setD10Busy(true);
    setErr("");
    if (forceRefresh) setD10Result(null);
    setExpandedDay("");
    try {
      const res = await request("/api/scalper/backtest-donchian10", {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({
          expiry: expiry || null,
          days: useCustom || useMonth ? undefined : lookbackDays,
          fromDate: useCustom || useMonth ? effFrom : null,
          toDate: useCustom || useMonth ? effTo : null,
          config: d10Cfg,
          forceRefresh,
        }),
      });
      setD10Result(res);
      void loadSavedReports("SCALPER_DONCHIAN10");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setD10Busy(false);
    }
  };

  const pos = liveStatus?.position;
  const dayNet = Number(liveStatus?.dayNetPnlInr || 0);
  const runNet = Number(pos?.runningPnl?.netPnlInr || 0);
  const activePhase = liveStatus?.phase || "STOPPED";
  const equityCurve: any[] = btResult?.equityCurve || [];

  const renderEquitySvg = () => {
    if (equityCurve.length < 2) return null;
    const w = 900;
    const h = 150;
    const pad = 18;
    const vals = [0, ...equityCurve.map((p) => Number(p.netPnlInr || 0))];
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = Math.max(100, max - min);
    const xAt = (i: number) => pad + (i / (vals.length - 1)) * (w - pad * 2);
    const yAt = (v: number) => h - pad - ((v - min) / span) * (h - pad * 2);
    const pts = vals.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(" ");
    const zeroY = yAt(0);
    const finalVal = vals[vals.length - 1];
    const stroke = finalVal >= 0 ? "#6df7ba" : "#ff7878";
    return (
      <div className="scalper-equity-wrap">
        <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} aria-label="Scalper equity curve">
          <line x1={pad} y1={zeroY} x2={w - pad} y2={zeroY} stroke="#2a4552" strokeDasharray="4 4" />
          <polyline fill="none" stroke={stroke} strokeWidth="2.5" points={pts} />
          {vals.map((v, i) =>
            i === 0 ? null : <circle key={i} cx={xAt(i)} cy={yAt(v)} r="3" fill={v >= 0 ? "#6df7ba" : "#ff7878"} />
          )}
        </svg>
      </div>
    );
  };

  return (
    <section className="scalper-shell">
      <div className="scalper-top-bar">
        <div className="scalper-tabs" role="tablist">
          <button type="button" className={tab === "live" ? "active" : ""} onClick={() => setTab("live")}>
            Live Scalper (Real Orders)
          </button>
          <button type="button" className={tab === "backtest" ? "active" : ""} onClick={() => setTab("backtest")}>
            Scalper Backtest
          </button>
          <button type="button" className={tab === "lab" ? "active" : ""} onClick={() => setTab("lab")}>
            All 20 Lab
          </button>
        </div>
        <div className="scalper-actions">
          <span className={`scalper-live-tag${activePhase === "IN_SCALP" ? " is-in-scalp" : liveStatus?.armed ? " is-armed" : ""}`}>
            {activePhase === "IN_SCALP" ? "LIVE · IN SCALP" : liveStatus?.armed ? `LIVE · ${activePhase}` : "LIVE · STOPPED"}
          </span>
          {liveStatus?.armed && pos && (
            <button type="button" className="scalper-btn-danger" disabled={busy} onClick={exitNow}>
              EXIT NOW
            </button>
          )}
          {tab === "live" && (
            <button type="button" className="scalper-btn-secondary" disabled={busy || !selectedContract} onClick={syncScalperOrders}>
              {busy ? "Working…" : "Sync SAHI"}
            </button>
          )}
          {liveStatus?.armed && (
            <button type="button" className="scalper-btn-secondary" disabled={busy} onClick={disarmLiveScalper}>
              Disarm
            </button>
          )}
        </div>
      </div>

      {msg && <div className="scalper-notice">{msg}</div>}
      {err && <div className="scalper-err">{err}</div>}
      {liveStatus?.lastError && tab === "live" && <div className="scalper-err">{liveStatus.lastError}</div>}

      {tab === "lab" ? (
        <div className="scalper-card">
          <div className="scalper-card-head">
            <h3>All-20 NIFTY Scalping Strategy Lab (Top 5 Kept + 15 New)</h3>
            <small>Fetches Spot + ATM CE/PE once &amp; ranks all 20 strategies fairly by Net P&amp;L</small>
          </div>
          <div className="scalper-form-grid">
            <label>
              Past trading days
              <select value={lookbackDays} onChange={(e) => setLookbackDays(Number(e.target.value))}>
                <option value={3}>Last 3 weekdays</option>
                <option value={5}>Last 5 weekdays</option>
                <option value={7}>Last 7 weekdays</option>
                <option value={-1}>Full month (picker)</option>
                <option value={0}>Custom date range</option>
              </select>
            </label>
            {lookbackDays === -1 && (
              <label>
                Month (IST)
                <input type="month" value={selectedMonth} max={todayIST().slice(0, 7)} onChange={(e) => setSelectedMonth(e.target.value)} />
              </label>
            )}
            {lookbackDays === 0 && (
              <>
                <label>
                  From date (IST)
                  <input type="date" value={rangeFromDate} max={rangeToDate || todayIST()} onChange={(e) => setRangeFromDate(e.target.value)} />
                </label>
                <label>
                  To date (IST)
                  <input type="date" value={rangeToDate} min={rangeFromDate} max={todayIST()} onChange={(e) => setRangeToDate(e.target.value)} />
                </label>
              </>
            )}
            <label>
              Expiry
              <select value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                {(catalog?.expiries || []).map((ex: string) => <option key={ex} value={ex}>{ex}</option>)}
              </select>
            </label>
            <label>
              Lots (65 qty/lot)
              <input type="number" min={1} max={50} value={labCfg.lots} onChange={(e) => setLabCfg((p) => ({ ...p, lots: Math.max(1, Number(e.target.value) || 1) }))} />
            </label>
            <label>
              Option SL (pts)
              <input type="number" min={1} max={100} step={0.5} value={labCfg.stopLossPts} onChange={(e) => setLabCfg((p) => ({ ...p, stopLossPts: Math.max(1, Number(e.target.value) || 7) }))} />
            </label>
            <label>
              Breakeven at (pts)
              <input type="number" min={1} max={100} step={0.5} value={labCfg.breakevenPts} onChange={(e) => setLabCfg((p) => ({ ...p, breakevenPts: Math.max(1, Number(e.target.value) || 8) }))} />
            </label>
            <label>
              Target (pts, 0=trail)
              <input type="number" min={0} max={200} step={1} value={labCfg.targetPts} onChange={(e) => setLabCfg((p) => ({ ...p, targetPts: Math.max(0, Number(e.target.value) || 0) }))} />
            </label>
            <label>
              Max Trades / Day
              <input type="number" min={1} max={20} value={labCfg.maxTradesPerDay} onChange={(e) => setLabCfg((p) => ({ ...p, maxTradesPerDay: Math.max(1, Math.min(20, Number(e.target.value) || 4)) }))} />
            </label>
            <label>
              Charges / Trade ₹ (0=auto ₹{autoChargesForLots(labCfg.lots)})
              <input type="number" min={0} step={10} value={labCfg.roundTripChargesPerTradeInr} onChange={(e) => setLabCfg((p) => ({ ...p, roundTripChargesPerTradeInr: Math.max(0, Number(e.target.value) || 0) }))} />
            </label>
          </div>
          <div className="scalper-arm-row">
            <small style={{ color: "#84a0ab", fontFamily: "'DM Mono', monospace" }}>
              Kept Top 5 (Donchian-20, 1st-Hr Break, Midday Box, Option Day-High, Gap-Fill Fade) + 15 new (Donchian-10/30, Keltner, NR7, 30m Range, PDH/PDL Break, Option 12-Bar/1st-Hr, Pivot R1/S1, EMA 5/13, EMA20+3Bar, ROC-5, Stoch, ATR Expansion, Power Hour).
            </small>
            <button type="button" className="scalper-btn-arm" disabled={labBusy || !expiry} onClick={() => runStrategyLab(false)}>
              {labBusy ? "Running all 20 strategies…" : "Run All 20 Backtests"}
            </button>
          </div>
        </div>
      ) : tab === "backtest" ? (
        <div className="scalper-card">
          <div className="scalper-card-head">
            <h3>Donchian 10-Bar Fast Break Backtest (5m NIFTY Spot → ATM CE/PE)</h3>
            <small>Exact live rule · 09:30–14:45 IST · Custom date range &amp; full month supported</small>
          </div>
          <div className="scalper-form-grid">
            <label>
              Past trading days
              <select value={lookbackDays} onChange={(e) => setLookbackDays(Number(e.target.value))}>
                <option value={3}>Last 3 weekdays</option>
                <option value={5}>Last 5 weekdays</option>
                <option value={7}>Last 7 weekdays</option>
                <option value={-1}>Full month (picker)</option>
                <option value={0}>Custom date range</option>
              </select>
            </label>
            {lookbackDays === -1 && (
              <label>
                Month (IST)
                <input type="month" value={selectedMonth} max={todayIST().slice(0, 7)} onChange={(e) => setSelectedMonth(e.target.value)} />
              </label>
            )}
            {lookbackDays === 0 && (
              <>
                <label>
                  From date (IST)
                  <input type="date" value={rangeFromDate} max={rangeToDate || todayIST()} onChange={(e) => setRangeFromDate(e.target.value)} />
                </label>
                <label>
                  To date (IST)
                  <input type="date" value={rangeToDate} min={rangeFromDate} max={todayIST()} onChange={(e) => setRangeToDate(e.target.value)} />
                </label>
              </>
            )}
            <label>
              Expiry
              <select value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                {(catalog?.expiries || []).map((ex: string) => <option key={ex} value={ex}>{ex}</option>)}
              </select>
            </label>
            <label>
              Lots (65 qty/lot)
              <input type="number" min={1} max={50} value={d10Cfg.lots} onChange={(e) => setD10Cfg((p) => ({ ...p, lots: Math.max(1, Number(e.target.value) || 1) }))} />
            </label>
            <label>
              Option SL (pts)
              <input type="number" min={1} max={100} step={0.5} value={d10Cfg.stopLossPts} onChange={(e) => setD10Cfg((p) => ({ ...p, stopLossPts: Math.max(1, Number(e.target.value) || 7) }))} />
            </label>
            <label>
              Breakeven at (pts)
              <input type="number" min={1} max={100} step={0.5} value={d10Cfg.breakevenPts} onChange={(e) => setD10Cfg((p) => ({ ...p, breakevenPts: Math.max(1, Number(e.target.value) || 8) }))} />
            </label>
            <label>
              Target (pts, 0=trail)
              <input type="number" min={0} max={200} step={1} value={d10Cfg.targetPts} onChange={(e) => setD10Cfg((p) => ({ ...p, targetPts: Math.max(0, Number(e.target.value) || 0) }))} />
            </label>
            <label>
              Max Trades / Day
              <input type="number" min={1} max={20} value={d10Cfg.maxTradesPerDay} onChange={(e) => setD10Cfg((p) => ({ ...p, maxTradesPerDay: Math.max(1, Math.min(20, Number(e.target.value) || 4)) }))} />
            </label>
            <label>
              Charges / Trade ₹ (0=auto ₹{autoChargesForLots(d10Cfg.lots)})
              <input type="number" min={0} step={10} value={d10Cfg.roundTripChargesPerTradeInr} onChange={(e) => setD10Cfg((p) => ({ ...p, roundTripChargesPerTradeInr: Math.max(0, Number(e.target.value) || 0) }))} />
            </label>
          </div>
          <div className="scalper-arm-row">
            <small style={{ color: "#84a0ab", fontFamily: "'DM Mono', monospace" }}>
              Buys ATM CE when 5m Spot closes above the prior 10-bar High (strong green body ≥45%) or ATM PE below the prior 10-bar Low (strong red body ≥45%), auto-picking each day’s opening ATM strike (up to 35 weekdays / full month).
            </small>
            <button type="button" className="scalper-btn-arm" disabled={d10Busy || !expiry} onClick={() => runDonchian10Backtest(false)}>
              {d10Busy ? "Running Donchian-10…" : "Run Donchian-10 Backtest"}
            </button>
          </div>
        </div>
      ) : (
      <div className="scalper-card">
        <div className="scalper-card-head">
          <h3>Contract &amp; Donchian 10-Bar Live Rules</h3>
          <small>
            {selectedContract
              ? `${selectedContract.CE.symbol} / ${selectedContract.PE.symbol} · ${Number(cfg.lots) * 65} qty`
              : "Select expiry and strike"}
          </small>
        </div>
        <div className="scalper-form-grid">
          <label>
            Expiry
            <select value={expiry} onChange={(e) => { setExpiry(e.target.value); setStrike(""); }} disabled={Boolean(liveStatus?.armed)}>
              {(catalog?.expiries || []).map((ex: string) => <option key={ex} value={ex}>{ex}</option>)}
            </select>
          </label>
          <label>
            Strike
            <select value={strike} onChange={(e) => setStrike(e.target.value)} disabled={Boolean(liveStatus?.armed || dynamicStrike)}>
              <option value="">{dynamicStrike ? (recommendation?.selected ? `Auto: ${recommendation.selected.strike} (score ${recommendation.selected.score})` : "Auto (best by Greeks)") : "Select strike"}</option>
              {strikeOptions.map((item: any) => (
                <option key={item.strike} value={item.strike}>
                  {win.rows.length ? strikeLabel(item, win) : item.strike}
                </option>
              ))}
            </select>
          </label>
          <label>
            Timeframe
            <select value={cfg.candleSize} onChange={(e) => setField("candleSize", e.target.value)} disabled={tab === "live" && liveStatus?.armed}>
              <option value="5m">5 minute (Clean · Pro)</option>
              <option value="1m">1 minute (Fast)</option>
            </select>
          </label>
          <label>
            Lots (65 qty/lot)
            <input type="number" min={1} max={50} value={cfg.lots} onChange={(e) => setField("lots", Number(e.target.value) || 1)} disabled={tab === "live" && liveStatus?.armed} />
          </label>
          <label>
            Hard SL (pts)
            <input type="number" step="0.5" min={1} value={cfg.stopLossPts} disabled={cfg.autoTune} onChange={(e) => setField("stopLossPts", Number(e.target.value))} />
          </label>
          <label>
            Breakeven at (pts)
            <input type="number" step="0.5" min={1} value={cfg.breakevenPts} disabled={cfg.autoTune} onChange={(e) => setField("breakevenPts", Number(e.target.value))} />
          </label>
          <label>
            Target (pts, 0=trail)
            <input type="number" step="1" min={0} value={cfg.targetPts} onChange={(e) => setField("targetPts", Number(e.target.value))} />
          </label>
          <label>
            Adverse Flip Exit (pts)
            <input type="number" step="0.5" min={0.5} value={cfg.adverseFlipPts} disabled={cfg.autoTune} onChange={(e) => setField("adverseFlipPts", Number(e.target.value))} />
          </label>
          <label>
            Time-Stop (min)
            <input type="number" step="1" min={0} value={cfg.timeStopMinutes} disabled={cfg.autoTune} onChange={(e) => setField("timeStopMinutes", Number(e.target.value))} />
          </label>
          <label>
            Min Vol Ratio
            <input type="number" step="0.05" min={0.5} value={cfg.minVolRatio} disabled={cfg.autoTune} onChange={(e) => setField("minVolRatio", Number(e.target.value))} />
          </label>
          <label>
            Max Scalps / Day
            <input type="number" min={1} max={50} value={cfg.maxTradesPerDay} onChange={(e) => setField("maxTradesPerDay", Number(e.target.value))} />
          </label>
          <label>
            Max Loss ₹ (0=auto ₹{autoMaxLossForLots(Number(cfg.lots))})
            <input type="number" step="500" min={0} value={cfg.maxDailyLossInr} onChange={(e) => setField("maxDailyLossInr", Number(e.target.value))} />
          </label>
          <label>
            Max Consec Losses (0=off)
            <input type="number" step="1" min={0} max={20} value={cfg.maxConsecutiveLosses} onChange={(e) => setField("maxConsecutiveLosses", Math.max(0, Number(e.target.value) || 0))} />
          </label>
          <label>
            Charges / Trade ₹ (0=auto ₹{autoChargesForLots(Number(cfg.lots))})
            <input type="number" step="10" min={0} value={cfg.roundTripChargesPerTradeInr} onChange={(e) => setField("roundTripChargesPerTradeInr", Number(e.target.value))} />
          </label>
          <label>
            Parent Flip (pts)
            <input type="number" step="1" min={5} max={100} value={cfg.parentFlipPts} onChange={(e) => setField("parentFlipPts", Number(e.target.value))} />
          </label>
          <label>
            Max Rollovers / Day
            <input type="number" step="1" min={0} max={10} value={cfg.maxRolloversPerDay} disabled={!cfg.enableRollover} onChange={(e) => setField("maxRolloversPerDay", Math.max(0, Number(e.target.value) || 0))} />
          </label>
          <label className="scalper-check-label">
            <input type="checkbox" checked={cfg.enableRollover} onChange={(e) => setField("enableRollover", e.target.checked)} />
            Roll-Over flip (CE ↔ PE)
          </label>
          <label className="scalper-check-label">
            <input type="checkbox" checked={cfg.usePatterns} onChange={(e) => setField("usePatterns", e.target.checked)} />
            EMA + VWAP + Trend + Patterns + Candles
          </label>
          <label className="scalper-check-label">
            <input type="checkbox" checked={cfg.useBreakoutCandleSl} onChange={(e) => setField("useBreakoutCandleSl", e.target.checked)} />
            Breakout-candle SL (1:2 RR)
          </label>
          <label className="scalper-check-label">
            <input type="checkbox" checked={cfg.useParentIndex} onChange={(e) => setField("useParentIndex", e.target.checked)} />
            Parent NIFTY Spot filter
          </label>
          <label className="scalper-check-label">
            <input type="checkbox" checked={cfg.autoTune} onChange={(e) => setField("autoTune", e.target.checked)} />
            Auto-tune rules from ATR/ADX
          </label>
          {tab === "live" && (
            <label className="scalper-check-label">
              <input type="checkbox" checked={dynamicStrike} disabled={liveStatus?.armed} onChange={(e) => setDynamicStrike(e.target.checked)} />
              Auto strike by Greeks (skip V1)
            </label>
          )}
        </div>

        <div className="scalper-arm-row">
          {!liveStatus?.armed && (
            <label className="scalper-arm-key">
              Daily Arm Key {liveStatus?.globalArmed ? "(already unlocked today)" : "(LIVE_ORDER_ARM_KEY)"}
              <input type="password" value={armKey} onChange={(e) => setArmKey(e.target.value)} placeholder="Enter LIVE_ORDER_ARM_KEY" />
            </label>
          )}
          <div className="scalper-actions">
            {!liveStatus?.armed ? (
              <button type="button" className="scalper-btn-arm" disabled={busy || (!dynamicStrike && !selectedContract)} onClick={armLiveScalper}>
                {busy ? "Arming…" : dynamicStrike ? "Auto-Pick Strike & Arm Live Scalper" : "Arm Live Scalper (Real SAHI Orders)"}
              </button>
            ) : (
              <small style={{ color: "#8cdbb9", fontFamily: "'DM Mono', monospace" }}>
                Last poll: {fmtTime(liveStatus?.lastPollAt)} IST
                {liveStatus?.strikeSelection ? ` · Auto ${liveStatus.strikeSelection.strike} (score ${liveStatus.strikeSelection.score})` : ""}
                {" · Donchian-10 LIVE · V1 conflict guard ON"}
              </small>
            )}
          </div>
        </div>
      </div>
      )}

      {tab === "live" && liveStatus?.autoTuning?.applied && (
        <div className="scalper-notice">
          <b>Auto-tuned rules:</b> {liveStatus.autoTuning.summary}
        </div>
      )}
      {tab === "live" && !liveStatus?.armed && dynamicStrike && recommendation?.selected && (
        <div className="scalper-notice">
          Recommended strike: <b>{recommendation.selected.strike}</b> (score {recommendation.selected.score} · {recommendation.selected.reason})
          {recommendation.skippedV1?.length ? ` · Skipping V1-armed strike(s): ${recommendation.skippedV1.join(", ")}` : ""}
        </div>
      )}
      {tab === "live" && (
        <>
          {pos && (
            <div className={`scalper-position-banner${runNet < 0 ? " is-loss" : ""}`}>
              <div className="scalper-pos-meta">
                <b>IN SCALP · {pos.side} {pos.symbol} × {pos.qty}</b>
                <span>
                  Entry ₹{(pos.entryPaise / 100).toFixed(2)} · LTP ₹{((pos.runningPnl?.ltpPaise || pos.entryPaise) / 100).toFixed(2)} · Peak ₹{(pos.highWatermarkPaise / 100).toFixed(2)} · SL ₹{(pos.stopPaise / 100).toFixed(2)} · {pos.triggerType}
                </span>
              </div>
              <div className="scalper-pos-pnl">
                <strong>{signedMoney(runNet)}</strong>
                <button type="button" className="scalper-btn-danger" disabled={busy} onClick={exitNow}>EXIT NOW</button>
              </div>
            </div>
          )}

          <div className="scalper-kpi-grid">
            <div className={`scalper-kpi${dayNet > 0 ? " is-profit" : dayNet < 0 ? " is-loss" : ""}`}>
              <span>Net Day P&amp;L</span>
              <b>{signedMoney(dayNet)}</b>
              <small>After ₹{Number(liveStatus?.dayChargesInr || 0).toFixed(0)} charges</small>
            </div>
            <div className="scalper-kpi">
              <span>Gross Day P&amp;L</span>
              <b>{signedMoney(liveStatus?.dayGrossPnlInr || 0)}</b>
              <small>Peak Net {signedMoney(liveStatus?.dayPeakNetPnlInr || 0)}</small>
            </div>
            <div className="scalper-kpi">
              <span>Profit Floor Lock</span>
              <b>{liveStatus?.locks?.profitFloorInr != null ? signedMoney(liveStatus.locks.profitFloorInr) : "—"}</b>
              <small>Max Loss −₹{liveStatus?.locks?.maxDailyLossInr || autoMaxLossForLots(Number(cfg.lots))} · RO {cfg.enableRollover ? `${liveStatus?.rolloversCount || 0}/${cfg.maxRolloversPerDay}` : "OFF"}</small>
            </div>
            <div className="scalper-kpi">
              <span>Trades / Streak</span>
              <b>{liveStatus?.tradesCount || 0} / {cfg.maxTradesPerDay}</b>
              <small>{liveStatus?.consecutiveLosses || 0} consec loss(es){Number(cfg.maxConsecutiveLosses) > 0 ? ` (cap ${cfg.maxConsecutiveLosses})` : " (cap off)"}</small>
            </div>
          </div>

          {liveStatus?.donchian10 && (
            <div className={`scalper-parent-bar is-${liveStatus.donchian10.side === "CE" ? "bullish" : liveStatus.donchian10.side === "PE" ? "bearish" : "neutral"}`}>
              <div className="scalper-parent-left">
                <span className="scalper-parent-label">DONCHIAN 10-BAR LIVE</span>
                <b className="scalper-parent-bias">
                  {liveStatus.donchian10.side ? `BREAK ${liveStatus.donchian10.side}` : liveStatus.donchian10.ready ? "WATCHING" : "WARMUP"}
                </b>
                <span className="scalper-parent-meta">
                  Spot {liveStatus.donchian10.spotClosePaise ? `₹${(liveStatus.donchian10.spotClosePaise / 100).toFixed(1)}` : "—"} · Body {Math.round((liveStatus.donchian10.bodyRatio || 0) * 100)}%
                </span>
              </div>
              <span className="scalper-parent-range">
                {liveStatus.donchian10.channelLowPaise && liveStatus.donchian10.channelHighPaise
                  ? `10-bar channel: ₹${(liveStatus.donchian10.channelLowPaise / 100).toFixed(1)} – ₹${(liveStatus.donchian10.channelHighPaise / 100).toFixed(1)} · 09:30–14:45 IST`
                  : liveStatus.donchian10.reason}
              </span>
            </div>
          )}

          {liveStatus?.parentInfo && (
            <div className={`scalper-parent-bar is-${String(liveStatus.parentInfo.bias || "neutral").toLowerCase()}`}>
              <div className="scalper-parent-left">
                <span className="scalper-parent-label">PARENT NIFTY SPOT</span>
                <b className="scalper-parent-bias">{liveStatus.parentInfo.bias}</b>
                <span className="scalper-parent-meta">
                  LTP {liveStatus.parentInfo.ltpPaise ? `₹${(liveStatus.parentInfo.ltpPaise / 100).toFixed(1)}` : "—"} · EMA9 {liveStatus.parentInfo.ema9Paise ? `₹${(liveStatus.parentInfo.ema9Paise / 100).toFixed(1)}` : "—"}
                </span>
              </div>
              <span className="scalper-parent-range">
                {liveStatus.parentInfo.priorLowPaise && liveStatus.parentInfo.priorHighPaise
                  ? `3-bar range: ₹${(liveStatus.parentInfo.priorLowPaise / 100).toFixed(1)} – ₹${(liveStatus.parentInfo.priorHighPaise / 100).toFixed(1)}`
                  : liveStatus.parentInfo.reason}
                {cfg.useParentIndex ? ` · Flip exit ≥ ${cfg.parentFlipPts} pts` : " · Filter OFF"}
              </span>
            </div>
          )}

          <div className="scalper-leg-grid">
            {(["CE", "PE"] as const).map((side) => {
              const q = liveStatus?.liveQuotes?.[side];
              const ev = liveStatus?.lastEvaluation?.[side.toLowerCase()];
              return (
                <div key={side} className={`scalper-leg-card${ev?.qualified ? " is-ready" : ""}`}>
                  <div className="scalper-leg-head">
                    <b>{side} {ev?.qualified ? "· SIGNAL READY" : `· Score ${ev?.score ?? 0}`}</b>
                    <strong>{q?.ltpPaise ? `₹${(q.ltpPaise / 100).toFixed(2)}` : "—"}</strong>
                  </div>
                  <div className="scalper-metrics-row">
                    <div className="scalper-mini-cell"><span>Spread</span><b>{q?.spreadPaise != null ? `₹${(q.spreadPaise / 100).toFixed(2)}` : "—"}</b></div>
                    <div className="scalper-mini-cell"><span>VWAP</span><b>{ev?.vwapPaise ? `₹${(ev.vwapPaise / 100).toFixed(2)}` : "—"}</b></div>
                    <div className="scalper-mini-cell"><span>RSI / ADX</span><b>{ev?.rsi ?? "—"} / {ev?.adx ?? "—"}</b></div>
                    <div className="scalper-mini-cell"><span>Vol Ratio</span><b>{ev?.volRatio != null ? `${ev.volRatio}x` : "—"}</b></div>
                  </div>
                  {ev?.mtf && (
                    <div className="scalper-pattern-strip">
                      <span className={`scalper-tag${ev.mtf.h1Trend === "UPTREND" ? " is-mint" : ev.mtf.h1Trend === "DOWNTREND" ? " is-amber" : ""}`}>H1: {ev.mtf.h1Trend}</span>
                      <span className={`scalper-tag${ev.mtf.m5Confirm === "BULLISH" ? " is-mint" : ev.mtf.m5Confirm === "BEARISH" ? " is-amber" : ""}`}>M5: {ev.mtf.m5Confirm}</span>
                      {ev.emaRibbon?.alignment && ev.emaRibbon.alignment !== "WARMUP" && <span className={`scalper-tag${ev.emaRibbon.alignment.includes("BULL") ? " is-mint" : ev.emaRibbon.alignment.includes("BEAR") ? " is-amber" : ""}`}>EMA 9/21/50: {ev.emaRibbon.alignment}</span>}
                      {ev.vwapPullback?.qualified && <span className="scalper-tag is-mint">VWAP PULLBACK</span>}
                      {ev.candleType && ev.candleType !== "NONE" && <span className="scalper-tag">{ev.candleType}</span>}
                      {ev.patternTag && ev.patternTag !== "NONE" && ev.patternTag !== ev.candleType && <span className="scalper-tag is-mint">{ev.patternTag}</span>}
                    </div>
                  )}
                  <span className="scalper-reason">{ev?.reason || "Arm Live Scalper to stream real-time micro-momentum signals."}</span>
                </div>
              );
            })}
          </div>

          <div className="scalper-lower-grid">
            <div className="scalper-card">
              <div className="scalper-card-head">
                <h3>Live Scalp Trades</h3>
                <small>{liveStatus?.trades?.length || 0} closed</small>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr><th>#</th><th>Side</th><th>Entry</th><th>Exit</th><th>Pts</th><th>Net ₹</th><th>Reason</th></tr>
                  </thead>
                  <tbody>
                    {(liveStatus?.trades || []).map((t: any) => (
                      <tr key={t.index}>
                        <td>{t.index}</td>
                        <td>{t.side}</td>
                        <td>₹{t.entryPrice}</td>
                        <td>₹{t.exitPrice}</td>
                        <td>{t.points > 0 ? `+${t.points}` : t.points}</td>
                        <td className={t.netPnlInr >= 0 ? "scalper-pnl-pos" : "scalper-pnl-neg"}>{signedMoney(t.netPnlInr)}</td>
                        <td>{t.exitReason}</td>
                      </tr>
                    ))}
                    {!(liveStatus?.trades?.length) && <tr><td colSpan={7} style={{ color: "#78919b" }}>No closed scalps yet today.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="scalper-card">
              <div className="scalper-card-head">
                <h3>Scalper Activity Log</h3>
                <small>{liveStatus?.logs?.length || 0} events</small>
              </div>
              <ul className="scalper-log-list">
                {(liveStatus?.logs || []).map((l: any, i: number) => (
                  <li key={`${l.at}-${i}`} className={l.kind === "LOSS" ? "is-loss" : l.kind === "ERROR" ? "is-error" : l.kind === "TRAIL" ? "is-trail" : ""}>
                    <time>{fmtTime(l.at)}</time>
                    <b>{l.kind}</b>
                    <span>{l.message}</span>
                  </li>
                ))}
                {!(liveStatus?.logs?.length) && <li style={{ gridTemplateColumns: "1fr", color: "#78919b" }}>Waiting for scalper activity…</li>}
              </ul>
            </div>
          </div>
        </>
      )}

      {false && expResult && (
        <div className="scalper-card">
          <div className="scalper-card-head">
            <h3>
              Expiry Multi-Day P&amp;L · {expResult.expiry}
              {expResult.fromDate && expResult.toDate ? ` · ${fmtDateShort(expResult.fromDate)} – ${fmtDateShort(expResult.toDate)}` : ""} ({expResult.candleSize})
            </h3>
            <div className="scalper-actions">
              <small>
                {expResult.cached ? `Loaded from DB${expResult.savedAt ? ` · ${fmtTime(new Date(expResult.savedAt).getTime())}` : ""}` : "Saved to DB"} · {expResult.summary.daysWithData} day(s) · {expResult.summary.totalTrades} scalps
              </small>
              <button type="button" className="scalper-btn-secondary" disabled={expBusy} onClick={() => void 0}>
                Re-run fresh
              </button>
            </div>
          </div>
          <div className="scalper-kpi-grid">
            <div className={`scalper-kpi${expResult.summary.totalNetPnlInr >= 0 ? " is-profit" : " is-loss"}`}>
              <span>Total Net P&amp;L</span>
              <b>{signedMoney(expResult.summary.totalNetPnlInr)}</b>
              <small>Gross {signedMoney(expResult.summary.totalGrossPnlInr)}</small>
            </div>
            <div className="scalper-kpi">
              <span>Green / Red Days</span>
              <b>{expResult.summary.greenDays}W / {expResult.summary.redDays}L</b>
              <small>{expResult.summary.daysWithData} trading day(s)</small>
            </div>
            <div className="scalper-kpi">
              <span>Win Rate</span>
              <b>{expResult.summary.winRatePct}%</b>
              <small>{expResult.summary.totalWins}W / {expResult.summary.totalLosses}L trades</small>
            </div>
            <div className="scalper-kpi">
              <span>Profit Factor</span>
              <b>{expResult.summary.profitFactor}</b>
              <small>Charges {money(expResult.summary.totalChargesInr)}</small>
            </div>
            <div className="scalper-kpi is-profit">
              <span>Best Day</span>
              <b>{expResult.summary.bestDay ? signedMoney(expResult.summary.bestDay.netPnlInr) : "—"}</b>
              <small>{expResult.summary.bestDay ? `${fmtDateFull(expResult.summary.bestDay.date)} · ${expResult.summary.bestDay.strike}` : "—"}</small>
            </div>
            <div className="scalper-kpi is-loss">
              <span>Worst Day</span>
              <b>{expResult.summary.worstDay ? signedMoney(expResult.summary.worstDay.netPnlInr) : "—"}</b>
              <small>{expResult.summary.worstDay ? `${fmtDateFull(expResult.summary.worstDay.date)} · ${expResult.summary.worstDay.strike}` : "—"}</small>
            </div>
          </div>

          {expResult.days?.length > 0 && (() => {
            const maxAbs = Math.max(500, ...expResult.days.map((d: any) => Math.abs(d.metrics.netPnlInr)));
            return (
              <div className="scalper-day-bars" aria-label="Daily net P&L bars">
                {expResult.days.map((d: any) => {
                  const pct = Math.min(100, (Math.abs(d.metrics.netPnlInr) / maxAbs) * 100);
                  const pos = d.metrics.netPnlInr >= 0;
                  return (
                    <button
                      type="button"
                      key={d.date}
                      className={`scalper-day-bar-item${expandedDay === d.date ? " is-selected" : ""}`}
                      onClick={() => setExpandedDay(expandedDay === d.date ? "" : d.date)}
                    >
                      <span className={pos ? "scalper-pnl-pos" : "scalper-pnl-neg"}>{signedMoney(d.metrics.netPnlInr)}</span>
                      <div className="scalper-day-bar-track">
                        <div className={`scalper-day-bar-fill${pos ? " is-pos" : " is-neg"}`} style={{ height: `${Math.max(8, pct)}%` }} />
                      </div>
                      <b>{d.weekday}, {fmtDateShort(d.date)}</b>
                      <small>{d.selectedStrike} · {d.metrics.trades}T</small>
                    </button>
                  );
                })}
              </div>
            );
          })()}

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Date</th><th>Day</th><th>Auto Strike</th><th>Open Spot</th><th>Trades</th><th>Win %</th><th>Gross</th><th>Charges</th><th>Net ₹</th><th>PF</th><th>Max DD</th><th>Lock / RO</th><th></th>
                </tr>
              </thead>
              <tbody>
                {(expResult.days || []).map((d: any) => {
                  const diag = d.diagnostics;
                  const lockTxt = diag?.stoppedBy && diag.stoppedBy !== "NONE" ? diag.stoppedBy.replace("_LOCK", "").replace("CONSECUTIVE_LOSS", "STREAK") : "—";
                  const roTxt = diag
                    ? diag.enableRollover
                      ? `${diag.rolloversCount || 0}/${diag.maxRolloversPerDay}`
                      : "OFF"
                    : "—";
                  return (
                  <React.Fragment key={d.date}>
                    <tr className="scalper-clickable-row" onClick={() => setExpandedDay(expandedDay === d.date ? "" : d.date)}>
                      <td>{fmtDateFull(d.date)}</td>
                      <td>{d.weekday}</td>
                      <td><b>{d.selectedStrike}</b></td>
                      <td>{d.dayOpenSpot ? `₹${d.dayOpenSpot}` : "—"}</td>
                      <td>{d.metrics.trades} ({d.metrics.wins}W/{d.metrics.losses}L)</td>
                      <td>{d.metrics.winRatePct}%</td>
                      <td>{signedMoney(d.metrics.grossPnlInr)}</td>
                      <td>₹{d.metrics.chargesInr}</td>
                      <td className={d.metrics.netPnlInr >= 0 ? "scalper-pnl-pos" : "scalper-pnl-neg"}>{signedMoney(d.metrics.netPnlInr)}</td>
                      <td>{d.metrics.profitFactor}</td>
                      <td>{money(d.metrics.maxDrawdownInr)}</td>
                      <td className="scalper-diag-cell" title={diag?.stoppedReason || ""}>{lockTxt} · RO:{roTxt}</td>
                      <td style={{ color: "#7ef0be", fontSize: "9.5px" }}>{expandedDay === d.date ? "Hide" : "Trades"}</td>
                    </tr>
                    {expandedDay === d.date && (
                      <tr>
                        <td colSpan={13} style={{ background: "#071219", padding: "10px" }}>
                          {d.trades?.length ? (
                            <table>
                              <thead>
                                <tr><th>#</th><th>Time</th><th>Side</th><th>Setup</th><th>Pattern</th><th>Entry</th><th>Peak</th><th>Exit</th><th>Pts</th><th>Net ₹</th><th>Reason</th></tr>
                              </thead>
                              <tbody>
                                {d.trades.map((t: any) => (
                                  <tr key={`${d.date}-${t.index}`}>
                                    <td>{t.index}</td>
                                    <td>{fmtTime(t.entryTime)}</td>
                                    <td>{t.side}{t.isRollover ? " · RO" : ""}</td>
                                    <td>{t.triggerType}</td>
                                    <td>{t.patternTag && t.patternTag !== "NONE" ? t.patternTag : "—"}</td>
                                    <td>₹{t.entryPrice}</td>
                                    <td>₹{t.peakPrice}</td>
                                    <td>₹{t.exitPrice}</td>
                                    <td>{t.points > 0 ? `+${t.points}` : t.points}</td>
                                    <td className={t.netPnlInr >= 0 ? "scalper-pnl-pos" : "scalper-pnl-neg"}>{signedMoney(t.netPnlInr)}</td>
                                    <td>{t.exitReason}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : (
                            <span style={{ color: "#78919b" }}>No qualifying scalp signals on {d.date}.</span>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {expResult.skippedDates?.length > 0 && (
            <small style={{ color: "#809aa5", fontFamily: "'DM Mono', monospace" }}>
              Skipped: {expResult.skippedDates.map((s: any) => `${s.date} (${s.reason})`).join(" · ")}
            </small>
          )}
        </div>
      )}

      {false && btResult && (
        <div className="scalper-card">
          <div className="scalper-card-head">
            <h3>Backtest Result · {btResult.date} ({btResult.candleSize})</h3>
            <div className="scalper-actions">
              <small>
                {btResult.cached ? `Loaded from DB${btResult.savedAt ? ` · ${fmtTime(new Date(btResult.savedAt).getTime())}` : ""}` : "Saved to DB"} · {btResult.barsProcessed} paired bars
              </small>
              <button type="button" className="scalper-btn-secondary" disabled={btBusy} onClick={() => void 0}>
                Re-run fresh
              </button>
            </div>
          </div>
          {btResult.autoTuning?.applied && (
            <div className="scalper-notice"><b>Auto-tuned rules:</b> {btResult.autoTuning.summary}</div>
          )}
          {btResult.diagnostics && (
            <div className="scalper-diag-line">
              <span>Max Loss cap: <b>−₹{btResult.diagnostics.maxDailyLossInr}</b></span>
              <span>Streak cap: <b>{btResult.diagnostics.maxConsecutiveLosses > 0 ? `${btResult.diagnostics.maxConsecutiveLosses}L` : "OFF"}</b></span>
              <span>Roll-Over: <b>{btResult.diagnostics.enableRollover ? `${btResult.diagnostics.rolloversCount || 0}/${btResult.diagnostics.maxRolloversPerDay} flips` : "OFF"}</b></span>
              <span>Patterns: <b>{btResult.diagnostics.usePatterns !== false ? `${btResult.diagnostics.patternTradesCount || 0} tagged` : "OFF"}</b></span>
              <span>Ended by: <b>{btResult.diagnostics.stoppedBy !== "NONE" ? btResult.diagnostics.stoppedBy : "End of session"}</b>{btResult.diagnostics.stoppedReason ? ` (${btResult.diagnostics.stoppedReason})` : ""}</span>
            </div>
          )}
          <div className="scalper-kpi-grid">
            <div className={`scalper-kpi${btResult.metrics.netPnlInr >= 0 ? " is-profit" : " is-loss"}`}>
              <span>Net P&amp;L</span>
              <b>{signedMoney(btResult.metrics.netPnlInr)}</b>
              <small>Gross {signedMoney(btResult.metrics.grossPnlInr)}</small>
            </div>
            <div className="scalper-kpi">
              <span>Charges</span>
              <b>{money(btResult.metrics.chargesInr)}</b>
              <small>{btResult.metrics.trades} round-trips</small>
            </div>
            <div className="scalper-kpi">
              <span>Win Rate</span>
              <b>{btResult.metrics.winRatePct}%</b>
              <small>{btResult.metrics.wins}W / {btResult.metrics.losses}L</small>
            </div>
            <div className="scalper-kpi">
              <span>Profit Factor</span>
              <b>{btResult.metrics.profitFactor}</b>
              <small>Max DD {money(btResult.metrics.maxDrawdownInr)}</small>
            </div>
            <div className="scalper-kpi is-profit">
              <span>Avg Win</span>
              <b>{signedMoney(btResult.metrics.avgWinInr)}</b>
              <small>Best {signedMoney(btResult.metrics.bestTradeInr)}</small>
            </div>
            <div className="scalper-kpi is-loss">
              <span>Avg Loss</span>
              <b>{signedMoney(btResult.metrics.avgLossInr)}</b>
              <small>Worst {signedMoney(btResult.metrics.worstTradeInr)}</small>
            </div>
          </div>
          {renderEquitySvg()}
          <div className="scalper-exit-pills">
            {Object.entries(btResult.exitReasons || {}).map(([k, v]: any) => (
              <span key={k} className="scalper-exit-pill">{k}: {v}</span>
            ))}
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>#</th><th>Time</th><th>Side</th><th>Setup</th><th>Pattern</th><th>Entry</th><th>Peak</th><th>Exit</th><th>Pts</th><th>Gross</th><th>Charges</th><th>Net ₹</th><th>Hold</th><th>Exit Reason</th>
                </tr>
              </thead>
              <tbody>
                {(btResult.trades || []).map((t: any) => (
                  <tr key={t.index}>
                    <td>{t.index}</td>
                    <td>{fmtTime(t.entryTime)}</td>
                    <td>{t.side}{t.isRollover ? " · RO" : ""}</td>
                    <td>{t.triggerType}</td>
                    <td>{t.patternTag && t.patternTag !== "NONE" ? t.patternTag : "—"}</td>
                    <td>₹{t.entryPrice}</td>
                    <td>₹{t.peakPrice}</td>
                    <td>₹{t.exitPrice}</td>
                    <td>{t.points > 0 ? `+${t.points}` : t.points}</td>
                    <td>{signedMoney(t.grossPnlInr)}</td>
                    <td>₹{t.chargesInr}</td>
                    <td className={t.netPnlInr >= 0 ? "scalper-pnl-pos" : "scalper-pnl-neg"}>{signedMoney(t.netPnlInr)}</td>
                    <td>{t.holdSeconds}s</td>
                    <td>{t.exitReason}</td>
                  </tr>
                ))}
                {!(btResult.trades?.length) && <tr><td colSpan={14} style={{ color: "#78919b" }}>No qualifying scalp signals found on this date/strike. Try switching 1m/5m or lowering Min Vol Ratio.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {false && s1Result && (
        <div className="scalper-card">
          <div className="scalper-card-head">
            <h3>
              Strategy 1 Results · {s1Result.expiry}
              {s1Result.fromDate && s1Result.toDate ? ` · ${fmtDateShort(s1Result.fromDate)} – ${fmtDateShort(s1Result.toDate)}` : ""} (15m)
            </h3>
            <div className="scalper-actions">
              <small>
                {s1Result.cached ? `Loaded from DB${s1Result.savedAt ? ` · ${fmtTime(new Date(s1Result.savedAt).getTime())}` : ""}` : "Saved to DB"} · {s1Result.summary.daysWithData} day(s) · {s1Result.summary.totalTrades} trades
              </small>
              <button type="button" className="scalper-btn-secondary" disabled={s1Busy} onClick={() => void 0}>
                Re-run fresh
              </button>
            </div>
          </div>
          <div className="scalper-kpi-grid">
            <div className={`scalper-kpi${s1Result.summary.totalNetPnlInr >= 0 ? " is-profit" : " is-loss"}`}>
              <span>Total Net P&amp;L</span>
              <b>{signedMoney(s1Result.summary.totalNetPnlInr)}</b>
              <small>Gross {signedMoney(s1Result.summary.totalGrossPnlInr)}</small>
            </div>
            <div className="scalper-kpi">
              <span>Green / Red Days</span>
              <b>{s1Result.summary.greenDays}W / {s1Result.summary.redDays}L</b>
              <small>{s1Result.summary.daysWithData} day(s) checked</small>
            </div>
            <div className="scalper-kpi">
              <span>Win Rate</span>
              <b>{s1Result.summary.winRatePct}%</b>
              <small>{s1Result.summary.totalWins}W / {s1Result.summary.totalLosses}L trades</small>
            </div>
            <div className="scalper-kpi">
              <span>Profit Factor</span>
              <b>{s1Result.summary.profitFactor}</b>
              <small>Charges {money(s1Result.summary.totalChargesInr)}</small>
            </div>
            <div className="scalper-kpi is-profit">
              <span>Best Day</span>
              <b>{s1Result.summary.bestDay ? signedMoney(s1Result.summary.bestDay.netPnlInr) : "—"}</b>
              <small>{s1Result.summary.bestDay ? `${fmtDateFull(s1Result.summary.bestDay.date)} · ${s1Result.summary.bestDay.strike}` : "—"}</small>
            </div>
            <div className="scalper-kpi is-loss">
              <span>Worst Day</span>
              <b>{s1Result.summary.worstDay ? signedMoney(s1Result.summary.worstDay.netPnlInr) : "—"}</b>
              <small>{s1Result.summary.worstDay ? `${fmtDateFull(s1Result.summary.worstDay.date)} · ${s1Result.summary.worstDay.strike}` : "—"}</small>
            </div>
          </div>

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Date</th><th>Day</th><th>ATM Strike</th><th>Open Spot</th><th>Trades</th><th>Win %</th><th>Gross</th><th>Charges</th><th>Net ₹</th><th>PF</th><th>Max DD</th><th></th>
                </tr>
              </thead>
              <tbody>
                {(s1Result.days || []).map((d: any) => (
                  <React.Fragment key={d.date}>
                    <tr className="scalper-clickable-row" onClick={() => setExpandedDay(expandedDay === d.date ? "" : d.date)}>
                      <td>{fmtDateFull(d.date)}</td>
                      <td>{d.weekday}</td>
                      <td><b>{d.selectedStrike}</b></td>
                      <td>{d.dayOpenSpot ? `₹${d.dayOpenSpot}` : "—"}</td>
                      <td>{d.metrics.trades} ({d.metrics.wins}W/{d.metrics.losses}L)</td>
                      <td>{d.metrics.winRatePct}%</td>
                      <td>{signedMoney(d.metrics.grossPnlInr)}</td>
                      <td>₹{d.metrics.chargesInr}</td>
                      <td className={d.metrics.netPnlInr >= 0 ? "scalper-pnl-pos" : "scalper-pnl-neg"}>{signedMoney(d.metrics.netPnlInr)}</td>
                      <td>{d.metrics.profitFactor}</td>
                      <td>{money(d.metrics.maxDrawdownInr)}</td>
                      <td style={{ color: "#7ef0be", fontSize: "9.5px" }}>{expandedDay === d.date ? "Hide" : "Trades"}</td>
                    </tr>
                    {expandedDay === d.date && (
                      <tr>
                        <td colSpan={12} style={{ background: "#071219", padding: "10px" }}>
                          {d.trades?.length ? (
                            <table>
                              <thead>
                                <tr>
                                  <th>#</th><th>Time</th><th>Side</th><th>Spot Entry</th><th>Spot SL (Rule)</th><th>Candle</th><th>Opt Entry</th><th>Target</th><th>Exit</th><th>Opt Pts</th><th>Net ₹</th><th>Reason</th>
                                </tr>
                              </thead>
                              <tbody>
                                {d.trades.map((t: any) => (
                                  <tr key={`${d.date}-s1-${t.index}`}>
                                    <td>{t.index}</td>
                                    <td>{fmtTime(t.entryTime)}</td>
                                    <td><b>{t.side}</b></td>
                                    <td>₹{t.entrySpot}</td>
                                    <td>₹{t.stopSpot} ({t.spotSlPts}pt · {t.slRule})</td>
                                    <td>{t.candleRangePts}pt</td>
                                    <td>₹{t.entryOptPrice}</td>
                                    <td>₹{t.targetOptPrice}</td>
                                    <td>₹{t.exitOptPrice}</td>
                                    <td>{t.optionPts > 0 ? `+${t.optionPts}` : t.optionPts}</td>
                                    <td className={t.netPnlInr >= 0 ? "scalper-pnl-pos" : "scalper-pnl-neg"}>{signedMoney(t.netPnlInr)}</td>
                                    <td>{t.exitReason}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : (
                            <span style={{ color: "#78919b" }}>No qualifying 15m All-Touch setup inside 09:15–10:00 AM on {d.date} (checked {d.signalsChecked || 0} bar(s)).</span>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
          {s1Result.skippedDates?.length > 0 && (
            <small style={{ color: "#809aa5", fontFamily: "'DM Mono', monospace" }}>
              Skipped: {s1Result.skippedDates.map((s: any) => `${s.date} (${s.reason})`).join(" · ")}
            </small>
          )}
        </div>
      )}

      {tab === "lab" && labResult && (
        <div className="scalper-card">
          <div className="scalper-card-head">
            <h3>
              All-20 Leaderboard · {labResult.expiry}
              {labResult.fromDate && labResult.toDate ? ` · ${fmtDateShort(labResult.fromDate)} – ${fmtDateShort(labResult.toDate)}` : ""}
            </h3>
            <div className="scalper-actions">
              <small>
                {labResult.cached ? `Loaded from DB${labResult.savedAt ? ` · ${fmtTime(new Date(labResult.savedAt).getTime())}` : ""}` : "Saved to DB"} · {labResult.daysCount} day(s)
              </small>
              <button type="button" className="scalper-btn-secondary" disabled={labBusy} onClick={() => runStrategyLab(true)}>
                Re-run fresh
              </button>
            </div>
          </div>

          {labResult.winner && (
            <div className="scalper-notice">
              <b>#1 Leader: {labResult.winner.name}</b> — Net{" "}
              <span className={labResult.winner.netPnlInr >= 0 ? "scalper-pnl-pos" : "scalper-pnl-neg"}>
                {signedMoney(labResult.winner.netPnlInr)}
              </span>{" "}
              · Win {labResult.winner.winRatePct}% · {labResult.winner.totalTrades} trade(s) · PF {labResult.winner.profitFactor}
              {labResult.winner.lowSampleWarning ? " (⚠️ < 5 trades — test a wider range before picking!)" : ""}
            </div>
          )}

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>#</th><th>Strategy</th><th>Style</th><th>TF · Window</th><th>Trades</th><th>Win %</th><th>G/R Days</th><th>Gross</th><th>Charges</th><th>Net ₹</th><th>PF</th><th>Max DD</th><th></th>
                </tr>
              </thead>
              <tbody>
                {(labResult.leaderboard || []).map((row: any) => {
                  const s = row.summary;
                  const isOpen = expandedStrat === row.id;
                  return (
                    <React.Fragment key={row.id}>
                      <tr
                        className={`scalper-clickable-row${row.rank === 1 ? " is-row-active" : ""}`}
                        onClick={() => setExpandedStrat(isOpen ? "" : row.id)}
                      >
                        <td><b>{row.rank === 1 ? "🥇 1" : row.rank}</b></td>
                        <td><b>{row.name}</b></td>
                        <td><span className="scalper-tag">{row.style}</span></td>
                        <td style={{ color: "#8ba6b1" }}>{row.tf} · {row.window}</td>
                        <td>{s.totalTrades} ({s.totalWins}W/{s.totalLosses}L)</td>
                        <td>{s.winRatePct}%</td>
                        <td>{s.greenDays}W / {s.redDays}L</td>
                        <td>{signedMoney(s.totalGrossPnlInr)}</td>
                        <td>{money(s.totalChargesInr)}</td>
                        <td className={s.totalNetPnlInr >= 0 ? "scalper-pnl-pos" : "scalper-pnl-neg"}><b>{signedMoney(s.totalNetPnlInr)}</b></td>
                        <td>{s.profitFactor}</td>
                        <td>{money(s.maxDrawdownInr)}</td>
                        <td style={{ color: "#7ef0be", fontSize: "9.5px" }}>{isOpen ? "Hide" : "Trades"}</td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={13} style={{ background: "#071219", padding: "10px" }}>
                            {row.days?.some((d: any) => d.trades?.length) ? (
                              <table>
                                <thead>
                                  <tr><th>Date</th><th>Strike</th><th>Time</th><th>Side</th><th>Entry</th><th>Exit</th><th>Pts</th><th>Net ₹</th><th>Setup / Exit</th></tr>
                                </thead>
                                <tbody>
                                  {row.days.flatMap((d: any) =>
                                    (d.trades || []).map((t: any) => (
                                      <tr key={`${row.id}-${d.date}-${t.index}`}>
                                        <td>{fmtDateShort(d.date)}</td>
                                        <td>{d.selectedStrike}</td>
                                        <td>{fmtTime(t.entryTime)}</td>
                                        <td><b>{t.side}</b></td>
                                        <td>₹{t.entryPrice ?? t.entryOptPrice}</td>
                                        <td>₹{t.exitPrice ?? t.exitOptPrice}</td>
                                        <td>{t.optionPts > 0 ? `+${t.optionPts}` : t.optionPts}</td>
                                        <td className={t.netPnlInr >= 0 ? "scalper-pnl-pos" : "scalper-pnl-neg"}>{signedMoney(t.netPnlInr)}</td>
                                        <td style={{ color: "#8ba6b1" }}>{t.note || t.slRule || ""} · {t.exitReason}</td>
                                      </tr>
                                    )),
                                  )}
                                </tbody>
                              </table>
                            ) : (
                              <span style={{ color: "#78919b" }}>No qualifying signals for {row.name} in this date range.</span>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {labResult.skippedDates?.length > 0 && (
            <small style={{ color: "#809aa5", fontFamily: "'DM Mono', monospace" }}>
              Skipped: {labResult.skippedDates.map((s: any) => `${s.date} (${s.reason})`).join(" · ")}
            </small>
          )}
        </div>
      )}

      {tab === "backtest" && d10Result && (
        <div className="scalper-card">
          <div className="scalper-card-head">
            <h3>
              Donchian 10-Bar Results · {d10Result.expiry}
              {d10Result.fromDate && d10Result.toDate ? ` · ${fmtDateShort(d10Result.fromDate)} – ${fmtDateShort(d10Result.toDate)}` : ""} (5m)
            </h3>
            <div className="scalper-actions">
              <small>
                {d10Result.cached ? `Loaded from DB${d10Result.savedAt ? ` · ${fmtTime(new Date(d10Result.savedAt).getTime())}` : ""}` : "Saved to DB"} · {d10Result.summary.daysWithData} day(s) · {d10Result.summary.totalTrades} trades
              </small>
              <button type="button" className="scalper-btn-secondary" disabled={d10Busy} onClick={() => runDonchian10Backtest(true)}>
                Re-run fresh
              </button>
            </div>
          </div>
          <div className="scalper-kpi-grid">
            <div className={`scalper-kpi${d10Result.summary.totalNetPnlInr >= 0 ? " is-profit" : " is-loss"}`}>
              <span>Total Net P&amp;L</span>
              <b>{signedMoney(d10Result.summary.totalNetPnlInr)}</b>
              <small>Gross {signedMoney(d10Result.summary.totalGrossPnlInr)}</small>
            </div>
            <div className="scalper-kpi">
              <span>Green / Red Days</span>
              <b>{d10Result.summary.greenDays}W / {d10Result.summary.redDays}L</b>
              <small>{d10Result.summary.daysWithData} trading day(s)</small>
            </div>
            <div className="scalper-kpi">
              <span>Win Rate</span>
              <b>{d10Result.summary.winRatePct}%</b>
              <small>{d10Result.summary.totalWins}W / {d10Result.summary.totalLosses}L trades</small>
            </div>
            <div className="scalper-kpi">
              <span>Profit Factor</span>
              <b>{d10Result.summary.profitFactor}</b>
              <small>Charges {money(d10Result.summary.totalChargesInr)}</small>
            </div>
            <div className="scalper-kpi is-profit">
              <span>Best Day</span>
              <b>{d10Result.summary.bestDay ? signedMoney(d10Result.summary.bestDay.netPnlInr) : "—"}</b>
              <small>{d10Result.summary.bestDay ? fmtDateFull(d10Result.summary.bestDay.date) : "—"}</small>
            </div>
            <div className="scalper-kpi is-loss">
              <span>Worst Day</span>
              <b>{d10Result.summary.worstDay ? signedMoney(d10Result.summary.worstDay.netPnlInr) : "—"}</b>
              <small>{d10Result.summary.worstDay ? fmtDateFull(d10Result.summary.worstDay.date) : "—"}</small>
            </div>
          </div>

          {d10Result.days?.length > 0 && (() => {
            const maxAbs = Math.max(500, ...d10Result.days.map((d: any) => Math.abs(d.metrics.netPnlInr)));
            return (
              <div className="scalper-day-bars" aria-label="Daily Donchian-10 net P&L bars">
                {d10Result.days.map((d: any) => {
                  const pct = Math.min(100, (Math.abs(d.metrics.netPnlInr) / maxAbs) * 100);
                  const pos = d.metrics.netPnlInr >= 0;
                  return (
                    <button
                      type="button"
                      key={d.date}
                      className={`scalper-day-bar-item${expandedDay === d.date ? " is-selected" : ""}`}
                      onClick={() => setExpandedDay(expandedDay === d.date ? "" : d.date)}
                    >
                      <span className={pos ? "scalper-pnl-pos" : "scalper-pnl-neg"}>{signedMoney(d.metrics.netPnlInr)}</span>
                      <div className="scalper-day-bar-track">
                        <div className={`scalper-day-bar-fill${pos ? " is-pos" : " is-neg"}`} style={{ height: `${Math.max(8, pct)}%` }} />
                      </div>
                      <b>{d.weekday}, {fmtDateShort(d.date)}</b>
                      <small>{d.selectedStrike} · {d.metrics.trades}T</small>
                    </button>
                  );
                })}
              </div>
            );
          })()}

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Date</th><th>Day</th><th>ATM Strike</th><th>Open Spot</th><th>Trades</th><th>Win %</th><th>Gross</th><th>Charges</th><th>Net ₹</th><th>PF</th><th>Max DD</th><th></th>
                </tr>
              </thead>
              <tbody>
                {(d10Result.days || []).map((d: any) => (
                  <React.Fragment key={d.date}>
                    <tr className="scalper-clickable-row" onClick={() => setExpandedDay(expandedDay === d.date ? "" : d.date)}>
                      <td>{fmtDateFull(d.date)}</td>
                      <td>{d.weekday}</td>
                      <td><b>{d.selectedStrike}</b></td>
                      <td>{d.dayOpenSpot ? `₹${d.dayOpenSpot}` : "—"}</td>
                      <td>{d.metrics.trades} ({d.metrics.wins}W/{d.metrics.losses}L)</td>
                      <td>{d.metrics.winRatePct}%</td>
                      <td>{signedMoney(d.metrics.grossPnlInr)}</td>
                      <td>₹{d.metrics.chargesInr}</td>
                      <td className={d.metrics.netPnlInr >= 0 ? "scalper-pnl-pos" : "scalper-pnl-neg"}>{signedMoney(d.metrics.netPnlInr)}</td>
                      <td>{d.metrics.profitFactor}</td>
                      <td>{money(d.metrics.maxDrawdownInr)}</td>
                      <td style={{ color: "#7ef0be", fontSize: "9.5px" }}>{expandedDay === d.date ? "Hide" : "Trades"}</td>
                    </tr>
                    {expandedDay === d.date && (
                      <tr>
                        <td colSpan={12} style={{ background: "#071219", padding: "10px" }}>
                          {d.trades?.length ? (
                            <table>
                              <thead>
                                <tr><th>#</th><th>Time</th><th>Side</th><th>Entry</th><th>Peak</th><th>Exit</th><th>Pts</th><th>Net ₹</th><th>Exit Reason</th></tr>
                              </thead>
                              <tbody>
                                {d.trades.map((t: any) => (
                                  <tr key={`${d.date}-d10-${t.index}`}>
                                    <td>{t.index}</td>
                                    <td>{fmtTime(t.entryTime)}</td>
                                    <td><b>{t.side}</b></td>
                                    <td>₹{t.entryPrice}</td>
                                    <td>₹{t.peakPrice}</td>
                                    <td>₹{t.exitPrice}</td>
                                    <td>{t.optionPts > 0 ? `+${t.optionPts}` : t.optionPts}</td>
                                    <td className={t.netPnlInr >= 0 ? "scalper-pnl-pos" : "scalper-pnl-neg"}>{signedMoney(t.netPnlInr)}</td>
                                    <td>{t.exitReason}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : (
                            <span style={{ color: "#78919b" }}>No Donchian 10-Bar breakouts on {d.date}.</span>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
          {d10Result.skippedDates?.length > 0 && (
            <small style={{ color: "#809aa5", fontFamily: "'DM Mono', monospace" }}>
              Skipped: {d10Result.skippedDates.map((s: any) => `${s.date} (${s.reason})`).join(" · ")}
            </small>
          )}
        </div>
      )}

      {(tab === "backtest" || tab === "lab") && savedReports.length > 0 && (() => {
        const currentKind: "SCALPER_DONCHIAN10" | "SCALPER_LAB" =
          tab === "lab" ? "SCALPER_LAB" : "SCALPER_DONCHIAN10";
        const allSelected = savedReports.length > 0 && selectedReportIds.length === savedReports.length;
        const isLab = tab === "lab";

        const parseMeta = (r: any) => {
          const c = r.params?.config || {};
          const tf = isLab ? "Lab" : "5m";
          const lots = c.lots || (String(r.label || "").match(/(\d+)L/)?.[1] ?? "—");
          const expiryStr = r.params?.expiry || (String(r.label || "").match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? r.keyDate);
          const fromStr = r.params?.fromDate || "";
          const toStr = r.params?.toDate || "";
          const daysStr = r.params?.days || (String(r.label || "").match(/(\d+)d/)?.[1] ?? "");
          const ml = Number(c.maxDailyLossInr || 0);
          const streak = c.maxConsecutiveLosses != null ? Number(c.maxConsecutiveLosses) : null;
          const rollover = `SL ${c.stopLossPts ?? 7}`;
          const mode = `${c.maxTradesPerDay ?? 4}T`;
          const groupKey = fromStr && toStr
            ? `${expiryStr}__${tf}__${fromStr}_${toStr}`
            : `${expiryStr}__${tf}__${daysStr || "3"}`;
          const groupTitle = fromStr && toStr
            ? `${isLab ? "Lab " : "Donchian-10 "}Expiry ${fmtDateFull(expiryStr)} · ${fmtDateShort(fromStr)} – ${fmtDateShort(toStr)}`
            : `${isLab ? "Lab " : "Donchian-10 "}Expiry ${fmtDateFull(expiryStr)} · Last ${daysStr || "3"}d`;
          return { tf, lots, strikeStr: "—", ml, streak, rollover, mode, groupKey, groupTitle };
        };

        const groupMap = new Map<string, { title: string; items: Array<{ r: any; meta: ReturnType<typeof parseMeta> }> }>();
        for (const r of savedReports) {
          const meta = parseMeta(r);
          if (!groupMap.has(meta.groupKey)) {
            groupMap.set(meta.groupKey, { title: meta.groupTitle, items: [] });
          }
          groupMap.get(meta.groupKey)!.items.push({ r, meta });
        }
        const groups = Array.from(groupMap.entries());

        return (
          <div className="scalper-card scalper-saved-strip">
            <div className="scalper-card-head">
              <h3>Saved DB Reports ({isLab ? "All 20 Lab" : "Donchian 10-Bar"})</h3>
              <div className="scalper-actions">
                <small>{savedReports.length} saved · {groups.length} group(s) · 0 API calls</small>
                <button
                  type="button"
                  className="scalper-btn-secondary"
                  disabled={reportsBusy}
                  onClick={() => setSelectedReportIds(allSelected ? [] : savedReports.map((r: any) => r.id))}
                >
                  {allSelected ? "Clear selection" : "Select all"}
                </button>
                {selectedReportIds.length > 0 && (
                  <button
                    type="button"
                    className="scalper-btn-danger"
                    disabled={reportsBusy}
                    onClick={() => bulkDeleteReports(currentKind, false)}
                  >
                    Delete selected ({selectedReportIds.length})
                  </button>
                )}
                <button
                  type="button"
                  className="scalper-btn-danger"
                  disabled={reportsBusy}
                  onClick={() => bulkDeleteReports(currentKind, true)}
                >
                  Delete all
                </button>
              </div>
            </div>

            <div className="scalper-report-groups">
              {groups.map(([gKey, group]) => {
                const gIds = group.items.map((x) => x.r.id);
                const gAllChecked = gIds.every((id) => selectedReportIds.includes(id));
                return (
                  <div key={gKey} className="scalper-report-group">
                    <div className="scalper-report-group-head">
                      <div className="scalper-report-group-title">
                        <b>{group.title}</b>
                        <span>{group.items.length} run{group.items.length === 1 ? "" : "s"}</span>
                      </div>
                      <div className="scalper-actions">
                        <button
                          type="button"
                          className="scalper-group-btn"
                          disabled={reportsBusy}
                          onClick={() =>
                            setSelectedReportIds((prev) =>
                              gAllChecked
                                ? prev.filter((id) => !gIds.includes(id))
                                : Array.from(new Set([...prev, ...gIds])),
                            )
                          }
                        >
                          {gAllChecked ? "Unselect group" : "Select group"}
                        </button>
                        <button
                          type="button"
                          className="scalper-group-btn is-danger"
                          disabled={reportsBusy}
                          onClick={() => bulkDeleteReports(currentKind, false, gIds, group.title)}
                        >
                          Delete group
                        </button>
                      </div>
                    </div>
                    <div className="table-scroll">
                      <table className="scalper-report-table">
                        <thead>
                          <tr>
                            <th style={{ width: 28 }}></th>
                            <th>Lots</th>
                            <th>Max Loss</th>
                            <th>Streak</th>
                            <th>Opt SL</th>
                            <th>Cap</th>
                            <th>Trades</th>
                            <th>Net P&amp;L</th>
                            <th>Saved At</th>
                            <th style={{ width: 92 }}></th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.items.map(({ r, meta }) => {
                            const net = Number(r.metrics?.totalNetPnlInr ?? r.metrics?.netPnlInr ?? NaN);
                            const isPos = Number.isFinite(net) && net >= 0;
                            const tradesCount = r.metrics?.totalTrades ?? r.metrics?.trades ?? "—";
                            const checked = selectedReportIds.includes(r.id);
                            const activeLoaded =
                              (isLab ? labResult?.reportId : d10Result?.reportId) === r.id;
                            return (
                              <tr
                                key={r.id}
                                className={`${checked ? "is-row-selected" : ""}${activeLoaded ? " is-row-active" : ""}`}
                              >
                                <td>
                                  <input
                                    type="checkbox"
                                    className="scalper-chip-check"
                                    checked={checked}
                                    disabled={reportsBusy}
                                    aria-label={`Select report ${r.label || r.keyDate}`}
                                    onChange={() => toggleReportSelect(r.id)}
                                  />
                                </td>
                                <td>{meta.lots}L</td>
                                <td>{meta.ml > 0 ? money(meta.ml) : "—"}</td>
                                <td>{meta.streak === null ? "—" : meta.streak === 0 ? "OFF" : `${meta.streak}L`}</td>
                                <td>
                                  <span className={`scalper-tag${meta.rollover !== "OFF" && meta.rollover !== "—" ? " is-mint" : ""}`}>
                                    {meta.rollover}
                                  </span>
                                </td>
                                <td>
                                  <span className={`scalper-tag${meta.mode === "Auto" ? " is-mint" : ""}`}>
                                    {meta.mode}
                                  </span>
                                </td>
                                <td>{tradesCount}</td>
                                <td className={isPos ? "scalper-pnl-pos" : "scalper-pnl-neg"}>
                                  {Number.isFinite(net) ? signedMoney(net) : "—"}
                                </td>
                                <td style={{ color: "#7f9ca7" }}>
                                  {r.createdAt
                                    ? new Date(r.createdAt).toLocaleString("en-IN", {
                                        timeZone: "Asia/Kolkata",
                                        day: "2-digit",
                                        month: "short",
                                        hour: "2-digit",
                                        minute: "2-digit",
                                      })
                                    : "—"}
                                </td>
                                <td className="scalper-report-actions-cell">
                                  <button
                                    type="button"
                                    className="scalper-group-btn is-load"
                                    onClick={() => openSavedReport(r.id, currentKind)}
                                  >
                                    {activeLoaded ? "Loaded" : "Load"}
                                  </button>
                                  <button
                                    type="button"
                                    className="scalper-chip-del"
                                    title="Delete this report"
                                    aria-label="Delete this report"
                                    disabled={reportsBusy}
                                    onClick={() => deleteOneReport(r.id, currentKind)}
                                  >
                                    ×
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}
    </section>
  );
}
