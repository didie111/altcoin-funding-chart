(function(root,factory){'use strict';const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SpecialMarkets=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 // [달러·김프 차트] 거래소 선물 코인이 아닌 세 가지 특별 차트(거래소 값 'SPECIAL').
 //  - USDTKRW : 업비트 KRW-USDT 캔들(분봉~월봉, 실시간)
 //  - KIMCHI  : 김치 프리미엄(%) = 업비트 USDT ÷ 원·달러 환율 − 1. 과거 환율은 하루 단위(유럽중앙은행), 오늘은 실시간 환율
 //  - USDKRW  : 원·달러 환율. 과거는 하루 단위(일·주·월봉만), 오늘 봉은 실시간 환율
 // 펀딩비·정산 주기는 없으므로 그 패널은 비어 있습니다.
 const EXCHANGE='SPECIAL';
 const MARKETS=Object.freeze({
  USDTKRW:{id:'USDTKRW',label:'USDT/KRW',name:'업비트 USDT 원화 가격',short:'USDT',unit:'원',daily:false},
  KIMCHI:{id:'KIMCHI',label:'김프 %',name:'김치 프리미엄(USDT ÷ 환율 − 1)',short:'김프',unit:'%',daily:false},
  USDKRW:{id:'USDKRW',label:'USD/KRW',name:'원·달러 환율',short:'환율',unit:'원',daily:true}
 });
 const DAILY_INTERVALS=['1d','1w','1M'];
 const SECONDS={'1m':60,'3m':180,'5m':300,'15m':900,'30m':1800,'1h':3600,'2h':7200,'4h':14400,'1d':86400,'1w':604800,'1M':2592000};
 // 업비트가 직접 주는 단위. 2시간은 1시간봉을, 주·월봉은 일봉을 묶어 만듭니다.
 const UPBIT_SOURCE={'1m':['minutes/1',60],'3m':['minutes/3',180],'5m':['minutes/5',300],'15m':['minutes/15',900],'30m':['minutes/30',1800],'1h':['minutes/60',3600],'2h':['minutes/60',3600],'4h':['minutes/240',14400],'1d':['days',86400],'1w':['days',86400],'1M':['days',86400]};
 const has=symbol=>Object.prototype.hasOwnProperty.call(MARKETS,String(symbol||'').toUpperCase());
 const info=symbol=>MARKETS[String(symbol||'').toUpperCase()]||null;
 function intervalFor(symbol,interval){return info(symbol)?.daily&&!DAILY_INTERVALS.includes(interval)?'1d':interval;}
 function bucket(time,interval){
  if(interval==='1M'){const d=new Date(time*1000);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)/1000;}
  if(interval==='1w')return Math.floor((time+3*86400)/604800)*604800-3*86400;
  return Math.floor(time/SECONDS[interval])*SECONDS[interval];
 }
 // 작은 봉을 큰 봉으로 묶습니다. complete=false인 맨 앞 묶음(페이지 경계에서 잘렸을 수 있음)은 버립니다.
 function group(rows,interval,{dropFirstPartial=false}={}){
  const out=[];let current=null,firstKey=null;
  for(const r of rows){const key=bucket(r.time,interval);if(firstKey===null)firstKey=key;
   if(!current||current.time!==key){current={time:key,open:r.open,high:r.high,low:r.low,close:r.close,volume:r.volume||0,_first:r.time};out.push(current);}
   else{current.high=Math.max(current.high,r.high);current.low=Math.min(current.low,r.low);current.close=r.close;current.volume+=r.volume||0;}}
  if(dropFirstPartial&&out.length&&out[0]._first!==out[0].time)out.shift();
  return out.map(({_first,...bar})=>bar);
 }
 const dayKey=sec=>new Date(sec*1000).toISOString().slice(0,10);
 const iso=ms=>new Date(ms).toISOString().slice(0,19)+'Z';

 // ---- 업비트 KRW-USDT ----
 async function upbitCandles(json,interval,endMs,signal,recent){
  const [path,step]=UPBIT_SOURCE[interval]||UPBIT_SOURCE['1h'];
  const count=recent?Math.min(200,Math.max(3,Math.ceil(SECONDS[interval]/step)*3+2)):200;
  const rows=await json('https://api.upbit.com/v1/candles/'+path,{market:'KRW-USDT',count,to:recent?undefined:iso(endMs)},signal);
  if(!Array.isArray(rows))throw Error('업비트 캔들 응답 형식 오류');
  const bars=rows.map(r=>({time:Math.floor(Date.parse(String(r.candle_date_time_utc)+'Z')/1000),open:Number(r.opening_price),high:Number(r.high_price),low:Number(r.low_price),close:Number(r.trade_price),volume:Number(r.candle_acc_trade_volume)||0}))
   .filter(b=>Number.isFinite(b.time)&&[b.open,b.high,b.low,b.close].every(Number.isFinite)).sort((a,b)=>a.time-b.time);
  const factor=SECONDS[interval]/step;
  if(factor===1)return {bars,complete:rows.length<count};
  return {bars:group(bars,interval,{dropFirstPartial:rows.length>=count}),complete:rows.length<count};
 }

 // ---- 원·달러 일별 환율(유럽중앙은행, frankfurter) ----
 const forexCache=new Map();// 'YYYY' → Map(day → rate)
 // v2: [{date,base,quote,rate}] · v1: {rates:{날짜:{KRW}}} 두 형식을 모두 읽습니다.
 function parseForex(j){const map=new Map();
  if(Array.isArray(j)){for(const r of j){const rate=Number(r?.rate);if(r?.date&&String(r.quote||'KRW').toUpperCase()==='KRW'&&Number.isFinite(rate)&&rate>0)map.set(String(r.date).slice(0,10),rate);}}
  else for(const [day,v] of Object.entries(j?.rates||{})){const rate=Number(v?.KRW);if(Number.isFinite(rate)&&rate>0)map.set(day,rate);}
  return map;}
 // 빠르게 열기: ① 받은 환율은 이 브라우저에 저장(지난 해는 계속, 올해는 1시간마다 새로 받되 그동안은 저장값으로 바로 그림)
 //            ② 여러 해가 필요하면 한 번에 묶어서 요청 ③ 출처마다 8초까지만 기다리고 바로 다음 출처로.
 const FOREX_STORE='special-forex-history-v1',FRESH_MS=3600000,inflight=new Map();
 function storeRead(){try{return JSON.parse(globalThis.localStorage?.getItem(FOREX_STORE)||'{}')||{};}catch{return {};}}
 function storeWrite(years){try{const all=storeRead();for(const y of years){const c=forexCache.get(y);if(c)all[y]={at:c.at,r:[...c.map]};}globalThis.localStorage?.setItem(FOREX_STORE,JSON.stringify(all));}catch{}}
 function cachedYear(year){let c=forexCache.get(year);if(!c){const saved=storeRead()[year];if(saved&&Array.isArray(saved.r)){c={map:new Map(saved.r),at:Number(saved.at)||0};forexCache.set(year,c);}}return c||null;}
 const isFresh=(year,c)=>!!c&&(year<new Date().getUTCFullYear()||Date.now()-c.at<FRESH_MS);
 // 브라우저에서는 재시도 없이 짧게 기다리는 직접 요청(json 대신)을 씁니다.
 async function directJson(url,params,signal){
  const timeout=typeof AbortSignal.timeout==='function'?AbortSignal.timeout(8000):null;
  const s=timeout&&signal&&typeof AbortSignal.any==='function'?AbortSignal.any([signal,timeout]):(signal||timeout||undefined);
  const r=await fetch(url+'?'+new URLSearchParams(Object.entries(params).filter(([,v])=>v!==undefined)),{signal:s,cache:'no-store',credentials:'omit'});
  if(!r.ok)throw Error(new URL(url).hostname+' HTTP '+r.status);return r.json();
 }
 // frankfurter는 주소를 api.frankfurter.dev로 옮겼습니다(옛 api.frankfurter.app은 브라우저에서 막힘). 새 v2 → 옛 형식 v1 순서로 시도합니다.
 async function fetchForexYears(json,first,last,signal){
  const thisYear=new Date().getUTCFullYear(),start=first+'-01-01',end=last<thisYear?last+'-12-31':new Date().toISOString().slice(0,10);
  let j=null,lastError=null;
  for(const [url,params] of [['https://api.frankfurter.dev/v2/rates',{base:'USD',quotes:'KRW',from:start,to:end}],['https://api.frankfurter.dev/v1/'+start+'..'+end,{base:'USD',symbols:'KRW'}]]){
   try{j=await json(url,params,signal);if(parseForex(j).size||last<1999)break;}catch(error){if(signal?.aborted)throw error;lastError=error;j=null;}
  }
  if(!j)throw lastError||Error('원·달러 환율 이력을 불러오지 못했습니다.');
  const map=parseForex(j),at=Date.now(),years=[];
  for(let y=first;y<=last;y++){const m=new Map();for(const [k,v] of map)if(k.startsWith(y+'-'))m.set(k,v);forexCache.set(y,{map:m,at});years.push(y);}
  storeWrite(years);
 }
 function loadYears(json,first,last,signal){
  // 같은 구간을 여러 칸이 동시에 열어도 요청은 한 번. 요청 자체는 차트 전환으로 끊지 않고(8초 제한), 기다리는 쪽만 그만 기다립니다.
  const key=first+'-'+last;let p=inflight.get(key);
  if(!p){p=fetchForexYears(json,first,last,new AbortController().signal).finally(()=>inflight.delete(key));inflight.set(key,p);}
  if(!signal)return p;signal.throwIfAborted?.();
  return new Promise((resolve,reject)=>{const stop=()=>reject(signal.reason||new DOMException('중지','AbortError'));signal.addEventListener?.('abort',stop,{once:true});p.then(resolve,reject).finally(()=>signal.removeEventListener?.('abort',stop));});
 }
 async function forexYear(json,year,signal){await forexYears(json,year,year,signal);return forexCache.get(year).map;}
 async function forexYears(json,first,last,signal){
  const missing=[];let staleThisYear=false;
  for(let y=first;y<=last;y++){const c=cachedYear(y);if(isFresh(y,c))continue;if(c&&y===new Date().getUTCFullYear()){staleThisYear=true;continue;}missing.push(y);}
  if(missing.length)await loadYears(json,missing[0],missing.at(-1),signal);
  // 올해 값이 1시간 지났으면 저장값으로 먼저 그리고, 뒤에서 조용히 새로 받습니다.
  if(staleThisYear){const y=new Date().getUTCFullYear();void loadYears(json,y,y,undefined).catch(()=>{});}
 }
 async function forexRange(json,fromSec,toSec,signal){
  const a=new Date(fromSec*1000).getUTCFullYear(),b=new Date(toSec*1000).getUTCFullYear(),days=new Map();
  const first=Math.max(1999,a-(new Date(fromSec*1000).getUTCMonth()===0?1:0));
  if(first<=b)await forexYears(json,first,b,signal);
  for(let y=first;y<=b;y++){const c=forexCache.get(y);if(c)for(const [k,v] of c.map)days.set(k,v);}
  return days;
 }
 // 주말·휴일은 직전 영업일 환율을 그대로 씁니다. 오늘(아직 일별 값이 없을 때)은 실시간 환율.
 function rateOn(days,sec,live){const today=dayKey(Date.now()/1000),key=dayKey(sec);if(key>=today&&Number.isFinite(live))return live;
  let t=sec;for(let i=0;i<10;i++){const v=days.get(dayKey(t));if(v)return v;t-=86400;}return Number.isFinite(live)?live:null;}
 const round2=v=>Math.round(v*100)/100;
 function liveForex(){try{const own=globalThis.__usdRate?.state?.forex;if(Number.isFinite(own))return own;}catch{}try{const top=globalThis.top?.__usdRate?.state?.forex;if(Number.isFinite(top))return top;}catch{}return null;}

 async function forexCandles(json,interval,endMs,signal,recent){
  const toSec=Math.floor(endMs/1000),fromSec=toSec-(recent?20:interval==='1M'?9900:interval==='1w'?3000:1500)*86400;
  const days=await forexRange(json,fromSec,toSec,signal),keys=[...days.keys()].filter(k=>k>=dayKey(fromSec)&&k<=dayKey(toSec)).sort();
  let prev=null;const daily=[];
  for(const k of keys){const close=days.get(k),open=prev??close;daily.push({time:Date.parse(k+'T00:00:00Z')/1000,open,high:Math.max(open,close),low:Math.min(open,close),close,volume:0});prev=close;}
  const liveRaw=liveForex(),live=Number.isFinite(liveRaw)?round2(liveRaw):null,today=Date.parse(dayKey(Date.now()/1000)+'T00:00:00Z')/1000;
  if(Number.isFinite(live)&&toSec>=today){const last=daily.at(-1);if(last&&last.time===today){last.close=live;last.high=Math.max(last.high,live);last.low=Math.min(last.low,live);}
   else daily.push({time:today,open:last?.close??live,high:Math.max(last?.close??live,live),low:Math.min(last?.close??live,live),close:live,volume:0});}
  const bars=interval==='1d'?daily:group(daily,interval,{dropFirstPartial:!recent});
  return {bars,complete:recent?false:new Date(fromSec*1000).getUTCFullYear()<=1999};
 }

 async function kimchiCandles(json,interval,endMs,signal,recent,fx=json){
  // 업비트 캔들과 그 해 환율을 동시에 받습니다(차례로 받으면 두 배 느림).
  const endSec=Math.floor(endMs/1000),early=forexRange(fx,endSec-(recent?20:40)*86400,endSec,signal).catch(error=>{if(signal?.aborted)throw error;return null;});
  const usdt=await upbitCandles(json,interval,endMs,signal,recent);await early;if(!usdt.bars.length)return usdt;
  // 과거 환율을 못 받으면 실시간 환율 하나로 계산합니다(차트는 계속 보이고, 과거 김프는 근사값).
  let days=new Map();try{days=await forexRange(fx,usdt.bars[0].time-10*86400,usdt.bars.at(-1).time,signal);}catch(error){if(signal?.aborted)throw error;}const live=liveForex();
  const pct=(v,fx)=>Math.round((v/fx-1)*1e6)/1e4;
  const bars=[];for(const b of usdt.bars){const fx=rateOn(days,b.time,live);if(!fx)continue;bars.push({time:b.time,open:pct(b.open,fx),high:pct(b.high,fx),low:pct(b.low,fx),close:pct(b.close,fx),volume:b.volume});}
  return {bars,complete:usdt.complete};
 }

 // options.forexJson: 환율 이력만 다른(짧게 기다리는) 요청 함수로 받을 때. 브라우저 앱은 directJson을 넘깁니다.
 async function candles(json,symbol,interval,endMs,signal,recent=false,options={}){
  const fx=typeof options?.forexJson==='function'?options.forexJson:json;
  const m=info(symbol);if(!m)throw Error('지원하지 않는 달러·김프 차트입니다.');
  if(!SECONDS[interval])throw Error('지원하지 않는 타임프레임입니다.');
  if(m.id==='USDKRW'&&!DAILY_INTERVALS.includes(interval))throw Error('원·달러 환율은 일·주·월봉만 볼 수 있습니다.');
  const result=m.id==='USDTKRW'?await upbitCandles(json,interval,endMs,signal,recent):m.id==='KIMCHI'?await kimchiCandles(json,interval,endMs,signal,recent,fx):await forexCandles(fx,interval,endMs,signal,recent);
  return result.bars.filter(b=>b.time*1000<=endMs+SECONDS[interval]*1000);
 }
 // 오늘(한국 날짜) 이전 마지막 영업일의 원·달러 기준 환율 — 하루 단위 출처일 때 전일 대비 등락률을 만들 때 씁니다.
 async function previousForexClose(json=directJson){
  const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10),now=Math.floor(Date.now()/1000);
  const days=await forexRange(json,now-20*86400,now,undefined);const keys=[...days.keys()].filter(k=>k<today).sort();
  return keys.length?days.get(keys.at(-1)):null;
 }
 return {previousForexClose,EXCHANGE,MARKETS,DAILY_INTERVALS,has,info,intervalFor,candles,group,bucket,rateOn,parseForex,directJson,forexYear,_forexCache:forexCache};
});
