import React, { useEffect, useState } from "react";
import "./niftyV2.css";
import History, {readHistory, record} from "./NiftyV2History";

const key = "tg-nifty-v2:";
const labels = ["Existing strategy", "Capital protection", "Capital + adaptive stop", "All three engines"];
const rupees = (n: number) => n == null ? "—" : "₹" + n.toLocaleString("en-IN", {minimumFractionDigits:2, maximumFractionDigits:2});
const price = (n: number) => n == null ? "—" : rupees(n / 100);
const time = (t: number) => new Date(t).toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit"});
const reason = (s: string) => s?.replaceAll("_"," ").toLowerCase();
const paise = (s: string) => Math.round(Number(s)*100);
function saved(date: string) {
  const blank = {lots:"1",expiry:"",strike:"",high:"",low:"",targets:Array(7).fill(""),tradeCap:"",dailyCap:"",priorLoss:"0",fees:"",spread:"",slippage:"",volume:false};
  try { return {...blank,...JSON.parse(localStorage.getItem(key+date) || "{}")}; }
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
  const [variant,setVariant]=useState(3);
  const [retry,setRetry]=useState(0);
  const [all,setAll]=useState(false);
  useEffect(()=>{
    let active=true;
    setCatalog(null); setResult(null); setError(""); setBusy("Loading NIFTY contracts…");
    request("/api/market/contracts?market=NIFTY&date="+date).then((data:any)=>{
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
      const load=async(side:string)=>{
        const {candles}=await request("/api/market/candles?instrumentId="+contract[side].id+"&size=1m&from="+from+"&to="+to);
        return candles.filter((b:any)=>b[0]>=from && b[0]+60000<=to+1);
      };
      const ceCandles=await load("CE"), peCandles=await load("PE");
      setBusy("Replaying four exit strategies…");
      const output=await request("/api/paper/nifty-v2",{method:"POST",headers:csrfHeaders(),body:JSON.stringify({
        market:"NIFTY",date,contract,lots:Number(form.lots),ceCandles,peCandles,highPaise:paise(form.high),lowPaise:paise(form.low),
        targetsPaise:form.targets.map((v:string)=>v?paise(v):null),volume:form.volume,
        ...Object.fromEntries(["tradeCap","dailyCap","priorLoss","fees","spread","slippage"].map(k=>[k,Number(form[k])]))
      })});
      setResult(output);setVariant(3);setAll(false);
      setHistory(record(history,output,form));
    } catch(e:any){setError(e.message)} finally{setBusy("")}
  }
  const row=result?.variants[variant];
  return <div className="nv2">
    <section className="panel">
      <div className="panel-heading"><div><div className="eyebrow">NIFTY · V2</div><h2>Replay settings</h2></div><span className="mode-tag">PAPER ONLY</span></div>
      <form onSubmit={run}>
        <label className="nv-date">Replay date · IST<input type="date" required max={todayIST()} value={date} disabled={!!busy} onChange={e=>{if(e.target.value)setDate(e.target.value)}}/></label>
        <fieldset disabled={!!busy||!catalog}>
          <div className="form-grid">
            <label>Option expiry<select value={form.expiry} onChange={e=>update({expiry:e.target.value,strike:String(strikeWindow(catalog.contracts,e.target.value,catalog.atmReference).atmStrike)})}>{catalog?.expiries.map((d:string)=><option key={d}>{d}</option>)}</select></label>
            <label>Strike · ATM ±2<select required value={form.strike} onChange={e=>update({strike:e.target.value})}><option value="">Select strike</option>{choices.rows.map((c:any)=><option key={c.strike} value={c.strike}>{strikeLabel(c,choices)}</option>)}</select></label>
          </div>
          {contract&&<div className="contract-note">{contract.CE.lotSize} units per lot · Tick {price(contract.CE.tickSizePaise)} · 1m candles</div>}
          <h3>Strategy levels · ₹</h3>
          <div className="form-grid">{field("high","High")}{field("low","Low")}
            {form.targets.map((v:string,i:number)=><label key={i}>T{i+1}{i===6?" · optional":""}<input type="number" min="0.01" step="0.01" required={i<6} value={v} onChange={e=>update({targets:form.targets.map((x:string,j:number)=>i===j?e.target.value:x)})}/></label>)}
            <label>Lots<input type="number" required min="1" step="1" value={form.lots} onChange={e=>update({lots:e.target.value})}/>
              {contract&&Number.isSafeInteger(Number(form.lots))&&Number(form.lots)>0&&<small>{Number(form.lots)*contract.CE.lotSize} units total</small>}
            </label>
          </div>
          <h3>Risk and costs · ₹</h3>
          <div className="form-grid">
            {field("tradeCap","Per trade · max 3,000",3000)}{field("dailyCap","Daily · max 5,000",5000)}
            {field("priorLoss","Earlier losses today")}{field("fees","Total fees and taxes · all lots, round trip")}
            {field("spread","Spread per unit · round trip")}{field("slippage","Slippage per unit · each side")}
          </div>
          <label className="nv-check"><input type="checkbox" checked={form.volume} onChange={e=>update({volume:e.target.checked})}/>Use reliable option volume</label>
          <button className="primary-button" disabled={!contract||!!busy}>Run NIFTY V2 backtest</button>
        </fieldset>
      </form>
      {busy&&<p role="status">{busy}</p>}
      {error&&<div role="alert" className="inline-error">{error}</div>}
      {!busy&&!catalog&&<button className="secondary-button" onClick={()=>setRetry(retry+1)}>Reload contracts</button>}
      <p>V2 settings are saved by replay date in this browser. No broker orders or journal entries.</p>
    </section>
    <section className="panel">
      <div className="panel-heading"><div><div className="eyebrow">EXIT COMPARISON</div><h2>Same entry, four exit strategies</h2></div></div>
      <p>First fill only. All lots exit together. B–D require 14 completed ranges and a valid stop within both budgets. A uses the existing strategy on the same one-minute data.</p>
      {result&&<div className="contract-note">{result.date} · {result.bars} paired candles · {result.entry?result.side+" at "+price(result.entry)+" · "+time(result.entryTime)+" · estimated costs "+rupees(result.costs):reason(result.reason)}</div>}
      <div className="nv-table"><table><thead><tr><th>Strategy</th><th>Gross</th><th>Net</th><th>Drawdown</th><th>Capture</th></tr></thead>
        <tbody>{labels.map((label,i)=>{
          const v=result?.variants[i],exit=v?.exit;
          return <tr key={label} className={i===variant?"chosen":""}><td><button type="button" aria-pressed={i===variant} onClick={()=>setVariant(i)}>{String.fromCharCode(65+i)} · {label}</button></td>
          {v?.blocked?<td colSpan={4}>{reason(v.blocked)}</td>:<><td>{rupees(exit?.gross)}</td><td>{rupees(exit?.net)}</td><td>{rupees(v?.drawdown)}</td><td>{exit?.capture!=null?exit.capture+"%":"—"}</td></>}</tr>
        })}</tbody></table></div>
      {row&&<><h3>{labels[variant]}</h3>
        {row.blocked?<div className="inline-error">No simulated entry · {reason(row.blocked)}. {result.gate.risk!=null?"Planned risk "+rupees(result.gate.risk):"Check prior candles and structure."}</div>:
        <><div className="metric-grid">{[["Initial stop",price(row.initial)],["Last stop",price(row.active)],["Peak",price(row.peak)],["Exit",price(row.exit.price)]].map(([k,v])=><div className="metric-card" key={k}><span>{k}</span><b>{v}</b></div>)}</div>
        <p>{time(row.exit.timestamp)} · {reason(row.exit.reason)} · Giveback {row.exit.giveback} points · Next target within 15m {row.exit.laterTarget==null?"unknown":row.exit.laterTarget?"yes":"no"}</p>
        <p>Effective targets · {result.targets.map(price).join(" / ")||"None"}</p></>}
      </>}
      {result&&<><div className="timeline-title"><b>Replay timeline · IST</b><label><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)}/> All minutes</label></div>
      <ol className="event-list">
        {result.signals.map((e:any,i:number)=><li key={"s"+i}><time>{time(e.timestamp)}</time><b>{e.type}</b><p>{e.message}</p></li>)}
        {row&&!row.blocked&&<li><time>{time(result.entryTime)}</time><b>ENTRY</b><p>{result.side} at {price(result.entry)} · {result.lots} {result.lots===1?"lot":"lots"} · {result.quantity} units</p></li>}
        {row?.events.map((e:any,i:number)=>!all&&e.action==="HOLD"&&!e.sweep&&e.stage===(row.events[i-1]?.stage||0)&&!(e.proposals?.booking.score>=50||e.proposals?.protection.score>=50)?null:
          <li key={i}><time>{time(e.timestamp)}</time><b>{e.action} · {reason(e.reason)}</b><div>{price(e.quote)} · Stop {price(e.stop)} · T{e.stage} · Net {rupees(e.net)}
          {e.collision&&<p>Stop and target both touched. Stop evaluated first.</p>}
          {e.proposals&&<details><summary>{e.regime} · Capital {e.proposals.protection.score??"—"} · Profit {e.proposals.booking.score??"—"}</summary>
          <p>ATR {price(e.atr)} · RSI {e.rsi?.toFixed(1)??"—"} · ADX {e.adx?.toFixed(1)??"—"} · {e.tags?.join(", ")}</p>
          <p>Peak {price(e.peak)} · Retention {e.proposals.booking.retention!=null?Math.round(e.proposals.booking.retention*100)+"%":"—"} · Giveback threshold {price(e.proposals.booking.threshold)}</p>
          <p>{Object.entries(e.evidence||{}).filter(([,v])=>v===true).map(([k])=>k).join(" · ")}</p>
          {Object.entries(e.proposals).map(([key,v]:any)=><p key={key}>{key} · {reason(v.reason)}</p>)}
          {Object.entries(e.patterns||{}).filter(([,v])=>v).map(([key,v]:any)=><p key={key}>{key} · {typeof v==="string"?v:v.confirmed?"confirmed":"forming"}</p>)}</details>}</div></li>)}
      </ol></>}
      <History history={history} labels={labels}/>
      <details className="assumptions"><summary>Replay assumptions</summary><p>09:15–15:30 IST. ATR warmup uses 15 closed candles. First possible fill at 09:30 IST. No entries from 15:15. Closed 1m bars, 3m confirmation, 5m structure and 15m context. OHLC approximates execution. No bid/ask ticks or IV. Stop wins ambiguous bars. Costs are deducted once. Open trades are marked at the final close. Capture is gross points divided by maximum favorable movement. Drawdown uses the simulated peak and subsequent marks.</p></details>
    </section>
  </div>;
}
