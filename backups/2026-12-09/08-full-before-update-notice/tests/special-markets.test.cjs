const test=require('node:test');const assert=require('node:assert/strict');const S=require('../special-markets.js');
const upbitRows=(times,base=1480)=>times.slice().reverse().map((t,i)=>({candle_date_time_utc:new Date(t*1000).toISOString().slice(0,19),opening_price:base,high_price:base+5,low_price:base-5,trade_price:base+1,candle_acc_trade_volume:10}));
test('special symbols are recognised and the forex chart is forced to daily or longer',()=>{
 assert.ok(S.has('USDTKRW')&&S.has('kimchi')&&S.has('USDKRW'));assert.ok(!S.has('BTCUSDT'));
 assert.equal(S.intervalFor('USDKRW','15m'),'1d');assert.equal(S.intervalFor('USDKRW','1w'),'1w');assert.equal(S.intervalFor('USDTKRW','15m'),'15m');});
test('USDT candles come from Upbit KRW-USDT and 2h bars are built from 1h bars',async()=>{
 const t0=Date.UTC(2026,11,1)/1000,times=Array.from({length:10},(_,i)=>t0+i*3600);let asked;
 const json=async(url,params)=>{asked={url,params};return upbitRows(times);};
 const bars=await S.candles(json,'USDTKRW','2h',(t0+36000)*1000,new AbortController().signal);
 assert.match(asked.url,/candles\/minutes\/60$/);assert.equal(asked.params.market,'KRW-USDT');
 assert.equal(bars[0].time,t0);assert.equal(bars[0].volume,20);assert.ok(bars.every(b=>b.time%7200===0));});
test('kimchi premium divides USDT by that day forex rate (weekends use the last business day)',async()=>{
 S._forexCache.clear();const sat=Date.UTC(2026,10,7)/1000;// 2026-11-07 Saturday
 const json=async url=>url.includes('upbit')?upbitRows([sat],1500):{rates:{'2026-11-06':{KRW:1500/1.02}}};
 const bars=await S.candles(json,'KIMCHI','1d',(sat+86400)*1000,new AbortController().signal);
 assert.equal(bars.length,1);assert.ok(Math.abs(bars[0].close-(1501/(1500/1.02)-1)*100)<1e-3);});
test('forex daily bars use the previous close as open and group into weeks',async()=>{
 S._forexCache.clear();const json=async()=>({rates:{'2026-11-02':{KRW:1400},'2026-11-03':{KRW:1410},'2026-11-04':{KRW:1405},'2026-11-09':{KRW:1420}}});
 const end=Date.UTC(2026,10,10)*1;const d=await S.candles(json,'USDKRW','1d',end,new AbortController().signal);
 const nov3=d.find(b=>b.time===Date.UTC(2026,10,3)/1000);assert.equal(nov3.open,1400);assert.equal(nov3.close,1410);
 await assert.rejects(()=>S.candles(json,'USDKRW','15m',end,new AbortController().signal),/일·주·월봉/);});
test('forex history uses the new api.frankfurter.dev v2 rows and still reads the old v1 shape',async()=>{
 assert.equal(S.parseForex([{date:'2026-11-06',base:'USD',quote:'KRW',rate:1450.5}]).get('2026-11-06'),1450.5);
 assert.equal(S.parseForex({rates:{'2026-11-06':{KRW:1449}}}).get('2026-11-06'),1449);
 S._forexCache.clear();const urls=[];const json=async(url,params)=>{urls.push(url);if(url.includes('/v2/'))throw Error('blocked');return {rates:{'2026-11-03':{KRW:1410}}};};
 const d=await S.candles(json,'USDKRW','1d',Date.UTC(2026,10,4),new AbortController().signal);
 assert.ok(urls.every(u=>u.startsWith('https://api.frankfurter.dev/')));assert.ok(urls.some(u=>u.includes('/v1/')));assert.ok(d.some(b=>b.close===1410));});
