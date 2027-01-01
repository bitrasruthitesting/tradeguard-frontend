import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  CircleDollarSign,
  Database,
  LockKeyhole,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
} from "lucide-react";
import "./styles.css";
const NiftyV2 = React.lazy(() => import("./NiftyV2"));
const NiftyScalper = React.lazy(() => import("./NiftyScalper"));

const API =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV
    ? "http://localhost:4000"
    : "https://api.nifty-dashboard.in");
const MARKETS = ["NIFTY", "GOLDM"];
const UNITS_PER_LOT: Record<string, number> = { NIFTY: 65, GOLDM: 100 };
const todayIST = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const csrfHeaders = () => ({
  "content-type": "application/json",
  "X-App-CSRF": sessionStorage.getItem("tg-csrf-token") || "",
});
const money = (value: unknown) =>
  value == null
    ? "—"
    : `${Number(value) < 0 ? "−" : ""}₹${Math.abs(Number(value)).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const toPaise = (value: unknown) => Math.round(Number(value) * 100);

function strikeWindow(
  contracts: any[] = [],
  expiry: string,
  referencePrice: number | null,
) {
  const rows = contracts
    .filter((item) => item.expiry === expiry)
    .sort((a, b) => a.strike - b.strike);
  if (!rows.length || !Number.isFinite(referencePrice))
    return { rows: [], atmStrike: null, centerIndex: -1 };
  const centerIndex = rows.reduce(
    (best, item, index) =>
      Math.abs(item.strike - referencePrice) <
      Math.abs(rows[best].strike - referencePrice)
        ? index
        : best,
    0,
  );
  return {
    rows: rows.slice(Math.max(0, centerIndex - 2), centerIndex + 3),
    atmStrike: rows[centerIndex].strike,
    centerIndex,
  };
}

function strikeLabel(
  item: any,
  view: { rows: any[]; atmStrike: number | null },
) {
  if (item.strike === view.atmStrike) return `${item.strike} · ATM`;
  const distance = Math.abs(
    view.rows.findIndex((row) => row.strike === item.strike) -
      view.rows.findIndex((row) => row.strike === view.atmStrike),
  );
  return item.strike < (view.atmStrike ?? item.strike)
    ? `${item.strike} · CE ${distance} ITM / PE ${distance} OTM`
    : `${item.strike} · CE ${distance} OTM / PE ${distance} ITM`;
}

async function request(path: string, options: RequestInit = {}): Promise<any> {
  const response = await fetch(`${API}${path}`, {
    ...options,
    credentials: "include",
    cache: "no-store",
  });
  let body: any = {};
  try {
    body = await response.json();
  } catch {
    /* response may be empty */
  }
  if (!response.ok) {
    if (response.status === 404 && path.startsWith("/api/market/contracts")) {
      throw new Error(
        "The running backend does not provide the SAHI contracts API yet. Deploy the updated backend, then reopen this page.",
      );
    }
    if (response.status === 429)
      throw new Error(
        `SAHI rate limit reached. The request is being held back; retry after ${body.retryAfter || "1"} second(s).`,
      );
    const error: any = new Error(
      body.error || `Request failed (${response.status}).`,
    );
    error.status = response.status;
    error.code = body.code;
    error.details = body.details;
    throw error;
  }
  return body;
}

function parseCsv(text: string, candleSize: string) {
  const rows = text
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(",").map((cell) => cell.trim()));
  if (rows.length < 2)
    throw new Error("The CSV needs a header and at least one candle row.");
  const headers = rows
    .shift()
    .map((value) => value.toLowerCase().replaceAll(" ", "_"));
  const index = (names) =>
    names.map((name) => headers.indexOf(name)).find((value) => value >= 0);
  const timeIndex = index([
    "timestamp",
    "datetime",
    "date_time",
    "time",
    "date",
  ]);
  const openIndex = index(["open", "o"]);
  const highIndex = index(["high", "h"]);
  const lowIndex = index(["low", "l"]);
  const closeIndex = index(["close", "c"]);
  const volumeIndex = index(["volume", "vol", "v"]);
  const oiIndex = index(["open_interest", "oi"]);
  if (
    [timeIndex, openIndex, highIndex, lowIndex, closeIndex].some(
      (value) => value == null,
    )
  )
    throw new Error(
      "CSV headers must include timestamp, open, high, low and close. Prices are rupees.",
    );
  const parseTime = (value) => {
    if (/^\d{10,13}$/.test(value)) {
      const raw = Number(value);
      return raw < 1e12 ? raw * 1000 : raw;
    }
    if (/^\d{4}-\d{2}-\d{2}([ T].*)?$/.test(value))
      return Date.parse(
        `${value.replace(" ", "T")}${/[zZ]|[+-]\d\d:\d\d$/.test(value) ? "" : "+05:30"}`,
      );
    const match =
      /^(\d{2})[/-](\d{2})[/-](\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
        value,
      );
    if (match)
      return Date.parse(
        `${match[3]}-${match[2]}-${match[1]}T${match[4]}:${match[5]}:${match[6] || "00"}+05:30`,
      );
    return NaN;
  };
  const intervalMs =
    Number.parseInt(candleSize, 10) *
    (candleSize.endsWith("h") ? 60 : 1) *
    60000;
  return rows
    .filter((row) => row.length >= headers.length)
    .map((row) => {
      const timestamp = parseTime(row[timeIndex]);
      const prices = [openIndex, highIndex, lowIndex, closeIndex].map((field) =>
        toPaise(row[field]),
      );
      const volume =
        volumeIndex == null || row[volumeIndex] === ""
          ? 0
          : Number(row[volumeIndex]);
      const oi =
        oiIndex == null || row[oiIndex] === "" ? null : Number(row[oiIndex]);
      if (
        !Number.isSafeInteger(timestamp) ||
        timestamp % intervalMs !== 0 ||
        prices.some((value) => !Number.isSafeInteger(value)) ||
        !Number.isFinite(volume)
      )
        throw new Error(
          "CSV has an invalid or misaligned timestamp, OHLC price, or volume.",
        );
      return [...[timestamp], ...prices, volume, ...(oi == null ? [] : [oi])];
    });
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    request("/api/auth/session")
      .then((value) => {
        if (value.csrfToken)
          sessionStorage.setItem("tg-csrf-token", value.csrfToken);
        setSession(value);
      })
      .catch((reason) =>
        setSession({ configured: false, error: reason.message }),
      );
  }, []);
  const login = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const value = await request("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      sessionStorage.setItem("tg-csrf-token", value.csrfToken);
      setSession({ authenticated: true, configured: true });
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  };
  if (!session)
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <div className="eyebrow">TRADE GUARDIAN</div>
          <h1>Connecting to workspace…</h1>
        </div>
      </div>
    );
  if (session.configured === false)
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <LockKeyhole />
          <div className="eyebrow">PRIVATE WORKSPACE</div>
          <h1>Sign-in is not configured</h1>
          <p>
            Set APP_OWNER_PASSWORD and APP_SESSION_SECRET on the backend, then
            restart the API.
          </p>
          <div className="inline-error">
            {session.error || "Owner authentication is unavailable."}
          </div>
        </div>
      </div>
    );
  if (session.authenticated) return children;
  return (
    <div className="auth-shell">
      <form className="auth-card" onSubmit={login}>
        <div className="eyebrow">PRIVATE WORKSPACE</div>
        <h1>Trade Guardian</h1>
        <p>Sign in to use saved strategy inputs and private replay reports.</p>
        <label>
          Owner password
          <input
            autoComplete="current-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </label>
        {error && <div className="inline-error">{error}</div>}
        <button className="primary-button" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}

function MarketBacktest({
  market,
  onFinished,
}: {
  market: string;
  onFinished?: () => void;
}) {
  const [form, setForm] = useState({
    date: todayIST(),
    candleSize: "5m",
    expiry: "",
    strike: "",
    high: "",
    low: "",
    targets: ["", "", "", "", "", "", ""],
    lots: "1",
    lotSize: "",
    tickSize: "",
    priceMultiplier: "1",
    charges: "",
    slippage: "0",
    spread: "0",
    maxTrades: "20",
    maxOrders: "30",
    cooldownBars: "2",
    minRewardRisk: "1.5",
  });
  const replayDateRef = useRef<HTMLInputElement>(null);
  const [catalog, setCatalog] = useState(null);
  const [sourceMode, setSourceMode] = useState("sahi");
  const [ceFile, setCeFile] = useState(null);
  const [peFile, setPeFile] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const update = (key, value) =>
    setForm((current) => ({ ...current, [key]: value }));
  const selectedContract = useMemo(
    () =>
      catalog?.contracts?.find(
        (item) =>
          item.expiry === form.expiry &&
          String(item.strike) === String(form.strike),
      ) || null,
    [catalog, form.expiry, form.strike],
  );

  useEffect(() => {
    let active = true;
    request(
      `/api/storage/inputs?scope=paper&market=${market}&date=${form.date}`,
    )
      .then(({ input }) => {
        if (!active || !input) return;
        setForm((current) => ({
          ...current,
          ...input,
          high: input.high || input.ceHigh || input.peHigh || current.high,
          low: input.low || input.ceLow || input.peLow || current.low,
          targets:
            Array.isArray(input.targets) && input.targets.some(Boolean)
              ? input.targets
              : Array.isArray(input.ceTargets) && input.ceTargets.some(Boolean)
                ? input.ceTargets
                : Array.isArray(input.peTargets) &&
                    input.peTargets.some(Boolean)
                  ? input.peTargets
                  : current.targets,
          maxTrades: String(input.maxTrades || current.maxTrades),
          maxOrders: String(input.maxOrders || current.maxOrders),
          cooldownBars: String(input.cooldownBars ?? current.cooldownBars),
          minRewardRisk: String(input.minRewardRisk ?? current.minRewardRisk),
        }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [market, form.date]);

  useEffect(() => {
    if (!selectedContract) return;
    const meta = selectedContract.CE;
    setForm((current) => ({
      ...current,
      lotSize: String(UNITS_PER_LOT[market]),
      tickSize: (meta.tickSizePaise / 100).toFixed(2),
      priceMultiplier: String(meta.priceMultiplier),
    }));
  }, [selectedContract]);

  const loadContracts = async () => {
    setBusy(true);
    setError("");
    setStatus("Loading the daily instrument master…");
    try {
      const data = await request(
        `/api/market/contracts?market=${market}&date=${form.date}`,
      );
      setCatalog(data);
      if (!data.contracts.length)
        throw new Error(
          `No CE/PE option pairs for ${market} were found in the current SAHI instrument master.`,
        );
      const expiry = data.expiries[0];
      const window = strikeWindow(data.contracts, expiry, data.atmReference);
      if (!window.atmStrike) {
        setForm((current) => ({ ...current, expiry, strike: "" }));
        setError(
          data.atmReferenceError ||
            `SAHI did not return an underlying price to center the ${market} strikes around ATM.`,
        );
        setStatus(
          `Loaded contracts from the ${data.masterDate} instrument master; ATM reference unavailable.`,
        );
        return;
      }
      const pair = data.contracts.find(
        (item) => item.expiry === expiry && item.strike === window.atmStrike,
      );
      setForm((current) => ({
        ...current,
        expiry,
        strike: window.rows.some(row => String(row.strike) === current.strike && current.expiry === expiry) ? current.strike : "",
        lotSize: String(UNITS_PER_LOT[market]),
        tickSize: (pair.CE.tickSizePaise / 100).toFixed(2),
        priceMultiplier: String(pair.CE.priceMultiplier),
      }));
      setStatus(
        `Loaded contracts · ATM ₹${data.atmReference.toLocaleString("en-IN")} · showing two strikes on each side.`,
      );
    } catch (reason) {
      setError(reason.message);
      setStatus("");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    loadContracts();
  }, [market, form.date]);

  const fileCandles = async (file) => {
    if (!file)
      throw new Error(`Select the ${file === ceFile ? "CE" : "PE"} CSV file.`);
    return parseCsv(await file.text(), form.candleSize);
  };

  const fetchCandles = async (contract, side, date) => {
    const from = Date.parse(`${date}T00:00:00+05:30`);
    const to = Date.parse(`${date}T23:59:59+05:30`);
    return request(
      `/api/market/candles?instrumentId=${contract[side].id}&size=${form.candleSize}&from=${from}&to=${to}`,
    );
  };

  const run = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    setStatus("Validating inputs and loading completed candles…");
    try {
      if (
        !form.high ||
        !form.low ||
        form.targets.slice(0, 6).some((value) => !value)
      )
        throw new Error("Enter High, Low and all six required targets.");
      if (sourceMode === "sahi" && !selectedContract)
        throw new Error(
          "Load the SAHI contract list and select an expiry/strike first.",
        );
      const {
        date,
        candleSize,
        expiry,
        strike,
        high,
        low,
        targets,
        lots,
        lotSize,
        tickSize,
        priceMultiplier,
        charges,
        slippage,
        spread,
        maxTrades,
        maxOrders,
        cooldownBars,
        minRewardRisk,
      } = form;
      const inputToSave = {
        date,
        candleSize,
        expiry,
        strike,
        high,
        low,
        targets,
        lots,
        lotSize,
        tickSize,
        priceMultiplier,
        charges,
        slippage,
        spread,
        maxTrades,
        maxOrders,
        cooldownBars,
        minRewardRisk,
      };
      await request("/api/storage/inputs", {
        method: "PUT",
        headers: csrfHeaders(),
        body: JSON.stringify({
          scope: "paper",
          market,
          date: form.date,
          input: inputToSave,
        }),
      });
      let ceCandles;
      let peCandles;
      if (sourceMode === "sahi") {
        const [ce, pe] = await Promise.all([
          fetchCandles(selectedContract, "CE", form.date),
          fetchCandles(selectedContract, "PE", form.date),
        ]);
        ceCandles = ce.candles;
        peCandles = pe.candles;
      } else {
        if (!ceFile || !peFile)
          throw new Error("Choose both CE and PE candle CSV files.");
        [ceCandles, peCandles] = await Promise.all([
          fileCandles(ceFile),
          fileCandles(peFile),
        ]);
      }
      setStatus(
        `Loaded ${ceCandles.length} CE and ${peCandles.length} PE candle rows. Running paper replay…`,
      );
      const config = {
        market,
        candleSize: form.candleSize,
        lots: Number(form.lots),
        lotSize: UNITS_PER_LOT[market],
        tickSizePaise: toPaise(form.tickSize),
        priceMultiplier: Number(form.priceMultiplier),
        highPaise: toPaise(form.high),
        lowPaise: toPaise(form.low),
        targetsPaise: form.targets.map((value) =>
          value === "" ? null : toPaise(value),
        ),
        estimatedRoundTripCostsInr: Number(form.charges || 0),
        slippagePaisePerUnit: toPaise(form.slippage || 0),
        spreadPaisePerUnit: toPaise(form.spread || 0),
        maxTradesPerDay: Number(form.maxTrades || 1),
        maxExecutedOrdersPerDay: Number(form.maxOrders || 30),
        orderWarningThreshold: 15,
        cooldownBarsAfterLoss: Number(form.cooldownBars || 0),
        minNetRewardRisk: Number(form.minRewardRisk || 1.5),
        stopLimitOffsetPaise: 50,
        oppositeRecoveryPaise: 200,
      };
      const response = await request("/api/paper/backtest", {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({
          source: sourceMode === "sahi" ? "SAHI" : "uploaded",
          date: form.date,
          config,
          ceCandles,
          peCandles,
        }),
      });
      setResult({ ...response.result, _cached: Boolean(response.cached) });
      setStatus(
        response.cached
          ? "Loaded saved report from MongoDB (identical inputs; zero recompute)."
          : response.persisted
          ? "Replay complete · result saved to database."
          : "Replay complete · database is not connected, so this result is not persisted.",
      );
      onFinished?.();
    } catch (reason) {
      setError(reason.message);
      setStatus("");
    } finally {
      setBusy(false);
    }
  };

  const expiries = catalog?.expiries || [];
  const strikes = strikeWindow(
    catalog?.contracts || [],
    form.expiry,
    catalog?.atmReference ?? null,
  );
  return (
    <section className="panel backtest-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">{market} PAPER REPLAY</div>
          <h2>{market === "NIFTY" ? "Nifty" : "Gold Mini"} backtest</h2>
        </div>
        <span className="mode-tag">NO BROKER ORDERS</span>
      </div>
      <div className="bt-split-layout">
        <div className="bt-inputs-col">
      <form onSubmit={run}>
        <div className="form-grid">
          <label>
            Replay date
            <span className="date-picker-control">
              <input
                ref={replayDateRef}
                type="date"
                value={form.date}
                onChange={(event) => update("date", event.target.value)}
                required
              />
              <button
                type="button"
                aria-label={`Choose ${market} replay date`}
                title="Choose replay date"
                onClick={() => {
                  const input = replayDateRef.current as
                    | (HTMLInputElement & { showPicker?: () => void })
                    | null;
                  try {
                    if (input?.showPicker) input.showPicker();
                    else input?.focus();
                  } catch {
                    input?.focus();
                  }
                }}
              >
                <CalendarDays size={15} />
              </button>
            </span>
          </label>
          <label>
            Candle interval
            <select
              value={form.candleSize}
              onChange={(event) => update("candleSize", event.target.value)}
            >
              {["1m", "3m", "5m", "15m", "30m", "1h"].map((size) => (
                <option key={size}>{size}</option>
              ))}
            </select>
          </label>
          <label>
            Option expiry
            <select
              value={form.expiry}
              onChange={(event) => {
                const expiry = event.target.value;
                update("expiry", expiry);
                update("strike", "");
              }}
            >
              <option value="">
                {catalog ? "Select expiry" : "Loading contracts…"}
              </option>
              {expiries.map((expiry) => (
                <option key={expiry}>{expiry}</option>
              ))}
            </select>
          </label>
          <label>
            Strike · 2 ITM / ATM / 2 OTM
            <select
              value={form.strike}
              onChange={(event) => {
                const nextStrike = event.target.value;
                update("strike", nextStrike);
                setResult(null);
                setError("");
                setStatus(
                  nextStrike
                    ? `Strike ${nextStrike} selected. Run the replay to load its CE/PE candles.`
                    : "Select a strike to continue.",
                );
              }}
            >
              <option value="">
                {catalog?.atmReference == null
                  ? "ATM reference unavailable"
                  : "Select a strike"}
              </option>
              {strikes.rows.map((contract) => (
                <option key={contract.strike} value={contract.strike}>
                  {strikeLabel(contract, strikes)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="hidden-market-data-logic" aria-hidden="true">
          <div className="source-row">
            <div>
              <b>Candle data source</b>
              <span>
                Use SAHI historical candles or upload paired OHLC CSV files.
              </span>
            </div>
            <div className="button-tabs">
              <button
                type="button"
                className={sourceMode === "sahi" ? "active" : ""}
                onClick={() => setSourceMode("sahi")}
              >
                SAHI
              </button>
              <button
                type="button"
                className={sourceMode === "csv" ? "active" : ""}
                onClick={() => setSourceMode("csv")}
              >
                CSV upload
              </button>
            </div>
          </div>
          {sourceMode === "sahi" ? (
            <button
              type="button"
              className="secondary-button"
              onClick={loadContracts}
              disabled={busy}
            >
              {busy ? "Loading contracts…" : "Refresh SAHI contracts"}
            </button>
          ) : (
            <div className="form-grid upload-grid">
              <label>
                CE candle CSV
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(event) =>
                    setCeFile(event.target.files?.[0] || null)
                  }
                />
              </label>
              <label>
                PE candle CSV
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(event) =>
                    setPeFile(event.target.files?.[0] || null)
                  }
                />
              </label>
              <small>
                CSV columns: timestamp, open, high, low, close, volume,
                open_interest (optional). Prices must be in rupees; timestamps
                must align to the selected candle interval.
              </small>
            </div>
          )}
          {selectedContract && sourceMode === "sahi" && (
            <div className="contract-note">
              ATM anchor · ₹{catalog.atmReference?.toLocaleString("en-IN")} from{" "}
              {catalog.atmReferenceSource === "SAHI_5M_OPENING_CANDLE"
                ? "the selected date’s first completed 5-minute underlying candle"
                : "latest SAHI underlying quote"}
              <br />
              CE · {selectedContract.CE.symbol} · PE ·{" "}
              {selectedContract.PE.symbol}
            </div>
          )}
        </div>
        {selectedContract && sourceMode === "sahi" && (
          <div className="contract-note">
            Selected pair · CE {selectedContract.CE.symbol} · PE{" "}
            {selectedContract.PE.symbol}
            <br />
            ATM anchor ·{" "}
            {catalog?.atmReference == null
              ? "unavailable for this date"
              : `₹${catalog.atmReference.toLocaleString("en-IN")} · ${catalog.atmReferenceSource === "SAHI_5M_OPENING_CANDLE" ? "opening 5-minute candle" : "SAHI quote"}`}{" "}
            · {strikes.rows.length} strikes shown (2 ITM / ATM / 2 OTM)
          </div>
        )}
        <div className="level-heading">
          <div className="eyebrow">STRATEGY LEVELS · PRICES IN RUPEES</div>
          <span>Shared High/Low · 6 required targets · T7 optional</span>
        </div>
        <div className="form-grid two-col">
          <label>
            High entry level
            <input
              inputMode="decimal"
              value={form.high}
              onChange={(event) => update("high", event.target.value)}
              placeholder="e.g. 210.00"
            />
          </label>
          <label>
            Low level
            <input
              inputMode="decimal"
              value={form.low}
              onChange={(event) => update("low", event.target.value)}
              placeholder="e.g. 147.00"
            />
          </label>
          {form.targets.map((target, index) => (
            <label key={index}>
              T{index + 1}
              {index === 6 ? " · optional" : ""}
              <input
                inputMode="decimal"
                value={target}
                onChange={(event) =>
                  update(
                    "targets",
                    form.targets.map((item, targetIndex) =>
                      targetIndex === index ? event.target.value : item,
                    ),
                  )
                }
                placeholder={`Target ${index + 1}`}
              />
            </label>
          ))}
          <label>
            Lots
            <input
              type="number"
              min="1"
              max="100"
              step="1"
              value={form.lots}
              onChange={(event) => update("lots", event.target.value)}
            />
            <small>
              {UNITS_PER_LOT[market]} units per lot ·{" "}
              {Number(form.lots || 1) * UNITS_PER_LOT[market]} units requested
            </small>
          </label>
        </div>
        <div className="risk-note">
          <ShieldCheck size={15} />A valid signal will not be skipped for
          per-trade/day risk, low reward/risk, or exhausted targets. The initial
          stop sits below the lowest of configured Low, recent swing Low, and
          2×ATR; it is not forced inside the ₹3,000/₹1,000 cap. Target trailing
          can tighten it later. Estimated risk may exceed the cap; gaps can
          exceed the stop.
        </div>
        <div
          className="form-grid form-grid-risk hidden-risk-controls"
          aria-hidden="true"
        >
          <label>
            Lots
            <input
              type="number"
              min="1"
              step="1"
              value={form.lots}
              onChange={(event) => update("lots", event.target.value)}
            />
          </label>
          <label>
            Units per lot
            <input
              type="number"
              min="1"
              step="1"
              value={form.lotSize}
              onChange={(event) => update("lotSize", event.target.value)}
              disabled={Boolean(selectedContract && sourceMode === "sahi")}
              required
            />
          </label>
          <label>
            Contract multiplier
            <input
              type="number"
              min="0.0001"
              step="any"
              value={form.priceMultiplier}
              onChange={(event) =>
                update("priceMultiplier", event.target.value)
              }
              disabled={Boolean(selectedContract && sourceMode === "sahi")}
              required
            />
          </label>
          <label>
            Tick size · ₹
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={form.tickSize}
              onChange={(event) => update("tickSize", event.target.value)}
              disabled={Boolean(selectedContract && sourceMode === "sahi")}
              required
            />
          </label>
          <label>
            Brokerage, exchange & tax · round trip ₹
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.charges}
              onChange={(event) => update("charges", event.target.value)}
              placeholder="Entry + exit estimate"
            />
          </label>
          <label>
            Slippage per unit · ₹
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.slippage}
              onChange={(event) => update("slippage", event.target.value)}
            />
          </label>
          <label>
            Round-trip spread per unit · ₹
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.spread}
              onChange={(event) => update("spread", event.target.value)}
            />
          </label>
          <label>
            Maximum entries in this replay
            <input
              type="number"
              min="1"
              max="100"
              step="1"
              value={form.maxTrades}
              onChange={(event) => update("maxTrades", event.target.value)}
            />
          </label>
          <label>
            Maximum executed orders · warn at 15
            <input
              type="number"
              min="2"
              max="100"
              step="1"
              value={form.maxOrders}
              onChange={(event) => update("maxOrders", event.target.value)}
            />
          </label>
          <label>
            Loss cooldown · completed 5m bars
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              value={form.cooldownBars}
              onChange={(event) => update("cooldownBars", event.target.value)}
            />
          </label>
          <label>
            Minimum net reward/risk
            <input
              type="number"
              min="0.5"
              max="10"
              step="0.1"
              value={form.minRewardRisk}
              onChange={(event) => update("minRewardRisk", event.target.value)}
            />
          </label>
        </div>
        {status && <div className="status-note">{status}</div>}
        {error && <div className="inline-error">{error}</div>}
        <button className="primary-button" disabled={busy}>
          {busy ? "Running replay…" : `Run ${market} paper backtest`}
        </button>
      </form>
        </div>
        <aside className="bt-timeline-panel">
          <div className="eyebrow">BACKTEST TIMELINE</div>
          <div className="live-timeline-heading">
            <h3>{market} replay results</h3>
            <div className="live-timeline-status">
              <span className={`live-state-pill compact ${result ? (result.metrics.netPnlInr >= 0 ? "tone-active" : "tone-warn") : "tone-idle"}`}>
                {busy ? "RUNNING" : result ? `${result.metrics.trades} TRADES` : "READY"}
              </span>
            </div>
          </div>
          {!result ? (
            <div className="bt-empty-timeline">
              <p>{busy ? "Fetching SAHI candles and replaying the strategy…" : `Set your ${market} levels and click “Run ${market} paper backtest” to view P&L metrics and the full event timeline here.`}</p>
            </div>
          ) : (
        <div className="result-wrap bt-result-wrap">
          <div className="result-heading">
            <div>
              <div className="eyebrow">
                RESULT · {result.date} · {result.candleSize}
                {result._cached ? " · LOADED FROM DB" : ""}
              </div>
              <h3 className={result.metrics.netPnlInr >= 0 ? "bt-net-pos" : "bt-net-neg"}>
                {result.metrics.netPnlInr > 0 ? "+" : ""}{money(result.metrics.netPnlInr)} net estimated
              </h3>
            </div>
            <span>
              {result.metrics.trades} closed trade
              {result.metrics.trades === 1 ? "" : "s"}
            </span>
          </div>
          <div className="cost-summary">
            <div>
              <span>Completed trades</span>
              <b>{result.metrics.trades}</b>
            </div>
            <div>
              <span>Executed orders · entry + exit</span>
              <b>{result.metrics.simulatedOrders}</b>
            </div>
            <div>
              <span>Gross P&amp;L</span>
              <b>{money(result.metrics.grossPnlInr)}</b>
            </div>
            <div>
              <span>Estimated brokerage &amp; charges</span>
              <b>{money(result.metrics.estimatedChargesInr)}</b>
            </div>
            <div>
              <span>Average net / trade</span>
              <b>{money(result.metrics.averageNetPerTradeInr)}</b>
            </div>
          </div>
          <div className="metric-grid">
            <Metric
              label="Win rate"
              value={`${result.metrics.winRatePct.toFixed(1)}%`}
            />
            <Metric
              label="Profit factor"
              value={
                result.metrics.profitFactor == null
                  ? "—"
                  : result.metrics.profitFactor.toFixed(2)
              }
            />
            <Metric
              label="Max drawdown"
              value={money(result.metrics.maxDrawdownInr)}
            />
            <Metric
              label="Max loss streak"
              value={result.metrics.maxConsecutiveLosses}
            />
          </div>
          <div className="timeline-title">
            Replay timeline{" "}
            <span>{result.events.length} events · oldest first</span>
          </div>
          <ol className="event-list bt-event-list-scroll">
            {result.events.map((event, index) => (
              <li key={`${event.timestamp}-${index}`}>
                <time>
                  {new Date(event.timestamp).toLocaleTimeString("en-IN", {
                    timeZone: "Asia/Kolkata",
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })}
                </time>
                <b>{event.type.replaceAll("_", " ")}</b>
                <p>
                  {event.message}
                  {event.type === "EXIT" &&
                  Number.isFinite(Number(event.exitPaise))
                    ? ` · Exit price ${money(Number(event.exitPaise) / 100)}`
                    : ""}
                </p>
              </li>
            ))}
          </ol>
          <details className="assumptions">
            <summary>Data and fill assumptions</summary>
            <p>
              {result.data.pairedCompletedCandles} aligned completed candles ·{" "}
              {result.data.unmatchedCe} unmatched CE · {result.data.unmatchedPe}{" "}
              unmatched PE.
            </p>
            {result.assumptions.map((item) => (
              <p key={item}>{item}</p>
            ))}
          </details>
        </div>
          )}
        </aside>
      </div>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="metric-card">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

function App() {
  const [page, setPage] = useState(() => {
    const saved = localStorage.getItem("tg-active-page") || "nifty";
    return saved === "backtest" ? "nifty" : saved;
  });
  const [niftyTab, setNiftyTab] = useState<"live" | "backtest">(
    () => (localStorage.getItem("tg-nifty-v1-tab") === "backtest" ? "backtest" : "live"),
  );
  const [goldmTab, setGoldmTab] = useState<"live" | "backtest">(
    () => (localStorage.getItem("tg-goldm-tab") === "backtest" ? "backtest" : "live"),
  );
  const setNiftyTabSaved = (next: "live" | "backtest") => {
    setNiftyTab(next);
    localStorage.setItem("tg-nifty-v1-tab", next);
  };
  const setGoldmTabSaved = (next: "live" | "backtest") => {
    setGoldmTab(next);
    localStorage.setItem("tg-goldm-tab", next);
  };
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState("");
  const [goldmToast, setGoldmToast] = useState<any>(null);
  const navigatePage = (next: string) => {
    localStorage.setItem("tg-active-page", next);
    setPage(next);
  };
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem("tg-sidebar-collapsed") === "true",
  );
  const toggleSidebar = () =>
    setSidebarCollapsed((current) => {
      const next = !current;
      localStorage.setItem("tg-sidebar-collapsed", String(next));
      return next;
    });
  useEffect(() => {
    request("/api/health")
      .then(setHealth)
      .catch((reason) => setHealthError(reason.message));
  }, []);
  const logout = async () => {
    try {
      await request("/api/auth/logout", {
        method: "POST",
        headers: csrfHeaders(),
      });
    } catch {}
    sessionStorage.removeItem("tg-csrf-token");
    window.location.reload();
  };
  return (
    <div className={`app-shell ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      <aside className="sidebar">
        <div className="sidebar-brand-row">
          <div className="brand-mark">
            <Activity size={20} />
          </div>
          <button
            className="sidebar-toggle"
            onClick={toggleSidebar}
            aria-label={
              sidebarCollapsed ? "Expand side menu" : "Collapse side menu"
            }
            title={sidebarCollapsed ? "Expand side menu" : "Collapse side menu"}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen size={16} />
            ) : (
              <PanelLeftClose size={16} />
            )}
          </button>
        </div>
        <div className="brand-text">
          <b>TRADE GUARDIAN</b>
          <span>SAHI TRADE WORKSPACE</span>
        </div>
        <nav>
          <NavButton
            id="nifty-v2"
            active={page}
            onClick={navigatePage}
            icon={<ChartNoAxesCombined size={17} />}
            label="Nifty V2 Backtest"
          />
          <NavButton
            id="journal"
            active={page}
            onClick={navigatePage}
            icon={<BookOpen size={17} />}
            label="Trading Journal"
          />
          <NavButton
            id="settings"
            active={page}
            onClick={navigatePage}
            icon={<Database size={17} />}
            label="Strategy Settings"
          />
        </nav>
        <div className="side-bottom">
          <div
            className="connection-line"
            title={`SAHI market data ${health?.marketData?.configured ? "configured" : "not configured"}`}
          >
            <i
              className={health?.marketData?.configured ? "dot" : "dot muted"}
            />
            <span className="connection-name">SAHI</span>
            <span className="connection-state">
              {health?.marketData?.configured ? "configured" : "not configured"}
            </span>
          </div>
          <div
            className="connection-line"
            title={`MongoDB ${health?.storage?.connected ? "connected" : "offline"}`}
          >
            <i className={health?.storage?.connected ? "dot" : "dot muted"} />
            <span className="connection-name">MongoDB</span>
            <span className="connection-state">
              {health?.storage?.connected ? "connected" : "offline"}
            </span>
          </div>
          <button className="logout-button" onClick={logout} title="Sign out">
            <LogOut size={14} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>
      <main className="main-content">
        <header className="topbar">
          <div className="topbar-title-group">
            <div className="eyebrow">PRIVATE STRATEGY WORKSPACE</div>
            <h1>
              {
                {
                  "nifty-v2": "Nifty V2 Backtest",
                  nifty: "Nifty V1",
                  scalper: "Nifty Live Scalper",
                  goldm: "GoldM",
                  journal: "Trading Journal",
                  settings: "Strategy Settings",
                }[page]
              }
            </h1>
          </div>
          <nav className="header-engine-nav" aria-label="Trading desks">
            <button
              type="button"
              className={`header-nav-pill${page === "nifty" ? " active" : ""}`}
              onClick={() => navigatePage("nifty")}
            >
              <Activity size={14} />
              <span>Nifty V1</span>
            </button>
            <button
              type="button"
              className={`header-nav-pill${page === "scalper" ? " active" : ""}`}
              onClick={() => navigatePage("scalper")}
            >
              <ShieldCheck size={14} />
              <span>Nifty Scalper</span>
            </button>
            <button
              type="button"
              className={`header-nav-pill${page === "goldm" ? " active" : ""}`}
              onClick={() => navigatePage("goldm")}
            >
              <CircleDollarSign size={14} />
              <span>GoldM</span>
            </button>
          </nav>
          {(page === "nifty" || page === "scalper") && (
            <span className="read-only-badge">
              <ShieldCheck size={14} /> DAILY ARM KEY REQUIRED
            </span>
          )}
        </header>
        {healthError && (
          <div className="inline-error global-error">{healthError}</div>
        )}
        {page === "nifty-v2" && (
          <React.Suspense fallback={<p>Loading Nifty V2…</p>}>
            <NiftyV2 {...{ request, csrfHeaders, todayIST, strikeWindow, strikeLabel }} />
          </React.Suspense>
        )}
        {page === "scalper" && (
          <React.Suspense fallback={<p>Loading Nifty Scalper…</p>}>
            <NiftyScalper {...{ request, csrfHeaders, todayIST, strikeWindow, strikeLabel }} />
          </React.Suspense>
        )}
        {page === "nifty" && (
          <div className="workspace-tab-shell">
            <div className="workspace-tabs-bar">
              <div className="workspace-tabs" role="tablist" aria-label="Nifty V1 mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={niftyTab === "live"}
                  className={niftyTab === "live" ? "active" : ""}
                  onClick={() => setNiftyTabSaved("live")}
                >
                  Live Monitor
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={niftyTab === "backtest"}
                  className={niftyTab === "backtest" ? "active" : ""}
                  onClick={() => setNiftyTabSaved("backtest")}
                >
                  Backtest
                </button>
              </div>
              <span className="workspace-tabs-hint">
                {niftyTab === "live" ? "V1 live orders & trailing cockpit" : "Historical V1 replay & metrics"}
              </span>
            </div>
            <div className={niftyTab === "live" ? "goldm-monitor-visible" : "goldm-monitor-hidden"}>
              <ReadOnlyMonitor
                market="NIFTY"
                configured={health?.marketData?.configured}
              />
            </div>
            {niftyTab === "backtest" && (
              <div className="single-backtest-wrap">
                <MarketBacktest market="NIFTY" />
              </div>
            )}
          </div>
        )}
        {page === "goldm" && (
          <div className="workspace-tabs-bar">
            <div className="workspace-tabs" role="tablist" aria-label="GoldM mode">
              <button
                type="button"
                role="tab"
                aria-selected={goldmTab === "live"}
                className={goldmTab === "live" ? "active" : ""}
                onClick={() => setGoldmTabSaved("live")}
              >
                Live Monitor
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={goldmTab === "backtest"}
                className={goldmTab === "backtest" ? "active" : ""}
                onClick={() => setGoldmTabSaved("backtest")}
              >
                Backtest
              </button>
            </div>
            <span className="workspace-tabs-hint">
              {goldmTab === "live" ? "Signal-only live monitor (manual SAHI orders)" : "Historical GoldM replay & metrics"}
            </span>
          </div>
        )}
        <div
          className={
            page === "goldm" && goldmTab === "live"
              ? "goldm-monitor-visible"
              : "goldm-monitor-hidden"
          }
        >
          <ReadOnlyMonitor
            market="GOLDM"
            configured={health?.marketData?.configured}
            onGoldmUpdate={setGoldmToast}
          />
        </div>
        {page === "goldm" && goldmTab === "backtest" && (
          <div className="single-backtest-wrap">
            <MarketBacktest market="GOLDM" />
          </div>
        )}
        {page === "settings" && <SettingsPage health={health} />}
        {page === "journal" && <JournalPage />}
      </main>
      {page !== "goldm" && goldmToast && (
        <div className="goldm-monitor-toast">
          <span className="dot" />
          <div>
            <b>GOLDM · {goldmToast.type}</b>
            <p>{goldmToast.message}</p>
            <time>
              {new Date(goldmToast.timestamp).toLocaleTimeString("en-IN", {
                timeZone: "Asia/Kolkata",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })}{" "}
              IST
            </time>
          </div>
        </div>
      )}
    </div>
  );
}

