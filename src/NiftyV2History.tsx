import React from "react";

export const historyKey="tg-nifty-v2:history-v1";
export function readHistory(){
  try {return JSON.parse(localStorage.getItem(historyKey)||"[]");} catch {return [];}
}
export function record(history:any[],result:any,form:any){
  const rows=result.variants.map((v:any)=>v.exit?{
    net:v.exit.net, drawdown:v.drawdown, gross:v.exit.gross, capture:v.exit.capture,
    giveback:v.exit.giveback, later:v.exit.laterTarget, reason:v.exit.reason,
    regime:v.events.at(-1).regime
  }:null);
  // Only the latest trial per replay date counts towards cumulative statistics.
  const item={date:result.date,contract:form.expiry+" · "+form.strike,side:result.side,
    entryTime:result.entryTime,atr:result.atr,costs:result.costs,rows,settings:form};
  const next=[item,...history.filter(x=>x.date!==item.date)].sort((a,b)=>a.date.localeCompare(b.date));
  localStorage.setItem(historyKey,JSON.stringify(next));
  return next;
}
const fmt=(v:number)=>v.toLocaleString("en-IN",{maximumFractionDigits:2});
export default function History({history,labels}:any){
  const [split,setSplit]=React.useState("");
  const [sample,setSample]=React.useState("all");
  const sessions=history.filter((h:any)=>!split||sample==="all"||(sample==="training"?h.date<split:h.date>=split));
  if(!history.length)return null;
  return <details className="assumptions"><summary>Session comparison · {history.length} saved dates</summary>
    <p>Latest V2 run per date on this browser. Changing a date’s setup replaces that sample. Use unseen dates to validate a fixed strategy.</p>
    <div className="form-grid">
      <label>Validation starts<input type="date" value={split} onChange={e=>setSplit(e.target.value)}/></label>
      <label>Sample<select value={sample} onChange={e=>setSample(e.target.value)} disabled={!split}>
        <option value="all">All dates</option><option value="training">Before split</option><option value="validation">From split</option>
      </select></label>
    </div>
    <div className="nv-table"><table><thead><tr><th>Strategy</th><th>Trades</th><th>Net ₹</th><th>Avg win</th><th>Avg loss</th><th>Profit factor</th><th>Max DD ₹</th><th>Early exits</th><th>Later hits</th></tr></thead>
    <tbody>{labels.map((name:string,i:number)=>{
      const trades=sessions.map((s:any)=>s.rows[i]).filter(Boolean);
      let equity=0,peak=0,dd=0,wins=0,losses=0,win=0,loss=0;
      for(const t of trades){
        if(t.net>0){win+=t.net;wins++;}else if(t.net<0){loss-=t.net;losses++;}
        equity+=t.net;peak=Math.max(peak,equity);dd=Math.max(dd,peak-equity,t.drawdown);
      }
      return <tr key={name}><td>{name}</td><td>{trades.length}</td><td>{fmt(equity)}</td>
      <td>{wins?fmt(win/wins):"—"}</td><td>{losses?fmt(-loss/losses):"—"}</td><td>{loss?fmt(win/loss):"—"}</td><td>{fmt(dd)}</td>
      <td>{trades.filter((t:any)=>/^(PROFIT_|FAILED_|CAPITAL_|STALLED_|PRE_|TARGET_WICK)/.test(t.reason)).length}</td>
      <td>{trades.filter((t:any)=>t.later).length} / {trades.filter((t:any)=>t.later!=null).length}</td></tr>;
    })}</tbody></table></div>
    <p>Later hits count the next target reached within 15 minutes after exit, where observable. Max DD uses the larger of closed equity drawdown and worst single trade drawdown.</p>
    <a className="secondary-button" download="nifty-v2-sessions.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(sessions))}>Export selected sessions</a>
  </details>;
}
