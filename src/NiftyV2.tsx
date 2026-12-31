import React, { useEffect, useState } from "react";
import "./niftyV2.css";
import History, {readHistory, record} from "./NiftyV2History";

const key = "tg-nifty-v2:";

const rupees = (n: number) => n == null ? "—" : "₹" + n.toLocaleString("en-IN", {minimumFractionDigits:2, maximumFractionDigits:2});
const price = (n: number) => n == null ? "—" : rupees(n / 100);
const time = (t: number) => new Date(t).toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",second:"2-digit"});
function Pnl({value}:{value:number}) {
  if(!Number.isFinite(value)) return <>—</>;
  return <strong className={"nv-pnl "+(value>0?"gain":value<0?"loss":"")}>
    {value>0?"Profit +":value<0?"Loss −":"Flat "}{rupees(Math.abs(value))}
  </strong>;
}
const reason = (s: string) => s?.replaceAll("_"," ").toLowerCase();
const paise = (s: string) => Math.round(Number(s)*100);
const DEFAULT_WEEKDAY_CAPS: Record<string, string> = { Wed: "1", Thu: "3", Fri: "4", Mon: "8", Tue: "15" };
function saved(date: string) {
  const blank = {
    dynamic:true,lots:"1",expiry:"",strike:"",high:"",low:"",targets:Array(7).fill(""),
    riskEnabled:true,autoSize:true,capitalInr:"200000",maxRiskPerTradePct:"2",maxDailyLossPct:"4",
    maxLots:"15",weekdayCaps:{...DEFAULT_WEEKDAY_CAPS},
    partialBooking:true,t1BookPct:"35",t2BookPct:"35",breakevenAfterT1:true,
    profitFloorEnabled:true,profitFloorGivebackPct:"30",lossStepDown:true,
    pyramidLateReentry:true,chopFilter:true,chopDecayPct:"5",skipOpeningMinutes:"0",
    stalledExpiryBars:"15",bigLotSlippageTicks:"1",compareBaseline:true,
  };
  try { const values=JSON.parse(localStorage.getItem(key+date) || "{}"); return Object.fromEntries(Object.entries(blank).map(([k,v])=>[k,values[k]??v])); }
  catch { return blank; }
}