function NavButton({
  id,
  active,
  onClick,
  icon,
  label,
}: {
  id: string;
  active: string;
  onClick: (id: string) => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      className={`nav-button ${active === id ? "selected" : ""}`}
      onClick={() => onClick(id)}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function ReadOnlyMonitor({
  market,
  configured,
  onGoldmUpdate,
}: {
  market: string;
  configured?: boolean;
  onGoldmUpdate?: (update: any) => void;
}) {
  const [catalog, setCatalog] = useState(null);
  const [expiry, setExpiry] = useState("");
  const [strike, setStrike] = useState("");
  const [lots, setLots] = useState(1);
  const [savedInput, setSavedInput] = useState(null);
  const [levels, setLevels] = useState({
    high: "",
    low: "",
    targets: ["", "", "", "", "", "", ""],
  });
  const [result, setResult] = useState(null);
  const [resultScope, setResultScope] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(0);
  const [brokerOrders, setBrokerOrders] = useState<any[]>([]);
  const [ordersError, setOrdersError] = useState("");
  const [goldmMonitoring, setGoldmMonitoring] = useState(false);
  const [armKey, setArmKey] = useState("");
  const [armStatus, setArmStatus] = useState<any>(null);
  const [atmRetry,setAtmRetry] = useState(0);
  const [checkingAtm,setCheckingAtm] = useState(false);
  const [armBusy, setArmBusy] = useState(false);
  const [armMessage, setArmMessage] = useState("");
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const manualExpandedRef = useRef(false);
  const collapseStorageKey = `tg-live-inputs-collapsed:${market}:${todayIST()}`;
  const [inputsCollapsed, setInputsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`tg-live-inputs-collapsed:${market}:${todayIST()}`) === "1";
    } catch {
      return false;
    }
  });
  const setCollapsedPersisted = (next: boolean) => {
    manualExpandedRef.current = !next;
    setInputsCollapsed(next);
    try {
      localStorage.setItem(collapseStorageKey, next ? "1" : "0");
    } catch {
      // Ignore storage quota/privacy mode errors.
    }
  };
  useEffect(() => {
    manualExpandedRef.current = false;
    try {
      setInputsCollapsed(localStorage.getItem(collapseStorageKey) === "1");
    } catch {
      setInputsCollapsed(false);
    }
  }, [collapseStorageKey]);
  useEffect(() => {
    let active = true;
    const date = todayIST();
    setLoading(true);
    setError("");
    setCatalog(null);
    setResult(null);
    setResultScope("");
    setBrokerOrders([]);
    setOrdersError("");
    Promise.all([
      request(`/api/market/contracts?market=${market}&date=${date}`),
      request(`/api/storage/inputs?scope=paper&market=${market}&date=${date}`),
    ])
      .then(([data, saved]) => {
        if (!active) return;
        const input = saved.input;
        setCatalog(data);
        setSavedInput(input);
        setLots(Math.max(1, Number(input?.lots || 1)));
        const rawTargets = input?.targets?.some(Boolean)
          ? input.targets
          : input?.ceTargets?.some(Boolean)
            ? input.ceTargets
            : input?.peTargets || [];
        const fallbackTargets = Array.from(
          { length: 7 },
          (_, index) => rawTargets?.[index] ?? "",
        );
        setLevels({
          high: input?.high ?? input?.ceHigh ?? "",
          low: input?.low ?? input?.ceLow ?? "",
          targets: fallbackTargets,
        });
        const selectedExpiry = data.expiries?.includes(input?.expiry)
          ? input.expiry
          : data.expiries?.[0] || "";
        const selectedStrike = input?.expiry === selectedExpiry && data.contracts?.some(
          (item) =>
            item.expiry === selectedExpiry &&
            String(item.strike) === String(input?.strike),
        )
          ? String(input.strike)
          : "";
        setExpiry(selectedExpiry);
        setStrike(selectedStrike);
      })
      .catch((reason) => {
        if (active) setError(reason.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [market]);
  // The dated catalogue may arrive before the first five-minute bar closes.
  // Retry only the index reference, without reloading saved inputs or replacing
  // a strike that the user selected while waiting.
  const needsAtm = market==="NIFTY" && !!catalog?.contracts?.length &&
    !(Number.isFinite(catalog.atmReference) && catalog.atmReference>0);
  useEffect(()=>{
    if(!needsAtm){setCheckingAtm(false);return;}
    let active=true;
    let timer:number|undefined;
    async function refresh(){
      setCheckingAtm(true);
      try{
        const latest=await request("/api/market/contracts?market=NIFTY");
        if(!active)return;
        if(Number.isFinite(latest.atmReference)&&latest.atmReference>0){
          setCatalog(previous=>({...previous,atmReference:latest.atmReference,
            atmReferenceSource:"SAHI_LTP",atmReferenceAt:latest.atmReferenceAt,atmReferenceError:null}));
          return;
        }
      }catch{
        // The paired contracts remain usable for manual selection.
      }finally{
        if(active)setCheckingAtm(false);
      }
      if(active)timer=window.setTimeout(refresh,60000);
    }
    refresh();
    return ()=>{active=false;window.clearTimeout(timer);};
  },[needsAtm,expiry,atmRetry]);
  useEffect(() => {
    setGoldmMonitoring(false);
  }, [market]);
  const strikeChoices = strikeWindow(
    catalog?.contracts || [],
    expiry,
    catalog?.atmReference ?? null,
  );
  const selected =
    strikeChoices.rows.find((item) => String(item.strike) === strike) ||
    catalog?.contracts?.find(
      (item) => item.expiry === expiry && String(item.strike) === strike,
    ) ||
    null;
  const manualRows=needsAtm?catalog.contracts.filter(item=>item.expiry===expiry&&item.CE&&item.PE)
    .sort((a,b)=>a.strike-b.strike):[];
  const outsideWindow=market==="NIFTY"&&!needsAtm&&selected&&!strikeChoices.rows.includes(selected);
  const executionPlan = armStatus?.plans?.find((item:any)=>item.market===market && item.date===todayIST());
  const isArmedPlan = Boolean(executionPlan);
  useEffect(() => {
    if (!isArmedPlan || manualExpandedRef.current) return;
    setInputsCollapsed(true);
    try {
      localStorage.setItem(collapseStorageKey, "1");
    } catch {
      // Ignore storage quota/privacy mode errors.
    }
  }, [isArmedPlan, collapseStorageKey]);
  const monitored = executionPlan?.monitoredPair ?? selected;
  const [checkClock, setCheckClock] = useState(Date.now);
  useEffect(() => {
    if (market !== "NIFTY" || !executionPlan) return;
    const timer = window.setInterval(() => setCheckClock(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [market, Boolean(executionPlan)]);
  const checks: {kind:string; at:number; message:string}[] = executionPlan?.checks || [];
  const lastPoll = checks.find(row => row.kind === "Poll");
  const overdue = lastPoll && checkClock - lastPoll.at > 3 * executionPlan.pollIntervalMs;
  const checkTime = (at:number) => new Date(at).toLocaleTimeString("en-IN", {timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",second:"2-digit"});
  const monitorScope = `${market}:${monitored?.CE?.id || ""}:${monitored?.PE?.id || ""}`;
  const updateLevel = (key, value) =>
    setLevels((current) => ({ ...current, [key]: value }));
  const updateTarget = (index, value) =>
    setLevels((current) => ({
      ...current,
      targets: current.targets.map((item, targetIndex) =>
        targetIndex === index ? value : item,
      ),
    }));
  const strategyConfig = () => {
    const targetPrices = (values) =>
      (values || []).map((value) =>
        value === "" || value == null ? null : toPaise(value),
      );
    const targets = targetPrices(levels.targets);
    return {
      market,
      candleSize: "5m",
      lots: Number(lots || 1),
      lotSize: UNITS_PER_LOT[market],
      tickSizePaise: Number(selected.CE.tickSizePaise),
      priceMultiplier: Number(selected.CE.priceMultiplier),
      highPaise: toPaise(levels.high),
      lowPaise: toPaise(levels.low),
      targetsPaise: targets,
      legs: {
        CE: {
          highPaise: toPaise(levels.high),
          lowPaise: toPaise(levels.low),
          targetsPaise: targets,
        },
        PE: {
          highPaise: toPaise(levels.high),
          lowPaise: toPaise(levels.low),
          targetsPaise: targets,
        },
      },
      estimatedRoundTripCostsInr: Number(savedInput?.charges || 0),
      slippagePaisePerUnit: toPaise(savedInput?.slippage || 0),
      spreadPaisePerUnit: toPaise(savedInput?.spread || 0),
      maxTradesPerDay: Number(savedInput?.maxTrades || 20),
      maxExecutedOrdersPerDay: Number(savedInput?.maxOrders || 30),
      orderWarningThreshold: 15,
      cooldownBarsAfterLoss: Number(savedInput?.cooldownBars || 2),
      minNetRewardRisk: Number(savedInput?.minRewardRisk || 1.5),
      stopLimitOffsetPaise: 50,
      oppositeRecoveryPaise: 200,
    };
  };
  const inputIsValid =
    [levels.high, levels.low].every(
      (value) => value !== "" && Number.isFinite(Number(value)),
    ) &&
    levels.targets
      .slice(0, 6)
      .every((value) => value !== "" && Number.isFinite(Number(value)));

  const saveLiveInputs = async () => {
    if (!inputIsValid || !expiry || !strike) {
      setArmMessage(
        "Enter High, Low and six targets, then choose an expiry and strike.",
      );
      return;
    }
    setArmBusy(true);
    setArmMessage("");
    const input = {
      date: todayIST(),
      candleSize: "5m",
      expiry,
      strike,
      lots: String(lots),
      high: levels.high,
      low: levels.low,
      targets: levels.targets,
      ceHigh: levels.high,
      ceLow: levels.low,
      ceTargets: levels.targets,
      peHigh: levels.high,
      peLow: levels.low,
      peTargets: levels.targets,
    };
    try {
      await request("/api/storage/inputs", {
        method: "PUT",
        headers: csrfHeaders(),
        body: JSON.stringify({
          scope: "paper",
          market,
          date: todayIST(),
          input,
        }),
      });
      setSavedInput((current) => ({ ...current, ...input }));
      setArmMessage("Today’s live strategy inputs saved.");
      setCollapsedPersisted(true);
    } catch (reason) {
      setArmMessage(reason.message);
    } finally {
      setArmBusy(false);
    }
  };

  const refreshExecutionStatus = async () => {
    try {
      setArmStatus(await request("/api/live/status"));
    } catch (reason) {
      setArmMessage(reason.message);
    }
  };
  const syncBrokerOrders = async () => {
    if (!selected) {
      setSyncMessage("Select the NIFTY expiry and strike first.");
      return;
    }
    setSyncBusy(true);
    setSyncMessage("Reading the selected NIFTY position and orders from SAHI…");
    try {
      const body = await request("/api/live/sync", {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({ market }),
      });
      setSyncMessage(
        body.message ||
          "SAHI position, protective stop and target synchronized.",
      );
    } catch (reason) {
      setSyncMessage(reason.code ? `${reason.code} · ${reason.message}` : reason.message);
    } finally {
      void refreshExecutionStatus();
      try {
        const orders = await request("/api/live/orders");
        setBrokerOrders(orders.orders || []);
        setOrdersError("");
      } catch (reason) {
        setOrdersError(reason.message);
      }
      setSyncBusy(false);
    }
  };
  useEffect(() => {
    refreshExecutionStatus();
    const intervalMs = executionPlan ? 3000 : 15000;
    const timer = window.setInterval(refreshExecutionStatus, intervalMs);
    return () => window.clearInterval(timer);
  }, [Boolean(executionPlan)]);
  useEffect(() => {
    if (!monitored) return undefined;
    let active = true;
    let retryTimer: number | undefined;
    const refresh = async (isRetry = false) => {
      try {
        const body = await request("/api/live/orders");
        if (active) {
          setBrokerOrders(body.orders || []);
          setOrdersError("");
        }
      } catch (reason: any) {
        if (!active) return;
        const isRateLimit =
          reason?.status === 429 || /rate limit/i.test(String(reason?.message || ""));
        if (isRateLimit && !isRetry) {
          retryTimer = window.setTimeout(() => {
            void refresh(true);
          }, 2500);
          return;
        }
        setOrdersError(reason.message);
      }
    };
    refresh();
    const timer = window.setInterval(() => refresh(false), 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
      if (retryTimer) window.clearTimeout(retryTimer);
    };
  }, [monitored?.CE?.symbol, monitored?.PE?.symbol]);

  const armAutomaticExecution = async () => {
    if (!selected || !inputIsValid) {
      setArmMessage("Enter High, Low and six targets before arming.");
      return;
    }
    if (!armKey) {
      setArmMessage("Enter today’s arm key to start automatic orders.");
      return;
    }
    setArmBusy(true);
    setArmMessage("");
    try {
      const config = strategyConfig();
      const body = await request("/api/live/arm", {
        method: "POST",
        headers: csrfHeaders(),
        body: JSON.stringify({
          key: armKey,
          plan: { market, config, contract: selected },
        }),
      });
      setArmMessage(body.plan?.message || "Live execution armed.");
      setArmKey("");
      setCollapsedPersisted(true);
      await refreshExecutionStatus();
    } catch (reason) {
      setArmMessage(reason.message);
    } finally {
      setArmBusy(false);
    }
  };
  const disarmAutomaticExecution = async () => {
    setArmBusy(true);
    try {
      await request("/api/live/arm", {
        method: "DELETE",
        headers: csrfHeaders(),
      });
      setArmMessage("Disarmed. Existing protective stops remain at SAHI.");
      await refreshExecutionStatus();
    } catch (reason) {
      setArmMessage(reason.message);
    } finally {
      setArmBusy(false);
    }
  };

  useEffect(() => {
    if (!selected || !inputIsValid || (market === "GOLDM" && !goldmMonitoring))
      return undefined;
    let active = true;
    let timer: number | undefined;
    const refresh = async () => {
      try {
        const date = todayIST();
        const from = Date.parse(`${date}T00:00:00+05:30`);
        const to = Date.now();
        // Keep the paired history requests sequential. The backend also applies
        // a shared SAHI request queue for this preview and the live executor.
        const ce = await request(
          `/api/market/candles?instrumentId=${monitored.CE.id}&size=5m&from=${from}&to=${to}`,
        );
        const pe = await request(
          `/api/market/candles?instrumentId=${monitored.PE.id}&size=5m&from=${from}&to=${to}`,
        );
        const config = strategyConfig();
        const body = await request("/api/paper/monitor", {
          method: "POST",
          headers: csrfHeaders(),
          body: JSON.stringify({
            source: "SAHI_LIVE_READ_ONLY",
            date,
            config,
            ceCandles: ce.candles || [],
            peCandles: pe.candles || [],
          }),
        });
        if (active) {
          setResult(body.result);
          setResultScope(monitorScope);
          setLastUpdated(Date.now());
          setError("");
          if (market === "GOLDM") {
            const latest = body.result?.events?.at(-1);
            onGoldmUpdate?.({
              type: latest?.type?.replaceAll("_", " ") || "MONITORING",
              message:
                latest?.message || "Monitoring for the next qualifying setup.",
              timestamp: Date.now(),
            });
          }
        }
      } catch (reason) {
        if (active) setError(reason.message);
      } finally {
        if (active) timer = window.setTimeout(refresh, 60_000);
      }
    };
    refresh();
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [
    market,
    monitored?.CE?.id,
    monitored?.PE?.id,
    inputIsValid,
    levels,
    lots,
    goldmMonitoring,
    onGoldmUpdate,
  ]);

  const scopedResult = resultScope === monitorScope ? result : null;
  const events = scopedResult?.events || [];
  const latestEvent = events[events.length - 1];
  const normalizeSymbol = (value: unknown) => String(value || "").trim().toUpperCase();
  const selectedSymbols = monitored
    ? [monitored.CE.symbol, monitored.PE.symbol].map(normalizeSymbol).filter(Boolean)
    : [];
  const needsReview = /RECONCIL|PROTECTION_FAILED/.test(executionPlan?.state || "");
  const matchingOrders = brokerOrders.filter((order) =>
    selectedSymbols.includes(normalizeSymbol(order.symbol || order.trading_symbol)),
  );
  // ReadOnlyMonitor is reused while navigating between NIFTY and GOLDM. Drop
  // the previous market's snapshot immediately so its events cannot appear in
  // the other market's timeline while the new market is loading or stopped.
  useEffect(() => {
    setResult(null);
    setResultScope("");
    setLastUpdated(0);
    setError("");
    setBrokerOrders([]);
    setOrdersError("");
  }, [market, monitored?.CE?.id, monitored?.PE?.id]);
  const activeStatusLabel =
    executionPlan?.state ||
    (market === "GOLDM"
      ? goldmMonitoring
        ? "MONITORING"
        : "STOPPED"
      : "DISARMED");
  const isLiveActive =
    Boolean(executionPlan) || (market === "GOLDM" && goldmMonitoring);
  const statusTone = needsReview || executionPlan?.state === "EXECUTION_ERROR"
    ? "tone-warn"
    : executionPlan?.state === "POSITION_PROTECTED" || isLiveActive
      ? "tone-active"
      : "tone-idle";
  const hasUrgentAlert =
    Boolean(ordersError) ||
    needsReview ||
    executionPlan?.state === "EXECUTION_ERROR";
  const topLt = market === "NIFTY" ? executionPlan?.liveTracking : null;
  const topActiveSide = topLt?.activeSide ? String(topLt.activeSide).toLowerCase() : "";
  const topActiveLtpPaise =
    topLt?.mode === "IN_POSITION" && (topActiveSide === "ce" || topActiveSide === "pe")
      ? Number(topLt[topActiveSide]?.ltpPaise || 0)
      : 0;
  const topFillPaise = Number(topLt?.fillPricePaise || 0);
  const topQty = Number(topLt?.filledQty || 0);
  const liveOrderPnl =
    topLt?.mode === "IN_POSITION" && topActiveLtpPaise > 0 && topFillPaise > 0 && topQty > 0
      ? {
          perUnit: (topActiveLtpPaise - topFillPaise) / 100,
          total: ((topActiveLtpPaise - topFillPaise) / 100) * topQty,
          pct: ((topActiveLtpPaise - topFillPaise) / topFillPaise) * 100,
        }
      : null;
  const pnlTone = !liveOrderPnl
    ? ""
    : liveOrderPnl.total > 0
      ? " is-profit"
      : liveOrderPnl.total < 0
        ? " is-loss"
        : " is-flat";
  const formatSignedMoney = (val: number) =>
    `${val > 0 ? "+" : ""}${money(val)}`;
  const brokerOrdersCard = (
    <div className="live-secondary-card live-broker-card">
      <div className="live-section-subhead">
        <span>SAHI broker orders</span>
        {market === "NIFTY" && (
          <button
            type="button"
            className="secondary-button compact"
            onClick={syncBrokerOrders}
            disabled={
              syncBusy ||
              !selected ||
              !armStatus?.arm?.armed ||
              !armStatus?.orderWriteApiEnabled
            }
          >
            {syncBusy ? "Syncing…" : "Sync SAHI"}
          </button>
        )}
      </div>
      {market === "NIFTY" && executionPlan?.message && (
        <p className={executionPlan.state === "EXECUTION_ERROR" ? "inline-error live-plan-state" : "live-plan-state compact"}>
          {executionPlan.state === "EXECUTION_ERROR" ? "Order check: " : ""}
          {executionPlan.message}
        </p>
      )}
      {syncMessage && market === "NIFTY" && (
        <p className="live-broker-sync-message">{syncMessage}</p>
      )}
      {ordersError && (
        <div className="inline-error">
          Could not load SAHI order book: {ordersError}
        </div>
      )}
      <details className="live-broker-orders-disclosure">
        <summary>
          <span>BUY/SELL order history</span>
          <span>{ordersError || (needsReview && !matchingOrders.length) ? "Unverified" : matchingOrders.length + " orders"}</span>
        </summary>
        <div className="live-broker-orders-scroll">
          <div className="live-broker-order-list">
            <b>Recent orders</b>
            {matchingOrders.length
              ? matchingOrders
                  .slice()
                  .sort(
                    (a, b) =>
                      Number(b.last_modified_at || b.created_at || 0) -
                      Number(a.last_modified_at || a.created_at || 0),
                  )
                  .slice(0, 12)
                  .map((order) => (
                    <div
                      className="live-broker-order"
                      key={String(order.order_id)}
                    >
                      <time>
                        {order.created_at
                          ? new Date(order.created_at).toLocaleTimeString(
                              "en-IN",
                              {
                                timeZone: "Asia/Kolkata",
                                hour: "2-digit",
                                minute: "2-digit",
                              },
                            )
                          : "—"}
                      </time>
                      <b>
                        {order.txn_type === "B"
                          ? "BUY"
                          : order.txn_type === "S"
                            ? "SELL"
                            : order.txn_type || "ORDER"}{" "}
                        · {order.status || "—"}
                      </b>
                      <span>
                        {order.symbol || order.trading_symbol} · ID {order.order_id || "—"} ·{" "}
                        {order.order_type || order.type || "—"} ·{" "}
                        {Number(order.filled_qty || 0)}/
                        {Number(order.qty || 0)} filled · avg{" "}
                        {order.avg_price
                          ? money(Number(order.avg_price) / 100)
                          : "—"}{" "}
                        · limit{" "}
                        {order.price
                          ? money(Number(order.price) / 100)
                          : "—"}{" "}
                        · trigger{" "}
                        {order.trigger_price
                          ? money(Number(order.trigger_price) / 100)
                          : "—"}
                      </span>
                    </div>
                  ))
              : !ordersError && (
                  <p className="live-timeline-empty">
                    {needsReview ? "Verify the position and pending exits directly in SAHI. Automatic trailing is unconfirmed." : monitored
                      ? "No SAHI orders for this selected contract today."
                      : "Select a contract to load its orders."}
                  </p>
                )}
          </div>
        </div>
      </details>
    </div>
  );
  return (
    <section className={`panel disabled-panel live-monitor-panel${inputsCollapsed ? " is-focus-mode" : ""}`}>
      {inputsCollapsed ? (
        <div className="live-cockpit-bar" role="region" aria-label="Live cockpit summary and controls">
          <div className="live-cockpit-left">
            <span className="live-cockpit-market">{market}</span>
            <b className="live-cockpit-contract">
              {monitored
                ? `${expiry || "—"} · ${monitored.strike ?? strike ?? "—"}`
                : expiry && strike
                  ? `${expiry} · ${strike}`
                  : "Not selected"}
            </b>
            <span className="live-cockpit-meta">
              H <b>{levels.high !== "" ? `₹${levels.high}` : "—"}</b> · L <b>{levels.low !== "" ? `₹${levels.low}` : "—"}</b>
            </span>
            <span className="live-cockpit-meta">
              <b>{lots}L</b> · {lots * UNITS_PER_LOT[market]} qty
            </span>
            <span className={`live-state-pill compact ${statusTone}`}>
              <i className={`dot${isLiveActive ? "" : " muted"}`} />
              {activeStatusLabel}
            </span>
            {liveOrderPnl && (
              <span className={`live-pnl-pill${pnlTone}`} title={`Running P&L on ${topQty} qty @ ₹${(topFillPaise / 100).toFixed(2)}`}>
                P&amp;L <b>{formatSignedMoney(liveOrderPnl.total)}</b>
                <small>{liveOrderPnl.pct > 0 ? "+" : ""}{liveOrderPnl.pct.toFixed(1)}%</small>
              </span>
            )}
          </div>
          <div className="live-cockpit-right">
            <span className="live-cockpit-date">{todayIST()} IST</span>
            {market === "NIFTY" && (
              <button
                type="button"
                className="secondary-button compact"
                onClick={syncBrokerOrders}
                disabled={
                  syncBusy ||
                  !selected ||
                  !armStatus?.arm?.armed ||
                  !armStatus?.orderWriteApiEnabled
                }
              >
                {syncBusy ? "Syncing…" : "Sync SAHI"}
              </button>
            )}
            {market === "GOLDM" && (
              <button
                type="button"
                className="secondary-button compact"
                onClick={() => setGoldmMonitoring((current) => !current)}
                disabled={!inputIsValid || !selected}
              >
                {goldmMonitoring ? "Stop monitor" : "Start monitor"}
              </button>
            )}
            <button
              type="button"
              className="secondary-button compact live-collapse-toggle"
              onClick={() => setCollapsedPersisted(false)}
              aria-expanded={false}
            >
              <PanelLeftOpen size={13} />
              <span>Edit levels</span>
            </button>
            {market === "NIFTY" && armStatus?.arm?.armed && (
              <button
                type="button"
                className="secondary-button compact live-disarm-compact"
                onClick={disarmAutomaticExecution}
                disabled={armBusy}
              >
                Disarm
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="live-page-header">
          <div>
            <div className="eyebrow">{market} LIVE STRATEGY</div>
            <h2>
              {market === "NIFTY"
                ? "Contract, levels and automatic orders"
                : "Contract, levels and live signals"}
            </h2>
          </div>
          <div className="live-page-header-actions">
            <div className="live-date-chip">
              <span>Trading date · IST</span>
              <b>{todayIST()}</b>
            </div>
            <span className={`live-state-pill ${statusTone}`}>
              <i className={`dot${isLiveActive ? "" : " muted"}`} />
              {activeStatusLabel}
            </span>
            <button
              type="button"
              className="secondary-button compact live-collapse-toggle"
              onClick={() => setCollapsedPersisted(true)}
              aria-expanded={true}
            >
              <PanelLeftClose size={14} />
              <span>Hide inputs · Full tracker</span>
            </button>
          </div>
        </div>
      )}

      {inputsCollapsed && armMessage && (
        <div className="live-inline-toast">{armMessage}</div>
      )}

      <div className={`live-monitor-columns${inputsCollapsed ? " is-collapsed" : ""}`}>
        <div className="live-setup-column" hidden={inputsCollapsed}>
          <div className="level-heading">
            <div className="eyebrow">CONTRACT · EXPIRY</div>
            <span>{needsAtm?"All paired strikes":catalog?.atmReferenceSource==="SAHI_LTP"?"ATM based on last index price":"Five strikes centered on ATM"}</span>
          </div>
          {catalog?.contracts?.length > 0 && (
            <div className="form-grid">
              <label>
                Option expiry
                <select
                  value={expiry}
                  onChange={(event) => {
                    const next = event.target.value;
                    setExpiry(next);
                    setStrike("");
                  }}
                >
                  {catalog.expiries.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {needsAtm?"Strike · select manually":"Strike · 2 ITM / ATM / 2 OTM"}
                <select
                  value={strike}
                  onChange={(event) => setStrike(event.target.value)}
                >
                  {(needsAtm||strikeChoices.rows.length>0)&&<option value="">Select a strike</option>}
                  {manualRows.map(item=><option key={item.strike} value={item.strike}>{item.strike}</option>)}
                  {outsideWindow&&<option value={strike}>{strike} · selected</option>}
                  {!needsAtm&&!strikeChoices.rows.length && (
                    <option value="">
                      {loading
                        ? "Loading strikes…"
                        : "ATM reference unavailable"}
                    </option>
                  )}
                  {!needsAtm&&strikeChoices.rows.map((item) => (
                    <option key={item.strike} value={item.strike}>
                      {strikeLabel(item, strikeChoices)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {needsAtm&&<div className="contract-note" role="status">
            {checkingAtm?"Checking NIFTY index price…":"NIFTY index price unavailable. Retrying every minute."} Select any listed strike manually.{" "}
            <button type="button" className="secondary-button compact" disabled={checkingAtm} onClick={()=>setAtmRetry(v=>v+1)}>Retry ATM</button>
          </div>}
          {selected && (
            <div className="contract-note">
              CE · {selected.CE.symbol} · PE · {selected.PE.symbol} ·{" "}
              {UNITS_PER_LOT[market]} units per lot
            </div>
          )}
          <div className="level-heading">
            <div className="eyebrow">STRATEGY LEVELS · PRICES IN RUPEES</div>
            <span>Shared High/Low · six required targets · T7 optional</span>
          </div>
          <div className="form-grid two-col">
            <label>
              High entry level
              <input
                inputMode="decimal"
                value={levels.high}
                onChange={(event) => updateLevel("high", event.target.value)}
                placeholder="e.g. 210.00"
              />
            </label>
            <label>
              Low level
              <input
                inputMode="decimal"
                value={levels.low}
                onChange={(event) => updateLevel("low", event.target.value)}
                placeholder="e.g. 147.00"
              />
            </label>
            {levels.targets.slice(0, 6).map((value, index) => (
              <label key={`target-${index}`}>
                T{index + 1}
                <input
                  inputMode="decimal"
                  value={value}
                  onChange={(event) => updateTarget(index, event.target.value)}
                  placeholder={`Target ${index + 1}`}
                />
              </label>
            ))}
          </div>
          <div className="form-grid live-lot-control">
            <label>
              T7 · optional
              <input
                inputMode="decimal"
                value={levels.targets[6]}
                onChange={(event) => updateTarget(6, event.target.value)}
                placeholder="Target 7"
              />
            </label>
            <label>
              Lots
              <input
                type="number"
                min="1"
                max="100"
                step="1"
                value={lots}
                onChange={(event) =>
                  setLots(
                    Math.max(1, Math.min(100, Number(event.target.value) || 1)),
                  )
                }
              />
              <small>
                {UNITS_PER_LOT[market]} units per lot ·{" "}
                {lots * UNITS_PER_LOT[market]} units total
              </small>
            </label>
          </div>
          {(!inputIsValid || !selected) && (
            <div className="inline-error">
              {!selected
                ? loading
                  ? "Loading SAHI contracts…"
                  : "Select an expiry and strike to continue."
                : "Enter High, Low and six targets before arming."}
            </div>
          )}
          <div className="live-arm-box">
            <div className="eyebrow">
              {market === "NIFTY"
                ? "AUTOMATIC SAHI ORDER EXECUTION"
                : "GOLDM LIVE SIGNAL MONITOR"}
            </div>
            {market === "NIFTY" ? (
              <div className="live-arm-layout">
                <label>
                  Daily arm key
                  <input
                    type="password"
                    autoComplete="off"
                    value={armKey}
                    onChange={(event) => setArmKey(event.target.value)}
                    placeholder="Enter LIVE_ORDER_ARM_KEY"
                  />
                </label>
                <div className="live-arm-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={saveLiveInputs}
                    disabled={armBusy || !inputIsValid || !selected}
                  >
                    Save today’s inputs
                  </button>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={armAutomaticExecution}
                    disabled={armBusy||!!executionPlan}
                  >
                    {armBusy ? "Starting…" : executionPlan ? "NIFTY armed" : "Arm NIFTY automatic orders"}
                  </button>
                  {armStatus?.arm?.armed && (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={disarmAutomaticExecution}
                      disabled={armBusy}
                    >
                      Disarm all markets
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <p className="manual-order-note">
                  Start the live signal monitor after entering today’s levels.
                  The app will not place GoldM orders.
                </p>
                <div className="live-arm-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={saveLiveInputs}
                    disabled={armBusy || !inputIsValid || !selected}
                  >
                    Save today’s inputs
                  </button>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => setGoldmMonitoring((current) => !current)}
                    disabled={!inputIsValid || !selected}
                  >
                    {goldmMonitoring
                      ? "Stop GoldM live monitor"
                      : "Start GoldM live monitor"}
                  </button>
                </div>
              </>
            )}
            {armMessage && <div className="status-note">{armMessage}</div>}
          </div>
        </div>
        <aside className="live-timeline-panel">
          {!inputsCollapsed && (
            <div className="live-timeline-top">
              <div>
                <div className="eyebrow">
                  {market === "NIFTY"
                    ? "LIVE ORDER TIMELINE"
                    : "LIVE SIGNAL TIMELINE"}
                </div>
                <div className="live-timeline-heading">
                  <h3>
                    {market} {market === "NIFTY" ? "orders" : "signals"}
                  </h3>
                  {market === "NIFTY" && executionPlan && monitored && (
                    <span className="live-monitoring-tag">
                      {monitored.CE.symbol} / {monitored.PE.symbol}
                    </span>
                  )}
                </div>
              </div>
              <div className="live-timeline-status">
                <span className={`live-state-pill compact ${statusTone}`}>
                  {activeStatusLabel}
                </span>
                <time>
                  Updated{" "}
                  {lastUpdated
                    ? new Date(lastUpdated).toLocaleTimeString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })
                    : "—"}
                </time>
              </div>
            </div>
          )}
          {hasUrgentAlert && (
            <div className="inline-error live-urgent-banner" role="alert">
              {ordersError
                ? `SAHI order book error: ${ordersError}`
                : executionPlan?.message || "Action required — verify position and orders in SAHI."}
            </div>
          )}
          {market === "NIFTY" && !executionPlan && (
            <p className="muted-copy live-muted-inline">
              Arm the plan to start automatic SAHI order handling. Strategy events appear here as today’s candles arrive.
            </p>
          )}
          {market === "GOLDM" && (
            <p className="muted-copy live-muted-inline">
              Signals use the shared strategy; orders are manual in SAHI.
            </p>
          )}
          <div className="live-timeline-events-scroll">
            {market === "NIFTY" && executionPlan?.liveTracking && (() => {
              const lt = executionPlan.liveTracking;
              const modeLabel = ({
                IN_POSITION: "In Position",
                ENTRY_PENDING: "Entry Order Pending",
                REENTRY_WATCH: "Re-entry Watch (T1–T7)",
                FIRST_ENTRY_WATCH: "First-Entry Watch",
                PAUSED: "Paused · Action Needed",
                CUTOFF: "3:15 Cutoff Reached",
              } as Record<string, string>)[lt.mode] || lt.mode;
              const fmtPaise = (p: number | null | undefined) =>
                Number.isFinite(Number(p)) && Number(p) > 0 ? money(Number(p) / 100) : "—";
              const sideKey = lt.activeSide
                ? lt.activeSide.toLowerCase()
                : Number(lt.pe?.ltpPaise || 0) > Number(lt.ce?.ltpPaise || 0)
                  ? "pe"
                  : "ce";
              const ladderSide = sideKey === "pe" ? lt.pe : lt.ce;
              const ladderTargets: number[] = ladderSide?.targetsPaise || [];
              const ladderLtp = Number(ladderSide?.ltpPaise || 0);
              const breakLeg = lt.breakSide === "CE" ? lt.ce : lt.breakSide === "PE" ? lt.pe : null;
              return (
                <div className={`live-tracker-card mode-${String(lt.mode || "").toLowerCase()}`} aria-label="Live target and next move tracker">
                  <div className="live-next-move">
                    <div className="live-next-move-main">
                      <span className="live-tracker-badge">
                        <i className={`live-pulse-dot${lt.mode === "PAUSED" ? " is-warn" : ""}`} />
                        {modeLabel}
                      </span>
                      <p className="live-next-move-text">{lt.nextMove}</p>
                      <small className="live-tracker-time">{checkTime(lt.updatedAt)} IST</small>
                    </div>
                    {lt.midRangeScore && lt.mode === "REENTRY_WATCH" && (
                      <div className="live-midrange-strip">
                        <span className={`live-midrange-pill${lt.midRangeScore.qualified ? " is-ok" : ""}`}>
                          Mid-range ({lt.midRangeScore.side}): {lt.midRangeScore.score}/100
                          {lt.midRangeScore.qualified ? " · QUALIFIED" : ` (need ${lt.midRangeScore.threshold})`}
                        </span>
                        {lt.midRangeScore.notes?.length ? (
                          <small className="live-midrange-notes">{lt.midRangeScore.notes.join(" · ")}</small>
                        ) : null}
                      </div>
                    )}
                  </div>
                  <div className="live-leg-grid">
                    {(["ce", "pe"] as const).map((key) => {
                      const leg = lt[key];
                      const isEntry = lt.activeSide?.toLowerCase() === key;
                      const isBreak = lt.breakSide?.toLowerCase() === key;
                      const distBreak = leg.ltpPaise > 0 ? (leg.ltpPaise - leg.breakTriggerPaise) / 100 : null;
                      const distRec = leg.ltpPaise > 0 ? (leg.recoveryPaise - leg.ltpPaise) / 100 : null;
                      return (
                        <div key={key} className={`live-leg-box${isEntry ? " is-entry" : ""}${isBreak ? " is-break" : ""}`}>
                          <div className="live-leg-top">
                            <div className="live-leg-id">
                              <b>{key.toUpperCase()} {isEntry ? "· ACTIVE" : isBreak ? "· BREAK" : ""}</b>
                              <small className="live-leg-symbol">{leg.symbol}</small>
                            </div>
                            <span className={`live-leg-ltp ${leg.fresh ? "tick-fresh" : "tick-stale"}`}>
                              {fmtPaise(leg.ltpPaise)} <i className={`live-tick-dot${leg.fresh ? " is-fresh" : ""}`} />
                            </span>
                          </div>
                          <div className="live-leg-levels">
                            <div className="live-level-cell">
                              <span>Low</span>
                              <b>{fmtPaise(leg.lowPaise)}</b>
                            </div>
                            <div className="live-level-cell">
                              <span>High</span>
                              <b>{fmtPaise(leg.highPaise)}</b>
                            </div>
                            <div className={`live-level-cell${distBreak !== null && distBreak <= 0 ? " is-broken" : ""}`}>
                              <span>Break &lt; {fmtPaise(leg.breakTriggerPaise)}</span>
                              <b>{distBreak === null ? "—" : distBreak > 0 ? `₹${distBreak.toFixed(2)} above` : "Broken"}</b>
                            </div>
                            <div className={`live-level-cell${distRec !== null && distRec <= 0 ? " is-ok" : " is-below"}`}>
                              <span>Exit ≥ {fmtPaise(leg.recoveryPaise)}</span>
                              <b>{distRec === null ? "—" : distRec > 0 ? `₹${distRec.toFixed(2)} below` : "Recovered"}</b>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {lt.mode === "IN_POSITION" && (() => {
                    const posLeg = lt.activeSide?.toLowerCase() === "pe" ? lt.pe : lt.ce;
                    const posLtp = Number(posLeg?.ltpPaise || 0);
                    const posFill = Number(lt.fillPricePaise || 0);
                    const posQty = Number(lt.filledQty || 0);
                    const hasPnl = posLtp > 0 && posFill > 0 && posQty > 0;
                    const perUnit = hasPnl ? (posLtp - posFill) / 100 : 0;
                    const totalPnl = hasPnl ? perUnit * posQty : 0;
                    const pctPnl = hasPnl ? ((posLtp - posFill) / posFill) * 100 : 0;
                    const kpiTone = !hasPnl ? "" : totalPnl > 0 ? " is-profit" : totalPnl < 0 ? " is-loss" : " is-flat";
                    return (
                    <div className="live-pos-strip">
                      <div className={`live-kpi-cell is-pnl${kpiTone}`}>
                        <span>Running P&amp;L</span>
                        <b>{hasPnl ? formatSignedMoney(totalPnl) : "—"}</b>
                        {hasPnl && (
                          <small>
                            {perUnit > 0 ? "+" : ""}{perUnit.toFixed(2)}/u · {pctPnl > 0 ? "+" : ""}{pctPnl.toFixed(1)}%
                          </small>
                        )}
                      </div>
                      <div className="live-kpi-cell"><span>Fill</span><b>{fmtPaise(lt.fillPricePaise)}</b></div>
                      <div className="live-kpi-cell"><span>Qty</span><b>{lt.filledQty ?? "—"}</b></div>
                      <div className="live-kpi-cell is-sl"><span>Active SL</span><b>{fmtPaise(lt.activeStopPaise)}</b></div>
                      <div className="live-kpi-cell"><span>High</span><b>{fmtPaise(lt.highWatermarkPaise)}</b></div>
                      <div className="live-kpi-cell is-target"><span>Next Target</span><b>{fmtPaise(lt.nextTargetPaise)}</b></div>
                      <div className="live-kpi-cell is-trail"><span>Next Trail SL</span><b>{fmtPaise(lt.nextTrailStopPaise)}</b></div>
                    </div>
                    );
                  })()}
                  {ladderTargets.length > 0 && (() => {
                    const anchor = Number(lt.mode === "IN_POSITION" && lt.fillPricePaise ? lt.fillPricePaise : ladderSide?.highPaise || 0);
                    const lastTarget = Number(ladderTargets[ladderTargets.length - 1] || 0);
                    const hasRange = anchor > 0 && lastTarget > anchor && ladderLtp > 0;
                    const progressPct = hasRange
                      ? Math.max(0, Math.min(100, ((ladderLtp - anchor) / (lastTarget - anchor)) * 100))
                      : 0;
                    return (
                    <div className="live-target-ladder">
                      <div className="live-ladder-header">
                        <span className="live-ladder-title">
                          Target Ladder ({sideKey.toUpperCase()}{lt.mode === "IN_POSITION" ? ` · ${lt.targetHits} hit` : ""})
                          {breakLeg ? ` · ${lt.breakSide} LTP ${fmtPaise(breakLeg.ltpPaise)} vs exit ${fmtPaise(breakLeg.recoveryPaise)}` : ""}
                        </span>
                        {hasRange && (
                          <span className="live-ladder-pct">
                            {fmtPaise(ladderLtp)} ({progressPct.toFixed(0)}% to T{ladderTargets.length})
                          </span>
                        )}
                      </div>
                      {hasRange && (
                        <div className="live-progress-track" aria-hidden="true">
                          <div className="live-progress-fill" style={{ width: `${progressPct}%` }} />
                          {ladderTargets.map((price, idx) => {
                            const tickPct = Math.max(0, Math.min(100, ((price - anchor) / (lastTarget - anchor)) * 100));
                            const hit = ladderLtp >= price;
                            return (
                              <span
                                key={`tick-${price}-${idx}`}
                                className={`live-progress-tick${hit ? " is-hit" : ""}`}
                                style={{ left: `${tickPct}%` }}
                              />
                            );
                          })}
                        </div>
                      )}
                      <div className="live-target-chips">
                        {ladderTargets.map((price, idx) => {
                          const isFinal = idx === ladderTargets.length - 1;
                          const isStaged = lt.pendingTriggerPaise === price && lt.mode !== "IN_POSITION";
                          const isNext = lt.mode === "IN_POSITION" && lt.nextTargetPaise === price;
                          const isPassed = ladderLtp > 0 && ladderLtp >= price;
                          const isSkipped = lt.mode === "IN_POSITION" && lt.fillPricePaise && price <= lt.fillPricePaise;
                          const cls = isStaged
                            ? "chip-staged"
                            : isNext
                              ? "chip-next"
                              : isSkipped
                                ? "chip-skipped"
                                : isPassed
                                  ? "chip-hit"
                                  : "chip-pending";
                          return (
                            <span key={price} className={`live-target-chip ${cls}`}>
                              <b>T{idx + 1}{isFinal ? "★" : ""}</b>
                              <span className="chip-price">{fmtPaise(price)}</span>
                              {(isStaged || isNext || isSkipped || isPassed) && (
                                <small>{isStaged ? "STAGED" : isNext ? "NEXT" : isSkipped ? "SKIP" : "HIT"}</small>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                    );
                  })()}
                </div>
              );
            })()}
            <div className="live-timeline-lower-grid">
            {brokerOrdersCard}
            {market === "NIFTY" && executionPlan && (
              <div className="monitor-checks">
                <strong className={overdue || !lastPoll ? "check-warning" : ""} role="status">
                  {!executionPlan.checks ? "Backend poll history unavailable" : lastPoll
                    ? (overdue ? "Updates delayed · Last successful poll " : "Last successful poll ") + checkTime(lastPoll.at) + " IST"
                    : "No successful backend poll confirmed yet"}
                </strong>
                {lastPoll && <p>{lastPoll.message}</p>}
                {checks[0] && checks[0] !== lastPoll && <p className="check-warning">{checkTime(checks[0].at)} · {checks[0].kind} · {checks[0].message}</p>}
                {checks.length > 0 && <details>
                  <summary>Poll and sync history · {checks.length} checks</summary>
                  <ol className="live-event-list">
                    {checks.map((row,i) => <li key={row.at+"-"+i}>
                      <time>{checkTime(row.at)}</time>
                      <div><b>{row.kind}</b><p>{row.message}</p></div>
                    </li>)}
                  </ol>
                </details>}
              </div>
            )}
            <div className="live-candle-events-block">
              <div className="live-section-subhead">
                <span>Completed-candle timeline</span>
                <small>{events.length} event{events.length === 1 ? "" : "s"}</small>
              </div>
            {latestEvent ? (
              <div className="live-latest-event">
                <b>{checkTime(Number(latestEvent.timestamp))} IST · {latestEvent.type.replaceAll("_", " ")}</b>
                <p>
                  {latestEvent.message}
                  {latestEvent.type === "EXIT" &&
                  Number.isFinite(Number(latestEvent.exitPaise))
                    ? ` · Exit price ${money(Number(latestEvent.exitPaise) / 100)}`
                    : ""}
                </p>
              </div>
            ) : (
              <p className="live-timeline-empty">
                {market === "GOLDM" && !goldmMonitoring
                  ? "Enter today’s levels and start the live monitor."
                  : inputIsValid
                    ? market==="NIFTY" && executionPlan
                      ? "No completed-candle events yet. Live order status is shown above."
                      : "Waiting for today’s first completed 5-minute candle."
                    : "Enter the strategy levels to start the signal timeline."}
              </p>
            )}
            {events.length > 1 && (
              <ol className="live-event-list">
                {events
                  .slice(0, -1)
                  .reverse()
                  .map((event, index) => (
                    <li key={`${event.timestamp}-${index}`}>
                      <time>
                        {new Date(event.timestamp).toLocaleTimeString("en-IN", {
                          timeZone: "Asia/Kolkata",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </time>
                      <div>
                        <b>{event.type.replaceAll("_", " ")}</b>
                        <p>
                          {event.message}
                          {event.type === "EXIT" &&
                          Number.isFinite(Number(event.exitPaise))
                            ? ` · Exit price ${money(Number(event.exitPaise) / 100)}`
                            : ""}
                        </p>
                      </div>
                    </li>
                  ))}
              </ol>
            )}
            </div>
            </div>
          </div>
          {error && <div className="inline-error">{error}</div>}
        </aside>
      </div>
    </section>
  );
}

function DisabledLive({
  market,
  configured,
}: {
  market: string;
  configured?: boolean;
}) {
  const [catalog, setCatalog] = useState(null);
  const [expiry, setExpiry] = useState("");
  const [strike, setStrike] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    request(`/api/market/contracts?market=${market}`)
      .then((data) => {
        if (!active) return;
        setCatalog(data);
        const firstExpiry = data.expiries?.[0] || "";
        setExpiry(firstExpiry);
        setStrike("");
        if (data.atmReference == null)
          setError(
            data.atmReferenceError ||
              `SAHI did not return an underlying price to center ${market} strikes around ATM.`,
          );
      })
      .catch((reason) => {
        if (active) setError(reason.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [market]);

  const strikeChoices = strikeWindow(
    catalog?.contracts || [],
    expiry,
    catalog?.atmReference ?? null,
  );
  const selected =
    strikeChoices.rows.find((item) => String(item.strike) === strike) || null;

  return (
    <section className="panel disabled-panel">
      <div className="eyebrow">{market} LIVE MONITOR</div>
      <h2>Live monitoring is not active</h2>
      <p>
        The app loads the SAHI contract list and five strikes around ATM
        automatically when this page opens. Live candle polling, position
        tracking and all broker order actions remain disabled.
      </p>
      <div className="settings-list">
        <p>
          <b>SAHI settings</b>
          <span>
            {configured === true
              ? "Environment values detected"
              : configured === false
                ? "Not configured"
                : "Status unavailable from this backend"}
          </span>
        </p>
        <p>
          <b>Contract master</b>
          <span>
            {loading
              ? "Loading automatically…"
              : catalog
                ? `${catalog.contracts.length} paired contracts · master ${catalog.masterDate}`
                : "Not loaded"}
          </span>
        </p>
      </div>
      {catalog?.contracts?.length > 0 && (
        <div className="form-grid">
          <label>
            Expiry
            <select
              value={expiry}
              onChange={(event) => {
                const nextExpiry = event.target.value;
                setExpiry(nextExpiry);
                setStrike("");
              }}
            >
              {catalog.expiries.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label>
            Strike · 2 ITM / ATM / 2 OTM
            <select
              value={strike}
              onChange={(event) => setStrike(event.target.value)}
            >
              <option value="">Select a strike</option>
              {strikeChoices.rows.map((item) => (
                <option key={item.strike} value={item.strike}>
                  {strikeLabel(item, strikeChoices)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {selected && (
        <div className="contract-note">
          ATM anchor · ₹{catalog.atmReference?.toLocaleString("en-IN")} from
          latest SAHI underlying quote
          <br />
          CE · {selected.CE.symbol} · PE · {selected.PE.symbol}
          <br />
          Lot size · {selected.CE.lotSize} · tick ₹
          {(selected.CE.tickSizePaise / 100).toFixed(2)} · multiplier{" "}
          {selected.CE.priceMultiplier}
        </div>
      )}
      {error && <div className="inline-error">{error}</div>}
      <div className="risk-note">
        <ShieldCheck size={15} />
        No broker orders can be submitted, modified or cancelled from this page.
      </div>
    </section>
  );
}

function SettingsPage({ health }: { health: any }) {
  const [risk, setRisk] = useState({
    v1MaxLossPerLotInr: 2000,
    v1ProfitFloorPerLotInr: 2000,
    v1ProfitFloorPct: 0.5,
    v1MaxConsecutiveLosses: 3,
    v1MaxTradesPerDay: 5,
    scalperMaxLossPerLotInr: 1200,
    scalperProfitFloorPerLotInr: 1500,
    scalperProfitFloorPct: 0.5,
    scalperMaxConsecutiveLosses: 3,
    scalperMinAutoMaxLossInr: 2000,
  });
  const [riskMsg, setRiskMsg] = useState("");
  const [riskErr, setRiskErr] = useState("");
  const [riskBusy, setRiskBusy] = useState(false);

  useEffect(() => {
    request("/api/settings/risk")
      .then((res) => {
        if (res?.defaults) setRisk((prev) => ({ ...prev, ...res.defaults }));
      })
      .catch(() => {});
  }, []);

  const saveRisk = async () => {
    setRiskBusy(true);
    setRiskMsg("");
    setRiskErr("");
    try {
      const res = await request("/api/settings/risk", {
        method: "PUT",
        headers: csrfHeaders(),
        body: JSON.stringify(risk),
      });
      if (res?.defaults) setRisk((prev) => ({ ...prev, ...res.defaults }));
      setRiskMsg(
        res?.persisted
          ? "Saved default max loss per lot to MongoDB. Applies immediately to V1 Live and Scalper (Live & Backtest)."
          : "Saved in memory for this session (MongoDB offline).",
      );
    } catch (e: any) {
      setRiskErr(e.message || "Could not save risk settings.");
    } finally {
      setRiskBusy(false);
    }
  };

  const setNum = (k: keyof typeof risk, v: string) =>
    setRisk((prev) => ({ ...prev, [k]: Number(v) }));

  return (
    <section className="panel disabled-panel">
      <div className="eyebrow">SYSTEM CONFIGURATION</div>
      <h2>Current strategy and execution</h2>
      <div className="settings-guardrails">
        <div className="level-heading">
          <div className="eyebrow">DEFAULT RISK PER LOT</div>
          <span>Saved in MongoDB · applies to Live &amp; Backtest</span>
        </div>
        <div className="form-grid" style={{ maxWidth: 760 }}>
          <label>
            Scalper Max Loss / lot (₹)
            <input type="number" min={300} step={100} value={risk.scalperMaxLossPerLotInr} onChange={(e) => setNum("scalperMaxLossPerLotInr", e.target.value)} />
          </label>
          <label>
            Scalper Min Auto Max Loss (₹)
            <input type="number" min={500} step={100} value={risk.scalperMinAutoMaxLossInr} onChange={(e) => setNum("scalperMinAutoMaxLossInr", e.target.value)} />
          </label>
          <label>
            Scalper Profit Floor Trigger / lot (₹)
            <input type="number" min={300} step={100} value={risk.scalperProfitFloorPerLotInr} onChange={(e) => setNum("scalperProfitFloorPerLotInr", e.target.value)} />
          </label>
          <label>
            Scalper Max Consec Losses (0=off)
            <input type="number" min={0} max={20} step={1} value={risk.scalperMaxConsecutiveLosses} onChange={(e) => setNum("scalperMaxConsecutiveLosses", e.target.value)} />
          </label>
          <label>
            V1 Live Max Loss / lot (₹)
            <input type="number" min={500} step={100} value={risk.v1MaxLossPerLotInr} onChange={(e) => setNum("v1MaxLossPerLotInr", e.target.value)} />
          </label>
          <label>
            V1 Live Profit Floor / lot (₹)
            <input type="number" min={500} step={100} value={risk.v1ProfitFloorPerLotInr} onChange={(e) => setNum("v1ProfitFloorPerLotInr", e.target.value)} />
          </label>
          <label>
            V1 Profit Floor Lock % (0.1–0.95)
            <input type="number" min={0.1} max={0.95} step={0.05} value={risk.v1ProfitFloorPct} onChange={(e) => setNum("v1ProfitFloorPct", e.target.value)} />
          </label>
          <label>
            V1 Max Consec Losses (0=off)
            <input type="number" min={0} max={20} step={1} value={risk.v1MaxConsecutiveLosses} onChange={(e) => setNum("v1MaxConsecutiveLosses", e.target.value)} />
          </label>
          <label>
            V1 Max Trades / Day (0=off)
            <input type="number" min={0} max={50} step={1} value={risk.v1MaxTradesPerDay} onChange={(e) => setNum("v1MaxTradesPerDay", e.target.value)} />
          </label>
        </div>
        {riskMsg && <p className="status-note" style={{ maxWidth: 760 }}>{riskMsg}</p>}
        {riskErr && <p className="inline-error" style={{ maxWidth: 760 }}>{riskErr}</p>}
        <button type="button" className="primary-button" style={{ maxWidth: 260 }} disabled={riskBusy} onClick={saveRisk}>
          {riskBusy ? "Saving…" : "Save Default Risk Limits"}
        </button>
      </div>
      <div className="settings-list">
        <p>
          <b>Default strategy candle interval</b>
          <span>5 minutes</span>
        </p>
        <p>
          <b>Breakout direction</b>
          <span>
            CE fully below its own Low → buy PE; PE below its own Low → buy CE
          </span>
        </p>
        <p>
          <b>Trigger when below entry High</b>
          <span>Wait for that leg’s configured High</span>
        </p>
        <p>
          <b>Trigger when at/above entry High</b>
          <span>NIFTY current + ₹5 · GOLDM current + ₹20</span>
        </p>
        <p>
          <b>Stop-limit gap</b>
          <span>₹0.50, rounded to supplied contract tick</span>
        </p>
        <p>
          <b>Opposite-leg recovery</b>
          <span>
            Break leg Low + ₹2 cancels a pending setup or exits an open position
          </span>
        </p>
        <p>
          <b>Risk handling</b>
          <span>
            Current shared strategy controls entries, structural stops and
            target trailing
          </span>
        </p>
        <p>
          <b>NIFTY automatic SAHI order placement</b>
          <span>
            {health?.liveTrading?.orderWriteApiEnabled
              ? "Available after NIFTY is armed with today’s key"
              : "SAHI order credentials and LIVE_ORDER_ARM_KEY are required"}
          </span>
        </p>
        <p>
          <b>GOLDM live execution</b>
          <span>Signals only; place orders manually in SAHI</span>
        </p>
        <p>
          <b>SAHI market feed</b>
          <span>
            {health?.marketData?.configured
              ? "Configured"
              : "Credentials not configured"}
          </span>
        </p>
      </div>
      <div className="settings-guardrails">
        <div className="level-heading">
          <div className="eyebrow">DISCIPLINE GUARD</div>
          <span>Risk guardrails</span>
        </div>
        <div className="metric-grid discipline-metrics">
          <Metric label="NIFTY max loss / trade" value="₹3,000" />
          <Metric label="GOLDM max loss / trade" value="₹1,000" />
          <Metric label="Combined saved replay loss cap" value="₹5,000" />
        </div>
        <p className="muted-copy">
          The ₹5,000 check includes the latest saved replay loss for the other
          market on the same date. Re-running a market replaces its own saved
          result for this combined check; it is not a chronological trade
          ledger. The app will not recommend recovering losses with extra
          trades.
        </p>
      </div>
      <p className="muted-copy">
        NIFTY automatic execution runs only for today’s selected contract and
        saved inputs after a user arms it. SAHI confirms fills and positions
        before the app manages the protective stop.
      </p>
    </section>
  );
}

function JournalPage() {
  const [orders, setOrders] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fetchedAt, setFetchedAt] = useState(0);
  const refresh = async () => {
    setBusy(true);
    setError("");
    try {
      const body = await request("/api/live/orders");
      setOrders(body.orders || []);
      setFetchedAt(body.fetchedAt || Date.now());
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">SAHI BROKER ORDER BOOK</div>
          <h2>Live orders journal</h2>
        </div>
        <button
          className="secondary-button compact"
          onClick={refresh}
          disabled={busy}
        >
          {busy ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      <p>
        Today’s SAHI broker order statuses and fills, refreshed every 30
        seconds. Paper backtests stay in Backtesting.
      </p>
      {fetchedAt > 0 && (
        <p className="muted-copy">
          Last checked {new Date(fetchedAt).toLocaleTimeString()}
        </p>
      )}
      {error && <div className="inline-error">{error}</div>}
      {!error && orders.length === 0 && (
        <p>
          {busy
            ? "Loading today’s SAHI order book…"
            : "No SAHI orders returned for today."}
        </p>
      )}
      {orders.length > 0 && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Symbol</th>
                <th>Side</th>
                <th>Status</th>
                <th>Filled / qty</th>
                <th>Average fill</th>
                <th>Order ID</th>
              </tr>
            </thead>
            <tbody>
              {orders
                .slice()
                .sort(
                  (a, b) =>
                    Number(b.last_modified_at || b.created_at || 0) -
                    Number(a.last_modified_at || a.created_at || 0),
                )
                .map((order) => (
                  <tr key={String(order.order_id)}>
                    <td>
                      {order.created_at
                        ? new Date(order.created_at).toLocaleTimeString()
                        : "—"}
                    </td>
                    <td>{order.symbol || "—"}</td>
                    <td>
                      {order.txn_type === "B"
                        ? "BUY"
                        : order.txn_type === "S"
                          ? "SELL"
                          : order.txn_type || "—"}
                    </td>
                    <td>
                      {order.status || "—"}
                      {order.rejection_reason
                        ? ` · ${order.rejection_reason}`
                        : ""}
                    </td>
                    <td>
                      {Number(order.filled_qty || 0)} / {Number(order.qty || 0)}
                    </td>
                    <td>
                      {order.avg_price
                        ? money(Number(order.avg_price) / 100)
                        : "—"}
                    </td>
                    <td>{String(order.order_id || "—")}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="risk-note">
        <ShieldCheck size={15} />
        The journal reads confirmed SAHI orders. Automated live entry, exit, and
        stop management are not enabled by this backend yet.
      </div>
    </section>
  );
}

createRoot(document.getElementById("root")).render(
  <AuthGate>
    <App />
  </AuthGate>,
);
