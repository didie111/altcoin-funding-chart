const test=require('node:test');const assert=require('node:assert/strict');
const BB=require('../bollinger.js');const E=require('../backtest-engine.js');const R=require('../backtest-results.js');
test('bollinger bands match a direct SMA ± k·population stdev, including tiny prices',()=>{
 const xs=Array.from({length:60},(_,i)=>0.0005+Math.sin(i/3)*0.00002+i*1e-7);const r=BB.calculate(xs.length,i=>xs[i],{length:20,mult:2});
 assert.ok(Number.isNaN(r.middle[18]));for(const i of [19,35,59]){const w=xs.slice(i-19,i+1),m=w.reduce((a,b)=>a+b)/20,sd=Math.sqrt(w.reduce((a,b)=>a+(b-m)**2,0)/20);
  assert.ok(Math.abs(r.middle[i]-m)<1e-15);assert.ok(Math.abs(r.upper[i]-(m+2*sd))<1e-15);assert.ok(Math.abs(r.lower[i]-(m-2*sd))<1e-15);}});
test('a data gap restarts the window',()=>{const r=BB.calculate(30,i=>i,{length:5,mult:2},i=>i===10);assert.ok(Number.isNaN(r.middle[13]));assert.equal(r.middle[14],12);});
test('settings are normalized and clamped',()=>{assert.deepEqual(BB.normalize({length:1,mult:99,source:'x',fillOpacity:500}),{...BB.normalize(),length:2,mult:10,fillOpacity:60});});
function bars(){const out=[];let p=100;const t0=Date.UTC(2026,0,1)/1000;for(let i=0;i<300;i++){const o=p;p=100+Math.sin(i/7)+(i%40===25?-5:i%40===26?4:0);out.push({time:t0+i*3600,open:o,high:Math.max(o,p)+.2,low:Math.min(o,p)-.2,close:p,volume:1});}return out;}
test('backtest bollinger enters on the next open after the close comes back inside the lower band',()=>{
 const b=bars(),r=E.runBacktest(b,[],{indicator:'bollinger',timeframe:'1h',takeProfitPct:1,stopLossPct:5,splitCount:1});
 assert.ok(r.summary.totalTrades>0);const band=BB.calculate(b.length,i=>b[i].close,{length:20,mult:2});
 for(const t of r.trades){const s=t.entries[0].signal,i=b.findIndex(x=>x.time===s.barTime);assert.equal(s.kind,'bb_reentry');
  assert.ok(b[i-1].close<band.lower[i-1]&&b[i].close>=band.lower[i]);assert.equal(t.entryTime,b[i+1].time,'fills on the next bar');}
});
test('bollinger settings only exist for the bollinger indicator and separate cached results',()=>{
 assert.equal(E.normalizeConfig({indicator:'rsi',bbPeriod:30}).bbPeriod,undefined);assert.equal(E.normalizeConfig({indicator:'bollinger'}).bbPeriod,20);
 assert.throws(()=>E.normalizeConfig({indicator:'bollinger',bbMult:0}));
 assert.ok(!R.sameStrategy({indicator:'bollinger',timeframe:'1h'},{indicator:'bollinger',bbPeriod:30,timeframe:'1h'}));
 assert.ok(!R.sameStrategy({indicator:'bollinger',timeframe:'1h'},{indicator:'rsi',timeframe:'1h'}));
});