export default function NiftyV2({request,csrfHeaders,todayIST,strikeWindow,strikeLabel}:any) {
  const [date,setDate]=useState(()=>localStorage.getItem(key+"date")||todayIST());
  const [form,setForm]=useState(()=>saved(date));
  const [catalog,setCatalog]=useState<any>();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState("");
  const [history,setHistory]=useState(readHistory);
  const [result,setResult]=useState<any>();

  const [retry,setRetry]=useState(0);
  const [all,setAll]=useState(false);
  useEffect(()=>{
    let active=true;
    setCatalog(null); setResult(null); setError(""); setBusy("Loading NIFTY contracts…");
    request("/api/market/contracts?market=NIFTY&v2=1&date="+date).then((data:any)=>{
      if (!active) return;
      const expiries=data.expiries.filter((d:string)=>d>=date);
      if(!expiries.length || !data.atmReference) throw Error(data.atmReferenceError || "No eligible NIFTY expiry or opening ATM reference.");
      const input=saved(date);
      const expiry=expiries.includes(input.expiry)?input.expiry:expiries[0];
      const choices=strikeWindow(data.contracts,expiry,data.atmReference);
      const valid=expiry===input.expiry && choices.rows.some((c:any)=>String(c.strike)===input.strike);
      setForm({...input,expiry,strike:valid?input.strike:input.strike?"":String(choices.atmStrike)});
      setCatalog({...data,expiries});
      if(input.strike&&!valid) setError("Saved contract unavailable. Select another strike.");
    }).catch((e:Error)=>{if(active)setError(e.message)}).finally(()=>{if(active)setBusy("")});
    return ()=>{active=false};
  },[date,retry]);
  const choices=strikeWindow(catalog?.contracts||[],form.expiry,catalog?.atmReference);
  const contract=choices.rows.find((c:any)=>String(c.strike)===form.strike);
  function update(fields:any) { setForm({...form,...fields});setResult(null);setError(""); }
  function field(k:string,title:string,max?:number) {
    return <label key={k}>{title}<input type="number" required min={["high","low","dailyCap","tradeCap"].includes(k)?0.01:0} max={max} step="0.01" value={form[k]} onChange={e=>update({[k]:e.target.value})}/></label>;
  }
  async function run(e:React.FormEvent) {
    e.preventDefault(); if(!contract||busy)return;
    setResult(null);setError("");setBusy("Loading one-minute candles…");
    try {
      localStorage.setItem(key+date,JSON.stringify(form));localStorage.setItem(key+"date",date);
      const from=Date.parse(date+"T09:15:00+05:30");
      const to=Math.min(Date.now(),from+375*60000-1);
      const load=async(id:number)=>{
        const url="/api/market/candles?instrumentId="+id+"&size=1m&from="+from+"&to="+to;
        let response;
        for(let attempt=0;attempt<3;attempt++){
          try {response=await request(url);break;}
          catch(err:any){
            if(attempt===2||!/429|rate limit/i.test(err.message))throw err;
            await new Promise(resolve=>setTimeout(resolve,1500*(attempt+1)));
          }
        }
        const {candles}=response;
        return candles.filter((b:any)=>b[0]>=from && b[0]+60000<=to+1);
      };
      const ceCandles=await load(contract.CE.id), peCandles=await load(contract.PE.id);
      const alternatives:any[]=[];
      let spotCandles;
      if(form.dynamic){
        if(!catalog.indexId)throw Error("NIFTY index unavailable. Update the V2 backend or use the reference strike only.");
        spotCandles=await load(catalog.indexId);
        const pairs=new Map<number,any>();
        // Prefetch the union of the minute windows. Only the current close ranks strikes.
        for(const bar of spotCandles.slice(14,360)){
          const window=strikeWindow(catalog.contracts,form.expiry,bar[4]/100);
          if(window.rows.length!==5)throw Error("Missing ATM neighbours for this expiry. Try reference strike only.");
          for(const pair of window.rows)if(pair.strike!==contract.strike)pairs.set(pair.strike,pair);
        }
        if(!pairs.size||pairs.size>32)throw Error("Insufficient or unusually wide index data. Try reference strike only.");
        for(const pair of pairs.values()){
          setBusy("Loading strike "+pair.strike+" · "+(alternatives.length+1)+" of "+pairs.size);
          alternatives.push({contract:pair,ceCandles:await load(pair.CE.id),peCandles:await load(pair.PE.id)});
        }
      }
      setBusy("Replaying NIFTY V2…");
      const riskPlan = form.riskEnabled ? {
        enabled: true,
        autoSize: Boolean(form.autoSize),
        capitalInr: Number(form.capitalInr || 200000),
        maxRiskPerTradePct: Number(form.maxRiskPerTradePct || 2),
        maxDailyLossPct: Number(form.maxDailyLossPct || 4),
        minLots: 1,
        maxLots: Number(form.maxLots || 15),
        weekdayCaps: Object.fromEntries(Object.entries(form.weekdayCaps || DEFAULT_WEEKDAY_CAPS).map(([d,v])=>[d, Number(v) || 1])),
        partialBooking: Boolean(form.partialBooking),
        t1BookPct: Number(form.t1BookPct ?? 35),
        t2BookPct: Number(form.t2BookPct ?? 35),
        breakevenAfterT1: Boolean(form.breakevenAfterT1),
        profitFloorEnabled: Boolean(form.profitFloorEnabled),
        profitFloorGivebackPct: Number(form.profitFloorGivebackPct ?? 30),
        lossStepDown: Boolean(form.lossStepDown),
        pyramidLateReentry: Boolean(form.pyramidLateReentry),
        chopFilter: Boolean(form.chopFilter),
        chopDecayPct: Number(form.chopDecayPct ?? 5),
        skipOpeningMinutes: Number(form.skipOpeningMinutes ?? 0),
        stalledExpiryBars: Number(form.stalledExpiryBars ?? 15),
        bigLotSlippageTicks: Number(form.bigLotSlippageTicks ?? 1),
      } : { enabled: false };
      const output=await request("/api/paper/nifty-v2",{method:"POST",headers:csrfHeaders(),body:JSON.stringify({
        market:"NIFTY",date,contract,lots:Number(form.lots),ceCandles,peCandles,highPaise:paise(form.high),lowPaise:paise(form.low),
        targetsPaise:form.targets.map((v:string)=>v?paise(v):null),automaticCosts:true,dynamic:form.dynamic,spotCandles,alternatives,
        riskPlan,compareBaseline:Boolean(form.riskEnabled && form.compareBaseline),
      })});
      if(form.dynamic&&output.dynamic!==true&&!output.comparison)throw Error("Update the V2 backend for automatic strike selection.");
      setResult(output);setAll(false);
      setHistory(record(history,output,form));
    } catch(e:any){setError(e.message)} finally{setBusy("")}
  }

  const timeline=result?.events?.filter((e:any)=>all||e.type!=="HOLD")??[];
  return <div className="nv2">
    <section className="panel">
      <div className="panel-heading"><div><div className="eyebrow">NIFTY · V2</div><h2>Replay settings</h2></div><span className="mode-tag">PAPER ONLY</span></div>
      <form onSubmit={run}>
        <label className="nv-date">Replay date · IST<input type="date" required max={todayIST()} value={date} disabled={!!busy} onChange={e=>{if(e.target.value)setDate(e.target.value)}}/></label>
        <fieldset disabled={!!busy||!catalog}>
          <div className="form-grid">
            <label>Option expiry<select value={form.expiry} onChange={e=>update({expiry:e.target.value,strike:String(strikeWindow(catalog.contracts,e.target.value,catalog.atmReference).atmStrike)})}>{catalog?.expiries.map((d:string)=><option key={d}>{d}</option>)}</select></label>
            <label>Reference strike<select required value={form.strike} onChange={e=>update({strike:e.target.value})}><option value="">Select strike</option>{choices.rows.map((c:any)=><option key={c.strike} value={c.strike}>{strikeLabel(c,choices)}</option>)}</select></label>
          </div>
          {contract&&<div className="contract-note">{contract.CE.lotSize} units per lot · Tick {price(contract.CE.tickSizePaise)} · 1m candles</div>}
          <label className="nv-check"><input type="checkbox" checked={form.dynamic} onChange={e=>update({dynamic:e.target.checked})}/> Automatic strike selection · ATM / 1 ITM / 2 ITM</label>
          {form.dynamic&&<p>Enter levels for your reference strike only. At each setup, V2 estimates other levels from the median premium ratio over the previous five minutes, separately for CE and PE. V2 ranks eligible strikes using momentum, relative volume, candle strength, price structure and estimated index sensitivity. The selected strike stays fixed through exit.</p>}
          <h3>Strategy levels · ₹</h3>
          <div className="form-grid">{field("high","High")}{field("low","Low")}
            {form.targets.map((v:string,i:number)=><label key={i}>T{i+1}{i===6?" · optional":""}<input type="number" min="0.01" step="0.01" required={i<6} value={v} onChange={e=>update({targets:form.targets.map((x:string,j:number)=>i===j?e.target.value:x)})}/></label>)}
            <label>Lots<input type="number" required min="1" step="1" value={form.lots} onChange={e=>update({lots:e.target.value})}/>
              {contract&&Number.isSafeInteger(Number(form.lots))&&Number(form.lots)>0&&<small>{Number(form.lots)*contract.CE.lotSize} units requested</small>}
            </label>
          </div>
          <details className="assumptions" open>
            <summary>Pro risk, auto-sizing (1–15 lots) &amp; partial booking</summary>
            <label className="nv-check"><input type="checkbox" checked={form.riskEnabled} onChange={e=>update({riskEnabled:e.target.checked})}/> Enable V2 Pro Risk Manager (overrides baseline caps)</label>
            {form.riskEnabled && <div className="nv-risk-box">
              <div className="form-grid">
                <label>Capital · ₹<input type="number" min="10000" step="1000" value={form.capitalInr} onChange={e=>update({capitalInr:e.target.value})}/></label>
                <label>Max risk / trade %<input type="number" min="0.1" max="20" step="0.1" value={form.maxRiskPerTradePct} onChange={e=>update({maxRiskPerTradePct:e.target.value})}/></label>
                <label>Max daily loss %<input type="number" min="0.2" max="50" step="0.1" value={form.maxDailyLossPct} onChange={e=>update({maxDailyLossPct:e.target.value})}/></label>
                <label>Max lots<input type="number" min="1" max="50" step="1" value={form.maxLots} onChange={e=>update({maxLots:e.target.value})}/></label>
                <label>T1 book %<input type="number" min="0" max="100" step="5" value={form.t1BookPct} onChange={e=>update({t1BookPct:e.target.value})}/></label>
                <label>T2 book %<input type="number" min="0" max="100" step="5" value={form.t2BookPct} onChange={e=>update({t2BookPct:e.target.value})}/></label>
                <label>Profit floor giveback %<input type="number" min="5" max="80" step="5" value={form.profitFloorGivebackPct} onChange={e=>update({profitFloorGivebackPct:e.target.value})}/></label>
                <label>Skip opening min<input type="number" min="0" max="60" step="1" value={form.skipOpeningMinutes} onChange={e=>update({skipOpeningMinutes:e.target.value})}/></label>
              </div>
              <div className="nv-weekday-caps">
                <span>Weekday lot caps:</span>
                {(["Wed","Thu","Fri","Mon","Tue"] as const).map(day=>(
                  <label key={day}>{day}<input type="number" min="1" max={form.maxLots||"15"} step="1"
                    value={form.weekdayCaps?.[day] ?? DEFAULT_WEEKDAY_CAPS[day]}
                    onChange={e=>update({weekdayCaps:{...DEFAULT_WEEKDAY_CAPS,...form.weekdayCaps,[day]:e.target.value}})}/></label>
                ))}
              </div>
              <div className="nv-risk-checks">
                <label><input type="checkbox" checked={form.autoSize} onChange={e=>update({autoSize:e.target.checked})}/> Auto-size lots (1–{form.maxLots||15})</label>
                <label><input type="checkbox" checked={form.partialBooking} onChange={e=>update({partialBooking:e.target.checked})}/> Partial booking (T1 / T2 / Runner)</label>
                <label><input type="checkbox" checked={form.breakevenAfterT1} onChange={e=>update({breakevenAfterT1:e.target.checked})}/> Breakeven+costs SL at T1</label>
                <label><input type="checkbox" checked={form.profitFloorEnabled} onChange={e=>update({profitFloorEnabled:e.target.checked})}/> Daily profit-floor ratchet</label>
                <label><input type="checkbox" checked={form.lossStepDown} onChange={e=>update({lossStepDown:e.target.checked})}/> Loss step-down (50% after 1 loss)</label>
                <label><input type="checkbox" checked={form.pyramidLateReentry} onChange={e=>update({pyramidLateReentry:e.target.checked})}/> Pyramid down late re-entries</label>
                <label><input type="checkbox" checked={form.chopFilter} onChange={e=>update({chopFilter:e.target.checked})}/> Straddle-decay chop filter</label>
                <label><input type="checkbox" checked={form.compareBaseline} onChange={e=>update({compareBaseline:e.target.checked})}/> Compare vs baseline</label>
              </div>
            </div>}
          </details>
          <details className="assumptions">
            <summary>Cost estimates</summary>
            <p>Standard SAHI brokerage and taxes use simulated fills and freeze-qty slices per tranche. Spread is one tick per round trip and base slippage is one tick per side{contract?" ("+price(contract.CE.tickSizePaise)+" per tick)":""} (scales up on 6+ lots when Pro Risk is enabled).</p>
          </details>
          <button className="primary-button" disabled={!contract||!!busy}>Run NIFTY V2 backtest</button>
        </fieldset>
      </form>
      {busy&&<p role="status">{busy}</p>}
      {error&&<div role="alert" className="inline-error">{error}</div>}
      {!busy&&!catalog&&<button className="secondary-button" onClick={()=>setRetry(retry+1)}>Reload contracts</button>}
      <p>V2 settings are saved by replay date in this browser. No broker orders or journal entries.</p>
    </section>
    <section className="panel">
      <div className="eyebrow">NIFTY V2 · ONE STRATEGY</div>
      <h2>Session results</h2>
      <p>Valid entries use all requested lots. After the fill, V2 checks net losses, adaptive stops and profit booking every completed minute. Losses can exceed the thresholds.</p>
      {result&&!result.trades&&<div className="inline-error">Update the V2 backend to run the unified replay.</div>}
      {result?.trades&&<>
        <div className="result-heading"><div><span>Session net P&amp;L · after estimated costs</span><h3><Pnl value={result.net}/></h3></div>
          <span>{result.date} · {result.bars} paired minutes · {result.trades.length} {result.trades.length===1?"trade":"trades"} · {result.orders} simulated orders</span></div>
        <p>Gross {rupees(result.gross)} · Estimated costs {rupees(result.costs)} · Max drawdown {rupees(result.drawdown)}</p>
        {result.riskSummary && <div className="nv-risk-pills">
          <span>Day <b>{result.riskSummary.weekday}{result.riskSummary.isExpiryDay?" (EXPIRY)":""}</b></span>
          <span>Cap <b>{result.riskSummary.weekdayCap} lot(s)</b></span>
          <span>Budget <b>{rupees(result.riskPlan.tradeRiskBudgetInr)}/trade · {rupees(result.riskPlan.dailyLossCapInr)}/day</b></span>
          <span>Peak Net <b>{rupees(result.riskSummary.peakRealizedNet)}</b></span>
          {result.riskSummary.profitFloorInr!=null && <span>Profit Floor <b>{rupees(result.riskSummary.profitFloorInr)}</b></span>}
          <span>Partial Books <b>{result.riskSummary.partialBookings}</b></span>
          {result.riskSummary.dailyLossLocked && <span className="pill-warn">DAILY LOSS LOCKED</span>}
          {result.riskSummary.profitFloorLocked && <span className="pill-ok">PROFIT FLOOR LOCKED</span>}
          {result.riskSummary.chopSkips>0 && <span className="pill-warn">Chop Scaled ×{result.riskSummary.chopSkips}</span>}
        </div>}
        {result.comparison && <div className="nv-compare">
          <h3>Baseline vs Pro Managed</h3>
          <div className="nv-table"><table>
            <thead><tr><th>Mode</th><th>Trades</th><th>Win %</th><th>Net P&amp;L</th><th>Max DD</th><th>Largest Loss</th><th>Profit Factor</th><th>Charges</th></tr></thead>
            <tbody>
              {(["baseline","managed"] as const).map(k=>{
                const m=result.comparison[k];
                return <tr key={k} className={k==="managed"?"chosen":""}>
                  <td>{k==="baseline"?"Baseline (fixed, all-out)":"Pro Managed (auto + partial)"}</td>
                  <td>{m.trades}</td><td>{m.winRate}%</td><td><Pnl value={m.net}/></td>
                  <td>{rupees(m.drawdown)}</td><td>{rupees(m.largestLoss)}</td>
                  <td>{m.profitFactor==null?"∞":m.profitFactor}</td><td>{rupees(m.costs)}</td>
                </tr>;
              })}
            </tbody>
          </table></div>
        </div>}
        <h3>{form.dynamic?"Automatically selected trades":"Reference strike trades"}</h3>
        {result.reason?<p>{reason(result.reason)} · See the timeline for setup checks.</p>:
        <div className="nv-table"><table><thead><tr><th>Leg</th><th>Lots</th><th>Entry</th><th>Exit</th><th>Net</th><th>Exit rule</th></tr></thead>
        <tbody>{result.trades.map((t:any,i:number)=><React.Fragment key={i}><tr><td>{t.strike} {t.side}<br/>{t.selection?.label}{t.grade&&<small className="nv-grade"> · Grade {t.grade.grade} ({t.grade.score})</small>}</td><td>{t.lots}{t.sizing&&<small className="nv-limit"><br/>{t.sizing.limitingFactor.replaceAll("_"," ")}</small>}</td>
          <td>{time(t.entryTime)}<br/>{price(t.entry)}</td><td>{time(t.exitTime)}<br/>{price(t.price)}</td>
          <td><Pnl value={t.net}/></td><td>{reason(t.reason)}</td></tr>
          {t.tranches?.length>1 && <tr className="nv-tranche-row"><td colSpan={6}>
            <div className="nv-tranches">{t.tranches.map((tr:any,ti:number)=>(
              <span key={ti}><b>{tr.label}</b>: {tr.lots} lot(s) @ {price(tr.price)} ({time(tr.time)}) · fees {rupees(tr.costs)} · <Pnl value={tr.net}/></span>
            ))}</div>
          </td></tr>}
        </React.Fragment>)}</tbody></table></div>}
        <div className="timeline-title">Replay timeline · IST<span>{timeline.length} events · oldest first</span><label><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)}/> Include holds</label></div>
        <ol className="event-list">{timeline.map((e:any,i:number)=>
          <li key={e.timestamp+"-"+e.type+"-"+i}><time>{time(e.timestamp)}</time><b>{e.type==="AMEND"?"TRAIL":e.type.replaceAll("_"," ")}</b>
            <div>{e.message&&<p>{e.message}</p>}
            {e.selection&&<details><summary>Why this strike?</summary>
              <p>NIFTY {e.selection.spot} · Selected {e.selection.strike} {e.selection.side} ({e.selection.label})</p>
              <p>Momentum {e.selection.momentum.toFixed(2)} ranges · Relative volume {e.selection.volume?.toFixed(2)??"—"} · Estimated sensitivity {e.selection.sensitivity?.toFixed(2)??"—"}</p>
              <p>Opposite leg Low {price(e.selection.legs[e.selection.side==="CE"?"PE":"CE"].lowPaise)}</p>
            </details>}
            {e.reason&&<p>{e.type==="EXIT"
              ? <>{e.side} exited at {price(e.quote)} · {reason(e.reason)} · Estimated net P&amp;L </>
              : <>{e.side} at {price(e.quote)} · {reason(e.reason)} · {e.type==="AMEND"?"Stop raised to":"Stop"} {price(e.stop)} · Open P&amp;L </>}
              <Pnl value={e.net}/></p>}
            {e.proposals&&<details><summary>{e.regime} · Decision details</summary>
              <p>Capital protection · {reason(e.proposals.protection.reason)} · Adaptive stop · {reason(e.proposals.trail.reason)} · Profit booking · {reason(e.proposals.booking.reason)}</p>
              <p>Peak {price(e.peak)} · Targets reached {e.stage} · ATR {price(e.evidence.atr)} · RSI {e.evidence.rsi?.toFixed(1)??"—"} · ADX {e.evidence.adx?.toFixed(1)??"—"}</p>
              <p>{e.evidence.tags?.join(" · ")}</p>
              {Object.entries(e.evidence.patterns||{}).filter(([,v])=>v).map(([k,v]:any)=><p key={k}>{k} · {typeof v==="string"?v:v.confirmed?"confirmed":"forming"}</p>)}
            </details>}</div></li>)}</ol>
      </>}
      <History history={history}/>
      <details className="assumptions"><summary>Replay assumptions</summary><p>09:15–15:30 IST. First possible fill after 15 minutes of warmup. No new entries from 15:15. Closed 1m candles with 3m confirmation, 5m structure and 15m context. Stops take priority on ambiguous bars. All lots exit together at the last target, an earlier exit signal or the final available close. OHLC estimates cannot reproduce tick order, bid/ask or IV. Gaps can exceed planned risk.</p></details>
    </section>
  </div>;
}
