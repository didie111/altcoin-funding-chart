(function(root,factory){'use strict';const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.UsdRate=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 // [달러 시세] 위쪽 설정 패널에 "환율 1,468원 · USDT 1,495원 (+1.8%)"를 실시간으로 보여 줍니다.
 // - USDT: 업비트 KRW-USDT 실시간(웹소켓, 끊기면 3초마다 조회로 대신)
 // - 환율: 두나무 원·달러 환율(30초마다), 막히면 하루 단위 공개 환율(open.er-api.com → frankfurter)로 대신하고 "기준일" 표시
 // - 김치 프리미엄 = USDT ÷ 환율 − 1
 const UPBIT_WS='wss://api.upbit.com/websocket/v1';
 const UPBIT_REST='https://api.upbit.com/v1/ticker?markets=KRW-USDT';
 const FOREX_SOURCES=[
  {id:'dunamu',label:'두나무 실시간 환율',daily:false,url:'https://quotation-api-cdn.dunamu.com/v1/forex/recent?codes=FRX.KRWUSD',parse:j=>{const r=Array.isArray(j)?j[0]:null;const v=Number(r?.basePrice);return Number.isFinite(v)&&v>0?{value:v,time:Number(r.timestamp)||Date.parse((r.date||'')+'T'+(r.time||'00:00:00')+'+09:00')||Date.now()}:null;}},
  {id:'erapi',label:'공개 환율(하루 단위)',daily:true,url:'https://open.er-api.com/v6/latest/USD',parse:j=>{const v=Number(j?.rates?.KRW);return Number.isFinite(v)&&v>0?{value:v,time:(Number(j.time_last_update_unix)||0)*1000||Date.now()}:null;}},
  {id:'frankfurter',label:'유럽중앙은행 환율(하루 단위)',daily:true,url:'https://api.frankfurter.dev/v2/rate/usd/krw',parse:j=>{const v=Number(j?.rate??j?.rates?.KRW);return Number.isFinite(v)&&v>0?{value:v,time:Date.parse((j.date||'')+'T16:00:00+01:00')||Date.now()}:null;}}
 ];
 // 소수점이 있는 값(환율 1,468.4)은 한 자리까지, 정수 값(업비트 USDT 1,495)은 정수로 보여 줍니다.
 const won=v=>Number.isFinite(v)?v.toLocaleString('ko-KR',{minimumFractionDigits:Number.isInteger(v)?0:1,maximumFractionDigits:Number.isInteger(v)?0:1}):'—';
 function premium(usdt,forex){return Number.isFinite(usdt)&&Number.isFinite(forex)&&forex>0?(usdt/forex-1)*100:null;}
 function stamp(ms){if(!Number.isFinite(ms))return '—';const d=new Date(ms);return d.toLocaleString('ko-KR',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZone:'Asia/Seoul'});}

 function mount(host,{fetch:fetcher=(...a)=>globalThis.fetch(...a),WebSocketImpl=globalThis.WebSocket,doc=globalThis.document,now=()=>Date.now(),onOpen=null}={}){
  if(!host||!doc)return null;
  const state={usdt:null,usdtTime:null,usdtVia:null,forex:null,forexTime:null,forexSource:null,disposed:false};
  // 응답이 늦은 출처는 4초만 기다리고 다음 출처로 넘어갑니다(브라우저 기본 대기는 수십 초).
  const timed=(url,ms)=>{const c=typeof AbortController==='function'?new AbortController():null;const t=c?setTimeout(()=>c.abort(),ms):0;return Promise.resolve(fetcher(url,c?{cache:'no-store',signal:c.signal}:{cache:'no-store'})).finally(()=>clearTimeout(t));};
  // 마지막으로 본 값을 저장해 두고, 다음에 열 때 바로 흐리게 보여 줍니다(새 값이 오면 원래 색).
  const CACHE_KEY='usd-rate-last-v1';
  const saveLast=()=>{try{globalThis.localStorage?.setItem(CACHE_KEY,JSON.stringify({forex:state.forex,forexTime:state.forexTime,forexSource:state.forexSource?.id||null,usdt:state.usdt,usdtTime:state.usdtTime,at:now()}));}catch{}};
  host.classList.add('usd-rate');
  host.setAttribute('role','status');
  host.setAttribute('aria-live','off');
  host.innerHTML='<span class="usd-rate-item" data-kind="forex"><span class="usd-rate-name">환율</span><b data-value>—</b><span class="usd-rate-unit">원</span><small class="usd-rate-daily" hidden>기준일</small></span>'
   +'<span class="usd-rate-sep" aria-hidden="true">·</span>'
   +'<span class="usd-rate-item" data-kind="usdt"><span class="usd-rate-name">USDT</span><b data-value>—</b><span class="usd-rate-unit">원</span></span>'
   +'<span class="usd-rate-premium" data-premium title="김치 프리미엄 = USDT ÷ 환율 − 1">(—)</span>';
  // 환율·USDT·김프를 누르면(터치) 선택한 차트 칸에 그 차트를 열지 묻습니다(onOpen).
  if(typeof onOpen==='function'){
   host.querySelector('[data-premium]').dataset.kind='kimchi';
   for(const [el,label] of [[host.querySelector('[data-kind="forex"]'),'원·달러 환율 차트 열기'],[host.querySelector('[data-kind="usdt"]'),'업비트 USDT 원화 차트 열기'],[host.querySelector('[data-premium]'),'김치 프리미엄 차트 열기']]){
    el.classList.add('usd-rate-open');el.setAttribute('role','button');el.tabIndex=0;el.setAttribute('aria-label',label);el.dataset.openTitle=label;
    const go=e=>{e.preventDefault();e.stopPropagation();onOpen(el.dataset.kind);};
    el.addEventListener('click',go);el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' ')go(e);});
   }
   host.setAttribute('role','group');
  }
  const forexEl=host.querySelector('[data-kind="forex"] [data-value]'),usdtEl=host.querySelector('[data-kind="usdt"] [data-value]'),premEl=host.querySelector('[data-premium]'),dailyEl=host.querySelector('.usd-rate-daily');
  const flash=(el,dir)=>{if(!dir)return;el.classList.remove('up','down');void el.offsetWidth;el.classList.add(dir>0?'up':'down');clearTimeout(el.__flash);el.__flash=setTimeout(()=>el.classList.remove('up','down'),900);};
  function render(prev={}){
   if(state.forex!==null){const text=won(state.forex);if(forexEl.textContent!==text){flash(forexEl,prev.forex!=null?Math.sign(state.forex-prev.forex):0);forexEl.textContent=text;}}
   if(state.usdt!==null){const text=won(state.usdt);if(usdtEl.textContent!==text){flash(usdtEl,prev.usdt!=null?Math.sign(state.usdt-prev.usdt):0);usdtEl.textContent=text;}}
   const p=premium(state.usdt,state.forex);premEl.textContent=p===null?'(—)':'('+(p>=0?'+':'')+p.toFixed(2)+'%)';
   premEl.classList.toggle('pos',p!==null&&p>=0);premEl.classList.toggle('neg',p!==null&&p<0);
   dailyEl.hidden=!state.forexSource?.daily;
   host.title=(typeof onOpen==='function'?'누르면 선택한 차트 칸에 그 차트를 엽니다\n':'')+'원·달러 환율: '+(state.forex!==null?won(state.forex)+'원 · '+(state.forexCached?'지난번 값(새 값 받는 중) · ':'')+(state.forexSource?.label||'')+' · '+stamp(state.forexTime):'불러오는 중')
    +'\nUSDT(업비트 KRW-USDT): '+(state.usdt!==null?won(state.usdt)+'원 · '+(state.usdtCached?'지난번 값(새 값 받는 중)':state.usdtVia==='ws'?'실시간':'3초마다 조회')+' · '+stamp(state.usdtTime):'불러오는 중')
    +(p===null?'':'\n김치 프리미엄: '+(p>=0?'+':'')+p.toFixed(2)+'% (USDT ÷ 환율 − 1)');
   host.classList.toggle('usd-rate-stale',state.forex===null&&state.usdt===null);
   host.querySelector('[data-kind="forex"]').classList.toggle('usd-rate-cached',!!state.forexCached);host.querySelector('[data-kind="usdt"]').classList.toggle('usd-rate-cached',!!state.usdtCached);premEl.classList.toggle('usd-rate-cached',!!(state.forexCached||state.usdtCached));
  }
  function setUsdt(value,time,via){if(!(Number.isFinite(value)&&value>0))return;const prev={usdt:state.usdt};state.usdt=value;state.usdtTime=time||now();state.usdtVia=via;state.usdtCached=false;render(prev);saveSoon();}
  function setForex(r,source){const prev={forex:state.forex};state.forex=r.value;state.forexTime=r.time;state.forexSource=source;state.forexCached=false;render(prev);saveSoon();}
  let saveTimer=0;const saveSoon=()=>{if(!saveTimer)saveTimer=setTimeout(()=>{saveTimer=0;saveLast();},2000);};
  // 저장값 복원(최대 7일 전 값까지). 실시간 값이 오기 전까지만 흐리게 표시합니다.
  try{const last=JSON.parse(globalThis.localStorage?.getItem(CACHE_KEY)||'null');if(last&&now()-Number(last.at)<7*86400000){
   if(Number.isFinite(last.forex)&&last.forex>0){state.forex=last.forex;state.forexTime=last.forexTime;state.forexSource=FOREX_SOURCES.find(x=>x.id===last.forexSource)||null;state.forexCached=true;}
   if(Number.isFinite(last.usdt)&&last.usdt>0){state.usdt=last.usdt;state.usdtTime=last.usdtTime;state.usdtCached=true;}}}catch{}

  // ---- USDT: 웹소켓(실시간) → 실패하면 REST 조회 ----
  let ws=null,wsFails=0,wsRetry=0,restTimer=0;
  function openWs(){
   if(state.disposed||!WebSocketImpl||wsFails>=3||doc.hidden)return;
   try{ws=new WebSocketImpl(UPBIT_WS);}catch{wsFails++;startRest();return;}
   ws.binaryType='arraybuffer';let opened=false;
   ws.onopen=()=>{opened=true;wsFails=0;stopRest();try{ws.send(JSON.stringify([{ticket:'funding-chart-usd-'+Math.random().toString(36).slice(2)},{type:'ticker',codes:['KRW-USDT']},{format:'SIMPLE'}]));}catch{}};
   ws.onmessage=e=>{try{const text=typeof e.data==='string'?e.data:new TextDecoder().decode(e.data);const j=JSON.parse(text);setUsdt(Number(j.tp??j.trade_price),Number(j.ttms??j.tms??j.trade_timestamp??j.timestamp),'ws');}catch{}};
   ws.onerror=()=>{};
   ws.onclose=()=>{ws=null;if(state.disposed)return;if(!opened)wsFails++;startRest();if(!doc.hidden&&wsFails<3){clearTimeout(wsRetry);wsRetry=setTimeout(openWs,Math.min(30000,2000*(wsFails+1)));}};
  }
  async function pollRest(){
   if(state.disposed||doc.hidden)return;
   try{const r=await timed(UPBIT_REST,4000);if(r.ok){const j=await r.json();const t=Array.isArray(j)?j[0]:null;setUsdt(Number(t?.trade_price),Number(t?.trade_timestamp||t?.timestamp),'rest');}}catch{}
  }
  function startRest(){if(restTimer||state.disposed)return;void pollRest();restTimer=setInterval(pollRest,3000);}
  function stopRest(){clearInterval(restTimer);restTimer=0;}

  // ---- 환율: 두나무(30초) → 막히면 하루 단위 공개 환율(1시간마다) ----
  let forexTimer=0,forexIndex=0;
  async function pollForex(){
   if(state.disposed||doc.hidden)return;
   for(let i=forexIndex;i<FOREX_SOURCES.length;i++){const s=FOREX_SOURCES[i];
    try{const r=await timed(s.url,4000);if(!r.ok)throw Error(String(r.status));const parsed=s.parse(await r.json());if(!parsed)throw Error('empty');
     // 실시간 출처가 되면 그것을 계속 쓰고, 하루 단위 출처로 내려왔으면 가끔(5분마다) 실시간 출처를 다시 시도합니다.
     setForex(parsed,s);if(i!==forexIndex){forexIndex=i;schedule();}
     return;}catch{}
   }
  }
  function schedule(){clearInterval(forexTimer);forexTimer=setInterval(()=>{if(FOREX_SOURCES[forexIndex].daily&&Math.random()<.3)forexIndex=0;void pollForex();},FOREX_SOURCES[forexIndex].daily?300000:30000);}

  const onVisible=()=>{if(doc.hidden){try{ws?.close();}catch{}stopRest();return;}wsFails=Math.min(wsFails,2);void pollForex();if(!ws)openWs();if(!ws)startRest();};
  doc.addEventListener('visibilitychange',onVisible);
  // 웹소켓 연결을 기다리지 않고 USDT 현재가를 한 번 바로 받아 둡니다.
  render();void pollForex();schedule();openWs();if(!WebSocketImpl)startRest();else void pollRest();
  return {state,dispose(){state.disposed=true;clearTimeout(saveTimer);doc.removeEventListener('visibilitychange',onVisible);clearInterval(forexTimer);stopRest();clearTimeout(wsRetry);try{ws?.close();}catch{}},_render:render,_setUsdt:setUsdt,_setForex:setForex};
 }
 return {mount,premium,won,FOREX_SOURCES,UPBIT_WS,UPBIT_REST};
});
