import React from 'react';

export const defaults = { enabled:false, tradeCap:'', dailyCap:'', confirmed:false, volume:false };

export function optionsFor(settings, contract, tick) {
  if (!settings.enabled) return undefined;
  const units = Number(contract?.CE?.lotSize);
  return {...settings, tradeCap:Number(settings.tradeCap), dailyCap:Number(settings.dailyCap),
    units, tick:Number(tick), confirmed:settings.confirmed && units>0 && units===Number(contract?.PE?.lotSize)
      && Number(tick)===Number(contract.CE.tickSizePaise) && Number(tick)===Number(contract.PE.tickSizePaise)};
}

export function ShadowControls({settings, update, contract, market}) {
  const change = (key,value) => update(previous=>({...previous,[key]:value}));
  return <div className="shadow-box">
    <label><input type="checkbox" checked={settings.enabled} onChange={e=>change('enabled',e.target.checked)}/> Compare exit engines · shadow</label>
    {settings.enabled && <>
      <div className="form-grid">
        <label>Per trade ₹ (max {market==='NIFTY'?3000:1000})<input type="number" min="1" max={market==='NIFTY'?3000:1000} value={settings.tradeCap} onChange={e=>change('tradeCap',e.target.value)}/></label>
        <label>Daily ₹ (max 5000)<input type="number" min="1" max="5000" value={settings.dailyCap} onChange={e=>change('dailyCap',e.target.value)}/></label>
      </div>
      <label><input type="checkbox" checked={settings.confirmed} onChange={e=>change('confirmed',e.target.checked)}/> Confirm one lot ({contract?.CE?.lotSize || 'unavailable'} units), tick and estimated costs</label>
      <label><input type="checkbox" checked={settings.volume} onChange={e=>change('volume',e.target.checked)}/> Use reliable contract volume</label>
    </>}
  </div>;
}

const price = p=>p==null?'—':'₹'+(p/100).toFixed(2);
const time = ts=>new Date(ts).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'});
export function ShadowReport({data}) {
  if (!data) return null;
  return <section className="shadow-box">
    <strong>Shadow · {data.market} {data.side} {price(data.entry)}</strong>
    <span>{data.basis} · {data.interval/60000}m · estimated costs ₹{data.costs.toFixed(2)}</span>
    {data.gate?.stop>0 && <span>Planned risk ₹{data.gate.risk.toFixed(2)} · SL {price(data.gate.stop)} · {data.quantity} units</span>}
    {data.reason && <span>{data.reason.replaceAll('_',' ')} </span>}
    {data.rows.map(row=><details key={row.name}>
      <summary>{row.name} · {row.action} {price(row.price)} · net ₹{row.net.toFixed(2)}</summary>
      <p>{row.reason} {row.timestamp && time(row.timestamp)}</p>
      {row.latest && <p>Initial SL {price(data.gate.stop)} · active {price(row.active)} · peak {price(row.peak)} · T{row.stage} · {row.regime} · giveback {price(row.giveback)}</p>}
      {row.latest && <p>Gross ₹{row.gross.toFixed(2)} · peak captured {row.capture==null?'—':(100*row.capture).toFixed(1)+'%'} · final target in next five bars {row.finalReachedLater==null?'—':row.finalReachedLater?'Yes':'No'}</p>}
      {row.events?.map(ev=><div key={ev.timestamp}>
        {time(ev.timestamp)} · {ev.decision.reason} {price(ev.quote)} {ev.decision.stop && ' → SL '+price(ev.decision.stop)}
        <br/>Net ₹{ev.net.toFixed(2)} · peak {price(ev.peak)} · active SL {price(ev.active)}
        <br/>Capital {ev.decision.proposals?.protection.score ?? '—'} · Profit {ev.decision.proposals?.booking.score ?? '—'} · {Object.keys(ev.evidence).filter(k=>ev.evidence[k]===true).join(' · ')}
        {ev.ambiguous && ' · stop and target touched, stop first'}
      </div>)}
    </details>)}
  </section>;
}
