import React, { useEffect, useMemo, useRef, useState } from "react";

interface Props {
  from: string; // YYYY-MM-DD
  to: string;   // YYYY-MM-DD
  maxDate: string; // YYYY-MM-DD
  onChange: (from: string, to: string) => void;
  label?: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

const pad2 = (n: number) => String(n).padStart(2, "0");
const toKey = (y: number, m0: number, d: number) => `${y}-${pad2(m0 + 1)}-${pad2(d)}`;

function parseKey(key: string): { y: number; m0: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
  if (!m) return null;
  return { y: Number(m[1]), m0: Number(m[2]) - 1, d: Number(m[3]) };
}

function fmtShort(key: string): string {
  const p = parseKey(key);
  if (!p) return "—";
  return `${pad2(p.d)} ${MONTHS[p.m0]} ${p.y}`;
}

function countWeekdays(from: string, to: string): number {
  if (!from || !to || from > to) return 0;
  let count = 0;
  const cur = new Date(`${from}T12:00:00Z`);
  const end = new Date(`${to}T12:00:00Z`);
  let guard = 0;
  while (cur <= end && guard < 400) {
    const dow = cur.getUTCDay();
    if (dow >= 1 && dow <= 5) count += 1;
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard += 1;
  }
  return count;
}

function shiftDays(key: string, delta: number): string {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function monthRange(y: number, m0: number, maxDate: string): { from: string; to: string } {
  const lastDay = new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
  const from = toKey(y, m0, 1);
  const rawTo = toKey(y, m0, lastDay);
  const to = rawTo > maxDate ? maxDate : rawTo;
  return { from, to: to < from ? from : to };
}

export default function DateRangePicker({ from, to, maxDate, onChange, label = "Date range (IST)" }: Props) {
  const [open, setOpen] = useState(false);
  const [draftStart, setDraftStart] = useState<string | null>(null);
  const [hoverDay, setHoverDay] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const initialMonth = useMemo(() => {
    const p = parseKey(to || maxDate);
    return p ? { y: p.y, m0: p.m0 } : { y: new Date().getFullYear(), m0: new Date().getMonth() };
  }, [to, maxDate]);

  const [view, setView] = useState(initialMonth);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setDraftStart(null);
        setHoverDay(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setDraftStart(null);
        setHoverDay(null);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggleOpen = () => {
    if (!open) {
      setView(initialMonth);
      setDraftStart(null);
      setHoverDay(null);
    }
    setOpen((o) => !o);
  };

  const maxParsed = parseKey(maxDate) || { y: 2099, m0: 11, d: 31 };
  const canNextMonth = view.y < maxParsed.y || (view.y === maxParsed.y && view.m0 < maxParsed.m0);

  const stepMonth = (delta: number) => {
    setView((prev) => {
      const next = new Date(Date.UTC(prev.y, prev.m0 + delta, 1));
      return { y: next.getUTCFullYear(), m0: next.getUTCMonth() };
    });
  };

  const cells = useMemo(() => {
    const firstDow = new Date(Date.UTC(view.y, view.m0, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(view.y, view.m0 + 1, 0)).getUTCDate();
    const list: Array<{ key: string; day: number; dow: number } | null> = [];
    for (let i = 0; i < firstDow; i += 1) list.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dow = new Date(Date.UTC(view.y, view.m0, d)).getUTCDay();
      list.push({ key: toKey(view.y, view.m0, d), day: d, dow });
    }
    return list;
  }, [view]);

  const activeFrom = draftStart
    ? (hoverDay && hoverDay < draftStart ? hoverDay : draftStart)
    : from;
  const activeTo = draftStart
    ? (hoverDay && hoverDay >= draftStart ? hoverDay : draftStart)
    : to;

  const pickDay = (key: string) => {
    if (key > maxDate) return;
    if (!draftStart) {
      setDraftStart(key);
      setHoverDay(key);
      return;
    }
    const start = key < draftStart ? key : draftStart;
    const end = key < draftStart ? draftStart : key;
    setDraftStart(null);
    setHoverDay(null);
    onChange(start, end);
    setOpen(false);
  };

  const applyPreset = (f: string, t: string) => {
    setDraftStart(null);
    setHoverDay(null);
    onChange(f, t > maxDate ? maxDate : t);
    setOpen(false);
  };

  const lastMonthDate = new Date(Date.UTC(maxParsed.y, maxParsed.m0 - 1, 1));
  const weekdays = countWeekdays(activeFrom, activeTo);

  return (
    <div className="drp-field" ref={rootRef}>
      <span className="drp-label">{label}</span>
      <button
        type="button"
        className={`drp-trigger${open ? " is-open" : ""}`}
        onClick={toggleOpen}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <span className="drp-trigger-text">
          {from && to ? `${fmtShort(from)}  –  ${fmtShort(to)}` : "Select date range"}
        </span>
        <svg className="drp-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      </button>

      {open && (
        <div className="drp-popover" role="dialog" aria-label="Choose date range">
          <div className="drp-head">
            <button type="button" className="drp-nav" onClick={() => stepMonth(-1)} aria-label="Previous month">‹</button>
            <b>{MONTHS[view.m0]} {view.y}</b>
            <button type="button" className="drp-nav" disabled={!canNextMonth} onClick={() => stepMonth(1)} aria-label="Next month">›</button>
          </div>

          <div className="drp-dow">
            {DOW.map((d) => <span key={d}>{d}</span>)}
          </div>

          <div className="drp-grid">
            {cells.map((cell, idx) => {
              if (!cell) return <span key={`e-${idx}`} className="drp-empty" />;
              const disabled = cell.key > maxDate;
              const isStart = cell.key === activeFrom;
              const isEnd = cell.key === activeTo;
              const inRange = Boolean(activeFrom && activeTo && cell.key > activeFrom && cell.key < activeTo);
              const isWeekend = cell.dow === 0 || cell.dow === 6;
              const isToday = cell.key === maxDate;
              const cls = [
                "drp-day",
                disabled ? "is-disabled" : "",
                isWeekend ? "is-weekend" : "",
                isToday ? "is-today" : "",
                inRange ? "is-in-range" : "",
                isStart ? "is-start" : "",
                isEnd ? "is-end" : "",
              ].filter(Boolean).join(" ");
              return (
                <button
                  key={cell.key}
                  type="button"
                  disabled={disabled}
                  className={cls}
                  onMouseEnter={() => draftStart && setHoverDay(cell.key)}
                  onClick={() => pickDay(cell.key)}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className="drp-presets">
            <button type="button" onClick={() => applyPreset(shiftDays(maxDate, -6), maxDate)}>Last 7D</button>
            <button type="button" onClick={() => applyPreset(shiftDays(maxDate, -14), maxDate)}>Last 15D</button>
            <button type="button" onClick={() => { const r = monthRange(maxParsed.y, maxParsed.m0, maxDate); applyPreset(r.from, r.to); }}>This Mo</button>
            <button type="button" onClick={() => { const r = monthRange(lastMonthDate.getUTCFullYear(), lastMonthDate.getUTCMonth(), maxDate); applyPreset(r.from, r.to); }}>Last Mo</button>
          </div>

          <div className="drp-foot">
            <span>
              {draftStart ? "Click end date…" : `${fmtShort(from)} → ${fmtShort(to)}`}
            </span>
            <b>{weekdays} weekday{weekdays === 1 ? "" : "s"}</b>
          </div>
        </div>
      )}
    </div>
  );
}
