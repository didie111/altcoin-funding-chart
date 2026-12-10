'use strict';
const $ = id => document.getElementById(id);
// 분할 화면의 칸마다 지표·신호 설정·경고값을 따로 저장합니다. 1번 칸은 기존 키, 2번 칸부터 ':cell1'… 접미사. 칸 키가 없으면 기준(1번) 값을 씁니다.
var chartCellSuffix=(()=>{try{const p=new URLSearchParams(location.search),cell=Number(p.get('cell'));return p.get('chart-embed')==='1'&&Number.isInteger(cell)&&cell>=1&&cell<=9?':cell'+cell:'';}catch{return '';}})();
function cellRead(base){try{const own=localStorage.getItem(base+chartCellSuffix);return JSON.parse(own??localStorage.getItem(base)??'null');}catch{return null;}}
function cellWrite(base,value){try{localStorage.setItem(base+chartCellSuffix,JSON.stringify(value));}catch{}}
const THRESHOLD_KEY='funding-chart-thresholds-v1',SIGNAL_SETTINGS_KEY='funding-chart-signal-settings-v1';
let thresholdTarget=null;
globalThis.ChartInfo?.bind(globalThis);
const LC = LightweightCharts;
// [최적화] toLocaleString(locale, options)는 호출할 때마다 Intl 포매터를 새로 생성해서 줌/스크롤 시 매 프레임 느립니다.
// 포매터를 한 번만 만들어 재사용하고, 눈금 라벨은 캐시합니다. (출력 문자열은 기존과 동일)
const tickFmt = new Intl.DateTimeFormat('ko-KR', {timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const fullFmt = new Intl.DateTimeFormat('ko-KR', {timeZone:'Asia/Seoul',hour12:false,year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric'});
const tickCache = new Map();
const tickLabel = t => { const k = Number(t); let s = tickCache.get(k); if (s === undefined) { s = tickFmt.format(new Date(k * 1000)); if (tickCache.size > 6000) tickCache.clear(); tickCache.set(k, s); } return s; };
const chart = LC.createChart($('unified-chart'), {
 autoSize:true, layout:{background:{type:'solid',color:'#111827'},textColor:'#9ca3af',panes:{separatorColor:'#374151',separatorHoverColor:'#4b5563'}},
 grid:{vertLines:{color:'#1f2937'},horzLines:{color:'#1f2937'}},
 crosshair:{mode:LC.CrosshairMode.Normal},handleScroll:{mouseWheel:false,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:true},handleScale:{mouseWheel:true,pinch:true,axisPressedMouseMove:{time:true,price:true},axisDoubleClickReset:{time:true,price:false}},rightPriceScale:{minimumWidth:100,borderColor:'#374151'},
 timeScale:{timeVisible:true,secondsVisible:false,rightOffset:3,shiftVisibleRangeOnNewBar:false,lockVisibleTimeRangeOnResize:false,tickMarkFormatter:tickLabel},localization:{locale:'ko-KR',timeFormatter:t=>fullFmt.format(new Date(Number(t)*1000))}
});
// 밝은/어두운 모드: 차트 배경·눈금·글자색을 테마에 맞춥니다(캔들 색은 같음).
if(globalThis.ChartTheme){chart.applyOptions(ChartTheme.chartOptions());ChartTheme.subscribe(()=>{chart.applyOptions(ChartTheme.chartOptions());schedule?.();});}
// 휴대폰 가격축은 펀딩비 소수 4자리, 정산 주기 'h' 표기로 글자를 줄여 축 폭을 좁힙니다.
var compactAxisLabels=false;
const candles=chart.addSeries(LC.CandlestickSeries,{upColor:'#22c55e',downColor:'#ef4444',borderVisible:false,lastValueVisible:false,wickUpColor:'#22c55e',wickDownColor:'#ef4444',priceFormat:{type:'price',precision:8,minMove:0.00000001}},0);
// [구분선 줄일 때 차트 뒤집힘 방지] 마커(신호 화살표 등)는 가격축 위아래에 px 여백을 요구합니다.
// 구분선으로 패널을 아주 낮게 줄이면 이 여백 합이 패널 높이보다 커져 라이브러리가 가격축을 위아래로 뒤집어 그렸습니다.
// 모든 시리즈에 붙는 플러그인의 여백을 "사용 가능한 높이의 절반"까지만 허용해 캔들이 항상 바로 서 있게 합니다.
function clampAutoscaleMargins(series,info){const m=info&&info.margins;if(!m)return info;let height=0,top=0,bottom=0;
 try{height=series.getPane().getHeight();const sm=series.priceScale().options().scaleMargins||{};top=sm.top||0;bottom=sm.bottom||0;}catch{return info;}
 const above=Math.max(0,m.above||0),below=Math.max(0,m.below||0),total=above+below,room=Math.max(0,height*(1-top-bottom))*.5;
 if(!(total>room))return info;const k=total>0?room/total:0;return {...info,margins:{above:above*k,below:below*k}};}
(()=>{const proto=Object.getPrototypeOf(candles);if(!proto||proto.__marginGuard||typeof proto.attachPrimitive!=='function')return;const attach=proto.attachPrimitive;proto.__marginGuard=true;
 proto.attachPrimitive=function(primitive){const series=this;if(primitive&&typeof primitive.autoscaleInfo==='function'&&!primitive.__marginGuard){const original=primitive.autoscaleInfo;primitive.__marginGuard=true;primitive.autoscaleInfo=function(...args){return clampAutoscaleMargins(series,original.apply(this,args));};}return attach.call(this,primitive);};})();
// indicators.js(StudyPanelManager)가 패널 삭제/재추가 시 아래 변수들을 다시 대입하므로 let 이어야 합니다.
let volume=chart.addSeries(LC.HistogramSeries,{priceFormat:{type:'volume'},lastValueVisible:false},1);
let funding=chart.addSeries(LC.HistogramSeries,{priceFormat:{type:'custom',minMove:0.000001,formatter:v=>ChartData.fundingPercent(v,compactAxisLabels?4:6)},lastValueVisible:false},2);
// PC 분할 칸에서는 가격표 폭을 줄이려고 '현재' 글자를 빼고 숫자만 보입니다(노란 점선·색으로 구분).
function fundingLiveTitle(stale=false){return typeof compactTouchAxis!=='undefined'&&compactTouchAxis==='desktop-split'?'':stale?'이전값':'현재';}
function fundingLiveOptions(){return {color:'#fbbf24',lineWidth:2,lineStyle:LC.LineStyle.Dashed,title:typeof fundingLiveTitle==='function'?fundingLiveTitle():'현재',priceFormat:{type:'custom',minMove:.000001,formatter:v=>ChartData.fundingPercent(v,compactAxisLabels?4:6)},lastValueVisible:true,priceLineVisible:true,priceLineStyle:LC.LineStyle.Dashed,pointMarkersVisible:false,crosshairMarkerVisible:false,autoscaleInfoProvider:original=>{const info=original();return info?.priceRange?{...info,priceRange:{minValue:Math.min(0,info.priceRange.minValue),maxValue:Math.max(0,info.priceRange.maxValue)}}:null;}};}
let fundingLive=chart.addSeries(LC.LineSeries,fundingLiveOptions(),2);
// 지표 사이 가로 구분선: 누르고 있는 동안(마우스·터치) 파란 선과 "⇕ 높이 조절" 표시로 선택된 것을 보여 줍니다.
// [트레이딩뷰처럼 지표 구분선 끌기] 차트 라이브러리 기본은 바로 위·아래 패널만 바꿔서, 아래 패널이 최소 높이면 더 내릴 수 없었습니다.
// 이제 구분선을 위로 올리면 위쪽 패널들이 차례로 줄고(바로 위부터), 아래로 내리면 아래쪽 패널들이 차례로 줄어(바로 아래부터)
// 위·아래 어느 방향이든 끝까지 늘리고 줄일 수 있습니다. 지표 패널은 최소 12px, 가격 패널은 40px. 놓으면 높이 비율을 저장합니다.
// 최소 높이: 가격 패널 40px, 아래 지표 패널 12px(트레이딩뷰처럼 거의 접힐 만큼 줄일 수 있게)
const PANE_MIN_HEIGHT=12,PRICE_PANE_MIN_HEIGHT=40;
function cascadePaneHeights(heights,index,dy,min=PANE_MIN_HEIGHT){
 const h=heights.slice();if(!(index>=0&&index<h.length-1)||!dy)return h;
 let need=Math.abs(dy);const shrink=dy>0?[...h.keys()].slice(index+1):[...h.keys()].slice(0,index+1).reverse(),grow=dy>0?index:index+1;
 let moved=0;for(const i of shrink){if(need<=0)break;const floor=i===0&&min===PANE_MIN_HEIGHT?PRICE_PANE_MIN_HEIGHT:min;const take=Math.max(0,Math.min(need,h[i]-floor));h[i]-=take;need-=take;moved+=take;}
 h[grow]+=moved;return h;
}
(()=>{const host=$('unified-chart');let active=null,drag=null;
 const end=()=>{if(drag){const d=drag;drag=null;if(d.frame)cancelAnimationFrame(d.frame);if(d.moved){applyDrag(d);try{studyPanels?.save?.();}catch{}}}if(!active)return;active.classList.remove('pane-separator-active');host.classList.remove('pane-resizing');active=null;};
 function applyDrag(d){const next=cascadePaneHeights(d.start,d.index,d.y-d.startY);const panes=chart.panes();next.forEach((value,i)=>{try{panes[i]?.setStretchFactor(Math.max(.01,value));}catch{}});}
 const separatorOf=event=>{const td=event.target.closest?.('td[colspan="3"]');return td&&host.contains(td)?td:null;};
 // 라이브러리 기본 끌기는 막고(같은 구분선에서 시작하는 마우스·터치), 위 방식으로 직접 처리
 for(const type of ['mousedown','touchstart'])host.addEventListener(type,event=>{if(separatorOf(event)){event.stopPropagation();if(type==='mousedown')event.preventDefault();}},{capture:true,passive:false});
 host.addEventListener('pointerdown',event=>{const td=separatorOf(event);if(!td)return;if(event.button!==undefined&&event.button!==0)return;
  event.stopPropagation();event.preventDefault();end();active=td;td.classList.add('pane-separator-active');host.classList.add('pane-resizing');
  const seps=[...host.querySelectorAll('td[colspan="3"]')],index=seps.indexOf(td),panes=chart.panes();if(index<0||index>=panes.length-1)return;
  drag={id:event.pointerId,index,startY:event.clientY,y:event.clientY,start:panes.map(p=>p.getHeight()),moved:false,frame:0};try{host.setPointerCapture?.(event.pointerId);}catch{}
 },{capture:true});
 host.addEventListener('pointermove',event=>{if(!drag||event.pointerId!==drag.id)return;event.stopPropagation();event.preventDefault();drag.y=event.clientY;if(!drag.moved&&Math.abs(drag.y-drag.startY)<2)return;drag.moved=true;if(drag.frame)return;const d=drag;d.frame=requestAnimationFrame(()=>{d.frame=0;if(drag===d)applyDrag(d);});},{capture:true});
 for(const type of ['pointerup','pointercancel'])host.addEventListener(type,event=>{if(drag&&event.pointerId===drag.id){event.stopPropagation();try{host.releasePointerCapture?.(event.pointerId);}catch{}}end();},{capture:true});
 for(const type of ['pointerup','pointercancel','blur'])window.addEventListener(type,end,{capture:true});
})();
let settlementCycle=chart.addSeries(LC.HistogramSeries,{priceFormat:{type:'custom',minMove:1,formatter:v=>compactAxisLabels?Number(v.toFixed(1))+'h':Number(v.toFixed(2))+'시간'},lastValueVisible:false,priceLineVisible:false},3);
let cycleMarkers=LC.createSeriesMarkers(settlementCycle,[]);
chart.panes()[3].setStretchFactor(1.5);
const cycleCaption=document.createElement('div');cycleCaption.style.cssText='padding:4px 12px;font-size:12px;color:#cbd5e1';cycleCaption.textContent='정산 주기: 기록 대기 · 8h 파랑 / 4h 주황 / 1h 빨강';$('coverage').before(cycleCaption);
let cycleHistory=[],cycleTransitions=[],cycleValues=new Map(),officialCycle=null,otherCycles=[],cycleFast=new Uint8Array(0);
// 정산 주기 배지: 코인명·시간봉 옆에 표시해 차트 도구와 겹치지 않게 함
// 휴대폰 분할 칸(좁은 칸)에서는 타임프레임 목록 글자를 짧게(1일 (일봉) → 1일) 보여 코인 이름·타임프레임이 함께 보이게 합니다. 넓은 화면은 원래 글자.
(()=>{const select=$('intervalSelect');if(!select)return;const shorten=()=>{const compact=document.documentElement.classList.contains('chart-touch-overview');
 for(const o of select.options){if(o.dataset.full===undefined)o.dataset.full=o.textContent;const short=o.dataset.full.replace(/\s*\([^)]*\)\s*$/,'');const next=compact?short:o.dataset.full;if(o.textContent!==next)o.textContent=next;}};
 shorten();new MutationObserver(shorten).observe(document.documentElement,{attributes:true,attributeFilter:['class']});})();
const cycleBadge=document.createElement('div');cycleBadge.id='cycle-badge';cycleBadge.hidden=true;cycleBadge.setAttribute('role','status');$('chartIdentityControls').after(cycleBadge);
cycleBadge.onclick=()=>{cycleBadge.classList.toggle('expanded');clearTimeout(cycleBadge.collapseTimer);if(cycleBadge.classList.contains('expanded'))cycleBadge.collapseTimer=setTimeout(()=>cycleBadge.classList.remove('expanded'),6000);};
function updateCycleBadge(){const current=currentCyclePeriod();
 const sel=$('exchangeSelect').value,selName=$('exchangeSelect').selectedOptions[0].text;
 const official=officialCycle?.hours??otherCycles.find(o=>o.ex===sel)?.hours??null;
 // 공식 조회값이 없으면 현재 펀딩 정보의 정산 주기(거래소 제공값 또는 관측값)를 씁니다.
 const hours=official??(current?.hours>0?current.hours:null),source=official||current?.source!=='observed'?'official':'observed';
 const entries=otherCycles.filter(o=>o.hours&&o.ex!==sel).map(o=>({name:o.name,hours:o.hours,source:'official',sel:false}));
 if(hours)entries.push({name:selName,hours,source,sel:true});
 if(!entries.length){cycleBadge.hidden=true;return;}
 entries.sort((x,y)=>x.hours-y.hours||x.name.localeCompare(y.name));
 const min=entries[0].hours,fast=min<8;cycleBadge.hidden=false;cycleBadge.classList.toggle('fast',fast);cycleBadge.style.background=cycleColor(min);
 const allOfficial=entries.every(e=>e.source==='official');
 cycleBadge.textContent=(fast?'⚡ ':'')+(allOfficial?'공식 현재 · ':'현재 정산 · ')+entries.map(e=>e.name+' '+e.hours+'h'+(allOfficial?'':e.source==='observed'?' 추정':' 공식')).join(' · ');
 const changed=cycleTransitions.length?` · 과거 관측 간격 변화 ${cycleTransitions.length}회 (공식 변경 이력 아님)`:'';
 // 휴대폰에서는 상단 막대에 짧은 글자(예: ⚡ 정산 4h)만 보이고, 누르면 전체 설명이 펼쳐집니다.
 const mine=entries.find(e=>e.sel),shortText=(fast?'⚡ ':'')+(mine?'정산 '+mine.hours+'h'+(mine.source==='observed'?' 추정':'')+(min<mine.hours?' · 최단 '+min+'h':''):'최단 '+min+'h');
 if(cycleBadge.dataset){cycleBadge.dataset.short=shortText;cycleBadge.dataset.tiny=(fast?'⚡':'')+(mine?mine.hours:min)+'h';cycleBadge.dataset.mini=(mine?mine.hours:min)+'h';}
 cycleBadge.title=entries.map(e=>e.name+' '+e.hours+'시간 · '+(e.source==='official'?'공식 현재 API 조회값':'최근 연속 정산 기록에서 추정')+(e.sel?' (현재 보는 거래소)':'')).join(' / ')+changed;}
const CYCLE_EXCHANGES=[['BINANCE','Binance'],['BYBIT','Bybit'],['OKX','OKX'],['BITGET','Bitget'],['MEXC','MEXC']];
// 현재 보는 거래소와 무관하게 주요 거래소의 공식 현재 정산 주기를 모두 조회 (개별 실패는 무시)
async function fetchAllCycles(s,signal){if(globalThis.ChartWorkspace?.embedded||globalThis.SpecialMarkets?.has(s))return [];const out=await Promise.all(CYCLE_EXCHANGES.map(async([ex,name])=>{try{const r=await fetchOfficialCycle(ex,s,signal);return r?{ex,name,hours:r.hours,note:r.note}:null;}catch(e){if(e.name==='AbortError')throw e;return null;}}));return out.filter(Boolean);}
// 8시간보다 짧은 정산 구간(1h/4h 등)을 전체 패널에 옅게 칠하고 라벨 표시
function drawCycleBands(w,h){if(!all.length||!cycleValues.size||cycleFast.length!==all.length)return;const ts=chart.timeScale(),range=ts.getVisibleLogicalRange();if(!range)return;
 const plotWidth=ts.width(),part=windowEnd-windowStart,i0=Math.max(0,Math.floor(range.from)),i1=Math.min(part-1,Math.ceil(range.to));
 const fundingPane=getPaneLayout().find(p=>p.series===funding);let run=null,lastPill=-1e9;
 const flush=end=>{if(!run)return;const x1=Math.max(0,run.x1),x2=Math.min(plotWidth,end);if(x2>x1){ctx.fillStyle=cycleColor(run.hours)+'22';ctx.fillRect(x1,0,x2-x1,h-28);
  if(fundingPane&&x2-x1>34){const text=run.hours+'h 간격',px=Math.max(6,Math.min(plotWidth-64,x1+4));if(px-lastPill>70){lastPill=px;ctx.font='bold 12px sans-serif';const tw=ctx.measureText(text).width+14;ctx.fillStyle=cycleColor(run.hours);ctx.beginPath();ctx.roundRect(px,fundingPane.top+32,tw,20,5);ctx.fill();ctx.fillStyle='#111827';ctx.textAlign='left';ctx.fillText(text,px+7,fundingPane.top+46);}}}run=null;};
 for(let i=i0;i<=i1;i++){const fh=cycleFast[windowStart+i],fast=fh?fh:null;
  if(fast===null){if(run){flush(ts.logicalToCoordinate(i-.5)??0);}continue;}
  if(run&&run.hours!==fast)flush(ts.logicalToCoordinate(i-.5)??0);
  if(!run){const x=ts.logicalToCoordinate(i-.5);if(x===null)continue;run={hours:fast,x1:x};}}
 if(run){const x=ts.logicalToCoordinate(i1+.5);flush(x===null?plotWidth:x);}}
chart.panes()[0].setStretchFactor(6);chart.panes()[1].setStretchFactor(1.5);chart.panes()[2].setStretchFactor(2.5);
funding.createPriceLine({price:0,color:'#6b7280',lineWidth:1,lineStyle:LC.LineStyle.Dotted,axisLabelVisible:false});
const markers=LC.createSeriesMarkers(candles,[]);
let all=[],rates=[],signals=[],mapped=new Map(),unmappedFunding=[],controller,run=0,windowStart=0,windowEnd=0,showLines=true,busy=false,selectedSignal=null,changingWindow=false;
let signalSidebar=null,signalSettings=SignalSidebar.settings(cellRead(SIGNAL_SETTINGS_KEY)||{}),signalFundingPage=0;
let selectedGuideVisible=false, selectedGuideTimer, selectedCountdownTimer, selectedGuideDeadline=0, selectedGuideTime=null, selectedGuideKind='signal';

// [🚀 5일 급등락 하이라이트 상태 관리]
let surgeHighlight = {
  active: false,
  symbol: '',
  isSurge: true,
  changePct: 0,
  maxGain: 0,
  startTime: 0,
  startPrice: 0,
  currentPrice: 0,
  minLow: 0,
  minLowTime: 0,
  maxHigh: 0,
  maxHighTime: 0,
  deadline: 0,
  timer: null,
  countdownInterval: null
};

// 10초 카운트다운 알림 배지 (메인 차트 상단)
const surgeCountdownBadge = document.createElement('div');
surgeCountdownBadge.id = 'surgeCountdownBadge';
surgeCountdownBadge.hidden = true;
$('unified-chart').append(surgeCountdownBadge);

function triggerSurgeHighlight(coin) {
  clearTimeout(surgeHighlight.timer);
  clearInterval(surgeHighlight.countdownInterval);

  surgeHighlight = {
    active: true,
    symbol: coin.symbol,
    isSurge: coin.changePct >= 0,
    changePct: coin.changePct,
    maxGain: coin.maxGain,
    startTime: coin.startTime,
    startPrice: coin.startPrice,
    currentPrice: coin.currentPrice,
    minLow: coin.minLow,
    minLowTime: coin.minLowTime,
    maxHigh: coin.maxHigh,
    maxHighTime: coin.maxHighTime,
    deadline: performance.now() + 10000,
    timer: null,
    countdownInterval: null
  };

  surgeCountdownBadge.hidden = false;
  surgeHighlight.countdownInterval = setInterval(() => {
    if (!surgeHighlight.active) {
      clearInterval(surgeHighlight.countdownInterval);
      return;
    }
    schedule();
  }, 100);

  surgeHighlight.timer = setTimeout(() => {
    surgeHighlight.active = false;
    clearInterval(surgeHighlight.countdownInterval);
    if (surgeCountdownBadge) surgeCountdownBadge.hidden = true;
    schedule();
  }, 10000);

  schedule();
}

function drawSurgeHighlight(w, h, plotWidth) {
  if (!surgeHighlight.active || !all.length) {
    if (surgeCountdownBadge) surgeCountdownBadge.hidden = true;
    return;
  }
  const now = performance.now();
  if (now >= surgeHighlight.deadline) {
    surgeHighlight.active = false;
    if (surgeCountdownBadge) surgeCountdownBadge.hidden = true;
    schedule();
    return;
  }

  // 10초 카운트다운 배지 업데이트
  const remainingSec = Math.max(0, Math.ceil((surgeHighlight.deadline - now) / 1000));
  if (surgeCountdownBadge) {
    surgeCountdownBadge.hidden = false;
    const isGain = surgeHighlight.isSurge;
    surgeCountdownBadge.className = isGain ? 'surge-gain' : 'surge-loss';
    const sign = isGain ? '+' : '';
    const pctStr = sign + surgeHighlight.changePct.toFixed(2) + '%';
    const typeStr = isGain ? '🚀 급등' : '🔻 급락';
    surgeCountdownBadge.innerHTML = `
      <span>${typeStr} <strong>[${surgeHighlight.symbol}]</strong> 5일간 ${pctStr} 변동 구간 가이드</span>
      <span class="surge-timer-pill">⏱️ ${remainingSec}초</span>
    `;
  }

  const ts = chart.timeScale();
  // 5일 전 시작 시각 봉 찾기
  const idx = lowerBound(all, surgeHighlight.startTime);
  const startBar = idx < all.length ? all[idx] : all[0];
  if (!startBar) return;

  let xStart = ts.timeToCoordinate(startBar.time);
  if (xStart === null) {
    const range = ts.getVisibleLogicalRange();
    if (range && idx < windowStart + range.from) {
      xStart = 0;
    } else {
      return;
    }
  }

  const latestBar = all[all.length - 1];
  let xEnd = ts.timeToCoordinate(latestBar.time);
  if (xEnd === null) xEnd = plotWidth;

  const x1 = Math.max(0, Math.min(plotWidth, xStart));
  const x2 = Math.max(0, Math.min(plotWidth, xEnd));

  // 1) 반투명 그라데이션 하이라이트 밴드 (10초간 시각 효과)
  if (x2 > x1) {
    const grad = ctx.createLinearGradient(x1, 0, x2, 0);
    if (surgeHighlight.isSurge) {
      grad.addColorStop(0, 'rgba(34, 197, 94, 0.24)');
      grad.addColorStop(0.6, 'rgba(34, 197, 94, 0.08)');
      grad.addColorStop(1, 'rgba(34, 197, 94, 0.02)');
    } else {
      grad.addColorStop(0, 'rgba(239, 68, 68, 0.24)');
      grad.addColorStop(0.6, 'rgba(239, 68, 68, 0.08)');
      grad.addColorStop(1, 'rgba(239, 68, 68, 0.02)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(x1, 0, x2 - x1, h - 28);
  }

  // 2) 변동 시작점 수직 기준선 & 핀 배지
  if (xStart >= 0 && xStart <= plotWidth) {
    const isGain = surgeHighlight.isSurge;
    ctx.strokeStyle = isGain ? '#22c55e' : '#ef4444';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 3]);
    ctx.beginPath();
    ctx.moveTo(xStart, 0);
    ctx.lineTo(xStart, h - 28);
    ctx.stroke();
    ctx.setLineDash([]);

    // 시작점 상단 핀 배지
    const pInfo = pricePane();
    const pinY = pInfo ? pInfo.top + 28 : 36;
    const startPriceStr = (typeof ScannerEngine !== 'undefined') ? ScannerEngine.formatPrice(surgeHighlight.startPrice) : surgeHighlight.startPrice.toFixed(4);
    const startText = (isGain ? '📍 상승 시작: $' : '📍 하락 시작: $') + startPriceStr;

    ctx.font = 'bold 11px sans-serif';
    const textWidth = ctx.measureText(startText).width;
    const boxW = textWidth + 18;
    const boxH = 22;
    const boxX = Math.max(4, Math.min(plotWidth - boxW - 4, xStart - boxW / 2));

    ctx.fillStyle = isGain ? '#15803d' : '#b91c1c';
    ctx.beginPath();
    ctx.roundRect(boxX, pinY, boxW, boxH, 5);
    ctx.fill();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(startText, boxX + boxW / 2, pinY + 15);
  }

  // 3) 극값(최고점 / 최저점) 위치 표시
  const peakTime = surgeHighlight.isSurge ? surgeHighlight.maxHighTime : surgeHighlight.minLowTime;
  const peakPrice = surgeHighlight.isSurge ? surgeHighlight.maxHigh : surgeHighlight.minLow;
  if (peakTime && peakTime !== surgeHighlight.startTime) {
    const pIdx = lowerBound(all, peakTime);
    const pBar = all[pIdx] || all[all.length - 1];
    const xPeak = ts.timeToCoordinate(pBar.time);
    if (xPeak !== null && xPeak >= 0 && xPeak <= plotWidth) {
      const isGain = surgeHighlight.isSurge;
      ctx.strokeStyle = isGain ? '#86efac' : '#fca5a5';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(xPeak, 0);
      ctx.lineTo(xPeak, h - 28);
      ctx.stroke();
      ctx.setLineDash([]);

      const pInfo = pricePane();
      const peakPinY = pInfo ? pInfo.top + 54 : 62;
      const peakPriceStr = (typeof ScannerEngine !== 'undefined') ? ScannerEngine.formatPrice(peakPrice) : peakPrice.toFixed(4);
      const peakText = (isGain ? '🔺 5일 최고: $' : '🔻 5일 최저: $') + peakPriceStr;

      ctx.font = 'bold 11px sans-serif';
      const tw = ctx.measureText(peakText).width;
      const bW = tw + 14;
      const bX = Math.max(4, Math.min(plotWidth - bW - 4, xPeak - bW / 2));

      ctx.fillStyle = isGain ? '#166534' : '#991b1b';
      ctx.beginPath();
      ctx.roundRect(bX, peakPinY, bW, 20, 4);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(peakText, bX + bW / 2, peakPinY + 14);
    }
  }
}

const WINDOW=10000, duration=TimeframeEngine.seconds;
let dateNavigation=null, navigationController=null, loadedMarket=null, chartDateFocus=null, chartBacktestResult=null;
const backtestOverlay=globalThis.BacktestOverlay;
let chartBacktestDisplay=backtestOverlay?.readDisplay();
const backtestLines=backtestOverlay?.create(()=>({result:chartBacktestResult,market:loadedMarket,bars:all,display:chartBacktestDisplay}));
function applyBacktestDisplay(display){
 chartBacktestDisplay=backtestOverlay.displayOptions(display);
 backtestLines?.invalidate();renderSignalMarkers(all.slice(windowStart,windowEnd));
}
if(backtestOverlay){
 window.addEventListener(backtestOverlay.displayEvent,event=>applyBacktestDisplay(event.detail));
 window.addEventListener('storage',event=>{if(event.key===backtestOverlay.displayKey)applyBacktestDisplay(backtestOverlay.readDisplay());});
}
if(backtestLines)candles.attachPrimitive(backtestLines);
let historyState={id:0,buffer:[],pending:new Set(),exhausted:new Set()};
let paneScaleSeries=[candles,volume,funding,settlementCycle];
let studyPanels=null,lastFundingSignalVisibility;
const overlay=document.createElement('canvas');overlay.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:4';$('unified-chart').append(overlay);
const guideCountdown=document.createElement('div');guideCountdown.id='chartLocationGuide';guideCountdown.hidden=true;guideCountdown.style.cssText='position:absolute;top:12px;pointer-events:none;z-index:6;padding:7px 12px;background:#fbbf24;color:#111827;border:2px solid #fffbeb;border-radius:8px;font-size:14px;font-weight:800;white-space:nowrap;box-shadow:0 2px 10px #000b;transform:translateX(-50%)';guideCountdown.setAttribute('role','timer');guideCountdown.setAttribute('aria-label','선택 신호 기준선 남은 시간');$('unified-chart').append(guideCountdown);
function updateGuideCountdown(){const seconds=Math.max(0,Math.ceil((selectedGuideDeadline-performance.now())/1000));const label=(selectedGuideKind==='date'?'이동 위치 · ':'기준선 ')+seconds+'초';if(guideCountdown.textContent!==label)guideCountdown.textContent=label;}
function clearLocationGuide(){clearTimeout(selectedGuideTimer);clearInterval(selectedCountdownTimer);selectedGuideVisible=false;selectedGuideTime=null;guideCountdown.hidden=true;}
function showLocationGuide(time,kind='signal'){
 clearLocationGuide();selectedGuideTime=time;selectedGuideKind=kind;selectedGuideVisible=true;selectedGuideDeadline=performance.now()+5000;
 guideCountdown.style.background=kind==='date'?'#60a5fa':'#fbbf24';guideCountdown.setAttribute('aria-label',kind==='date'?'날짜 이동 위치 남은 시간':'선택 신호 기준선 남은 시간');
 updateGuideCountdown();selectedCountdownTimer=setInterval(updateGuideCountdown,100);
 selectedGuideTimer=setTimeout(()=>{clearLocationGuide();schedule();},5000);schedule();
}
const ctx=overlay.getContext('2d');let frame=0,paneLayoutCache=null;
const date=t=>fullFmt.format(new Date(t*1000));
const status=(s,error=false)=>{$('status-msg').textContent=s;$('status-msg').classList.toggle('error',error);globalThis.ChartWorkspace?.reportStatus(s,error);};
function schedule(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw();});}
// [최적화] draw 한 번 안에서 getPaneLayout()이 6번 넘게 불리며 매번 getBoundingClientRect(강제 리플로우)를 했음 -> 1회로 축소
// [가격축 뒤집힘 복구] 가격축을 직접 확대·이동해 "수동" 상태가 되면 라이브러리가 마지막 자동 계산 때의 마커 여백(px)을 그대로 씁니다.
// 그 뒤 분할 화면·구분선·창 크기 때문에 패널이 낮아지면 여백이 패널보다 커져 차트가 위아래로 뒤집혀 그려졌습니다(전체화면에서는 정상).
// 매 그리기 전에 뒤집힘을 확인하고, 여백을 지금 높이로 다시 계산한 뒤 보고 있던 가격 범위는 그대로 돌려 놓습니다.
// 라이브러리는 자동 계산을 다음 화면 그리기 때 하므로, 수동 범위는 한 번 자동으로 다시 계산한 다음 그리기에서 되돌립니다.
const invertedScaleRestore=new Map(),invertedScaleRepairedAt=new WeakMap();
function repairInvertedScales(){
 for(const [series,range] of invertedScaleRestore){invertedScaleRestore.delete(series);try{series.priceScale().setVisibleRange(range);}catch{}}
 for(const pane of chart.panes()){const series=pane.getSeries().find(s=>s.options().visible!==false);if(!series)continue;const scale=series.priceScale(),o=scale.options();
  if(o.invertScale||o.mode===LC.PriceScaleMode.Logarithmic)continue;const r=scale.getVisibleRange();if(!r||!(r.to>r.from))continue;
  const top=series.priceToCoordinate(r.to),bottom=series.priceToCoordinate(r.from);if(top===null||bottom===null||top<=bottom+.5)continue;
  // 방금 복구했는데 또 뒤집히면(다른 원인) 수동 범위를 되돌리지 않고 자동 범위로 둡니다(무한 반복 방지).
  const now=performance.now(),again=now-(invertedScaleRepairedAt.get(series)||-1e9)<400;invertedScaleRepairedAt.set(series,now);
  if(!o.autoScale&&!again)invertedScaleRestore.set(series,{from:r.from,to:r.to});scale.applyOptions({autoScale:true});schedule();}
}
function draw(){try{repairInvertedScales();}catch{}try{rememberPaneScales();}catch{}paneLayoutCache=computePaneLayout();const hover=updatePaneHover();try{drawInner();placeCursorPrice(hover);}finally{paneLayoutCache=null;}}
// 변경 없는 스타일은 다시 쓰지 않아 불필요한 스타일 재계산을 막음
function setStyle(el,k,v){const c=el._st||(el._st={});if(c[k]!==v){c[k]=v;el.style[k]=v;}}
function drawInner(){const w=$('unified-chart').clientWidth,h=$('unified-chart').clientHeight,dpr=devicePixelRatio||1,plotWidth=chart.timeScale().width();
 if(overlay.width!==Math.round(w*dpr)||overlay.height!==Math.round(h*dpr)){overlay.width=Math.round(w*dpr);overlay.height=Math.round(h*dpr);overlay.style.width=w+'px';overlay.style.height=h+'px';}
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);guideCountdown.hidden=true;drawCycleBands(w,h);drawRuler(w,h);drawSurgeHighlight(w,h,plotWidth);placeChartSymbol();placeChartNavigation();placeChartClock();placeLegendToggle();studyPanels?.position();syncFundingSignalVisibility();chartDrawings?.render();globalThis.ChartWorkspace?.controlsChanged({ruler:chartDrawings?.tool==='ruler',lines:showLines});
 if(selectedGuideVisible&&selectedGuideTime!==null&&(selectedGuideKind==='date'||selectedSignal?.rate===undefined||fundingSignalsVisible())){const x=chart.timeScale().timeToCoordinate(selectedGuideTime);if(x!==null&&x>=0&&x<=plotWidth){guideCountdown.hidden=false;guideCountdown.style.left=Math.max(65,Math.min(plotWidth-65,x))+'px';ctx.strokeStyle=selectedGuideKind==='date'?'#60a5fa':'#fbbf24';ctx.lineWidth=2;ctx.setLineDash([6,3]);ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h-28);ctx.stroke();ctx.lineWidth=1;}}
 if(!showLines||!fundingSignalsVisible())return;
 const range=chart.timeScale().getVisibleRange();if(!range)return;
 const ts=chart.timeScale(),iEnd=lowerBound(signals,Number(range.to)+1),pathExt=new Path2D(),pathWarn=new Path2D();let last=-100,i=lowerBound(signals,Number(range.from)),any=false;
 while(i<iEnd){const s=signals[i],x=ts.timeToCoordinate(s.time);if(x===null){i++;continue;}
  if(x-last<2){let lo=i+1,hi=iEnd;while(lo<hi){const m=(lo+hi)>>>1,xm=ts.timeToCoordinate(signals[m].time);if(xm!==null&&xm-last<2)lo=m+1;else hi=m;}i=lo;continue;}
  last=x;any=true;const pth=s.type==='EXTREME'?pathExt:pathWarn;pth.moveTo(x,0);pth.lineTo(x,h-28);i++;}
 if(any){ctx.setLineDash([3,4]);ctx.lineWidth=1;ctx.strokeStyle='#ef444480';ctx.stroke(pathWarn);ctx.strokeStyle='#a855f780';ctx.stroke(pathExt);}
}

const rulerColors=RulerSettings.create();
let chartDrawings,pageTouchScroll=false,compactTouchOverview=false;
let rulerEnabled=false,rulerStart=null,rulerEnd=null,rulerLocked=false,shiftHeld=false,rulerTemporary=false,rulerDragging=false,rulerPointer=null,rulerCapture=null;
const rulerBtn=$('btnRuler');rulerBtn.className='btn-toggle';rulerBtn.textContent='📏 줄자';rulerBtn.title='드래그로 측정 · Shift+드래그: 임시 줄자 · Esc 종료';rulerBtn.setAttribute('aria-pressed','false');
const rulerLabel=document.createElement('div');rulerLabel.id='rulerMeasurementLabel';rulerLabel.hidden=true;rulerLabel.style.cssText='position:absolute;pointer-events:none;z-index:7;background:#2563eb;color:#fff;border:1px solid #93c5fd;padding:8px 12px;border-radius:4px;font-size:13px;font-weight:700;line-height:1.6;text-align:center;white-space:pre-line;box-shadow:0 2px 8px #0009;max-width:280px';$('unified-chart').append(rulerLabel);
function priceChange(start,end){if(!Number.isFinite(start)||!Number.isFinite(end)||start<=0)return null;return {difference:end-start,percent:(end-start)/start*100};}
function clearRuler(){rulerStart=null;rulerEnd=null;rulerLocked=false;rulerTemporary=false;rulerLabel.hidden=true;schedule();}
function rulerWheelActive(){return rulerEnabled||shiftHeld||rulerDragging||Boolean(chartDrawings?.usesRuler());}
// 차트 위 터치(이동·확대·가격표 늘이기)는 페이지 스크롤로 넘기지 않습니다. 페이지는 오른쪽 신호 아이콘 줄 등 차트 밖에서 스크롤합니다.
// (2026-12-08: 분할 화면에서 가격표 쓸기를 스크롤로 바꿨다가, 가격표 크기 조절이 안 된다는 요청으로 되돌림)
function canPageSwipe(touch){return false;}
function rulerInteraction(){
 const measuring=rulerWheelActive(),active=measuring||Boolean(chartDrawings?.capturesChart()),host=$('unified-chart');
 chart.applyOptions({handleScroll:active?false:{mouseWheel:false,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:true},handleScale:{mouseWheel:measuring||!active,pinch:!active,axisPressedMouseMove:{time:!active,price:true},axisDoubleClickReset:{time:!active,price:false}}});
 host.style.cursor=active?'crosshair':'';
}
// 터치(휴대폰·태블릿) 화면은 트레이딩뷰 모바일처럼 가격축을 글자 폭만큼만 쓰고 글자를 11px로 줄입니다.
// PC도 거래소 차트처럼 가격축을 글자 폭만큼만 씁니다(예전: 최소 100px이라 분할 칸에서 가격표가 차트의 1/3을 차지).
// PC 분할 칸은 휴대폰처럼 짧은 숫자(펀딩비 소수 4자리, 정산 주기 h)와 11px 글자를 씁니다.
var compactTouchAxis;// 위쪽(펀딩비 현재값 선)에서도 쓰므로 var
function axisLayout(axis){return {fontSize:axis==='overview'?10:axis==='desktop'?12:11,minimumWidth:axis==='overview'?42:0};}
function applyTouchLayout({pageScroll,overview,touch=pageScroll,split=false}){
 if(pageTouchScroll!==pageScroll){pageTouchScroll=pageScroll;rulerInteraction();}
 const axis=overview?'overview':touch?'touch':split?'desktop-split':'desktop';
 if(compactTouchOverview!==overview||compactTouchAxis!==axis){compactTouchOverview=overview;compactTouchAxis=axis;compactAxisLabels=axis!=='desktop';const l=axisLayout(axis);chart.applyOptions({layout:{fontSize:l.fontSize},rightPriceScale:{minimumWidth:l.minimumWidth}});try{fundingLive?.applyOptions({title:fundingLiveTitle(fundingLive.options().color==='#94a3b8')});}catch{}schedule();}
}
// 휠로 가격을 확대하는 동안 넓혀 둔 가격축 폭을 종목을 바꿀 때 원래대로 돌립니다(계속 넓은 채로 남지 않게).
function resetPriceAxisWidth(){if(compactTouchAxis)chart.applyOptions({rightPriceScale:{minimumWidth:axisLayout(compactTouchAxis).minimumWidth}});}
function endRulerDrag(){if(rulerPointer!==null&&rulerCapture?.hasPointerCapture(rulerPointer))rulerCapture.releasePointerCapture(rulerPointer);rulerCapture=null;rulerDragging=false;rulerPointer=null;rulerInteraction();}
function toggleRuler(enabled){if(enabled&&chartDrawings?.capturesChart())chartDrawings.setTool('cross');endRulerDrag();rulerEnabled=enabled;rulerBtn.classList.toggle('active',enabled);rulerBtn.setAttribute('aria-pressed',String(enabled));clearRuler();rulerInteraction();if(enabled)status('줄자: 가격 차트에서 누른 채 드래그하세요. Shift+드래그도 가능 · Esc 종료');}
rulerBtn.onclick=()=>toggleRuler(!rulerEnabled);
function typingTarget(t){return t instanceof Element&&Boolean(t.closest('input,textarea,select,[contenteditable="true"]'));}
document.addEventListener('keydown',e=>{if(typingTarget(e.target))return;if(e.key==='Shift'&&!shiftHeld&&!chartDrawings?.capturesChart()){shiftHeld=true;rulerInteraction();}if(e.key==='Escape'){shiftHeld=false;toggleRuler(false);}});
document.addEventListener('keyup',e=>{if(e.key==='Shift'){shiftHeld=false;rulerInteraction();}});
window.addEventListener('blur',()=>{shiftHeld=false;if(rulerDragging){endRulerDrag();rulerLocked=true;}rulerInteraction();});
const rulerHost=$('unified-chart');rulerHost.addEventListener('touchmove',e=>{if(e.cancelable&&!e.target.closest?.('[data-panel-ui],[data-chart-nav],[data-chart-fullscreen],[data-pane-scale],[data-chart-identity],[data-drawing-ui]'))e.preventDefault();},{passive:false}); // Chart and price-axis drags never scroll the page.
// A chosen date remains stable during backfill until the user navigates the chart.
rulerHost.addEventListener('pointerdown',event=>{
 if(event.button!==0||rulerEnabled||event.shiftKey||event.target.closest?.('[data-panel-ui],[data-chart-nav],[data-chart-identity],[data-chart-fullscreen],[data-pane-scale],[data-drawing-ui]'))return;
 if(event.clientX-rulerHost.getBoundingClientRect().left<chart.timeScale().width())chartDateFocus=null;
});
// Keep the symbol tied to the chart being loaded, rather than an unsubmitted input edit.
const chartIdentityControls=$('chartIdentityControls');
// 24시간 변동률 배지(타임프레임 옆). 값은 ChartWorkspace가 거래소 시세 목록에서 받아 줍니다.
const chartChange=document.createElement('span');chartChange.id='chartChange';chartChange.hidden=true;chartChange.setAttribute('role','status');$('intervalSelect').after(chartChange);
let chartChangeValue=null;
function renderChartChange(){
 const m=loadedMarket||{ex:$('exchangeSelect').value,symbol:$('symbolInput').value},v=chartChangeValue;
 const ok=v&&Number.isFinite(v.change)&&v.market?.ex===m.ex&&v.market?.symbol===m.symbol;
 chartChange.hidden=!ok;if(!ok)return;
 const c=v.change,text=(c>0?'+':'')+(Math.abs(c)>=100?c.toFixed(1):c.toFixed(2))+'%';
 if(chartChange.textContent!==text)chartChange.textContent=text;
 chartChange.dataset.dir=c>0?'up':c<0?'down':'flat';chartChange.dataset.big=String(Math.abs(c)>=20);
 chartChange.title=(m.ex==='SPECIAL'?(m.symbol==='KIMCHI'?'현재 김치 프리미엄 ':m.symbol==='USDKRW'?'원·달러 환율 전일 대비 ':'업비트 USDT 전일 대비 ')+text+' · 위쪽 달러 시세 기준':'24시간 변동률 '+text+' · 거래소 시세 기준')+' · '+new Date(v.at).toLocaleTimeString('ko-KR',{hour12:false});
}
function setChartChange(value){chartChangeValue=value||null;renderChartChange();placeChartChangeMini();}
// [좁은 칸 등락률] 칸이 좁아 위쪽 막대 안의 등락률 배지가 숨겨질 때(휴대폰 4분할 이상, PC 10분할 등),
// 코인 이름(검색) 버튼 바로 아래에 작게 보여 줍니다. 위쪽 막대가 그만큼(약 18px) 낮게 늘어나 차트를 가리지 않습니다.
const chartChangeMini=document.createElement('div');chartChangeMini.id='chartChangeMini';chartChangeMini.hidden=true;chartChangeMini.setAttribute('aria-hidden','true');
function placeChartChangeMini(){
 try{const bar=$('chartTopbar');if(!bar)return;if(chartChangeMini.parentElement!==bar)bar.append(chartChangeMini);
  const show=!chartChange.hidden&&getComputedStyle(chartChange).display==='none';
  bar.classList.toggle('has-change-under',show);if(chartChangeMini.hidden===show)chartChangeMini.hidden=!show;if(!show)return;
  if(chartChangeMini.textContent!==chartChange.textContent)chartChangeMini.textContent=chartChange.textContent;
  chartChangeMini.dataset.dir=chartChange.dataset.dir||'flat';chartChangeMini.dataset.big=chartChange.dataset.big||'false';chartChangeMini.title=chartChange.title;
  // 위치 기준은 배지의 기준 상자(칸)이므로 그 상자 기준으로 코인 이름 버튼 바로 아래 좌표를 계산
  const label=$('chartSymbolLabel'),lb=label?.getBoundingClientRect(),bb=bar.getBoundingClientRect(),pb=(chartChangeMini.offsetParent||bar).getBoundingClientRect();
  const left=Math.max(2,Math.round((lb&&lb.width?lb.left:bb.left+4)-pb.left))+'px',top=Math.round(bb.bottom-pb.top-17)+'px';if(chartChangeMini.style.left!==left)chartChangeMini.style.left=left;if(chartChangeMini.style.top!==top)chartChangeMini.style.top=top;
 }catch{}
}
try{new ResizeObserver(()=>placeChartChangeMini()).observe($('chartTopbar')||rulerHost);}catch{}
const chartSymbolLabel=$('chartSymbolLabel');
for (const type of ['pointerdown', 'dblclick', 'wheel']) {
  chartIdentityControls.addEventListener(type, e => {
    e.stopPropagation();
    if (type === 'wheel') e.preventDefault();
  });
}
const priceClock=document.createElement('div');priceClock.id='barCountdown';priceClock.hidden=true;priceClock.setAttribute('aria-label','현재가 및 봉 마감까지 남은 시간');rulerHost.append(priceClock);
const wallClock=document.createElement('div');wallClock.id='chartClock';wallClock.setAttribute('aria-label','한국 표준시');rulerHost.append(wallClock);
const cursorPrice=document.createElement('div');cursorPrice.id='chartCursorPrice';cursorPrice.hidden=true;cursorPrice.setAttribute('aria-label','마우스 위치의 가격');rulerHost.append(cursorPrice);
const wallTimeFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
function placeChartClock(){
 const now=Date.now()/1000,latest=all.at(-1),pane=pricePane(),step=duration[loadedMarket?.int],width=chart.timeScale().width();
 placeChartChangeMini();wallClock.textContent=wallTimeFormat.format(new Date())+' UTC+9';setStyle(wallClock,'right','4px');setStyle(wallClock,'bottom','3px');
 const y=latest?candles.priceToCoordinate(latest.close):null;
 const live=latest&&step&&latest.time<=now&&TimeframeEngine.end(latest.time,loadedMarket.int)>now;
 priceClock.hidden=!pane||studyPanels?.priceCollapsed()||y===null||y<0||y>pane.height||windowEnd!==all.length;
 if(priceClock.hidden)return;
 priceClock.replaceChildren(Object.assign(document.createElement('span'),{textContent:candles.priceFormatter().format(latest.close)}),Object.assign(document.createElement('span'),{textContent:live?ChartData.countdown(latest.time,step,now,TimeframeEngine.end(latest.time,loadedMarket.int)):'00:00'}));
 priceClock.dataset.live=String(Boolean(live));priceClock.title=live?'현재 '+$('intervalSelect').selectedOptions[0].text+' 봉 마감까지 남은 시간':'다음 실시간 캔들 확인 대기';
 setStyle(priceClock,'left',width+'px');setStyle(priceClock,'width',Math.max(compactTouchOverview||compactTouchAxis!=='desktop'?0:56,rulerHost.clientWidth-width)+'px');setStyle(priceClock,'top',pane.top+Math.max(0,Math.min(pane.height-30,y-13))+'px');setStyle(priceClock,'background',latest.close>=latest.open?'#22c55e':'#ef4444');
}
function placeCursorPrice(hit){
 const pane=hit?.pane,width=chart.timeScale().width();
 cursorPrice.hidden=!pane?.series||pane.height<20||!hit||hit.blocked||hit.x<0||hit.x>=width||['pointer','dot'].includes(chartDrawings?.tool)||Boolean(chartDrawings?.gesture||chartDrawings?.draft);
 if(cursorPrice.hidden)return;
 const price=pane.series.coordinateToPrice(hit.y-pane.top);if(!Number.isFinite(price)){cursorPrice.hidden=true;return;}
 const text=pane.series.priceFormatter().format(price);if(cursorPrice.textContent!==text)cursorPrice.textContent=text;
 cursorPrice.dataset.pane=String(pane.index);cursorPrice.dataset.value=String(price);
 setStyle(cursorPrice,'left',width+'px');setStyle(cursorPrice,'width',Math.max(0,rulerHost.clientWidth-width)+'px');setStyle(cursorPrice,'top',Math.max(pane.top,Math.min(pane.bottom-19,hit.y-9.5))+'px');
}
setInterval(()=>{if(!document.hidden)placeChartClock();},1000);
function placeChartSymbol(){
  const pane=pricePane();
  const visible=Boolean(chartSymbolLabel.textContent && pane && !studyPanels?.priceCollapsed());
  chartIdentityControls.hidden=!visible;
  chartSymbolLabel.hidden=!visible;
  rulerHost.classList.toggle('chart-has-symbol',visible);
  if(!visible)return;
  setStyle(chartIdentityControls,'maxWidth',Math.max(0,chart.timeScale().width()-160)+'px');
}

// 화면에 그려진 패널 위치 (패널 이동·최대화·사용자 크기 조절 반영)
function getPaneLayout() {
  return paneLayoutCache || computePaneLayout();
}
function computePaneLayout() {
  const hostTop = rulerHost.getBoundingClientRect().top;
  return chart.panes().map((pane, index) => {
    const element = pane.getHTMLElement();
    if (!element) return null;
    const top = element.getBoundingClientRect().top - hostTop;
    const height = pane.getHeight();
    return {
      index, top, height, bottom: top + height,
      series: studyPanels ? studyPanels.primary(studyPanels.panelForPane(pane)) : paneScaleSeries[index]
    };
  }).filter(Boolean);
}

function getPaneInfoAtY(y) {
  return getPaneLayout().find(pane => y >= pane.top && y < pane.bottom) || null;
}

// 마우스가 올라가 있는 패널(메인/지표) 추적 -> 해당 패널의 위/아래/최대화 버튼만 표시
let hoveredPaneIndex = -1, hoveredPriceAxisPaneIndex = -1;
// 최신 차트를 열었을 때의 오른쪽 끝 위치(마지막 봉 기준 봉 수). 이 위치에서 벗어나면 이동한 것으로 판단
let latestOffset = null;
let hoverPoint = null, hoverRaf = 0;
function updatePaneHover() {
  hoveredPaneIndex = hoveredPriceAxisPaneIndex = -1;
  if (!hoverPoint) return;
  const box = rulerHost.getBoundingClientRect();
  const x = hoverPoint.x - box.left, y = hoverPoint.y - box.top;
  if (x < 0 || x >= box.width) return;
  const pane=getPaneInfoAtY(y);hoveredPaneIndex = pane?.index ?? -1;
  if (x >= chart.timeScale().width()) hoveredPriceAxisPaneIndex = hoveredPaneIndex;
  return {pane,x,y,blocked:hoverPoint.blocked};
}
rulerHost.addEventListener('pointermove', e => {
  hoverPoint = { x: e.clientX, y: e.clientY, blocked:Boolean(e.target.closest?.('[data-drawing-ui],[data-panel-ui],[data-chart-nav]')) };
  if (hoverRaf) return;
  hoverRaf = requestAnimationFrame(() => {
    hoverRaf = 0;
    if (!hoverPoint) return;
    const previous = hoveredPaneIndex, previousAxis = hoveredPriceAxisPaneIndex;
    const hit=updatePaneHover();placeCursorPrice(hit);
    if (previous !== hoveredPaneIndex || previousAxis !== hoveredPriceAxisPaneIndex) schedule();
  });
});
rulerHost.addEventListener('pointerleave', () => {
  hoverPoint = null;cursorPrice.hidden=true;
  hoveredPaneIndex = hoveredPriceAxisPaneIndex = -1; schedule();
});

function paneAtY(y) {
  return getPaneInfoAtY(y)?.index ?? -1;
}

function pricePane() {
  return getPaneLayout().find(pane => pane.series === candles) || null;
}

const manualPriceSpans = new WeakMap();

function holdPriceAxisWidth() {
  const series = paneScaleSeries[0];
  const width = series ? series.priceScale().width() : 0;
  if (width > chart.options().rightPriceScale.minimumWidth) {
    chart.applyOptions({ rightPriceScale: { minimumWidth: width } });
  }
}

function resetCustomPriceRange(series) {
  if (!series) return;
  manualPriceSpans.delete(series);
  series.priceScale().applyOptions({ autoScale: true });
}

// 패널(가격축) 위에서 휠: 해당 패널의 가격 범위 확대/축소
function zoomPanePrice(pane, localY, factor) {
  const series = pane.series, scale = series.priceScale();
  const anchorPrice = series.coordinateToPrice(localY);
  const range = scale.getVisibleRange();
  if (anchorPrice === null || !Number.isFinite(anchorPrice) || !range) return;
  const span = range.to - range.from;
  if (!Number.isFinite(span) || span <= 0) return;
  const base = manualPriceSpans.get(series) ?? span;
  manualPriceSpans.set(series, base);
  const minMove = scale.options().mode === LC.PriceScaleMode.Normal ? (series.options().priceFormat?.minMove || 0) : 0;
  const nextSpan = Math.max(base * .0001, minMove * 2, Math.min(base * 1000, span * factor));
  const actualFactor = nextSpan / span;
  if (Math.abs(actualFactor - 1) < 1e-12) return;
  let next;
  if (scale.options().mode === LC.PriceScaleMode.Normal) {
    next = { from: anchorPrice - (anchorPrice - range.from) * actualFactor, to: anchorPrice + (range.to - anchorPrice) * actualFactor };
  } else {
    const center = (range.from + range.to) / 2;
    next = { from: center - nextSpan / 2, to: center + nextSpan / 2 };
    scale.setVisibleRange(next);
    const anchorY = series.priceToCoordinate(anchorPrice), probe = nextSpan * .01;
    scale.setVisibleRange({ from: next.from + probe, to: next.to + probe });
    const shiftedY = series.priceToCoordinate(anchorPrice);
    if (anchorY !== null && shiftedY !== null && Math.abs(shiftedY - anchorY) > 1e-9) {
      const shift = (localY - anchorY) * probe / (shiftedY - anchorY);
      next = { from: next.from + shift, to: next.to + shift };
    }
  }
  if (!Number.isFinite(next.from) || !Number.isFinite(next.to) || next.from >= next.to) return;
  scale.setVisibleRange(next);
}

let wheelPending = null, wheelRaf = 0;
function flushWheel() {
  wheelRaf = 0;
  const p = wheelPending;
  wheelPending = null;
  if (!p) return;
  holdPriceAxisWidth();
  zoomPanePrice(p.pane, p.y - p.pane.top, p.factor);
  schedule();
}
// 차트 안의 휠은 라이브러리의 시간축 줌을 사용합니다. 자동 가격축은 보이는 봉에 맞춰 조정됩니다.
// 오른쪽 가격 축에서만 해당 패널의 가격 범위를 수동 확대/축소합니다.
rulerHost.addEventListener('wheel', e => {
  if (e.target instanceof Element && e.target.closest('[data-chart-fullscreen],[data-pane-scale],[data-chart-identity],[data-drawing-ui]')) return;
  if (!Number.isFinite(e.deltaY) || e.deltaY === 0) return;
  const box = rulerHost.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
  const pane = getPaneInfoAtY(y);
  if (!pane?.series || x < 0 || x >= box.width) return;
  // Ruler drags measure the chart; the native wheel still zooms the time scale.
  if (x < chart.timeScale().width()) {
    if (!rulerWheelActive() && chartDrawings?.capturesChart()) {
      e.preventDefault();
      e.stopImmediatePropagation();
    } else chartDateFocus=null;
    return;
  }
  e.preventDefault();
  e.stopImmediatePropagation();
  const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? pane.height : 1);
  const factor = Math.exp(Math.max(-240, Math.min(240, delta)) * .0015);
  // [최적화] 휠 이벤트는 프레임당 여러 번 들어옴 -> 배율만 누적하고 다음 프레임에 한 번만 적용
  if (wheelPending && wheelPending.pane.index !== pane.index) flushWheel();
  if (wheelPending) { wheelPending.factor *= factor; wheelPending.x = x; wheelPending.y = y; wheelPending.pane = pane; }
  else wheelPending = { pane, x, y, factor };
  if (!wheelRaf) wheelRaf = requestAnimationFrame(flushWheel);
}, { capture: true, passive: false });

// 가격축 더블클릭: 해당 패널 가격축만 자동 정렬
rulerHost.addEventListener('dblclick', e => {
  if (e.target instanceof Element && e.target.closest('[data-chart-fullscreen],[data-pane-scale],[data-chart-identity],[data-drawing-ui]')) return;
  if (rulerEnabled || shiftHeld || rulerDragging) return;
  const box = rulerHost.getBoundingClientRect(),
        x = e.clientX - box.left,
        y = e.clientY - box.top,
        timeWidth = chart.timeScale().width();
  if (x >= timeWidth) {
    const paneInfo = getPaneInfoAtY(y);
    if (paneInfo && paneInfo.series) {
      e.preventDefault();
      e.stopImmediatePropagation();
      resetCustomPriceRange(paneInfo.series);
      paneInfo.series.priceScale().applyOptions({ autoScale: true, scaleMargins: { top: 0.12, bottom: 0.12 } });
      schedule();
    }
  }
}, { capture: true });

function pointerPrice(e,clamp=false){const pl=pricePane();if(!pl)return null;const box=rulerHost.getBoundingClientRect();let x=e.clientX-box.left,y=e.clientY-box.top-pl.top;const width=chart.timeScale().width(),height=pl.height;
 if(clamp){x=Math.max(0,Math.min(width-1,x));y=Math.max(0,Math.min(height-1,y));}else if(x<0||x>=width||y<0||y>=height)return null;
 const logical=chart.timeScale().coordinateToLogical(x),price=candles.coordinateToPrice(y);if(logical===null||price===null||price<=0)return null;return {index:Math.round(logical)+windowStart,price};}
rulerHost.addEventListener('pointerdown',e=>{if(e.target instanceof Element&&e.target.closest('[data-chart-nav],[data-chart-fullscreen],[data-pane-scale],[data-chart-identity],[data-drawing-ui]'))return;if(e.button!==0||chartDrawings?.capturesChart())return;const active=rulerEnabled||e.shiftKey||shiftHeld;if(!active){if(rulerTemporary)clearRuler();return;}const point=pointerPrice(e);if(!point)return;e.preventDefault();e.stopImmediatePropagation();rulerTemporary=!rulerEnabled;rulerStart=point;rulerEnd=point;rulerLocked=false;rulerDragging=true;rulerPointer=e.pointerId;rulerCapture=chart.chartElement();rulerCapture.setPointerCapture(e.pointerId);rulerInteraction();schedule();},{capture:true});
rulerHost.addEventListener('pointermove',e=>{if(!rulerDragging||e.pointerId!==rulerPointer)return;e.preventDefault();e.stopImmediatePropagation();const point=pointerPrice(e,true);if(point){rulerEnd=point;schedule();}},{capture:true});
rulerHost.addEventListener('pointerup',e=>{if(!rulerDragging||e.pointerId!==rulerPointer)return;e.preventDefault();e.stopImmediatePropagation();const point=pointerPrice(e,true);if(point)rulerEnd=point;rulerLocked=true;endRulerDrag();status('줄자 측정 완료 · 다시 드래그해 측정 / Esc 종료');schedule();},{capture:true});
rulerHost.addEventListener('pointercancel',()=>{if(rulerDragging){endRulerDrag();clearRuler();}});
let rulerVolumeData=null,rulerVolumePrefix=[];
function measureDetails(a,b){if(rulerVolumeData!==all){rulerVolumeData=all;rulerVolumePrefix=[0];for(const c of all)rulerVolumePrefix.push(rulerVolumePrefix.at(-1)+(Number.isFinite(c.volume)?c.volume:0));}
 const ai=Math.max(0,Math.min(all.length-1,Math.round(a.index))),bi=Math.max(0,Math.min(all.length-1,Math.round(b.index))),lo=Math.min(ai,bi),hi=Math.max(ai,bi);const seconds=all[ai]&&all[bi]?Math.abs(all[bi].time-all[ai].time):0;const days=Math.floor(seconds/86400),hours=Math.floor(seconds%86400/3600),minutes=Math.floor(seconds%3600/60);return {bars:Math.round(b.index-a.index),period:[days?days+'일':'',hours?hours+'시간':'',minutes?minutes+'분':''].filter(Boolean).join(' ')||'0분',volume:(rulerVolumePrefix[hi+1]||0)-(rulerVolumePrefix[lo]||0),start:all[ai]?.time,end:all[bi]?.time};}
function drawRuler(w,h){if(!rulerStart||!rulerEnd)return;
 const pl=pricePane();if(!pl)return;
 const x1=chart.timeScale().logicalToCoordinate(rulerStart.index-windowStart),x2=chart.timeScale().logicalToCoordinate(rulerEnd.index-windowStart),y1=candles.priceToCoordinate(rulerStart.price),y2=candles.priceToCoordinate(rulerEnd.price);
 if([x1,x2,y1,y2].some(v=>v===null))return;const change=priceChange(rulerStart.price,rulerEnd.price);if(!change)return;
 const color=rulerColors.color(rulerStart.price,rulerEnd.price);const ph=pl.height,plotWidth=chart.timeScale().width();ctx.save();ctx.translate(0,pl.top);ctx.beginPath();ctx.rect(0,0,plotWidth,ph);ctx.clip();ctx.setLineDash([]);ctx.strokeStyle=color;ctx.fillStyle=color+'33';ctx.lineWidth=1.5;ctx.fillRect(Math.min(x1,x2),Math.min(y1,y2),Math.abs(x2-x1),Math.abs(y2-y1));ctx.strokeRect(Math.min(x1,x2),Math.min(y1,y2),Math.abs(x2-x1),Math.abs(y2-y1));ctx.beginPath();const mx=(x1+x2)/2,my=(y1+y2)/2;ctx.moveTo(x1,my);ctx.lineTo(x2,my);ctx.moveTo(mx,y1);ctx.lineTo(mx,y2);ctx.stroke();for(const [ax,ay,dx,dy] of [[x2,my,-Math.sign(x2-x1)*6,0],[mx,y2,0,-Math.sign(y2-y1)*6]]){ctx.beginPath();ctx.moveTo(ax+dx+(dy?4:0),ay+dy+(dx?4:0));ctx.lineTo(ax,ay);ctx.lineTo(ax+dx-(dy?4:0),ay+dy-(dx?4:0));ctx.stroke();}
 for(const [x,y] of [[x1,y1],[x2,y2]]){ctx.beginPath();ctx.fillStyle=color;ctx.arc(x,y,4,0,Math.PI*2);ctx.fill();}ctx.restore();

 const details=measureDetails(rulerStart,rulerEnd),sign=change.percent>=0?'+':'';rulerLabel.textContent=`${change.difference>=0?'+':''}${change.difference.toPrecision(6)} (${sign}${change.percent.toFixed(2)}%)\n${details.bars}봉 · ${details.period}\n거래량 ${new Intl.NumberFormat('ko-KR',{notation:'compact',maximumFractionDigits:2}).format(details.volume)}`;
 rulerLabel.style.background=color;rulerLabel.style.borderColor=color;rulerLabel.style.maxWidth=Math.max(40,Math.min(280,plotWidth-16))+'px';rulerLabel.hidden=false;const lw=rulerLabel.offsetWidth,lh=rulerLabel.offsetHeight;const labelBox=DrawingRenderer.rulerLabelBox({width:plotWidth,height:ph,labelHeight:h-pl.top,boxWidth:lw,boxHeight:lh,a:{x:x1,y:y1},b:{x:x2,y:y2}});rulerLabel.style.left=labelBox.x+'px';rulerLabel.style.top=pl.top+labelBox.y+'px';
 ctx.save();ctx.translate(0,pl.top);ctx.setLineDash([]);ctx.font='bold 11px sans-serif';ctx.textAlign='left';for(const [price,y] of [[rulerStart.price,y1],[rulerEnd.price,y2]]){if(y<0||y>ph)continue;ctx.fillStyle=color;ctx.fillRect(plotWidth,y-9,w-plotWidth,18);ctx.fillStyle='#fff';ctx.fillText(price.toPrecision(7),plotWidth+4,y+4);}ctx.restore();
}

const chartNavigation=document.createElement('div');chartNavigation.id='chartNavigation';chartNavigation.dataset.chartNav='true';chartNavigation.setAttribute('role','toolbar');chartNavigation.setAttribute('aria-label','차트 확대 및 좌우 이동');chartNavigation.style.cssText='position:absolute;z-index:9;display:flex;gap:3px;transform:translateX(-100%);padding:2px;border-radius:5px;background:#111827dd;box-shadow:0 1px 8px #0006;pointer-events:auto';
$('unified-chart').append(chartNavigation);
function moveChartRange(range){if(!all.length)return;const absolute={from:range.from+windowStart,to:range.to+windowStart},middle=(absolute.from+absolute.to)/2;
 // [최적화] 최신봉 오른쪽 여백/데이터 끝을 넘겨 줌아웃할 때마다 10000봉 setData를 다시 하던 문제:
 // 윈도우 위치가 실제로 바뀔 때만 재렌더하고, 아니면 가시 범위만 바꿈
 const center=Math.max(0,Math.min(all.length-1,middle));
 if((absolute.from<windowStart||absolute.to>=windowEnd)&&windowStartFor(center)!==windowStart)renderWindow(center,false,240,absolute);else chart.timeScale().setVisibleLogicalRange(range);
 {const hv=String(Math.max(0,Math.min(all.length-1,Math.round(middle))));if($('historyPosition').value!==hv)$('historyPosition').value=hv;}schedule();}
function navigationRange(range,action){const span=Math.max(8,range.to-range.from),center=(range.from+range.to)/2;if(action==='left'||action==='right'){const shift=span*.25*(action==='left'?-1:1);return {from:range.from+shift,to:range.to+shift};}
 const width=Math.max(8,Math.min(Math.max(10000,all.length*1.5),span*(action==='in'?.8:1.25)));return {from:center-width/2,to:center+width/2};}
function navigateChart(action){if(!all.length)return;chartDateFocus=null;
 if(action==='reset'){resetScales();const span=Math.min(180,Math.max(20,all.length*1.2)),end=all.length-1;latestOffset=5;moveChartRange({from:end-span+5-windowStart,to:end+5-windowStart});}
 else {const range=chart.timeScale().getVisibleLogicalRange();if(range)moveChartRange(navigationRange(range,action));}}
for(const [action,label,title] of [['out','-','축소'],['in','+','확대'],['left','<','이전 구간으로 이동'],['right','>','다음 구간으로 이동'],['reset','R','최근 차트로 이동 및 화면 초기화']]){
 const button=document.createElement('button');button.type='button';button.dataset.nav=action;button.textContent=label;button.title=title;button.setAttribute('aria-label',title);button.style.cssText='width:24px;height:22px;padding:0;background:#263244;border:1px solid #475569;color:#e2e8f0;border-radius:3px;font-size:16px;line-height:20px';
 button.onclick=e=>{e.stopPropagation();navigateChart(action);};button.onmouseenter=()=>button.style.background='#475569';button.onmouseleave=()=>button.style.background='#263244';chartNavigation.append(button);
}
chartNavigation.addEventListener('focusin',schedule);chartNavigation.addEventListener('focusout',schedule);
chartNavigation.addEventListener('pointerdown',e=>e.stopPropagation());chartNavigation.addEventListener('dblclick',e=>e.stopPropagation());
// 이동 버튼(-, +, <, >, R): 맨 아래 패널 전체(가격 축 포함)에 마우스를 올릴 때만 표시.
// 지표 패널이 모두 없으면 맨 아래 패널 = 가격(메인) 차트가 됩니다.
function placeChartNavigation(){
  const layout = getPaneLayout().filter(p => p.height > 1);
  if (!layout.length) { setStyle(chartNavigation, 'display', 'none'); return; }
  const bottomPane = layout.reduce((a, b) => (b.bottom > a.bottom ? b : a));
  const bottom = bottomPane.bottom;
  const range = chart.timeScale().getVisibleLogicalRange();
  const hovered=hoveredPaneIndex===bottomPane.index || navTouchPinned || Boolean(chartNavigation.querySelector(':focus-visible'));
  setStyle(chartNavigation, 'display', all.length&&range&&hovered ? 'flex' : 'none');
  setStyle(chartNavigation, 'left', Math.max(8, chart.timeScale().width() - 8) + 'px');
  setStyle(chartNavigation, 'top', Math.max(4, bottom - (chartNavigation.offsetHeight || 26) - 6) + 'px');
}
// [휴대폰] 맨 아래 패널 이동 버튼(-, +, <, >, R): 꾹 누르고 있지 않아도 되게 "한 번 톡"으로 켜고 끕니다.
// 맨 아래 패널을 짧게 톡 → 버튼이 계속 보임(한 손으로 바로 누를 수 있음). 다시 톡하거나 다른 패널·차트 밖을 톡하면 숨김.
// 마우스(PC)는 지금처럼 올려 둘 때만 보입니다.
var navTouchPinned=false;
(()=>{let tap=null;const touchLike=e=>e.pointerType==='touch'||e.pointerType==='pen';
 const setPinned=value=>{if(navTouchPinned===value)return;navTouchPinned=value;schedule();};
 rulerHost.addEventListener('pointerdown',e=>{if(!touchLike(e))return;tap=e.isPrimary?{id:e.pointerId,x:e.clientX,y:e.clientY,t:e.timeStamp}:null;},{capture:true});
 rulerHost.addEventListener('pointercancel',()=>{tap=null;},{capture:true});
 rulerHost.addEventListener('pointerup',e=>{const start=tap;tap=null;if(!start||start.id!==e.pointerId||!touchLike(e))return;
  if(Math.hypot(e.clientX-start.x,e.clientY-start.y)>10||e.timeStamp-start.t>600)return;
  if(e.target instanceof Element&&e.target.closest('#chartNavigation'))return;
  if(e.target instanceof Element&&e.target.closest('[data-chart-nav],[data-panel-ui],[data-drawing-ui],[data-pane-scale],[data-chart-identity],[data-chart-fullscreen],button,input,select,a')){setPinned(false);return;}
  const box=rulerHost.getBoundingClientRect(),y=e.clientY-box.top,layout=getPaneLayout().filter(p=>p.height>1);if(!layout.length)return;
  const bottomPane=layout.reduce((a,b)=>(b.bottom>a.bottom?b:a)),pane=getPaneInfoAtY(y);
  setPinned(Boolean(pane&&pane.index===bottomPane.index&&!navTouchPinned));},{capture:true});
 document.addEventListener('pointerdown',e=>{if(navTouchPinned&&touchLike(e)&&!(e.target instanceof Node&&rulerHost.contains(e.target)))setPinned(false);},{capture:true});
})();

// 지표 이름 접기/펼치기 (TradingView의 "^" 버튼). 상태는 새로고침 후에도 유지됩니다.
const LEGEND_KEY = 'funding-chart-legend-collapsed';
let legendCollapsed = false;
try { legendCollapsed = localStorage.getItem(LEGEND_KEY) === '1'; } catch {}
const legendStyle = document.createElement('style');
legendStyle.textContent = '.legend-collapsed .pane-header-left{display:none!important}';
document.head.append(legendStyle);
const legendToggle = document.createElement('button');
legendToggle.id = 'chartLegendToggle';
legendToggle.type = 'button';
legendToggle.dataset.chartNav = 'true';
legendToggle.style.cssText = 'position:absolute;left:6px;z-index:9;width:26px;height:20px;padding:0;display:flex;align-items:center;justify-content:center;background:#111827dd;border:1px solid #475569;border-radius:4px;color:#cbd5e1;cursor:pointer';
for (const type of ['pointerdown', 'dblclick']) legendToggle.addEventListener(type, e => e.stopPropagation());
function applyLegendState() {
  rulerHost.classList.toggle('legend-collapsed', legendCollapsed);
  legendToggle.title = legendCollapsed ? '지표 이름 보이기' : '지표 이름 숨기기';
  legendToggle.setAttribute('aria-label', legendToggle.title);
  legendToggle.setAttribute('aria-pressed', String(legendCollapsed));
  legendToggle.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="' + (legendCollapsed ? 'm3 6 5 5 5-5' : 'm3 10 5-5 5 5') + '"/></svg>';
  placeLegendToggle();
  schedule();
}
function placeLegendToggle() {
  const layout = getPaneLayout();
  if (!layout.length) return;
  legendToggle.hidden = Boolean(studyPanels?.priceCollapsed());
  if (legendToggle.hidden) return;
  const top = Math.min(...layout.map(p => p.top));
  const symbolOffset = !chartIdentityControls.hidden && pricePane()?.top === top ? 28 : 0;
  // 볼린저 밴드 줄(가격 패널 이름 아래)이 있으면 접기 버튼을 그 아래로 내립니다.
  const overlayRows = !legendCollapsed && pricePane()?.top === top && studyPanels?.bbLegend && !studyPanels.bbLegend.hidden ? 27 : 0;
  setStyle(legendToggle, 'top', top + symbolOffset + (legendCollapsed ? 5 : 32) + overlayRows + 'px');
}
legendToggle.onclick = e => {
  e.stopPropagation();
  legendCollapsed = !legendCollapsed;
  try { localStorage.setItem(LEGEND_KEY, legendCollapsed ? '1' : '0'); } catch {}
  applyLegendState();
};
$('unified-chart').append(legendToggle);
applyLegendState();
new ResizeObserver(placeChartNavigation).observe($('unified-chart'));

// One fullscreen surface for the price chart and every active indicator pane.
const chartFullscreenZone = document.createElement('div');
chartFullscreenZone.id = 'chartFullscreenZone';
chartFullscreenZone.dataset.chartFullscreen = 'true';
const chartFullscreenBtn = document.createElement('button');
chartFullscreenBtn.id = 'chartFullscreenBtn';
chartFullscreenBtn.type = 'button';
chartFullscreenZone.append(chartFullscreenBtn);
rulerHost.append(chartFullscreenZone);
const chartWorkspace=$('chartWorkspace');
let chartFullscreenPending = false;
function isChartFullscreen() {
  return document.fullscreenElement === chartWorkspace || chartWorkspace.classList.contains('chart-fullscreen-fallback');
}
// [달러 시세] 전체화면에서는 위쪽 설정 패널이 가려지므로, 같은 달러 시세 칸을 아래 백테스팅 막대로 옮겨 보이게 하고 나오면 제자리로 돌립니다.
function placeUsdRate(fullscreen) {
  const usd = document.getElementById('usdRate'), home = document.querySelector('.usd-rate-block'), bar = document.querySelector('#backtestDock .backtest-bar');
  if (!usd || !home) return;
  // 휴대폰(좁은 화면)은 아래 막대에 자리가 없어 막대 바로 위에 얇은 한 줄을 따로 둡니다.
  const narrow = innerWidth <= 700, dock = document.getElementById('backtestDock');
  let row = document.getElementById('usdRateRow');
  if (fullscreen && narrow && dock && !row) { row = document.createElement('div'); row.id = 'usdRateRow'; row.className = 'usd-rate-row'; dock.before(row); }
  const target = !fullscreen ? home : narrow && row ? row : bar || home;
  if (usd.parentElement !== target) {
    if (target === bar) bar.insertBefore(usd, bar.querySelector('.backtest-actions'));
    else target.append(usd);
  }
  if (row) row.hidden = target !== row;
  usd.classList.toggle('usd-rate-in-bar', target === bar);
  usd.classList.toggle('usd-rate-in-row', target === row);
}
function syncChartFullscreen() {
  const workspaceActive = isChartFullscreen();
  placeUsdRate(workspaceActive);
  globalThis.ChartWorkspace?.syncWorkspaceFullscreen(workspaceActive);
  const cellState = globalThis.ChartWorkspace?.fullscreenState();
  const active = cellState ? cellState.active : workspaceActive;
  chartWorkspace.classList.toggle('chart-is-fullscreen', workspaceActive || active);
  const label = cellState ? cellState.label : active ? '차트 전체화면 해제' : '가격 차트와 모든 지표 전체화면';
  chartFullscreenBtn.title = label;
  chartFullscreenBtn.setAttribute('aria-label', label);
  chartFullscreenBtn.setAttribute('aria-pressed', String(active));
  const path = active
    ? 'M3 7h4V3m10 4h-4V3M3 13h4v4m10-4h-4v4'
    : 'M7 3H3v4m10-4h4v4M3 13v4h4m10-4v4h-4';
  chartFullscreenBtn.innerHTML = '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + path + '"/></svg>';
  schedule();
}
async function toggleChartFullscreen({workspace=false}={}) {
  if(!workspace&&globalThis.ChartWorkspace?.requestFullscreen())return;
  if (chartFullscreenPending) return;
  chartFullscreenPending = true;
  chartFullscreenBtn.disabled = true;
  try {
    if (isChartFullscreen()) {
      if (document.fullscreenElement === chartWorkspace) await document.exitFullscreen();
      chartWorkspace.classList.remove('chart-fullscreen-fallback');
      // 휴대폰 꽉 채우기에서 나올 때, 들어갈 때 넣은 "뒤로" 기록을 정리합니다.
      if (history.state?.chartFill) { chartFillHistory = false; history.back(); }
    } else {
      // Pane-only maximization is a separate control; include the full layout here.
      studyPanels?.restoreMaximized();
      // [휴대폰] 진짜 전체화면은 안드로이드 하단의 뒤로·홈·최근 앱 버튼까지 숨깁니다(브라우저·OS 규칙이라 웹에서 막을 수 없음).
      // 그래서 손가락 기기에서는 브라우저 화면을 꽉 채우는 방식으로 열어 하단 버튼이 그대로 보이게 합니다.
      // 휴대폰 "뒤로" 버튼은 페이지를 떠나지 않고 꽉 채우기만 닫습니다.
      if (useViewportFill()) {
        chartWorkspace.classList.add('chart-fullscreen-fallback');
        try { history.pushState({...(history.state || {}), chartFill: true}, ''); chartFillHistory = true; } catch {}
      } else if (document.fullscreenEnabled && chartWorkspace.requestFullscreen) {
        try {await chartWorkspace.requestFullscreen();}
        catch {chartWorkspace.classList.add('chart-fullscreen-fallback');}
      } else chartWorkspace.classList.add('chart-fullscreen-fallback');
    }
  } finally {
    chartFullscreenPending = false;
    chartFullscreenBtn.disabled = false;
    syncChartFullscreen();
  }
}
chartFullscreenBtn.onclick = event => {event.stopPropagation(); void toggleChartFullscreen();};
for (const type of ['pointerdown', 'dblclick']) chartFullscreenZone.addEventListener(type, event => event.stopPropagation());
document.addEventListener('fullscreenchange', syncChartFullscreen);
addEventListener('resize', () => placeUsdRate(isChartFullscreen()));
let chartFillHistory = false;
function useViewportFill(){try{return matchMedia('(hover: none) and (pointer: coarse)').matches;}catch{return false;}}
addEventListener('popstate', () => {
  // 휴대폰 뒤로 버튼: 꽉 채우기 중이면 그것만 닫습니다.
  if (chartWorkspace.classList.contains('chart-fullscreen-fallback') && !history.state?.chartFill) {
    chartFillHistory = false;
    chartWorkspace.classList.remove('chart-fullscreen-fallback');
    syncChartFullscreen();
  }
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
  if (globalThis.ChartWorkspace?.restoreMaximized() || globalThis.ChartWorkspace?.exitWorkspaceFullscreen()) {event.preventDefault();return;}
  if (isChartFullscreen()) void toggleChartFullscreen({workspace:true});
});
syncChartFullscreen();


function windowStartFor(c){return Math.max(0,Math.min(all.length-WINDOW,Math.floor(c-WINDOW/2)));}
function lowerBound(a,t){let l=0,r=a.length;while(l<r){const m=(l+r)>>>1;if(a[m].time<t)l=m+1;else r=m;}return l;}
function thresholdInput(){const warn=Number($('warnThresh').value),ext=Number($('extThresh').value);if(!$('warnThresh').value||!$('extThresh').value||!Number.isFinite(warn)||!Number.isFinite(ext)||ext>warn)throw Error('극단 경고는 1차 경고 이하의 숫자로 입력하세요.');return {warn,ext};}
// 이 차트(칸)의 1차/극단 경고값. 상단 입력칸은 선택한 칸의 값을 보여 줄 뿐이므로 계산은 이 값을 씁니다.
let fundingThresholds=(v=>v&&Number.isFinite(v.warn)&&Number.isFinite(v.ext)&&v.ext<=v.warn?{warn:v.warn,ext:v.ext}:null)(cellRead(THRESHOLD_KEY))||{warn:-.5,ext:-2};
// 분할 칸은 처음 열 때 자기 저장값을 만들어 두어, 이후 기준 차트를 바꿔도 따라 바뀌지 않게 합니다.
if(chartCellSuffix){try{if(localStorage.getItem(THRESHOLD_KEY+chartCellSuffix)===null)cellWrite(THRESHOLD_KEY,fundingThresholds);if(localStorage.getItem(SIGNAL_SETTINGS_KEY+chartCellSuffix)===null)cellWrite(SIGNAL_SETTINGS_KEY,SignalSidebar.settings(cellRead(SIGNAL_SETTINGS_KEY)||{}));}catch{}}
function thresholds(){return {warn:fundingThresholds.warn,ext:fundingThresholds.ext};}
function syncThresholdInputs(){const v=globalThis.ChartWorkspace?.activeThresholds?.()||fundingThresholds;for(const [id,key]of [['warnThresh','warn'],['extThresh','ext']]){const el=$(id);if(el&&!(thresholdTarget!==null&&document.activeElement===el)&&Number(el.value)!==v[key])el.value=String(v[key]);}}
function applyThresholds(value){fundingThresholds={warn:value.warn,ext:value.ext};cellWrite(THRESHOLD_KEY,fundingThresholds);syncThresholdInputs();globalThis.ChartWorkspace?.thresholdsChanged?.(fundingThresholds);if(all.length){rebuild();renderWindow(+$('historyPosition').value);}}
function rebuild(){const {warn,ext}=thresholds();
 const result=FundingEngine.mapToCandles(all,rates,duration[$('intervalSelect').value],warn,ext,time=>TimeframeEngine.end(time,$('intervalSelect').value));
 mapped=result.mapped;signals=result.signals;unmappedFunding=result.unmapped;
 rebuildCycles();renderList();renderFundingBoard();}

function observedCycles(records){return FundingEngine.observedCycles(records);}
function currentCyclePeriod(){const session=fundingSession,entry=session?.entries.get(session.ex),recent=FundingEngine.merge(rates.slice(-3),(historyState.cycleNeighbors||[]).slice(-3),(session?.latestRows||[]).slice(-3));return ChartData.currentCycle(entry?.quote,officialCycle?.hours,recent);}
function liveCycleValue(c){const p=currentCyclePeriod(),step=duration[loadedMarket?.int??$('intervalSelect').value];return p&&TimeframeEngine.end(c.time,loadedMarket?.int??$('intervalSelect').value)>p.start&&c.time<p.end?ChartData.withCurrentCycle(cycleValues.get(c.time),p):cycleValues.get(c.time);}
function rebuildCycles(){cycleHistory=observedCycles(FundingEngine.merge(rates,historyState.cycleNeighbors||[],fundingSession?.latestRows||[]));cycleTransitions=FundingEngine.cycleTransitions(cycleHistory);cycleValues=new Map();
 let i=0;const seconds=duration[$('intervalSelect').value];for(const c of all){while(i<cycleHistory.length&&cycleHistory[i].end<=c.time)i++;let value=null,unknown=false;for(let j=i;j<cycleHistory.length&&cycleHistory[j].start<TimeframeEngine.end(c.time,$('intervalSelect').value);j++){const p=cycleHistory[j];if(p.end<=c.time)continue;if(p.hours===null)unknown=true;else value=value===null?p.hours:Math.min(value,p.hours);}
 if(value!==null)cycleValues.set(c.time,{hours:value,observedHours:value,mixed:unknown});}
 const current=currentCyclePeriod();if(current)for(const c of all){if(TimeframeEngine.end(c.time,$('intervalSelect').value)>current.start&&c.time<current.end)cycleValues.set(c.time,ChartData.withCurrentCycle(cycleValues.get(c.time),current));}
 cycleFast=new Uint8Array(all.length);for(let k=0;k<all.length;k++){const v=cycleValues.get(all[k].time);if(v&&v.hours<8)cycleFast[k]=Math.round(v.hours);}
 const latest=cycleHistory.at(-1);
 const official=(officialCycle?.hours?` · 거래소 공식 현재 주기: ${officialCycle.hours}시간${officialCycle.note}`:'')+(otherCycles.length?` · 거래소별 현재 주기: ${otherCycles.map(o=>o.name+' '+o.hours+'시간').join(' / ')}`:'');
 const mismatch=officialCycle?.hours&&latest?.hours&&latest.hours!==officialCycle.hours?` · 최근 관측 간격(${latest.hours}시간)과 공식 현재값(${officialCycle.hours}시간)이 다름`:'';
 cycleCaption.textContent=`과거 연속 기록 간격(공식 정책 이력 아님): ${latest?.hours?latest.hours+'시간':'확인 불가'}${official}${mismatch} · 최신 미정산 구간: ${current?current.hours+'시간 ('+(current.source==='official'?'공식 현재 주기':'연속 기록에서 추정')+')':'주기 확인 대기'} · 관측 간격 변화 ${cycleTransitions.length}회 · 거래소 제공 과거 주기는 우선 반영 · 그 외 단발 간격은 확인 불가 · 공백 전후 변화는 경계 미확인 표시 · 8h 파랑 / 4h 주황 / 1h 빨강 · 일봉 등은 봉 내 최소 관측 간격 · 기록 누락 시 실제 정책과 다를 수 있음`;updateCycleBadge();}
function cycleColor(h){return FundingEngine.cycleColor(h);}
function renderCycles(part){if(!settlementCycle)return;settlementCycle.setData(part.map(c=>{const p=cycleValues.get(c.time);return p?{time:c.time,value:p.hours,color:cycleColor(p.hours)}:{time:c.time};}));
 if(!part.length){cycleMarkers?.setMarkers([]);return;}
 const map=new Map();for(const t of cycleTransitions){const i=lowerBound(all,t.time);const k=all[i]?.time===t.time?all[i]:all[i-1];if(!k||k.time<part[0].time||k.time>part.at(-1).time||t.time>=TimeframeEngine.end(k.time,$('intervalSelect').value))continue;
  const text=t.from+'h → '+t.to+'h'+(t.uncertain?' (경계 미확인)':''),old=map.get(k.time);
  map.set(k.time,{time:k.time,position:'aboveBar',color:cycleColor(t.to),shape:t.to>t.from?'arrowUp':'arrowDown',size:2,text:old?old.text+' / '+text:'관측 '+text});}
 cycleMarkers?.setMarkers(map.size<=150?[...map.values()]:[]);}

function resetScales(){
 for(const series of paneScaleSeries){
  resetCustomPriceRange(series);
  series.priceScale().applyOptions({autoScale:true,scaleMargins:{top:0.12,bottom:0.12}});
 }
}
// [A·L 버튼 기억] 패널마다 자동 정렬(A)·로그(L) 상태와, A를 끈 경우 보던 가격 범위(세로 축을 늘리거나 줄인 상태)를 칸별로 저장해 새로고침 뒤에도 그대로 둡니다.
// 예전에는 마지막 1개 종목·타임프레임만 기억해서, 타임프레임을 바꿨다 돌아오면 늘려 둔 지표 축이 처음 상태로 돌아갔습니다.
// 이제 거래소·종목·타임프레임마다 따로 기억합니다(최근 80개). 처음 가는 타임프레임은 같은 종목에서 쓰던 축을 이어받습니다
// (가격·펀딩비·RSI·정산 주기는 값 그대로, 거래량은 봉 크기가 달라지므로 화면 최대 거래량 비율로). 다른 종목은 RSI(0~100)만 이어받고 나머지는 A만 끈 채 지금 화면 범위로 고정합니다.
const PANE_SCALE_KEY='funding-chart-pane-scales-v1',PANE_SCALE_LIMIT=80;let paneScaleSaveTimer=0,paneScaleSig='',paneScaleRestoring=false,paneScaleReady='';
// 새 차트를 여는 동안(축을 기본값으로 돌린 상태)에는 저장하지 않습니다. 예전에는 이 순간이 저장돼서 원래 타임프레임으로 돌아오면 늘려 둔 축이 지워졌습니다.
function paneScaleMarket(){return loadedMarket?[loadedMarket.ex,loadedMarket.symbol,loadedMarket.int].join('|'):'';}
function paneScaleStore(saved=cellRead(PANE_SCALE_KEY)){const items={...(saved?.items&&typeof saved.items==='object'?saved.items:{})};if(saved?.market&&saved?.panels&&!items[saved.market])items[saved.market]={panels:saved.panels,at:0};return items;}
function paneScaleVolumeMax(){const r=chart.timeScale().getVisibleLogicalRange();if(!r||!all.length)return 0;let m=0;const a=Math.max(windowStart,windowStart+Math.floor(r.from)),b=Math.min(windowEnd-1,windowStart+Math.ceil(r.to));for(let i=a;i<=b;i++){const v=+all[i]?.volume;if(v>m)m=v;}return m;}
function paneScaleState(){if(typeof studyPanels==='undefined'||!studyPanels||studyPanels.maximized)return null;const panels={};
 for(const p of studyPanels.active()){const series=studyPanels.primary(p);if(!series||!studyPanels.isVisible(p))continue;const o=series.priceScale().options(),log=o.mode===LC.PriceScaleMode.Logarithmic;let range=null;
  if(!o.autoScale){const r=series.priceScale().getVisibleRange();if(r&&Number.isFinite(r.from)&&Number.isFinite(r.to)&&r.to>r.from)range={from:+r.from.toPrecision(10),to:+r.to.toPrecision(10)};}
  panels[p.id]={auto:Boolean(o.autoScale),log,range};if(p.id==='volume'&&range){const vm=paneScaleVolumeMax();if(vm>0)panels[p.id].vmax=+vm.toPrecision(10);}}
 return {market:paneScaleMarket(),panels};}
function rememberPaneScales(){if(paneScaleRestoring||changingWindow||!all.length||paneScaleReady!==paneScaleMarket())return;const state=paneScaleState();if(!state)return;const sig=JSON.stringify(state);if(sig===paneScaleSig)return;paneScaleSig=sig;
 clearTimeout(paneScaleSaveTimer);paneScaleSaveTimer=setTimeout(()=>{const items=paneScaleStore();items[state.market]={panels:{...(items[state.market]?.panels||{}),...state.panels},at:Date.now()};
  for(const k of Object.keys(items).sort((a,b)=>(items[b].at||0)-(items[a].at||0)).slice(PANE_SCALE_LIMIT))delete items[k];
  cellWrite(PANE_SCALE_KEY,{market:state.market,panels:items[state.market].panels,items});},500);}
// 저장된 축 상태 중 지금 화면에 쓸 것 고르기(트레이딩뷰처럼 이어서): 같은 종목에서 가장 최근에 쓴 축(같은 타임프레임이면 그대로) → 없으면 다른 종목에서 가장 최근
function paneScalePick(items,key){const [ex,symbol]=key.split('|'),newest=prefix=>Object.entries(items).filter(([k])=>k.startsWith(prefix)).sort((a,b)=>(b[1]?.at||0)-(a[1]?.at||0))[0];
 const same=newest(ex+'|'+symbol+'|');if(same)return {mode:same[0]===key?'exact':'symbol',entry:same[1]};const other=newest('');return other?{mode:'other',entry:other[1]}:null;}
function paneScaleCarry(id,want,mode,volumeMax){const r=want?.range;if(!r||!(r.to>r.from))return null;if(mode==='exact'||(id==='rsi'))return r;if(mode!=='symbol')return null;
 if(id==='volume'){if(!(want.vmax>0)||!(volumeMax>0))return null;const k=volumeMax/want.vmax;return {from:r.from*k,to:r.to*k};}return r;}
function restorePaneScales(){const market=paneScaleMarket(),pick=paneScalePick(paneScaleStore(),market);if(!pick?.entry?.panels||typeof studyPanels==='undefined'||!studyPanels){paneScaleReady=market;return;}paneScaleRestoring=true;
 const saved=pick.entry,sameMarket=pick.mode==='exact';
 const apply=()=>{const volumeMax=paneScaleVolumeMax();for(const p of studyPanels.active()){const want=saved.panels[p.id],series=studyPanels.primary(p);if(!want||!series)continue;const scale=series.priceScale();
   if(want.log)scale.applyOptions({mode:LC.PriceScaleMode.Logarithmic});
   if(want.auto===false){const carried=paneScaleCarry(p.id,want,pick.mode,volumeMax),r=sameMarket&&want.range&&want.range.to>want.range.from?want.range:carried||scale.getVisibleRange();if(r&&r.to>r.from)scale.setVisibleRange({from:r.from,to:r.to});else scale.applyOptions({autoScale:false});}}
  paneScaleSig='';requestAnimationFrame(()=>{paneScaleRestoring=false;if(paneScaleMarket()===market)paneScaleReady=market;schedule();});};
 // 첫 그리기(자동 정렬 계산)가 끝난 다음 화면에서 적용합니다.
 requestAnimationFrame(()=>requestAnimationFrame(apply));}
function centeredRange(index,span=240){return {from:index-span/2,to:index+span/2};}

function findNearestBarIndex(t) {
  if (!all.length) return 0;
  const sec = Number(t);
  const intSec = duration[loadedMarket?.int ?? $('intervalSelect').value] || 300;
  const next = lowerBound(all, sec);
  if (next < all.length && all[next].time === sec) return next;
  const previous = Math.max(0, next - 1);
  if (next >= all.length || (sec >= all[previous].time && sec < TimeframeEngine.end(all[previous].time,loadedMarket?.int??$('intervalSelect').value))) return previous;
  return sec - all[previous].time <= all[next].time - sec ? previous : next;
}

function focusSignal(s, element, local=false) {
  if(!local&&loadedMarket&&globalThis.ChartWorkspace?.selectActive({ex:loadedMarket.ex,symbol:loadedMarket.symbol},{kind:'signal',signal:s}))return;
  chartDateFocus = null;
  // 신호 이동 시 급등락 하이라이트가 화면을 덮어쓰지 않도록 즉시 해제
  surgeHighlight.active = false;
  if (surgeCountdownBadge) surgeCountdownBadge.hidden = true;

  // 캔들 배열(all)에서 해당 신호 시각에 가장 부합하는 봉 인덱스 탐색
  const targetTime = Number(s.eventTime || s.time);
  const barIdx = findNearestBarIndex(targetTime);
  const matchedBar = all[barIdx];
  if (matchedBar) {
    // 차트 타임스케일에 존재하는 봉의 시간으로 매핑해야 노란선이 정확히 그려짐
    s.time = matchedBar.time;
  }

  selectedSignal = s;
  showLocationGuide(s.time);

  // 모든 신호 아이템 아웃라인 초기화 후 클릭된 요소 강조
  document.querySelectorAll('.signal-item').forEach(el => {
    el.style.outline = '';
    el.setAttribute('aria-current', 'false');
  });
  if (element) {
    element.style.outline = '2px solid #fbbf24';
    element.setAttribute('aria-current', 'true');
  }

  const old = chart.timeScale().getVisibleLogicalRange();
  const span = old ? Math.max(80, Math.min(300, old.to - old.from)) : 140;
  chartDateFocus={id:run,time:matchedBar?.time??targetTime,span};
  renderWindow(barIdx, true, span);
  chart.clearCrosshairPosition();

  const timeLabel = date(targetTime);
  const tfLabel = s.timeframe || $('intervalSelect').selectedOptions[0]?.text || '';
  const titleLabel = s.title || (s.rate !== undefined ? `펀딩비 ${s.rate.toFixed(6)}%` : '신호');

  $('chart-key').textContent = `선택 신호: [${tfLabel}] ${titleLabel} · 발생 시각: ${timeLabel} · 5초간 노란선 가이드`;
  status(`신호 날짜 이동 완료 ➔ ${timeLabel} ([${tfLabel}] ${titleLabel})`);
  schedule();
}

function fundingSignalsVisible(){
 if(!studyPanels)return true;
 const panel=studyPanels.panels.get('funding');return Boolean(panel?.active&&!panel.hidden);
}
function syncFundingSignalVisibility(){
 const visible=fundingSignalsVisible();if(visible===lastFundingSignalVisibility)return;
 lastFundingSignalVisibility=visible;renderSignalMarkers(all.slice(windowStart,windowEnd));
}
function setChartBacktest(value){chartBacktestResult=value?.market&&Array.isArray(value.signals)&&Array.isArray(value.trades)?value:null;backtestLines?.invalidate();renderSignalMarkers(all.slice(windowStart,windowEnd));schedule();}
function renderSignalMarkers(part){if(!part.length){markers.setMarkers([]);return;}
 const visible=fundingSignalsVisible()?signals.slice(lowerBound(signals,part[0].time),lowerBound(signals,part.at(-1).time+1)):[];
 const unique=new Map();for(const s of visible){const old=unique.get(s.time);if(!old||s.rate<old.rate)unique.set(s.time,s);}
 const markerList = [...unique.values()].map(s=>({time:s.time,position:'aboveBar',color:s.type==='EXTREME'?'#a855f7':'#ef4444',shape:'arrowDown',text:s.rate.toFixed(3)+'%'}));

 // 전략 신호 (RSI 반전 / 펀딩비+5분봉 BUY 등) 마커 통합
 if (typeof strategySignals !== 'undefined' && strategySignals.length) {
   const stratVisible = strategySignals.filter(s => s.time >= part[0].time && s.time <= part.at(-1).time);
   for (const st of stratVisible) {
     markerList.push({
       time: st.time,
       position: st.position || 'belowBar',
       color: st.color || '#10b981',
       shape: st.shape || 'arrowUp',
       text: st.text || '⚡BUY'
     });
   }
 }

 const resultOverlay=globalThis.BacktestOverlay;
 if(resultOverlay?.matches(chartBacktestResult,loadedMarket))markerList.push(...resultOverlay.markers(chartBacktestResult,part,chartBacktestDisplay,{nativeEntries:false}));
 markers.setMarkers(markerList.length<=400?markerList.sort((a,b)=>a.time-b.time):[]);
}
// 가격축 소수 자릿수를 거래소 가격 자릿수에 맞춥니다(0.17119000 → 0.17119). 축 폭이 줄어 차트가 넓어집니다.
let pricePrecisionDigits=8;
function applyPricePrecision(bars){const digits=ChartData.pricePrecision(bars);if(digits===pricePrecisionDigits)return;pricePrecisionDigits=digits;candles.applyOptions({priceFormat:{type:'price',precision:digits,minMove:Number((10**-digits).toFixed(digits))}});}
function renderWindow(center,focus=true,span=240,preservedRange=null){if(!all.length)return;changingWindow=true;clearTimeout(navTimer);windowStart=windowStartFor(center);windowEnd=Math.min(all.length,windowStart+WINDOW);const part=all.slice(windowStart,windowEnd),{warn,ext}=thresholds();
 applyPricePrecision(part);
 candles.setData(part.map(({time,open,high,low,close})=>({time,open,high,low,close})));
 volume?.setData(part.map(c=>({time:c.time,value:c.volume,color:c.close>=c.open?'#22c55e80':'#ef444480'})));
 funding?.setData(part.map(c=>{const f=mapped.get(c.time);return f?{time:c.time,value:f.rate,color:f.rate<=ext?'#a855f7':f.rate<=warn?'#ef4444':'#3b82f6'}:{time:c.time};}));
 renderLiveFunding();
 if(fundingSessionActive(fundingSession)&&fundingSession.liveRows.length&&all.at(-1).time<fundingSession.liveRows.at(-1).time)void refreshFundingCandles(fundingSession);
 renderCycles(part);
 studyPanels?.render(part);
 renderSignalMarkers(part);
 $('historyPosition').max=Math.max(0,all.length-1);$('historyPosition').value=Math.max(0,Math.min(all.length-1,center));$('historyInfo').textContent=`${all.length.toLocaleString()}봉 · 화면 구간 ${date(part[0].time)} ~ ${date(part.at(-1).time)}`;
 if(focus){
  if(surgeHighlight.active && !selectedSignal && all.length){
   const sIdx = Math.max(0, lowerBound(all, surgeHighlight.startTime) - 6);
   const eIdx = Math.min(part.length - 1, all.length - 1 - windowStart + 6);
   resetScales();
   chart.timeScale().setVisibleLogicalRange({from: sIdx - windowStart, to: eIdx});
  } else {
   const ix=Math.max(0,Math.min(part.length-1,center-windowStart));resetScales();const width=Math.min(span,Math.max(20,all.length*1.2));
   // 최신 봉으로 갈 때는 트레이딩뷰처럼 최신 봉을 오른쪽에(빈칸은 화면의 약 5%, 최대 12봉). 예전엔 가운데에 놓여 오른쪽 절반이 비었습니다.
   const gap=Math.min(12,Math.max(3,width*.05)),rng=center>=all.length-1?{from:ix+gap-width,to:ix+gap}:centeredRange(ix,width);if(center>=all.length-1)latestOffset=rng.to-ix;chart.timeScale().setVisibleLogicalRange(rng);
  }
 }else if(preservedRange){chart.timeScale().setVisibleLogicalRange({from:preservedRange.from-windowStart,to:preservedRange.to-windowStart});}requestAnimationFrame(()=>{changingWindow=false;schedule();scheduleVisibleHistory();});}
function renderList(){signalSidebar?.publish();}
chart.subscribeCrosshairMove(p=>{studyPanels?.updateLegend(p.time??null);if(selectedSignal)return;if(!p.time)return;const setKey=t=>{const el=$('chart-key');if(el.textContent!==t)el.textContent=t;};const c=p.seriesData.get(candles),v=volume?p.seriesData.get(volume):undefined,f=funding?p.seriesData.get(funding):undefined,cycle=settlementCycle?p.seriesData.get(settlementCycle):undefined,live=fundingLive?p.seriesData.get(fundingLive):undefined;setKey(`${date(Number(p.time))} · 종가 ${c?.close??'—'} · 거래량 ${v?.value??'—'} · 정산 펀딩비 ${f?.value!==undefined?f.value.toFixed(6)+'%':'기록 없음'} (봉 내 최저 실현율) · 관측 현재율 ${live?.value!==undefined?live.value.toFixed(6)+'%':'기록 없음'} (미정산) · 정산 간격 ${cycle?.value!==undefined?cycle.value+'시간':'기록 없음'}`);});
let navTimer;chart.timeScale().subscribeVisibleLogicalRangeChange(r=>{schedule();if(r&&!changingWindow)scheduleVisibleHistory();});
new ResizeObserver(schedule).observe($('unified-chart'));
const pause=(ms,signal)=>new Promise((resolve,reject)=>{if(signal.aborted)return reject(new DOMException('중지','AbortError'));const onAbort=()=>{clearTimeout(timer);reject(new DOMException('중지','AbortError'));};const timer=setTimeout(()=>{signal.removeEventListener('abort',onAbort);resolve();},ms);signal.addEventListener('abort',onAbort,{once:true});});
function url(base,params){return base+'?'+new URLSearchParams(Object.entries(params).filter(([,v])=>v!==undefined));}
async function json(base,params,signal){return MarketAPI.json(base,params,signal);}
function candle(row){return MarketAPI.candle(row);}
function uniqueSorted(rows){const m=new Map();for(const r of rows)if(Number.isFinite(r.time))m.set(r.time,r);return [...m.values()].sort((a,b)=>a.time-b.time);}
function baseSymbol(s){return s.replace(/[-_]/g,'').replace(/USDT(?:SWAP)?$/,'');}
async function candlePage(ex,s,int,end,signal,recent=false){
 // [달러·김프 차트] 업비트 USDT·김프·원달러 환율은 special-markets.js가 캔들을 만듭니다.
 if(ex==='SPECIAL'){const rows=await SpecialMarkets.candles(json,s,int,end,signal,recent,{forexJson:SpecialMarkets.directJson});const at=Date.now();return rows.map(bar=>({...bar,fetchedAt:at}));}
 const b=baseSymbol(s),plan=TimeframeEngine.plan(ex,int),sourceSeconds=duration[plan.source];
 const limit=recent?Math.min(ex==='BITGET'?200:ex==='OKX'?300:1000,120*plan.factor):ex==='BITGET'?200:ex==='OKX'?300:ex==='MEXC'?2000:1000;
 let j,rows;
 switch(ex){
 case 'BINANCE':j=await json('https://fapi.binance.com/fapi/v1/klines',{symbol:b+'USDT',interval:plan.native,limit,endTime:end},signal);rows=j;break;
 case 'BYBIT':j=await json('https://api.bybit.com/v5/market/kline',{category:'linear',symbol:b+'USDT',interval:plan.native,limit,end},signal);rows=j.result.list;break;
 case 'BINGX':j=await json('https://open-api.bingx.com/openApi/swap/v3/quote/klines',{symbol:b+'-USDT',interval:plan.native,limit,endTime:end},signal);rows=j.data;break;
 case 'BITGET':j=await json('https://api.bitget.com/api/v2/mix/market/'+(recent?'candles':'history-candles'),{symbol:b+'USDT',productType:'USDT-FUTURES',granularity:plan.native,limit,endTime:recent?undefined:TimeframeEngine.requestEnd(end,plan.source)},signal);rows=j.data;break;
 case 'OKX':j=await json('https://www.okx.com/api/v5/market/'+(recent?'candles':'history-candles'),{instId:b+'-USDT-SWAP',bar:plan.native,limit,after:end},signal);rows=j.data.map(r=>[...r.slice(0,5),r[6]]);break;
 case 'MEXC':{const sec=Math.floor(end/1000);j=await json('https://api.mexc.com/api/v1/contract/kline/'+b+'_USDT',{interval:plan.native,start:Math.max(0,sec-sourceSeconds*(limit-1)),end:sec},signal);const d=j.data;
 rows=(d.time||[]).map((t,i)=>({time:t,open:d.open[i],high:d.high[i],low:d.low[i],close:d.close[i],volume:d.vol[i]}));break;}
 }
 if(!Array.isArray(rows))throw Error('캔들 응답 형식 오류');
 const normalized=rows.map(candle);if(normalized.some(c=>!c))throw Error(ex+' 캔들 값 또는 시각이 올바르지 않습니다.');
 return TimeframeEngine.aggregate(normalized,int,plan.source).map(bar=>({...bar,fetchedAt:Number(j.__marketFetchedAt??Date.now())}));
}
async function fundingPage(ex,s,cursor,page,signal){
 if(ex==='SPECIAL')return [];
 const request=FundingEngine.historyRequest(ex,s,cursor,page);
 const response=await json(request.url,request.params,signal);
 return FundingEngine.normalizeHistory(ex,response,s);
}
// 거래소가 공식 제공하는 "현재" 펀딩 정산 주기(시간). 실패해도 차트는 계속 동작합니다.
async function fetchOfficialCycle(ex,s,signal){if(ex==='SPECIAL'||globalThis.SpecialMarkets?.has(s))return null;const b=baseSymbol(s);let hours=null,note='';
 try{switch(ex){
 case 'BINANCE':{const j=await json('https://fapi.binance.com/fapi/v1/fundingInfo',{},signal);const r=Array.isArray(j)?j.find(x=>x.symbol===b+'USDT'):null;hours=r?Number(r.fundingIntervalHours):8;if(!r)note=' (조정 목록에 없음 = 기본 8시간)';break;}
 case 'BYBIT':{const j=await json('https://api.bybit.com/v5/market/instruments-info',{category:'linear',symbol:b+'USDT'},signal);hours=Number(j.result.list[0].fundingInterval)/60;break;}
 case 'OKX':{const j=await json('https://www.okx.com/api/v5/public/funding-rate',{instId:b+'-USDT-SWAP'},signal);hours=(Number(j.data[0].nextFundingTime)-Number(j.data[0].fundingTime))/3600000;break;}
 case 'BITGET':{const j=await json('https://api.bitget.com/api/v2/mix/market/current-fund-rate',{symbol:b+'USDT',productType:'USDT-FUTURES'},signal);hours=Number(j.data[0].fundingRateInterval);break;}
 case 'MEXC':{const j=await json('https://api.mexc.com/api/v1/contract/funding_rate/'+b+'_USDT',{},signal);hours=Number(j.data.collectCycle);break;}
 default:return null;}
 }catch(e){if(e.name==='AbortError')throw e;return null;}
 return Number.isFinite(hours)&&hours>0?{hours:Math.round(hours*100)/100,note}:null;}
let fundingSession = null;
const fundingCards = new Map();
const FUNDING_QUOTE_MS = 10000, CANDLE_REFRESH_MS=3000, FUNDING_REFRESH_MS = 60000;

function fundingSessionActive(session) {
  return Boolean(session) && fundingSession === session && session.id === run && !session.abort.signal.aborted;
}
function fundingError(error) {
  return error.name === 'TimeoutError' ? '15초 응답 제한 초과 · 네트워크 또는 거래소 접근 제한 확인 필요' : error.message || String(error);
}
function stopFundingUpdates() {
  if (!fundingSession) return;
  clearInterval(fundingSession.timer);
  clearInterval(fundingSession.quoteTimer);
  clearInterval(fundingSession.candleTimer);
  fundingSession.abort.abort();
  renderLiveFunding();
  $('fundingUpdateStatus').textContent = '자동 갱신 중지 · 다시 검색하면 재개';
}
function buildFundingCards() {
  for (const [ex, name] of FundingEngine.exchanges) {
    const card = document.createElement('div'); card.className = 'funding-card';
    const button = document.createElement('button'); button.type = 'button'; button.textContent = name;
    button.title = name + ' 정산 기록 차트로 전환';
    button.onclick = () => {
      if (!fundingSession) return;
      $('symbolInput').value = fundingSession.symbol;
      $('exchangeSelect').value = ex; loadData();
    };
    const value = document.createElement('strong');
    const note = document.createElement('span');
    card.append(button, value, note); $('fundingExchangeGrid').append(card);
    fundingCards.set(ex, {card, value, note});
  }
}
function renderLiveFunding(full=true) {
  if (!fundingLive) return;
  const session = fundingSession, entry = session?.entries.get(session.ex);
  if(full)fundingLive.setData(FundingEngine.liveSeriesData(all.slice(windowStart, windowEnd), session?.liveRows ?? []));
  else {const first=all[windowStart]?.time,last=all[windowEnd-1]?.time;for(const row of (session?.liveRows??[]).slice(-2)){if(row.time>=first&&row.time<=last&&TimeframeEngine.indexAt(all,row.time,loadedMarket.int)>=0)fundingLive.update({time:row.time,value:row.rate},row.time<last);}}
  const stale = Boolean(entry?.error || session?.abort.signal.aborted);
  fundingLive.applyOptions({color: stale ? '#94a3b8' : '#fbbf24', title: typeof fundingLiveTitle==='function' ? fundingLiveTitle(stale) : stale ? '이전값' : '현재'});
  studyPanels?.updateFundingLegend();
  schedule();
}
function fundingLegend() {
  const session = fundingSession, entry = session?.entries.get(session.ex), quote = entry?.quote;
  if (session?.ex === 'SPECIAL') return '자료 없음';
  if (!quote) return entry?.error ? '현재 조회 실패' : '현재 조회 중';
  const stale = entry.error || session.abort.signal.aborted;
  return `${stale ? '이전값' : '현재'} ${quote.rate > 0 ? '+' : ''}${quote.rate.toFixed(6)}% · 미정산`;
}
function renderFundingBoard() {
  const session = fundingSession;
  if (!session) return;
  // 달러·김프 차트: 펀딩비가 없으므로 안내만 보이고, 캔들 오류가 있으면 함께 알려 줍니다.
  if (session.ex === 'SPECIAL') {
    const m = globalThis.SpecialMarkets?.info(session.symbol);
    $('fundingSelected').textContent = (m ? m.name : '달러·김프 차트') + ' · 펀딩비·정산 자료 없음';
    $('fundingSettled').textContent = '최근 정산: 해당 없음';
    $('fundingMinimum').textContent = '수집 구간 최저: 해당 없음';
    $('fundingMinimumBtn').disabled = true;
    $('fundingApiError').textContent = session.candleError ? '캔들: ' + session.candleError : '';
    $('fundingApiError').hidden = !session.candleError;
    return;
  }
  const name = FundingEngine.exchanges.find(([ex]) => ex === session.ex)[1];
  const entry = session.entries.get(session.ex), quote = entry?.quote;
  const pct = value => (value > 0 ? '+' : '') + value.toFixed(6) + '%';
  let label = `${name} ${FundingEngine.contract(session.ex, session.symbol)} · 현재 표시율 `;
  label += quote ? pct(quote.rate) + (entry.error ? ' (이전 확인값·갱신 실패)' : '') : entry?.error ? '조회 실패' : '조회 중';
  if (quote) {label += quote.nextTime ? ` · 정산 예정 ${date(quote.nextTime)}` : ' · 정산 예정 시각 확인 불가'; label += ` · 확인 ${date(quote.timestamp ?? quote.fetchedAt)}`;}
  $('fundingSelected').textContent = label;
  const errors = [entry?.error && '현재값: ' + entry.error, session.historyError && '정산 이력: ' + session.historyError, session.candleError && '캔들: ' + session.candleError, session.chartError && '차트: ' + session.chartError].filter(Boolean);
  $('fundingApiError').textContent = errors.join(' · ');
  $('fundingApiError').hidden = errors.length === 0;
  const newest = session.latestRows.at(-1), collected = rates.at(-1);
  const settled = newest && (!collected || newest.time >= collected.time) ? newest : collected;
  $('fundingSettled').textContent = '최근 정산: ' + (settled ? pct(settled.rate) + ' · ' + date(settled.time) : session.historyError ? '조회 실패' : session.historyChecked ? '제공된 기록 없음' : '조회 중') + (session.historyError && settled ? ' · 최근 이력 갱신 실패' : '');
  const min = FundingEngine.minimum(rates);
  $('fundingMinimum').textContent = `수집 구간 최저: ${min ? pct(min.rate) + ' · ' + date(min.time) : '수집 중'} · ${rates.length.toLocaleString()}건` + (busy ? ' (수집 중)' : '') + (unmappedFunding.length ? ` · 캔들 미연결 ${unmappedFunding.length}건` : '');
  $('fundingMinimumBtn').disabled = !min || !all.length || unmappedFunding.some(row => row.time === min.time);
  let healthy = 0;
  for (const [ex, ui] of fundingCards) {
    const row = session.entries.get(ex), current = row?.quote;
    ui.card.classList.toggle('selected', ex === session.ex);
    ui.card.classList.toggle('stale', Boolean(row?.error));
    ui.value.textContent = current ? pct(current.rate) : row?.error ? '확인 불가' : '조회 중';
    ui.value.classList.toggle('negative', Boolean(current && current.rate < 0));
    ui.value.classList.toggle('positive', Boolean(current && current.rate > 0));
    ui.note.textContent = row?.error ? (current ? '이전 확인값 · ' : '') + row.error : current ? `조회 ${date(current.fetchedAt)}` : '공식 거래소 조회 중';
    ui.card.title = row?.error ?? (current ? `${current.symbol} · ${current.nextTime ? '정산 예정 ' + date(current.nextTime) : '정산 시각 확인 불가'}${current.hours ? ' · ' + current.hours + '시간 주기' : ''}` : '');
    if (current && !row.error) healthy++;
  }
  if (!session.abort.signal.aborted) $('fundingUpdateStatus').textContent = `현재값 ${healthy}/6곳 확인 · ${globalThis.ChartWorkspace?.isMulti()?'현재값 20초 / 캔들 약 9초':'현재값 10초 / 캔들 3초'} / 정산 이력 60초마다 요청${session.pending || session.quotePending.size ? ' · 갱신 중' : ''}`;
  studyPanels?.updateFundingLegend();
}
function startFundingUpdates(ex, symbol, interval, id) {
  stopFundingUpdates();
  const session = {ex, symbol, interval, id, abort: new AbortController(), entries: new Map(), quotePending: new Set(), liveRows: [], recentCandles: [], latestRows: [], historyChecked: false, historyError: null, candleError: null, pending: false, candlesPending: false};
  fundingSession = session;
  renderLiveFunding(); renderFundingBoard();
  void refreshOfficialCycle(session);
  void refreshFundingSession(session);
  session.quoteTimer = setInterval(() => {
    if (!document.hidden) void refreshFundingQuotes(session);
  }, FUNDING_QUOTE_MS);
  session.candleTimer=setInterval(()=>{if(!document.hidden)void refreshFundingCandles(session);},CANDLE_REFRESH_MS);
  session.timer = setInterval(() => {
    if (!document.hidden) void refreshFundingSession(session);
  }, FUNDING_REFRESH_MS);
}
function fundingRequestSignal(session) {
  return AbortSignal.any([session.abort.signal, AbortSignal.timeout(15000)]);
}
async function refreshOfficialCycle(session) {
 if(!fundingSessionActive(session)||session.cyclePending||(session.cycleCheckedAt&&Date.now()-session.cycleCheckedAt<60000))return;
 session.cyclePending=true;session.cycleCheckedAt=Date.now();
 try{const value=await fetchOfficialCycle(session.ex,session.symbol,fundingRequestSignal(session));if(!fundingSessionActive(session)||!value)return;if(!session.entries.get(session.ex)?.quote?.hours)officialCycle=value;updateCurrentCycleWindow();}
 catch(error){if(fundingSessionActive(session))session.cycleError=fundingError(error);}
 finally{session.cyclePending=false;}
}
async function refreshFundingQuotes(session) {
  if (!fundingSessionActive(session) || session.ex === 'SPECIAL') return;
  if(globalThis.ChartWorkspace?.isMulti()&&session.lastQuotePoll&&Date.now()-session.lastQuotePoll<15000)return;
  session.lastQuotePoll=Date.now();
  await Promise.all((globalThis.ChartWorkspace?.embedded?FundingEngine.exchanges.filter(([ex])=>ex===session.ex):FundingEngine.exchanges).map(async ([ex]) => {
    if (session.quotePending.has(ex)) return;
    session.quotePending.add(ex);
    try {
      const request = FundingEngine.currentRequest(ex, session.symbol);
      const result = await json(request.url, request.params, fundingRequestSignal(session));
      const quote = FundingEngine.normalizeCurrent(ex, result, session.symbol, result.__marketFetchedAt ?? Date.now());
      if (!fundingSessionActive(session)) return;
      session.entries.set(ex, {quote, error: null});
      if (ex === session.ex) {
        session.liveRows = FundingEngine.observeCurrent(session.liveRows, quote, duration[session.interval],time=>TimeframeEngine.start(time,session.interval));
        if (quote.hours) officialCycle = {hours: quote.hours, note: ''};
        else void refreshOfficialCycle(session);
        renderLiveFunding(false);
        updateCurrentCycleWindow();
        if (all.length && all.at(-1).time < session.liveRows.at(-1).time) void refreshFundingCandles(session);
      }
    } catch (error) {
      if (!fundingSessionActive(session)) return;
      session.entries.set(ex, {quote: session.entries.get(ex)?.quote ?? null, error: fundingError(error)});
      if (ex === session.ex) renderLiveFunding(false);
    } finally {
      session.quotePending.delete(ex);
      if (fundingSessionActive(session)) renderFundingBoard();
    }
  }));
}
function sameRates(a,b){return a.length===b.length&&a.every((row,i)=>row.time===b[i].time&&row.rate===b[i].rate&&(row.intervalHours??null)===(b[i].intervalHours??null)&&(row.intervalSource??null)===(b[i].intervalSource??null));}
function renderFundingStudies(){
 const part=all.slice(windowStart,windowEnd);if(!part.length)return;const {warn,ext}=thresholds();
 funding?.setData(part.map(c=>{const f=mapped.get(c.time);return f?{time:c.time,value:f.rate,color:f.rate<=ext?'#a855f7':f.rate<=warn?'#ef4444':'#3b82f6'}:{time:c.time};}));
 renderCycles(part);renderSignalMarkers(part);schedule();
}
function updateCurrentCycleWindow(){
 if(!all.length)return;
 const part=all.slice(windowStart,windowEnd),period=currentCyclePeriod();if(!period)return;
 for(const c of part){if(TimeframeEngine.end(c.time,loadedMarket.int)<=period.start||c.time>=period.end)continue;
  const value=ChartData.withCurrentCycle(cycleValues.get(c.time),period);cycleValues.set(c.time,value);
  cycleFast[lowerBound(all,c.time)]=value.hours<8?Math.round(value.hours):0;
  settlementCycle?.update({time:c.time,value:value.hours,color:cycleColor(value.hours)},c.time<part.at(-1).time);
 }updateCycleBadge();schedule();
}
function refreshFundingChart(session, recentCandles = []) {
 if(!fundingSessionActive(session)||!all.length)return;
 if(changingWindow){requestAnimationFrame(()=>refreshFundingChart(session,recentCandles));return;}
 const view=captureChartView(),previous=all,oldEnd=windowEnd,oldLast=all[oldEnd-1]?.time;
 const merged=ChartData.mergeLive(all,recentCandles,duration[session.interval],Date.now()/1000,time=>TimeframeEngine.end(time,session.interval));all=merged.bars;
 if(!merged.changed.length&&studyPanels?.cacheBars===previous)studyPanels.cacheBars=all;
 const nextRates=FundingEngine.merge(rates,session.latestRows.filter(row=>row.time>=all[0].time));
 const rateChanged=!sameRates(rates,nextRates),cycleContextChanged=session.cycleContextChanged===true;rates=nextRates;session.cycleContextChanged=false;
 if(rateChanged||cycleContextChanged)rebuild();
 if(cycleFast.length!==all.length){const next=new Uint8Array(all.length);next.set(cycleFast.subarray(0,all.length));cycleFast=next;}
 // Keep the study cache current even while the user is looking at the past.
 // Returning to the latest bars can then render immediately, without waiting for another quote.
 if(merged.changed.length){
   if(studyPanels?.cache)studyPanels.ensureCache(previous,lowerBound(all,merged.changed[0].time));
   for(const c of merged.changed){const cycle=liveCycleValue(c);if(cycle)cycleValues.set(c.time,cycle);cycleFast[lowerBound(all,c.time)]=cycle&&cycle.hours<8?Math.round(cycle.hours):0;}
 }
 const visibleChanged=merged.changed.some(c=>c.time>=all[windowStart].time&&c.time<=oldLast);
 const tail=oldEnd===previous.length&&merged.changed.every(c=>c.time>=oldLast-duration[session.interval]*125&&(c.time>=oldLast||previous[lowerBound(previous,c.time)]?.time===c.time))&&all.length-windowStart<=WINDOW+200;
 if(merged.changed.length&&tail){
   // All pane updates occur synchronously in one browser task, before its next paint.
   windowEnd=all.length;
   const liveValues=new Map(session.liveRows.map(row=>[row.time,row.rate])),{warn,ext}=thresholds();
   for(const c of merged.changed.sort((a,b)=>a.time-b.time)){
     if(c.time<all[windowStart].time)continue;const historical=c.time<oldLast;
     candles.update({time:c.time,open:c.open,high:c.high,low:c.low,close:c.close},historical);
     volume?.update({time:c.time,value:c.volume,color:c.close>=c.open?'#22c55e80':'#ef444480'},historical);
     const f=mapped.get(c.time);funding?.update(f?{time:c.time,value:f.rate,color:f.rate<=ext?'#a855f7':f.rate<=warn?'#ef4444':'#3b82f6'}:{time:c.time},historical);
     fundingLive?.update(liveValues.has(c.time)?{time:c.time,value:liveValues.get(c.time)}:{time:c.time},historical);
     const cycle=liveCycleValue(c);if(cycle)cycleValues.set(c.time,cycle);
     settlementCycle?.update(cycle?{time:c.time,value:cycle.hours,color:cycleColor(cycle.hours)}:{time:c.time},historical);
   }
   const from=lowerBound(all,merged.changed[0].time);
   studyPanels?.updateLive(merged.changed,previous,from,oldLast);
   if(cycleFast.length!==all.length){const next=new Uint8Array(all.length);next.set(cycleFast);cycleFast=next;}
   for(const c of merged.changed){const v=cycleValues.get(c.time);cycleFast[lowerBound(all,c.time)]=v&&v.hours<8?Math.round(v.hours):0;}
   const appended=all.length-previous.length;
   if(appended&&view?.followLatest){const scale=chart.timeScale(),range=scale.getVisibleLogicalRange();if(range)scale.setVisibleLogicalRange({from:range.from+appended,to:range.to+appended});}
   $('historyPosition').max=all.length-1;$('historyInfo').textContent=`${all.length.toLocaleString()}봉 · 화면 구간 ${date(all[windowStart].time)} ~ ${date(all.at(-1).time)}`;
 }else if(merged.changed.length&&visibleChanged){rebuild();restoreChartView(view,false);}
 if(rateChanged||cycleContextChanged)renderFundingStudies();
 schedule();
}
async function refreshFundingCandles(session) {
  if (!fundingSessionActive(session) || !all.length || session.candlesPending) return;
  if(globalThis.ChartWorkspace?.isMulti()&&session.lastCandlePoll&&Date.now()-session.lastCandlePoll<8000)return;
  session.lastCandlePoll=Date.now();
  session.candlesPending = true;
  try {
    const rows = await candlePage(session.ex, session.symbol, session.interval, Date.now(), fundingRequestSignal(session), true);
    if (!fundingSessionActive(session)) return;
    session.recentCandles = uniqueSorted([...session.recentCandles, ...rows]).slice(-100);
    refreshFundingChart(session, rows);
    session.candleError = null; session.chartError = null;
  } catch (error) {
    if (fundingSessionActive(session)) session.candleError = fundingError(error);
  } finally {
    session.candlesPending = false;
    if (fundingSessionActive(session)) renderFundingBoard();
  }
}
async function refreshFundingSession(session) {
  if (!fundingSessionActive(session) || session.pending) return;
  session.pending = true;
  renderFundingBoard();
  try {
    await Promise.all([refreshFundingQuotes(session), refreshFundingCandles(session), (async () => {
      try {
        const rows = await fundingPage(session.ex, session.symbol, undefined, 1, fundingRequestSignal(session));
        if (!fundingSessionActive(session)) return;
        session.cycleContextChanged=!sameRates(session.latestRows,rows);session.latestRows = rows; session.historyChecked = true; session.historyError = null;
        refreshFundingChart(session);
        session.chartError = null;
      } catch (error) {
        if (fundingSessionActive(session)) session.historyError = fundingError(error);
      }
      if (fundingSessionActive(session)) renderFundingBoard();
    })()]);
  } finally {
    session.pending = false;
    if (fundingSessionActive(session)) renderFundingBoard();
  }
}
function focusMinimumFunding() {
  const min = FundingEngine.minimum(rates);
  if (!min) return;
  const index = lowerBound(all, min.time + 1) - 1, bar = all[index];
  if (!bar || min.time >= TimeframeEngine.end(bar.time,fundingSession.interval)) return status('해당 정산 시각의 캔들 기록이 없어 이동할 수 없습니다.', true);
  focusSignal({time: bar.time, eventTime: min.time, rate: min.rate}, $('fundingMinimumBtn'));
}

function captureChartView(){
 if(chartDateFocus?.id===run)return {...chartDateFocus,followLatest:false};
 const scale=chart.timeScale(),range=scale.getVisibleLogicalRange();if(!range||!all.length)return null;
 const middle=windowStart+(range.from+range.to)/2,index=Math.max(0,Math.min(all.length-1,Math.round(middle)));
 const centerTime=scale.coordinateToTime?.(scale.width?.()/2);
 const time=Number.isFinite(centerTime)?Number(centerTime):all[index].time;
 const actual=Number.isFinite(centerTime)?Math.min(all.length-1,lowerBound(all,time)):index;
 // 트레이딩뷰처럼: 마지막(최신) 봉이 화면에 보이고 있으면 새 봉이 생길 때 화면도 함께 오른쪽으로 이동합니다.
 // (예전에는 처음 열 때의 오른쪽 여백보다 조금이라도 왼쪽이면 따라가지 않아 새 봉이 화면 밖으로 숨었습니다.)
 const lastLocal=all.length-1-windowStart;
 return {time,offset:Number.isFinite(centerTime)?middle-Math.round(middle):middle-index,span:range.to-range.from,rightGap:range.to-lastLocal,followLatest:windowEnd===all.length&&range.to>=lastLocal-.5};
}
async function settleChartView(id){
 await new Promise(resolve=>requestAnimationFrame(resolve));return id===run;
}
// [화면 확대·위치 기억] 새로고침해도 마지막으로 보던 확대 정도(보이는 봉 수)와 최신 봉 오른쪽 여백을 칸·타임프레임별로 기억합니다.
// 열 때는 트레이딩뷰처럼 최신 봉 쪽에서, 저장한 확대 정도로 엽니다. 과거를 보고 있었으면 확대 정도만 기억합니다.
const CHART_VIEW_KEY='funding-chart-view-v1';let chartViewSaveTimer=0;
// 저장할 때 "몇 분할·최대화·전체화면에서 본 모습인지"도 같이 적어, 다시 열 때 같은 모습의 값을 먼저 씁니다(없으면 마지막 값).
function viewPresentation(){try{return globalThis.ChartWorkspace?.presentationKey?.()||'1||';}catch{return '1||';}}
// [트레이딩뷰처럼] 캔들 폭은 타임프레임·분할과 상관없이 칸마다 하나('*'). 예전 타임프레임별 값은 '*'가 없을 때만 씁니다.
function savedChartView(int=loadedMarket?.int){const stored=cellRead(CHART_VIEW_KEY);const ok=v=>v&&(Number.isFinite(v.barSpacing)&&v.barSpacing>0||Number.isFinite(v.span)&&v.span>=5)?v:null;if(!stored||typeof stored!=='object')return null;return ok(stored['*'])||ok(stored[int]);}
function rememberChartView(){clearTimeout(chartViewSaveTimer);chartViewSaveTimer=setTimeout(()=>{
 if(!all.length||changingWindow||chartViewRestoring||layoutResizing||!loadedMarket?.int)return;const range=chart.timeScale().getVisibleLogicalRange();if(!range)return;const span=range.to-range.from;if(!(span>=5&&span<=5000))return;
 const lastLocal=all.length-1-windowStart,following=windowEnd===all.length&&range.to>=lastLocal-.5,saved=cellRead(CHART_VIEW_KEY),next=saved&&typeof saved==='object'?{...saved}:{};
 const prev=next[loadedMarket.int]||{};const width=chart.timeScale().width();next[loadedMarket.int]={span:+span.toFixed(2),barSpacing:Number.isFinite(chart.timeScale().options().barSpacing)?+chart.timeScale().options().barSpacing.toFixed(3):width>0?+(width/(span+1)).toFixed(3):(prev.barSpacing??null),rightGap:following?+(range.to-lastLocal).toFixed(2):(Number.isFinite(prev.rightGap)?prev.rightGap:null)};next[loadedMarket.int+'@'+viewPresentation()]=next[loadedMarket.int];
 // 과거를 보던 중이면 그 날짜(왼쪽 끝)도 저장: 분할을 바꿔 칸이 다시 만들어져도(30분 안) 보던 날짜로 돌아옵니다.
 const leftIndex=Math.max(0,Math.min(all.length-1,windowStart+Math.round(range.from)));
 next['*']={...next[loadedMarket.int],barSpacing:Number.isFinite(desiredSpacing)&&desiredSpacing>0?+desiredSpacing.toFixed(3):next[loadedMarket.int].barSpacing,follow:following,leftTime:following?null:all[leftIndex].time,at:Date.now()};cellWrite(CHART_VIEW_KEY,next);},700);}
// 칸(iframe) 크기는 열린 뒤에 바뀔 수 있어 "봉 하나의 폭(px)"과 "최신 봉 오른쪽 여백(봉 수)"으로 되살립니다(창 크기가 달라도 같은 확대 정도).
let chartViewRestoring=false;
let timeframeCarry=null;
function captureTimeframeCarry(){
 const ts=chart.timeScale(),range=ts.getVisibleLogicalRange(),width=ts.width();if(!range||!(width>40))return null;
 const lastLocal=all.length-1-windowStart,follow=windowEnd===all.length&&range.to>=lastLocal-.5;
 const leftIndex=Math.max(0,Math.min(all.length-1,windowStart+Math.round(range.from)));
 return {follow,leftTime:all[leftIndex].time,spacing:desiredSpacing??ts.options().barSpacing,rightGap:range.to-lastLocal,span:range.to-range.from,width};
}
// 과거를 보던 중 타임프레임을 바꾼 경우: 날짜 이동으로 그 근처를 받은 뒤, 왼쪽 끝을 보던 날짜에 맞추고 캔들 폭을 그대로 둡니다.
function applyTimeframeCarry(carry){
 if(!all.length)return;const ts=chart.timeScale(),width=ts.width()||carry.width,spacing=Math.max(.5,Math.min(80,carry.spacing)),bars=Math.max(5,width/spacing-1);
 let left=Math.max(0,Math.min(all.length-1,lowerBound(all,carry.leftTime)));if(left>0&&all[left].time>carry.leftTime)left--;/* 그 시각이 들어 있는 봉부터 */
 const center=Math.min(all.length-1,Math.round(left+bars/2));
 renderWindow(center,false,bars);const from=left-windowStart;ts.applyOptions({barSpacing:spacing});ts.setVisibleLogicalRange({from,to:from+bars});
 desiredSpacing=spacing;appliedSpacing=ts.options().barSpacing;chartDateFocus={id:run,time:all[center].time,span:bars,carry:true,leftTime:carry.leftTime};
}
function openSavedChartView(){const carry=timeframeCarry?.id===run&&timeframeCarry.follow?timeframeCarry:null;const v=carry?{barSpacing:carry.spacing,rightGap:carry.rightGap,span:carry.span}:savedChartView();renderWindow(all.length-1);/* 새로 연 차트: 이전 칸 모습 기억은 버림(저장값이 기준) */try{layoutViews.clear();}catch{}if(!v)return;chartViewRestoring=true;
 // 분할 칸은 처음에 폭이 0이거나 크기가 바뀌는 중일 수 있어, 폭이 자리 잡은 뒤(두 번 연속 같은 폭) 되살립니다. 그동안은 저장하지 않습니다.
 const ts=chart.timeScale(),started=performance.now();let lastWidth=-1;
 const apply=()=>{const width=ts.width();if((width<40||width!==lastWidth)&&performance.now()-started<5000){lastWidth=width;requestAnimationFrame(apply);return;}
  const spacing=Number.isFinite(v.barSpacing)&&v.barSpacing>0?v.barSpacing:(width>0?width/(v.span+1):null);if(spacing){ts.applyOptions({barSpacing:Math.max(.5,Math.min(80,spacing))});desiredSpacing=spacing;appliedSpacing=ts.options().barSpacing;}
  const gap=Number.isFinite(v.rightGap)?Math.min(20,v.rightGap):null;/* 최신 봉 오른쪽 빈칸은 최대 20봉 */if(gap!==null){latestOffset=gap;ts.scrollToPosition(Math.max(-5000,Math.min(500,gap)),false);}
  requestAnimationFrame(()=>requestAnimationFrame(()=>{chartViewRestoring=false;try{layoutStableWidth=0;snapshotLayoutView();}catch{}
   if(!carry&&v.follow===false&&Number.isFinite(v.leftTime)&&Date.now()-(Number(v.at)||0)<1800000)void restoreSavedPosition(v,run);}));};
 requestAnimationFrame(apply);}
// 저장해 둔 '보던 날짜'로 조용히 이동(날짜 이동과 같은 방식, 안내선·문구 없음)
async function restoreSavedPosition(v,id){
 try{const int=loadedMarket?.int,step=duration[int];if(!step||id!==run)return;const ts=chart.timeScale(),width=ts.width(),spacing=Math.max(.5,Math.min(80,Number(v.barSpacing)||ts.options().barSpacing)),visible=Math.max(10,width/spacing);
  const target=Math.min(Math.floor(Date.now()/1000)-step,v.leftTime+Math.floor(visible/2)*step);
  await jumpToChartDate(target,controller?.signal||new AbortController().signal,int,{quiet:true});if(id!==run)return;applyTimeframeCarry({leftTime:v.leftTime,spacing,width});
 }catch(error){if(error?.name!=='AbortError')console.warn('보던 날짜로 돌아가지 못했습니다',error);}
}
// [분할 수를 바꿨다 돌아와도 칸 화면 그대로] 칸이 좁아지면(예: 4→10분할) 봉 폭이 최소값(0.5px)에 걸려 보이는 봉 수가 줄고,
// 다시 넓어져도 그 줄어든 값이 남아 확대 정도·위치가 달라졌습니다. 그래서 칸마다 "분할 수·최대화·전체화면" 조합별로
// 보이는 봉 수와 최신 봉 기준 위치를 기억해 두고, 폭이 바뀐 뒤 자리 잡으면 그 조합의 값(처음이면 바뀌기 직전 값)으로 되돌립니다.
// 폭이 바뀌는 동안(0.35초)은 저장하지 않아, 좁은 칸에서 줄어든 값이 원래 값을 덮어쓰지 않습니다.
const layoutViews=new Map();let layoutResizing=false,layoutStableWidth=0,layoutSettleTimer=0,desiredSpacing=null,appliedSpacing=null;
function layoutMarketKey(){return loadedMarket?loadedMarket.ex+'|'+loadedMarket.symbol+'|'+loadedMarket.int:'';}
function startLayoutResize(){layoutResizing=true;clearTimeout(chartViewSaveTimer);clearTimeout(layoutSettleTimer);layoutSettleTimer=setTimeout(settleLayoutResize,350);}
function snapshotLayoutView(){
 const ts=chart.timeScale(),width=ts.width();if(!(width>40))return;
 if(layoutStableWidth&&Math.abs(width-layoutStableWidth)>1){startLayoutResize();return;}
 if(layoutResizing||chartViewRestoring||changingWindow||!all.length||!loadedMarket)return;
 const r=ts.getVisibleLogicalRange();if(!r||!(r.to-r.from>=2))return;layoutStableWidth=width;
 // 사용자가 확대·축소한 캔들 폭(좁은 칸에서 최소 폭에 걸려 줄어든 값은 사용자 값이 아님)
 const bs=ts.options().barSpacing;if(appliedSpacing===null||Math.abs(bs-appliedSpacing)>1e-3)desiredSpacing=bs;appliedSpacing=bs;
 const key=viewPresentation(),snap={key,market:layoutMarketKey(),span:r.to-r.from,spacing:desiredSpacing??bs,pos:ts.scrollPosition(),windowStart,windowEnd,total:all.length};layoutViews.set(key,snap);layoutViews.set('@last',snap);
}
function settleLayoutResize(){
 const ts=chart.timeScale(),width=ts.width();
 if(width>40&&Math.abs(width-layoutStableWidth)>1&&layoutStableWidth&&layoutSettleTimer&&performance.now()-(settleLayoutResize.started??=performance.now())<3000&&settleLayoutResize.lastWidth!==width){settleLayoutResize.lastWidth=width;layoutSettleTimer=setTimeout(settleLayoutResize,150);return;}
 settleLayoutResize.started=undefined;settleLayoutResize.lastWidth=undefined;layoutSettleTimer=0;
 // [트레이딩뷰처럼] 칸 크기가 바뀌어도 캔들 폭(사용자가 정한 확대)과 오른쪽 끝 위치는 그대로, 보이는 캔들 수만 달라집니다.
 // 좁은 칸에서 최소 폭(0.5px)에 걸렸다가 다시 넓어지면 원래 캔들 폭으로 돌아갑니다.
 const before=layoutViews.get('@last'),market=layoutMarketKey();
 const target=before&&before.market===market&&before.windowStart===windowStart&&Math.abs(before.total-all.length)<=3?before:null;
 if(target&&width>40&&!changingWindow&&!chartViewRestoring){
  const spacing=Math.max(.5,Math.min(80,desiredSpacing??target.spacing));ts.applyOptions({barSpacing:spacing});ts.scrollToPosition(Math.max(-5000,Math.min(500,target.pos)),false);
 }
 layoutStableWidth=width>40?width:layoutStableWidth;
 requestAnimationFrame(()=>requestAnimationFrame(()=>{appliedSpacing=ts.options().barSpacing;layoutResizing=false;snapshotLayoutView();rememberChartView();}));
}
// 차트 칸의 바깥 폭이 바뀌면(차트 내부 폭은 한 박자 늦게 바뀜) 바로 '크기 바뀌는 중'으로 표시합니다.
let layoutBoxWidth=0;try{new ResizeObserver(entries=>{const w=Math.round(entries.at(-1)?.contentRect?.width||0);if(w>0&&layoutBoxWidth&&Math.abs(w-layoutBoxWidth)>1&&layoutStableWidth)startLayoutResize();if(w>0)layoutBoxWidth=w;}).observe($('unified-chart'));}catch{}
try{chart.timeScale().subscribeVisibleLogicalRangeChange?.(()=>snapshotLayoutView());}catch{}
try{chart.timeScale().subscribeVisibleLogicalRangeChange?.(()=>rememberChartView());}catch{}
function restoreChartView(view,focus=true){
 if(!all.length)return;
 if(view?.followLatest&&Number.isFinite(view.rightGap)&&Number.isFinite(view.span)){const last=all.length-1,to=last+view.rightGap;renderWindow(last,focus,view.span,{from:to-view.span,to});return;}
 const index=!view||view.followLatest?all.length-1:Math.max(0,Math.min(all.length-1,lowerBound(all,view.time))),span=view?.span??240;
 const center=index+(view?.offset??0);
 renderWindow(index,focus,span,focus?null:{from:center-span/2,to:center+span/2});
}
async function commitHistoryRows(rows,id){
 if(id!==run||!rows.length)return false;
 while(changingWindow){if(!await settleChartView(id))return false;}
 const view=captureChartView(),before=all.length;
 all=ChartData.mergeHistory(all,rows);if(all.length===before)return false;
 rebuild();restoreChartView(view,false);await settleChartView(id);return id===run;
}
async function requestChartHistory(request){
 const market=loadedMarket,state=historyState;
 if(!market||state.id!==run)return;const key=String(request.end);
 if(state.pending.has(key)||state.exhausted.has(key))return;
 state.pending.add(key);$('historyLoading').hidden=false;$('historyLoading').textContent='해당 구간 불러오는 중…';
 const {ex,symbol,int,id}=market,signal=AbortSignal.any([navigationController.signal,AbortSignal.timeout(20000)]);
 try{
   const buffered=state.buffer.filter(page=>page[0].time<=request.to&&page.at(-1).time>=request.from)
     .flatMap(page=>page.filter(c=>c.time>=request.from&&c.time<=request.to&&c.time*1000<=request.end));
   const rows=buffered.length?uniqueSorted(buffered):await candlePage(ex,symbol,int,request.end,signal,request.direction==='newer');
   signal.throwIfAborted();if(id!==run)return;
   const useful=rows.filter(c=>c.time>=request.from&&c.time<=request.to&&c.time*1000<=request.end);
   if(!await commitHistoryRows(useful,id)){state.exhausted.add(key);/* 환율은 주말·휴일 자료가 원래 없어 빈 구간이 정상입니다(오류 문구 생략). */if(!useful.length&&ex!=='SPECIAL')status('이 구간의 추가 캔들 기록을 거래소가 제공하지 않습니다.');return;}
   // Fetch the corresponding settlements as well; prices do not wait for them.
   const cursor=ex==='BINANCE'?useful[0].time*1000:TimeframeEngine.end(useful.at(-1).time,int)*1000;
   try{const history=await fundingPage(ex,symbol,cursor,1,signal);signal.throwIfAborted();if(id!==run)return;
     const merged=FundingEngine.merge(rates,history.filter(r=>r.time>=TimeframeEngine.shift(useful[0].time,int,-1)&&r.time<TimeframeEngine.end(useful.at(-1).time,int)));
     if(!sameRates(rates,merged)){rates=merged;rebuild();renderFundingStudies();}
   }catch(error){if(error.name!=='AbortError'&&id===run)status('캔들 이동 완료 · 해당 구간 정산 이력 조회 실패: '+fundingError(error),true);}
 }catch(error){if(error.name!=='AbortError'&&id===run){status('과거 구간 조회 실패: '+fundingError(error),true);state.exhausted.add(key);setTimeout(()=>state.exhausted.delete(key),15000);}}
 finally{state.pending.delete(key);if(id===run){$('historyLoading').hidden=!state.pending.size&&!state.fundingPending;scheduleVisibleHistory();}}
}
async function requestVisibleFunding(absolute){
 const market=loadedMarket,state=historyState;if(!market||state.id!==run||!all.length)return;
 const first=all[Math.max(0,Math.min(all.length-1,Math.floor(absolute.from)-1))],last=all[Math.max(0,Math.min(all.length-1,Math.ceil(absolute.to)+1))];
 const {ex,symbol,int,id}=market,from=first.time,to=TimeframeEngine.end(last.time,int),key=from+':'+to;
 state.fundingHistory??=FundingHistory.create({page:fundingPage});
 if(state.fundingHistory.covers(ex,symbol,from,to)||(state.fundingPending&&state.fundingRangeKey===key)||(state.fundingRangeKey===key&&state.fundingRetryAt>Date.now()))return;
 state.fundingAbort?.abort();state.fundingAbort=new AbortController();state.fundingPending=true;state.fundingRangeKey=key;
 const signal=AbortSignal.any([state.fundingAbort.signal,navigationController.signal]);let changed=false,lastRender=0;
 $('historyLoading').hidden=false;$('historyLoading').textContent='보이는 날짜의 정산 이력 불러오는 중…';
 const flush=()=>{if(!changed||id!==run||signal.aborted)return;changed=false;lastRender=Date.now();rebuild();renderFundingStudies();};
 try{await state.fundingHistory.load(ex,symbol,{from,to,signal,onPage:rows=>{
   if(id!==run||signal.aborted)return;const split=FundingHistory.partition(FundingEngine.merge(state.cycleNeighbors||[],rows),all[0].time,TimeframeEngine.end(all.at(-1).time,int));
   const neighborsChanged=!sameRates(state.cycleNeighbors||[],split.neighbors);state.cycleNeighbors=split.neighbors;const merged=FundingEngine.merge(rates,split.inside);if(neighborsChanged||!sameRates(rates,merged)){rates=merged;changed=true;if(Date.now()-lastRender>=250)flush();}
  }});flush();
 }catch(error){flush();if(error.name!=='AbortError'&&id===run){state.fundingRetryAt=Date.now()+15000;status('가격 차트는 표시 중 · 해당 날짜의 정산 이력 조회 실패: '+fundingError(error),true);}}
 finally{if(state.fundingRangeKey===key){state.fundingPending=false;if(id===run)$('historyLoading').hidden=!state.pending.size;}}
}
function scheduleVisibleHistory(){
 clearTimeout(navTimer);navTimer=setTimeout(()=>{
   if(changingWindow||!all.length)return;const range=chart.timeScale().getVisibleLogicalRange();if(!range)return;
   const absolute={from:range.from+windowStart,to:range.to+windowStart},middle=(absolute.from+absolute.to)/2;
   if(((range.from<80&&windowStart>0)||(range.to>windowEnd-windowStart-80&&windowEnd<all.length))&&windowStartFor(middle)!==windowStart){renderWindow(middle,false,240,absolute);return;}
   void requestVisibleFunding(absolute);
   for(const request of ChartData.historyRequests(all,absolute,duration[loadedMarket.int],Date.now()/1000,{start:t=>TimeframeEngine.start(t,loadedMarket.int),end:t=>TimeframeEngine.end(t,loadedMarket.int),shift:(t,n)=>TimeframeEngine.shift(t,loadedMarket.int,n)}))void requestChartHistory(request);
 },180);
}
async function jumpToChartDate(target,signal,interval=loadedMarket?.int,jumpOptions={}){const quiet=!!jumpOptions?.quiet;
 if(!duration[interval])throw Error('지원하지 않는 타임프레임입니다.');
 if(loadedMarket&&interval!==loadedMarket.int){await loadData({dateTarget:target,timeframe:interval,signal});return;}
 if(!loadedMarket)throw Error('먼저 코인과 거래소를 선택하세요.');
 const market=loadedMarket,{ex,symbol,int,id}=market;
 const requestSignal=AbortSignal.any([signal,navigationController.signal]);
 requestSignal.throwIfAborted();
 const span=Math.max(60,Math.min(180,chart.timeScale().getVisibleLogicalRange()?.to-chart.timeScale().getVisibleLogicalRange()?.from||180));
 let index=TimeframeEngine.indexAt(all,target,int);
 if(index>=0){chartDateFocus={id,time:target,span};selectedSignal=null;clearRuler();renderWindow(index,true,span);if(!quiet){showLocationGuide(all[index].time,'date');status('날짜 이동 완료 · '+date(target));}return;}
 const end=Math.min(Date.now(),Math.floor(TimeframeEngine.shift(target,int,Math.ceil(span/2)+10)*1000));
 const cursor=ex==='BINANCE'?Math.max(0,(target-3*86400)*1000):end;
 const [candlesResult,historyResult]=await Promise.allSettled([
   TimeframeEngine.dateWindow((edge,abort)=>candlePage(ex,symbol,int,edge,abort),target,int,span,requestSignal),
   fundingPage(ex,symbol,cursor,1,requestSignal)
 ]);
 requestSignal.throwIfAborted();if(id!==run||market!==loadedMarket)throw new DOMException('차트가 변경됐습니다.','AbortError');
 if(candlesResult.status==='rejected')throw candlesResult.reason;
 const rows=candlesResult.value;
 if(!rows.length)throw Error('해당 날짜의 '+$('intervalSelect').selectedOptions[0].text+' 기록을 거래소가 제공하지 않습니다. 상장일·보관 범위를 확인하세요.');
 chartDateFocus={id,time:target,span};all=uniqueSorted([...all,...rows]);
 if(historyResult.status==='fulfilled')rates=FundingEngine.merge(rates,historyResult.value.filter(row=>row.time>=rows[0].time&&row.time<TimeframeEngine.end(rows.at(-1).time,int)));
 rebuild();index=TimeframeEngine.indexAt(all,target,int);selectedSignal=null;clearRuler();renderWindow(index,true,span);if(!quiet)showLocationGuide(all[index].time,'date');
 $('coverage').textContent='날짜 조회: '+date(target)+' · 주변 캔들 '+date(rows[0].time)+' ~ '+date(rows.at(-1).time)+' · 거래소가 제공하는 실제 기록. 정산 기록이 없는 구간은 공백입니다.'+(historyResult.status==='rejected'?' · 이 구간의 정산 기록 조회 실패: '+fundingError(historyResult.reason):'');
 status(quiet?'타임프레임 변경 · 보던 날짜 유지 · '+date(target):'날짜 이동 완료 · '+date(target));
}

let lastRealExchange='BINANCE',lastRealSymbol='';
// 상태 문구에 보일 이름: 달러·김프 차트는 'SPECIAL USDTKRW' 대신 '업비트 USDT/KRW'처럼.
function marketName(ex,symbol){if(ex==='SPECIAL'){const m=globalThis.SpecialMarkets?.info(symbol);return m?(m.id==='USDKRW'?'원·달러 환율':m.id==='KIMCHI'?'김치 프리미엄':'업비트 USDT/KRW'):symbol;}return ex+' '+symbol;}
// [달러·김프 차트 열기] 다른 화면(분할 칸)에서도 부를 수 있게 이 차트의 정보와 여는 함수를 내보냅니다.
globalThis.chartMarketInfo=()=>loadedMarket?{ex:loadedMarket.ex,symbol:loadedMarket.symbol,int:loadedMarket.int,label:chartSymbolLabel?.textContent||loadedMarket.symbol,interval:$('intervalSelect')?.selectedOptions[0]?.text||loadedMarket.int}:null;
globalThis.openSpecialChart=symbol=>{if(!globalThis.SpecialMarkets?.has(symbol))return false;const sel=$('exchangeSelect');if(sel.value!=='SPECIAL'){lastRealExchange=sel.value||lastRealExchange;lastRealSymbol=loadedMarket?.symbol||$('symbolInput').value.trim().toUpperCase();}
 sel.value='SPECIAL';$('symbolInput').value=symbol;void loadData().catch(error=>{if(error?.name!=='AbortError')status(error.message,true);});return true;};
// 위쪽 달러 시세(환율·USDT·김프)를 누르면: 지금 선택된 칸을 알려 주고 그 칸에 차트를 열지 묻습니다.
globalThis.openRateChartDialog=kind=>{
 const symbol={forex:'USDKRW',usdt:'USDTKRW',kimchi:'KIMCHI'}[kind];if(!symbol||globalThis.ChartWorkspace?.embedded)return;
 const market=SpecialMarkets.info(symbol);let target=globalThis,cell=1;
 try{const win=globalThis.ChartWorkspace?.activeWindow?.();if(win&&win.openSpecialChart){target=win;cell=Number(new URLSearchParams(win.location.search).get('cell'))+1||1;}}catch{}
 let current=null;try{current=target.chartMarketInfo?.();}catch{}
 let dialog=document.getElementById('rateChartDialog');
 if(!dialog){dialog=document.createElement('dialog');dialog.id='rateChartDialog';dialog.className='rate-chart-dialog';dialog.setAttribute('aria-labelledby','rateChartTitle');
  dialog.innerHTML='<form method="dialog"><h2 id="rateChartTitle"></h2><p class="rate-chart-target"></p><ul class="rate-chart-notes"></ul><div class="rate-chart-actions"><button type="button" value="cancel" class="secondary" data-rate-cancel>취소</button><button type="submit" value="open" data-rate-open>열기</button></div></form>';
  dialog.querySelector('[data-rate-cancel]').onclick=()=>dialog.close('cancel');dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close('cancel');});}
 const host=document.fullscreenElement||document.body;if(dialog.parentElement!==host)host.append(dialog);
 dialog.querySelector('#rateChartTitle').textContent=market.name+' 차트를 열까요?';
 dialog.querySelector('.rate-chart-target').textContent='열 곳: '+cell+'번 칸'+(current?' · 지금 '+(current.ex==='SPECIAL'?current.label:String(current.symbol).replace(/USDT$/,''))+' '+current.interval:'');
 const notes=[market.daily?'원·달러 환율은 하루 단위 자료라 일봉으로 열리고, 오늘 봉은 실시간 환율로 움직입니다.':market.id==='KIMCHI'?'업비트 USDT 캔들마다 김프(%)를 계산합니다. 과거 환율은 하루 단위라 분봉의 과거 김프는 그날 환율 기준 근사값이고, 지금 값은 실시간 환율로 계산합니다.':'업비트 KRW-USDT 캔들을 실시간으로 보여 줍니다.','이 차트에는 펀딩비·정산 주기 자료가 없어 그 패널은 비어 있습니다. 거래량·RSI·볼린저 밴드·그리기는 그대로 쓸 수 있습니다.','칸 위쪽 이름을 눌러 다른 코인을 고르거나 거래소를 바꾸면 원래 코인 차트로 돌아갑니다.'];
 const list=dialog.querySelector('.rate-chart-notes');list.replaceChildren(...notes.map(t=>{const li=document.createElement('li');li.textContent=t;return li;}));
 dialog.onclose=()=>{if(dialog.returnValue==='open'){try{target.openSpecialChart(symbol);}catch(error){status('차트를 열지 못했습니다: '+error.message,true);}}};
 dialog.returnValue='';dialog.showModal();dialog.querySelector('[data-rate-open]').focus();
};
async function loadData(options={}){let dateTarget=Number.isFinite(options.dateTarget)?options.dateTarget:null;if(options.timeframe&&duration[options.timeframe])$('intervalSelect').value=options.timeframe;try{thresholds();}catch(e){if(dateTarget!==null)throw e;return status(e.message,true);}let symbol=$('symbolInput').value.trim().toUpperCase();if(!/^[A-Z0-9_-]+$/.test(symbol)){if(dateTarget!==null)throw Error('유효한 심볼을 입력하세요.');return status('유효한 심볼을 입력하세요.',true);}
 // [달러·김프 차트] 특별 차트 심볼이면 거래소를 'SPECIAL'로, 일반 코인으로 돌아오면 마지막 거래소로 되돌립니다.
 {const sel=$('exchangeSelect');let special=globalThis.SpecialMarkets?.has(symbol);
  // 달러·김프 차트를 보다가 거래소를 직접 바꾸면 마지막으로 보던 코인으로 돌아갑니다.
  if(special&&sel.value&&sel.value!=='SPECIAL'&&lastRealSymbol){symbol=lastRealSymbol;$('symbolInput').value=symbol;special=false;}
  if(special){if(sel.value!=='SPECIAL'){lastRealExchange=sel.value||lastRealExchange;sel.value='SPECIAL';}const fixed=SpecialMarkets.intervalFor(symbol,$('intervalSelect').value);if(fixed!==$('intervalSelect').value){$('intervalSelect').value=fixed;status('원·달러 환율은 하루 단위 자료라 일봉으로 엽니다.');}}else{if(sel.value==='SPECIAL'||!sel.value)sel.value=lastRealExchange||'BINANCE';lastRealExchange=sel.value;lastRealSymbol=symbol;}}
 // [트레이딩뷰처럼 타임프레임 바꾸기] 같은 코인에서 타임프레임만 바꾸면 캔들 폭은 그대로, 최신을 보고 있었으면 최신 그대로,
 // 과거를 보고 있었으면 그 날짜(왼쪽 끝)를 그대로 보여 줍니다.
 timeframeCarry=null;
 if(dateTarget===null&&loadedMarket&&all.length&&loadedMarket.ex===$('exchangeSelect').value&&loadedMarket.symbol===symbol&&loadedMarket.int!==$('intervalSelect').value){try{timeframeCarry=captureTimeframeCarry();
  // 이어서 타임프레임을 또 바꾸면(그 사이 차트를 움직이지 않았으면) 처음 보던 날짜를 계속 기준으로(큰 봉에서 오른쪽이 비어 최신처럼 보여도)
  if(timeframeCarry&&chartDateFocus?.carry&&chartDateFocus.id===run&&Number.isFinite(chartDateFocus.leftTime))timeframeCarry={...timeframeCarry,follow:false,leftTime:chartDateFocus.leftTime};}catch{}}
 if(timeframeCarry&&!timeframeCarry.follow&&duration[$('intervalSelect').value]){const visible=Math.max(10,timeframeCarry.width/timeframeCarry.spacing);dateTarget=Math.min(Math.floor(Date.now()/1000)-duration[$('intervalSelect').value],timeframeCarry.leftTime+Math.floor(visible/2)*duration[$('intervalSelect').value]);/* 미래 날짜로는 요청하지 않음 */timeframeCarry.quiet=true;}
 chartDateFocus=null;clearLocationGuide();if(dateTarget===null)dateNavigation?.cancel();navigationController?.abort();navigationController=new AbortController();controller?.abort();controller=new AbortController();const signal=controller.signal,id=++run,ex=$('exchangeSelect').value,int=$('intervalSelect').value;loadedMarket={ex,symbol,int,id};paneScaleReady='';if(typeof resetPriceAxisWidth==='function')resetPriceAxisWidth();if(timeframeCarry)timeframeCarry.id=id;globalThis.timeframeUndo?.record(loadedMarket);globalThis.ChartWorkspace?.marketChanged(loadedMarket);if(typeof renderChartChange==='function')renderChartChange();historyState={id,buffer:[],pending:new Set(),exhausted:new Set()};$('historyLoading').hidden=true;chartSymbolLabel.textContent=ex==='SPECIAL'?SpecialMarkets.info(symbol).label:FundingEngine.contract(ex,symbol);if(chartSymbolLabel.dataset)chartSymbolLabel.dataset.base=String(symbol).replace(/[-_]?USDT?$/i,'')||symbol;chartSymbolLabel.title=ex+' · '+chartSymbolLabel.textContent+' · '+$('intervalSelect').selectedOptions[0].text;busy=true;clearRuler();selectedSignal=null;for(const s of paneScaleSeries)resetCustomPriceRange(s);all=[];rates=[];signals=[];mapped.clear();strategySignals=[];signalFundingPage=0;candles.setData([]);volume?.setData([]);funding?.setData([]);settlementCycle?.setData([]);cycleMarkers?.setMarkers([]);studyPanels?.clearData();cycleHistory=[];cycleTransitions=[];cycleValues.clear();cycleFast=new Uint8Array(0);officialCycle=null;otherCycles=[];unmappedFunding=[];cycleCaption.textContent='정산 주기: 이력 수집 중';cycleBadge.hidden=true;markers.setMarkers([]);renderList();
 $('coverage').textContent='선택 거래소 USDT 무기한 선물 · 제공 가능한 이력 끝까지 수집 · 과거 구간은 날짜로 이동(Alt+G) 또는 하단 슬라이더로 이동 · 전체 이력은 계속 수집';
 status(`${typeof marketName==='function'?marketName(ex,symbol):ex+' '+symbol} · 과거 이력 수집 시작`);startFundingUpdates(ex,symbol,int,id);
 const context={ex,symbol,int,id,signal};
 if(dateTarget!==null){
  try{await jumpToChartDate(dateTarget,AbortSignal.any([signal,options.signal||signal]),int,{quiet:timeframeCarry?.id===id&&timeframeCarry.quiet});if(timeframeCarry?.id===id&&!timeframeCarry.follow)applyTimeframeCarry(timeframeCarry);}
  catch(error){if(id===run){busy=false;status('날짜 이동 실패: '+error.message,true);}throw error;}
  if(id!==run||signal.aborted)throw new DOMException('차트가 변경됐습니다.','AbortError');
  void collectMarketHistory(context).catch(error=>{if(id===run&&error.name!=='AbortError')status(error.message,true);});return;
 }
 return collectMarketHistory(context);
}
async function collectMarketHistory({ex,symbol,int,id,signal}){
 let candleEnd=Date.now(),chunks=[],count=0,candleNote='',fundNote='';historyState.buffer=chunks;
 try{for(;;){const rows=uniqueSorted(await candlePage(ex,symbol,int,candleEnd,signal)).filter(c=>c.time*1000<=candleEnd);if(id!==run)return;signal.throwIfAborted();if(!rows.length){candleNote='API 이력 끝';break;}chunks.push(rows);count+=rows.length;status(`${typeof marketName==='function'?marketName(ex,symbol):ex+' '+symbol} · 캔들 ${count.toLocaleString()}봉 수집 중`);if(chunks.length===1){const view=chartDateFocus?.id===run?captureChartView():null;all=ChartData.mergeHistory(all,rows);rates=FundingEngine.merge(rates,(fundingSession?.latestRows??[]).filter(f=>f.time>=all[0].time));rebuild();if(view)restoreChartView(view,false);else openSavedChartView();restorePaneScales();}else if(!changingWindow){const range=chart.timeScale().getVisibleLogicalRange();if(range&&windowStart+range.from<80&&rows.at(-1).time>=all[0].time-duration[int])await commitHistoryRows(rows,id);}const next=rows[0].time*1000-1;if(next>=candleEnd){candleNote='API 페이지 진행 불가';break;}candleEnd=next;if(candleEnd<=0){candleNote='이력 끝';break;}if(globalThis.ChartWorkspace?.isMulti()){candleNote='최근 구간 · 과거 이동 시 추가 조회';break;}await pause(ex==='BINGX'?1150:ex==='SPECIAL'?150:350,signal);}
 }catch(e){candleNote=e.name==='AbortError'?'사용자 중지':e.message;}
 if(id!==run)return;const collectedView=captureChartView();all=ChartData.mergeHistory(all,chunks.flat());if(!all.length){busy=false;renderFundingBoard();signalSidebar?.publish();return status(`${typeof marketName==='function'?marketName(ex,symbol):ex+' '+symbol}: ${candleNote||'해당 심볼 데이터 없음'}`,true);}rebuild();restoreChartView(collectedView,false);if(!await settleChartView(id))return;
 if(!signal.aborted){let cursor=ex==='BINANCE'?all[0].time*1000:Date.now(),parts=[],previous=-1;
 try{for(let page=1;;page++){const rows=await fundingPage(ex,symbol,cursor,page,signal);if(id!==run)return;signal.throwIfAborted();if(!rows.length){fundNote='API 이력 끝';break;}const useful=rows.filter(f=>f.time>=all[0].time);parts.push(useful);if(globalThis.ChartWorkspace?.isMulti()){fundNote='최근 구간 · 과거 이동 시 추가 조회';break;}status(`${ex} · ${all.length.toLocaleString()}봉 / 펀딩비 ${parts.reduce((n,a)=>n+a.length,0).toLocaleString()}건 수집 중`);
 const edge=ex==='BINANCE'?rows.at(-1).time:rows[0].time;if(edge===previous){fundNote='API 페이지 반복: 제공 범위까지만 표시';break;}previous=edge;cursor=FundingEngine.nextHistoryCursor(ex,rows);if((ex==='BINANCE'&&cursor>=Date.now())||(ex!=='BINANCE'&&edge<=all[0].time)){fundNote='캔들 구간 수집 완료';break;}await pause(ex==='BINGX'?1150:ex==='SPECIAL'?150:350,signal);}
 }catch(e){fundNote=e.name==='AbortError'?'사용자 중지':e.message;}if(id!==run)return;rates=FundingEngine.merge(uniqueSorted(parts.flat()),rates);}
 if(id!==run)return;rates=FundingEngine.merge(rates,(fundingSession?.latestRows??[]).filter(f=>f.time>=all[0].time));try{const value=await fetchOfficialCycle(ex,symbol,signal);if(id!==run)return;officialCycle=value;}catch{}if(id!==run)return;try{const values=await fetchAllCycles(symbol,signal);if(id!==run)return;otherCycles=values;}catch{}if(id!==run)return;const fundingView=captureChartView();rebuild();restoreChartView(fundingView,false);busy=false;renderFundingBoard();
 calculateStrategySignals();
 if (typeof renderSignalMarkers === 'function') renderSignalMarkers(all.slice(windowStart, windowEnd));
 $('coverage').textContent=`캔들: ${date(all[0].time)} ~ ${date(all.at(-1).time)} (${candleNote}) · 펀딩비: ${rates.length?date(rates[0].time)+' ~ '+date(rates.at(-1).time):'확인된 기록 없음'} (${fundNote||'미수집'}) · 선택 거래소의 정산 기록(봉 내 최저율) · 노란선: 페이지에서 관측한 현재 미정산율 · 막대: 정산 기록 · 기록 없는 구간은 공백${unmappedFunding.length?' · 캔들 미연결 '+unmappedFunding.length+'건':''}. ${ex==='OKX'?'OKX 펀딩비 API는 최근 3개월 제공. ':''}${ex==='MEXC'?'거래량 단위: 계약 수. ':'거래량 단위: 기초자산. '}`;
 status(`${typeof marketName==='function'?marketName(ex,symbol):ex+' '+symbol} · ${all.length.toLocaleString()}봉 / 펀딩비 ${rates.length.toLocaleString()}건`,!rates.length);
}
$('searchBtn').onclick=loadData;$('symbolInput').onkeydown=e=>{if(e.key==='Enter')loadData();};$('stopBtn').onclick=()=>{controller?.abort();status('과거 전체 수집 중지 · 실시간 갱신과 이동한 구간 조회는 계속됩니다.');};
$('oldestBtn').onclick=()=>{chartDateFocus=null;renderWindow(0);};$('latestBtn').onclick=()=>{chartDateFocus=null;renderWindow(all.length-1);};
let sliderTimer;$('historyPosition').oninput=()=>{chartDateFocus=null;clearTimeout(sliderTimer);sliderTimer=setTimeout(()=>renderWindow(+$('historyPosition').value),100);};
$('btnToggleLines').onclick=function(){showLines=!showLines;this.classList.toggle('active',showLines);schedule();};
// 입력을 시작한 순간의 차트에 적용합니다(입력 중 다른 칸을 눌러도 원래 칸에 적용).
for(const id of ['warnThresh','extThresh'])for(const type of ['focus','input'])$(id).addEventListener(type,()=>{if(thresholdTarget===null)thresholdTarget=globalThis.ChartWorkspace?.activeCell?.()??0;});
for(const id of ['warnThresh','extThresh'])$(id).addEventListener('blur',()=>setTimeout(()=>{thresholdTarget=null;syncThresholdInputs();},0));
for(const id of ['warnThresh','extThresh'])$(id).onchange=()=>{const target=thresholdTarget??globalThis.ChartWorkspace?.activeCell?.()??0;thresholdTarget=null;try{const value=thresholdInput();if(target>0&&globalThis.ChartWorkspace?.setActiveThresholds?.(value,target)){status((target+1)+'번 차트에 경고값 적용: 1차 '+value.warn+'% · 극단 '+value.ext+'%');return;}applyThresholds(value);}catch(e){status(e.message,true);syncThresholdInputs();}};
syncThresholdInputs();

// [실행 취소/다시 실행: 타임프레임] 트레이딩뷰처럼 1분봉 → 3분봉으로 바꾼 뒤 실행 취소하면 1분봉으로, 다시 실행하면 3분봉으로 돌아갑니다.
// 그리기·지표 변경과 함께 "일어난 순서대로" 되돌리도록 같은 시각 도장(DrawingEngine.stamp)을 씁니다. 분할 칸은 칸마다 따로 기록합니다.
var timeframeUndo={past:[],future:[],last:null,pending:null,
 stamp(){return globalThis.DrawingEngine?.stamp?.()??Date.now();},
 record(market){const key=market.ex+'|'+market.symbol,prev=this.last;this.last={key,int:market.int};
  if(this.pending){const expected=this.pending;this.pending=null;if(expected===market.int)return;}
  if(!prev||prev.key!==key||prev.int===market.int)return;
  this.past.push({before:prev.int,after:market.int,at:this.stamp()});if(this.past.length>100)this.past.shift();this.future=[];
  if(typeof chartDrawings!=='undefined')chartDrawings?.refreshUI?.();},
 canUndo(){return this.past.length>0;},canRedo(){return this.future.length>0;},
 lastAt(){return this.past.at(-1)?.at||0;},lastUndoneAt(){return this.future.at(-1)?.undoneAt||0;},
 apply(int){if(!duration[int])return;this.pending=int;void loadData({timeframe:int}).catch(error=>{if(error?.name!=='AbortError')status(error.message,true);});},
 undo(){const a=this.past.pop();if(!a)return false;a.undoneAt=this.stamp();this.future.push(a);this.apply(a.before);return true;},
 redo(){const a=this.future.pop();if(!a)return false;this.past.push(a);this.apply(a.after);return true;},
 label(int){const o=Array.from($('intervalSelect').options).find(x=>x.value===int);return o?.text||int;}};
// 그리기 도구의 실행 취소 버튼이 쓰는 기록: 지표 변경 + 타임프레임 변경 중 가장 최근 것을 고릅니다.
const chartHistory={
 sources(){return [studyPanels,timeframeUndo].filter(Boolean);},
 canUndo(){return this.sources().some(s=>s.canUndo());},canRedo(){return this.sources().some(s=>s.canRedo());},
 latest(can,at){let best=null;for(const s of this.sources())if(s[can]()&&(!best||s[at]()>best[at]()))best=s;return best;},
 lastAt(){return this.latest('canUndo','lastAt')?.lastAt()||0;},lastUndoneAt(){return this.latest('canRedo','lastUndoneAt')?.lastUndoneAt()||0;},
 undoLabel(){const s=this.latest('canUndo','lastAt');return s===timeframeUndo?'타임프레임 실행 취소 → '+timeframeUndo.label(s.past.at(-1).before):'지표 변경 실행 취소';},
 redoLabel(){const s=this.latest('canRedo','lastUndoneAt');return s===timeframeUndo?'타임프레임 다시 실행 → '+timeframeUndo.label(s.future.at(-1).after):'지표 변경 다시 실행';},
 undo(){return this.latest('canUndo','lastAt')?.undo()||false;},redo(){return this.latest('canRedo','lastUndoneAt')?.redo()||false;}};
// 지표 패널 매니저 (indicators.js) — 모든 함수/변수 정의가 끝난 뒤 생성
studyPanels=new StudyPanelManager();buildFundingCards();
rulerColors.bind({workspace:chartWorkspace,buttonAfter:rulerBtn,onChange:()=>{chartDrawings?.setRulerLocked(rulerColors.isLocked());schedule();},onStatus:status});
// 상단 "보기 설정" 줄 끝에 ☀ 밝은 모드 / 🌙 어두운 모드 버튼(분할 칸 안에서는 만들지 않음)
if(globalThis.ChartTheme&&!globalThis.ChartWorkspace?.embedded)ChartTheme.bindToggle($('btnIndicators').parentElement);
chartDrawings=bindChartDrawings({
 host:rulerHost,workspace:chartWorkspace,chart,rulerColors,rulerButton:rulerBtn,embedded:globalThis.ChartWorkspace?.embedded,history:()=>chartHistory,
 drawOnActive:id=>globalThis.ChartWorkspace?.drawOnActive(id),toolChanged:id=>globalThis.ChartWorkspace?.drawingToolChanged(id),
 editFavorite:command=>globalThis.ChartWorkspace?.editFavorite(command),favoritesChanged:()=>globalThis.ChartWorkspace?.favoritesChanged(),
 data:()=>all,market:()=>loadedMarket,windowStart:()=>windowStart,step:()=>duration[loadedMarket?.int]||60,
 layout:()=>getPaneLayout().map(p=>{const panel=studyPanels.panelForPane(chart.panes()[p.index]);return {...p,id:panel?.id,visible:Boolean(panel&&studyPanels.isVisible(panel))};}),
 jumpDrawing:item=>{const points=item.points,time=(points[0].time+points.at(-1).time)/2;void jumpToChartDate(time,new AbortController().signal,loadedMarket.int).catch(error=>{if(error.name!=='AbortError')status('그리기 날짜 이동 실패 · '+error.message,true);});},
 schedule,status,formatTime:date,formatAxisTime:time=>{const fields=TimeframeEngine.kstFields(time);return fields.date+(duration[loadedMarket?.int]<86400?' '+fields.time:'');},interaction:rulerInteraction,cursor:id=>{hoverPoint=null;cursorPrice.hidden=true;chart.applyOptions({crosshair:{mode:['pointer','dot'].includes(id)?LC.CrosshairMode.Hidden:LC.CrosshairMode.Normal}});},beforeTool:()=>{if(rulerEnabled)toggleRuler(false);else clearRuler();},
 zoom:item=>{const [a,b]=item.points,from=DrawingEngine.timeLogical(all,Math.min(a.time,b.time),duration[loadedMarket.int])-windowStart,to=DrawingEngine.timeLogical(all,Math.max(a.time,b.time),duration[loadedMarket.int])-windowStart;if(to-from<2)return;moveChartRange({from,to});const pane=getPaneLayout().find(p=>studyPanels.panelForPane(chart.panes()[p.index])?.id===item.pane);if(pane&&a.price!==b.price){pane.series.priceScale().setVisibleRange({from:Math.min(a.price,b.price),to:Math.max(a.price,b.price)});}schedule();}
});
rulerBtn.onclick=()=>chartDrawings.setTool(chartDrawings.tool==='ruler'?'cross':'ruler');
dateNavigation=bindDateNavigation({marketKey:()=>(loadedMarket?.ex||$('exchangeSelect').value)+':'+(loadedMarket?.symbol||$('symbolInput').value),currentTimeframe:()=>loadedMarket?.int||$('intervalSelect').value,currentTime:()=>Math.min(Date.now()/1000,captureChartView()?.time??Date.now()/1000),jump:jumpToChartDate});
$('fundingRefreshBtn').onclick=()=>{if(fundingSession&&!fundingSession.abort.signal.aborted)void refreshFundingSession(fundingSession);else loadData();};
$('fundingMinimumBtn').onclick=focusMinimumFunding;
for(const id of ['exchangeSelect','intervalSelect'])$(id).onchange=event=>{const target=id==='intervalSelect'&&!chartDateFocus?.carry?chartDateFocus?.time:null;/* 타임프레임 유지로 생긴 위치는 날짜 이동이 아님 */void loadData(Number.isFinite(target)?{dateTarget:target,timeframe:$('intervalSelect').value}:{}).catch(error=>{if(error.name!=='AbortError')status(error.message,true);});};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&fundingSession)void refreshFundingSession(fundingSession);});
for(const p of studyPanels.active()){const s=studyPanels.primary(p);if(s&&p.stretch>0)s.getPane().setStretchFactor(p.stretch);}

// [전략 신호 관리: RSI 반전 & 펀딩비 극단+5분봉 RSI BUY 신호 & 5일 급등락 결합]
let strategySignals = [];
let currentStrategyFilter = 'all';

function buildHourlyCandles(bars) {
  if (!bars || !bars.length) return [];
  const hourly = [];
  let currentHour = -1;
  let cur = null;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const hTime = Math.floor(b.time / 3600) * 3600;
    if (hTime !== currentHour) {
      if (cur) hourly.push(cur);
      currentHour = hTime;
      cur = {
        time: hTime,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume || 0
      };
    } else {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume = (cur.volume || 0) + (b.volume || 0);
    }
  }
  if (cur) hourly.push(cur);
  return hourly;
}

function calculateRSI(bars, period = 14) {
  if (!bars || bars.length <= period) return [];
  const rsiList = [];
  let gains = 0, losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = bars[i].close - bars[i - 1].close;
    if (diff > 0) gains += diff;
    else losses -= diff;
  }
  let avgG = gains / period;
  let avgL = losses / period;
  let rs = avgL === 0 ? 100 : avgG / avgL;
  rsiList.push({ time: bars[period].time, rsi: 100 - (100 / (1 + rs)), index: period, bar: bars[period] });

  for (let i = period + 1; i < bars.length; i++) {
    const diff = bars[i].close - bars[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgG = (avgG * (period - 1) + gain) / period;
    avgL = (avgL * (period - 1) + loss) / period;
    rs = avgL === 0 ? 100 : avgG / avgL;
    rsiList.push({ time: bars[i].time, rsi: 100 - (100 / (1 + rs)), index: i, bar: bars[i] });
  }
  return rsiList;
}

function calculateStrategySignals() {
  strategySignals = [];
  if (!all.length) {
    renderStrategyList();
    return;
  }

  const symbol = loadedMarket?.symbol || $('symbolInput').value.trim().toUpperCase();
  const rsiOn = signalSettings.rsi;
  const fundingRsiOn = signalSettings.fundingRsi;
  const comboOn = signalSettings.combo;
  const fundingThresh = signalSettings.fundingThreshold;
  const currentTfText = $('intervalSelect').selectedOptions[0]?.text || $('intervalSelect').value;

  // 1) 1시간봉 RSI 모멘텀 반전 신호 (과매도 ≤30 탈출 30돌파 BUY / 과매수 ≥70 이탈 70돌파 SELL)
  const hourlyBars = buildHourlyCandles(all);
  const rsiBars = hourlyBars.length >= 20 ? hourlyBars : all;
  const rsiTfLabel = hourlyBars.length >= 20 ? '1시간봉' : currentTfText;
  const rsi1h = calculateRSI(rsiBars, 14);

  if (rsiOn && rsi1h.length > 2) {
    let wasOversold = false, wasOverbought = false;
    for (let i = 1; i < rsi1h.length; i++) {
      const prev = rsi1h[i - 1].rsi;
      const cur = rsi1h[i].rsi;
      const rBar = rsi1h[i].bar;
      const nearestIdx = findNearestBarIndex(rBar.time);
      const chartBar = all[nearestIdx] || rBar;

      if (cur <= 30) wasOversold = true;
      if (cur >= 70) wasOverbought = true;

      if (wasOversold && prev < 30 && cur >= 30) {
        strategySignals.push({
          symbol,
          category: 'rsi',
          time: chartBar.time,
          eventTime: rBar.time,
          timeframe: rsiTfLabel,
          badgeText: '⚡ 1h RSI BUY',
          type: 'RSI_BUY',
          title: '1시간봉 RSI 과매도 탈출 (30 상향 돌파 반등)',
          conditionDesc: `1시간봉 RSI ${prev.toFixed(1)} ➔ ${cur.toFixed(1)} (30선 골든크로스 반등 타점)`,
          color: '#10b981',
          position: 'belowBar',
          shape: 'arrowUp',
          text: '1h 30▲',
          price: chartBar.close
        });
        wasOversold = false;
      }
      if (wasOverbought && prev > 70 && cur <= 70) {
        strategySignals.push({
          symbol,
          category: 'rsi',
          time: chartBar.time,
          eventTime: rBar.time,
          timeframe: rsiTfLabel,
          badgeText: '🔻 1h RSI SELL',
          type: 'RSI_SELL',
          title: '1시간봉 RSI 과매수 이탈 (70 하향 돌파 반락)',
          conditionDesc: `1시간봉 RSI ${prev.toFixed(1)} ➔ ${cur.toFixed(1)} (70선 데드크로스 숏 타점)`,
          color: '#f97316',
          position: 'aboveBar',
          shape: 'arrowDown',
          text: '1h 70▼',
          price: chartBar.close
        });
        wasOverbought = false;
      }
    }
  }

  // Funding and RSI use the same causal settlement windows as backtesting.
  if(fundingRsiOn&&globalThis.FundingSignals){
    const fundingRecords=FundingEngine.merge(historyState?.cycleNeighbors||[],rates);
    const matches=FundingSignals.calculate(all,fundingRecords,{timeframe:$('intervalSelect').value,threshold:fundingThresh,hours:signalSettings.fundingHours,windowMinutes:signalSettings.fundingWindowMinutes,transitionMinutes:signalSettings.fundingTransitionMinutes});
    for(const match of matches)strategySignals.push({symbol,category:'funding_rsi',...match,timeframe:currentTfText,badgeText:'⚡ 펀딩+RSI BUY',type:'FUNDING_RSI_BUY',title:`펀딩비(${match.rate.toFixed(3)}%) + RSI 30돌파 롱`,conditionDesc:`정산 ${date(match.settleTime)} · ${match.hours??'?'}시간 · 펀딩 ${match.rate.toFixed(3)}% ≤ ${fundingThresh}% · RSI ${match.previousRsi.toFixed(1)} → ${match.rsi.toFixed(1)} 마감${match.transitionTime?' · 전환 직전 음펀딩 포함':''}`,color:'#22c55e',position:'belowBar',shape:'arrowUp',text:'⚡BUY'});
  }

  // 3) 5일 급등락 + 지표 결합 필터 신호
  if (all.length >= 2) {
    const fiveDaysSec = 5 * 86400;
    const lastTime = all.at(-1).time;
    const fiveDaysStartIdx = lowerBound(all, lastTime - fiveDaysSec);
    const wBars = all.slice(fiveDaysStartIdx);
    if (wBars.length >= 2) {
      const startPrice = wBars[0].open;
      let minLow = Infinity, maxHigh = -Infinity;
      for (const b of wBars) {
        if (b.low < minLow) minLow = b.low;
        if (b.high > maxHigh) maxHigh = b.high;
      }
      const surgeGain = startPrice > 0 ? ((maxHigh - startPrice) / startPrice) * 100 : 0;
      const dropLoss = startPrice > 0 ? ((minLow - startPrice) / startPrice) * 100 : 0;
      const maxSwing = minLow > 0 ? ((maxHigh - minLow) / minLow) * 100 : 0;

      // 5일간 40% 이상 급등한 경우: 1시간봉 RSI 70 하향 돌파(고점 숏 타점) 결합
      if (surgeGain >= 40 || maxSwing >= 40) {
        const rsiSellSignals = strategySignals.filter(s => s.type === 'RSI_SELL' && s.time >= lastTime - fiveDaysSec);
        for (const sig of rsiSellSignals) {
          strategySignals.push({
            symbol,
            category: 'combo',
            time: sig.time,
            eventTime: sig.eventTime,
            timeframe: sig.timeframe,
            badgeText: '🚀 5일 급등 결합 SELL',
            type: 'COMBO_SELL',
            title: `5일 급등(+${surgeGain.toFixed(1)}%) + 1h RSI 70 하향 이탈`,
            conditionDesc: `5일간 +${surgeGain.toFixed(1)}% 급등한 종목에서 1시간봉 RSI 70선 하향 돌파(고점 숏 타점) 발생`,
            color: '#ef4444',
            position: 'aboveBar',
            shape: 'arrowDown',
            text: '🚀SELL',
            price: sig.price
          });
        }
      }

      // 5일간 40% 이상 급락한 경우: RSI 30 상향 돌파(저점 롱 반등) 결합
      if (dropLoss <= -40 || (startPrice > 0 && ((wBars.at(-1).close - startPrice) / startPrice) * 100 <= -40)) {
        const rsiBuySignals = strategySignals.filter(s => (s.type === 'RSI_BUY' || s.type === 'FUNDING_RSI_BUY') && s.time >= lastTime - fiveDaysSec);
        for (const sig of rsiBuySignals) {
          strategySignals.push({
            symbol,
            category: 'combo',
            time: sig.time,
            eventTime: sig.eventTime,
            timeframe: sig.timeframe,
            badgeText: '🚀 5일 급락 결합 BUY',
            type: 'COMBO_BUY',
            title: `5일 급락(${dropLoss.toFixed(1)}%) + RSI 30선 상향 반등`,
            conditionDesc: `5일간 ${dropLoss.toFixed(1)}% 급락한 종목에서 RSI 30선 상향 골든크로스(저점 반등 롱 타점) 발생`,
            color: '#06b6d4',
            position: 'belowBar',
            shape: 'arrowUp',
            text: '🚀BUY',
            price: sig.price
          });
        }
      }
    }
  }

  // [5일 급등락 + 지표 결합 필터] 토글 활성화 시 결합 신호만 유지
  if (comboOn) {
    strategySignals = strategySignals.filter(s => s.category === 'combo');
  }

  strategySignals.sort((a, b) => a.time - b.time);
  renderStrategyList();
}

function renderStrategyList(){signalSidebar?.publish();}
function localSignalSnapshot(){
 const market=loadedMarket||{ex:$('exchangeSelect').value,symbol:$('symbolInput').value,int:$('intervalSelect').value};
 return SignalSidebar.snapshot({market,revision:run,settings:signalSettings,filter:currentStrategyFilter,strategy:strategySignals,funding:signals,page:signalFundingPage,loading:busy});
}
function applySignalCommand(command){
 if(command.kind==='settings'){
  const patch={};for(const key of ['rsi','fundingRsi','combo'])if(typeof command.patch?.[key]==='boolean')patch[key]=command.patch[key];
  for(const key of ['fundingThreshold','fundingHours','fundingWindowMinutes','fundingTransitionMinutes'])if(typeof command.patch?.[key]==='number'&&Number.isFinite(command.patch[key]))patch[key]=command.patch[key];
  signalSettings=SignalSidebar.settings({...signalSettings,...patch});if(typeof cellWrite==='function')cellWrite(SIGNAL_SETTINGS_KEY,signalSettings);calculateStrategySignals();renderSignalMarkers(all.slice(windowStart,windowEnd));schedule();
 }else if(command.kind==='filter'){
  currentStrategyFilter=['all','funding_rsi','rsi','combo'].includes(command.filter)?command.filter:'all';
 }else if(command.kind==='page'){
  signalFundingPage=Number.isInteger(command.page)?Math.max(0,Math.min(command.page,Math.max(0,Math.ceil(signals.length/100)-1))):0;
 }else if(command.kind==='focus'){
  const source=command.source==='strategy'?strategySignals:command.source==='funding'?signals:[];
  const s=source.find(s=>s.time===command.time&&s.type===command.type&&s.eventTime===command.eventTime);
  if(s)focusSignal({...s},null,true);
 }
 signalSidebar?.publish();
}

// [사이드바 탭 전환 관리]
function setupSidebarTabs() {
  const tabs = document.querySelectorAll('.sidebar-tab-btn');
  const panels = document.querySelectorAll('.sidebar-panel');

  function switchTab(targetId) {
    tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === targetId));
    panels.forEach(p => p.classList.toggle('active', p.id === targetId));

    // 5일 급등락 / 펀딩비 순위 서브 스위처 버튼 상태 동기화
    document.querySelectorAll('.btn-scanner-switch').forEach(b => {
      const isTarget = b.dataset.target === targetId;
      b.classList.toggle('active', isTarget);
      b.style.background = isTarget ? '#2563eb' : '#374151';
      b.style.color = isTarget ? '#fff' : '#94a3b8';
    });

    if (targetId === 'tab-funding-rank' && !fundingRankList.length && !fundingRankController) {
      startFundingRankScan();
    }

    if(targetId==='tab-funding-rank'&&fundingRankList.length)scheduleFundingCycleLookup();else if(targetId!=='tab-funding-rank'){fundingCycleController?.abort();clearTimeout(fundingCycleTimer);}
    signalSidebar?.render?.();
  }

  tabs.forEach(btn => {
    btn.onclick = () => switchTab(btn.dataset.tab);
  });

  document.querySelectorAll('.btn-scanner-switch').forEach(btn => {
    btn.onclick = () => switchTab(btn.dataset.target);
  });
}

// [5일 급등락 스캐너 제어]
let scannerController = null;
let scannedCoins = [];
let currentFilterDir = 'all';

function setupScanner() {
  const startBtn = $('scannerStartBtn');
  const threshInput = $('scannerThreshold');
  const daysInput = $('scannerDays');
  const statusText = $('scannerStatusText');
  const progressBar = $('scannerProgressBar');
  const progressFill = $('scannerProgressFill');
  const container = $('scannerListContainer');
  if (!startBtn) return;

  const dirBtns = document.querySelectorAll('.btn-filter-dir');
  dirBtns.forEach(btn => {
    btn.onclick = () => {
      dirBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFilterDir = btn.dataset.dir;
      renderScannerResults();
    };
  });

  async function startScan() {
    scannerController?.abort();
    scannerController = new AbortController();
    const signal = scannerController.signal;

    const threshold = Number(threshInput?.value) || 40;
    const days = Number(daysInput?.value) || 5;

    startBtn.classList.add('scanning');
    startBtn.textContent = '⏹️ 스캔 중...';
    if (progressBar) progressBar.style.display = 'block';
    if (progressFill) progressFill.style.width = '0%';
    if (statusText) statusText.textContent = `바이낸스 선물 분석 중 (기준: 5일 ±${threshold}%)...`;
    scannedCoins = [];
    if (container) container.innerHTML = '<div class="scanner-empty-msg">코인 시세를 조회하고 있습니다... 잠시만 기다려주세요.</div>';

    try {
      await ScannerEngine.scanBinance({
        days,
        thresholdPct: threshold,
        maxCoins: 250,
        concurrency: 20,
        signal,
        onProgress: ({ processed, total, matchedCount }) => {
          const pct = Math.round((processed / total) * 100);
          if (progressFill) progressFill.style.width = pct + '%';
          if (statusText) statusText.textContent = `스캔 진행: ${processed}/${total}개 분석 (${matchedCount}개 조건 부합)`;
        },
        onMatch: coin => {
          scannedCoins.push(coin);
          renderScannerResults();
        }
      });

      if (statusText) statusText.textContent = `스캔 완료: 총 ${scannedCoins.length}개 코인 발견 (±${threshold}%)`;
    } catch (err) {
      if (err.name === 'AbortError') {
        if (statusText) statusText.textContent = '스캔이 취소되었습니다.';
      } else {
        if (statusText) statusText.textContent = '스캔 오류: ' + err.message;
      }
    } finally {
      startBtn.classList.remove('scanning');
      startBtn.textContent = '🔄 스캔 시작';
      setTimeout(() => { if (progressBar) progressBar.style.display = 'none'; }, 2000);
    }
  }

  startBtn.onclick = startScan;

  // 페이지 시작 시 1회 백그라운드 스캔 자동 시작
  setTimeout(() => {
    if (!globalThis.ChartWorkspace?.isMulti() && !scannedCoins.length && !scannerController) {
      startScan();
    }
  }, 1000);
}

function renderScannerResults() {
  const container = $('scannerListContainer');
  if (!container) return;

  const threshold = Number($('scannerThreshold')?.value) || 40;
  let filtered = scannedCoins.filter(c => {
    if (currentFilterDir === 'gainers') return c.changePct >= threshold;
    if (currentFilterDir === 'losers') return c.changePct <= -threshold;
    return Math.abs(c.changePct) >= threshold;
  });

  filtered.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));

  if (!filtered.length) {
    container.innerHTML = `<div class="scanner-empty-msg">설정된 조건(±${threshold}%)에 해당하는 코인이 없습니다.</div>`;
    return;
  }

  container.innerHTML = '';
  for (const coin of filtered) {
    const card = document.createElement('div');
    card.className = 'scanner-card';
    if (surgeHighlight.active && surgeHighlight.symbol === coin.symbol) {
      card.classList.add('selected');
    }

    const isGain = coin.changePct >= 0;
    const sign = isGain ? '+' : '';
    const badgeClass = isGain ? 'gain' : 'loss';
    const arrow = isGain ? '🚀' : '🔻';

    card.innerHTML = `
      <div class="scanner-card-header">
        <div class="scanner-symbol">
          ${arrow} <span class="base">${coin.baseSymbol}</span><span style="color:#9ca3af;font-size:11px;">/USDT</span>
        </div>
        <span class="scanner-badge ${badgeClass}">${sign}${coin.changePct.toFixed(2)}%</span>
      </div>
      <div class="scanner-prices-row">
        <span>5일 전: <span class="price-val">$${ScannerEngine.formatPrice(coin.startPrice)}</span></span>
        <span>현재가: <span class="price-val">$${ScannerEngine.formatPrice(coin.currentPrice)}</span></span>
      </div>
      <div class="scanner-details-row">
        <span>5일 진폭: $${ScannerEngine.formatPrice(coin.minLow)} ~ $${ScannerEngine.formatPrice(coin.maxHigh)} (+${coin.maxGain.toFixed(1)}%)</span>
        <span>거래대금: ${ScannerEngine.formatMoney(coin.quoteVolume)}</span>
      </div>
    `;

    card.onclick = () => {
      document.querySelectorAll('.scanner-card').forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');

      loadDetectedMarket({symbol:coin.symbol},{kind:'surge',coin});
      status(`[${coin.symbol}] 5일간 ${sign}${coin.changePct.toFixed(2)}% ${isGain ? '상승' : '하락'} 구간 로드 완료 · 10초간 메인 차트에 가이드 표시`);
    };

    container.appendChild(card);
  }
}

// [거래소별 현재 펀딩률·정산 주기 순위]
let fundingRankController = null, fundingCycleController = null, fundingCycleTimer = null;
let fundingRankList = [], fundingRankSort = 'negative', fundingRankExchange = 'ALL', fundingRankSearchQuery = '';
let fundingRankSettings = FundingRank.settings();
const fundingRankPreferencesKey='funding-chart-rank-filters-v1';
function fundingRankOptions(){return {...fundingRankSettings,exchange:fundingRankExchange,query:fundingRankSearchQuery,sort:fundingRankSort};}
function syncFundingRankFilters(){
 const state=fundingRankSettings,rate=state.mode!=='cycle',cycle=state.mode!=='rate';
 $('fundingRankRateCondition').hidden=!rate;$('fundingRankCycleCondition').hidden=!cycle;
 for(const button of document.querySelectorAll('.btn-funding-mode')){const active=button.dataset.mode===state.mode;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));}
 $('fundingRankRateOperator').value=state.operator;
 if(document.activeElement!==$('fundingRankRateValue'))$('fundingRankRateValue').value=state.rate??'';
 const presets=[1,2,4,6,8,12,24];$('fundingRankHoursSelect').value=presets.includes(state.hours)?String(state.hours):'custom';$('fundingRankCustomHours').hidden=presets.includes(state.hours);
 if(document.activeElement!==$('fundingRankCustomHours'))$('fundingRankCustomHours').value=String(state.hours);
 $('fundingRankHoursSelect').style.setProperty('--cycle-color',FundingEngine.cycleColor(state.hours));
 for(const button of document.querySelectorAll('.btn-funding-thresh')){const active=button.dataset.thresh==='all'?state.rate===null:button.dataset.thresh==='neg_01'?state.rate===-.1&&state.operator==='lte':button.dataset.thresh==='neg_05'?state.rate===-.5&&state.operator==='lte':state.rate===.05&&state.operator==='gte';button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));}
}
function fundingRankFiltersChanged(){
 try{localStorage.setItem(fundingRankPreferencesKey,JSON.stringify(fundingRankSettings));}catch{}
 syncFundingRankFilters();renderFundingRankList();scheduleFundingCycleLookup();
}
function setupFundingRank(){
 try{fundingRankSettings=FundingRank.settings(JSON.parse(localStorage.getItem(fundingRankPreferencesKey)||'{}'));}catch{}
 $('fundingRankExchangeSelect').onchange=event=>{fundingRankExchange=event.target.value;renderFundingRankList();scheduleFundingCycleLookup();};
 for(const button of document.querySelectorAll('.btn-funding-sort'))button.onclick=()=>{for(const b of document.querySelectorAll('.btn-funding-sort'))b.classList.toggle('active',b===button);fundingRankSort=button.dataset.sort;renderFundingRankList();scheduleFundingCycleLookup();};
 for(const button of document.querySelectorAll('.btn-funding-mode'))button.onclick=()=>{fundingRankSettings=FundingRank.settings({...fundingRankSettings,mode:button.dataset.mode});fundingRankFiltersChanged();};
 for(const button of document.querySelectorAll('.btn-funding-thresh'))button.onclick=()=>{const values={all:{rate:null},neg_01:{rate:-.1,operator:'lte'},neg_05:{rate:-.5,operator:'lte'},pos_005:{rate:.05,operator:'gte'}};fundingRankSettings=FundingRank.settings({...fundingRankSettings,...values[button.dataset.thresh]});fundingRankFiltersChanged();};
 $('fundingRankRateOperator').onchange=event=>{fundingRankSettings.operator=event.target.value;fundingRankFiltersChanged();};
 $('fundingRankRateValue').oninput=event=>{if(!event.target.validity.valid)return;fundingRankSettings.rate=FundingEngine.numeric(event.target.value);fundingRankFiltersChanged();};
 $('fundingRankHoursSelect').onchange=event=>{if(event.target.value==='custom'){$('fundingRankCustomHours').hidden=false;$('fundingRankCustomHours').focus();return;}fundingRankSettings.hours=Number(event.target.value);fundingRankFiltersChanged();};
 $('fundingRankCustomHours').oninput=event=>{if(!event.target.validity.valid||!event.target.value)return;fundingRankSettings.hours=Number(event.target.value);try{localStorage.setItem(fundingRankPreferencesKey,JSON.stringify(fundingRankSettings));}catch{}$('fundingRankHoursSelect').style.setProperty('--cycle-color',FundingEngine.cycleColor(fundingRankSettings.hours));renderFundingRankList();scheduleFundingCycleLookup();};
 let searchTimer;$('fundingRankSearchInput').oninput=event=>{fundingRankSearchQuery=event.target.value.trim().toUpperCase();clearTimeout(searchTimer);searchTimer=setTimeout(()=>{renderFundingRankList();scheduleFundingCycleLookup();},100);};
 $('fundingRankRefreshBtn').onclick=()=>{if(fundingRankController||fundingCycleController){fundingRankController?.abort();fundingCycleController?.abort();clearTimeout(fundingCycleTimer);$('fundingRankCycleStatus').textContent='조회 중지 · 확보한 주기는 유지합니다.';}else void startFundingRankScan();};
 syncFundingRankFilters();setTimeout(()=>{if(!globalThis.ChartWorkspace?.isMulti()&&!fundingRankList.length&&!fundingRankController)void startFundingRankScan();},2000);
 window.addEventListener('pagehide',()=>{fundingRankController?.abort();fundingCycleController?.abort();clearTimeout(fundingCycleTimer);},{once:true});
}
function scheduleFundingCycleLookup(){clearTimeout(fundingCycleTimer);fundingCycleController?.abort();fundingCycleTimer=setTimeout(()=>{if($('tab-funding-rank').classList.contains('active'))void updateFundingRankCycles();},180);}
async function updateFundingRankCycles(){
 if(fundingRankController||!fundingRankList.length)return;
 const options=fundingRankOptions(),candidates=FundingRank.filter(fundingRankList,{...options,mode:'rate',rate:options.mode==='cycle'?null:options.rate}),selected=options.mode==='rate'?candidates.slice(0,150):candidates;
 if(!selected.some(r=>r.intervalHours===null&&['MEXC','BINGX'].includes(r.exchange)&&!r.cycleChecked))return;
 const controller=new AbortController();fundingCycleController=controller;const label=$('fundingRankCycleStatus'),button=$('fundingRankRefreshBtn');button.textContent='⏹ 중지';let renderAt=0;
 try{await FundingRank.enrich(selected.filter(r=>!r.cycleChecked),{signal:controller.signal,onUpdate:p=>{if(fundingCycleController!==controller)return;label.textContent=p.error?'일부 주기 조회 지연 · 확인된 종목부터 표시합니다.':'정산 주기 확인 '+p.completed.toLocaleString()+' / '+p.total.toLocaleString()+' · 확인된 종목부터 표시';if(Date.now()-renderAt>750){renderAt=Date.now();renderFundingRankList();}}});
  if(!controller.signal.aborted){const unknown=fundingRankList.filter(r=>!r.intervalHours).length;label.textContent=unknown?'주기 미확인 '+unknown.toLocaleString()+'개 · 주기 검색은 확인된 종목 기준':'현재 정산 주기 확인 완료';}
 }catch(error){if(error.name!=='AbortError')label.textContent='일부 주기 조회 지연 · '+error.message;}
 finally{if(fundingCycleController===controller){fundingCycleController=null;button.textContent='🔄 갱신';renderFundingRankList();}}
}
async function startFundingRankScan(){
 fundingRankController?.abort();fundingCycleController?.abort();clearTimeout(fundingCycleTimer);
 const controller=new AbortController();fundingRankController=controller;const button=$('fundingRankRefreshBtn'),text=$('fundingRankStatusText'),bar=$('fundingRankProgressBar'),fill=$('fundingRankProgressFill');
 button.classList.add('scanning');button.textContent='⏹ 중지';bar.style.display='block';fill.style.width='0%';text.textContent='거래소별 현재 펀딩률·정산 주기 조회 중…';$('fundingRankCycleStatus').textContent='';
 if(!fundingRankList.length)$('fundingRankListContainer').innerHTML='<div class="scanner-empty-msg">공식 거래소 시세를 조회하고 있습니다.</div>';
 try{const results=await ScannerEngine.scanAllFundingRates({signal:controller.signal,onProgress:p=>{if(fundingRankController!==controller)return;fill.style.width=Math.round(p.completedExchanges/p.totalExchanges*100)+'%';text.textContent=p.exchange+' 완료 · '+p.count.toLocaleString()+'개 계약 ('+p.completedExchanges+'/'+p.totalExchanges+')';}});
  if(fundingRankController!==controller)return;fundingRankList=results;renderFundingRankList();text.textContent='조회 '+new Date().toLocaleTimeString('ko-KR',{hour12:false,timeZone:'Asia/Seoul'})+' KST · '+results.length.toLocaleString()+'개 계약'+(results.failures?.length?' · 지연 '+results.failures.length+'곳':'');text.title=results.failures?.length?'조회 지연: '+results.failures.map(r=>r.exchange).join(', '):'현재 펀딩률 조회 완료';
 }catch(error){if(fundingRankController===controller)text.textContent=error.name==='AbortError'?'펀딩비 조회를 중지했습니다.':'수집 오류: '+error.message;}
 finally{if(fundingRankController===controller){fundingRankController=null;button.classList.remove('scanning');button.textContent='🔄 갱신';bar.style.display='none';if(!controller.signal.aborted)scheduleFundingCycleLookup();}}
}
function renderFundingRankList(){
 const container=$('fundingRankListContainer');if(!container)return;const filtered=FundingRank.filter(fundingRankList,fundingRankOptions()),count=$('fundingRankFilterCount');
 if(count)count.textContent='조건 일치 '+filtered.length.toLocaleString()+' / 전체 '+fundingRankList.length.toLocaleString()+'개'+(filtered.length>150?' · 상위 150개 표시':'');
 if(!filtered.length){container.innerHTML='<div class="scanner-empty-msg">선택한 조건에 맞는 코인이 없습니다.<br>주기가 미확인인 종목은 주기 조건에서 제외됩니다.</div>';return;}
 container.innerHTML='';const now=Math.floor(Date.now()/1000),market=globalThis.ChartWorkspace?.activeMarket?.()||loadedMarket;
 for(let i=0;i<Math.min(150,filtered.length);i++){const item=filtered[i],card=document.createElement('div');card.className='funding-rank-card';card.style.setProperty('--cycle-color',FundingEngine.cycleColor(item.intervalHours));if(market?.ex===item.exchange&&FundingEngine.base(market.symbol)===item.baseSymbol)card.classList.add('selected');card.innerHTML=FundingRank.card(item,i+1,now,ScannerEngine.formatPrice);card.onclick=()=>{document.querySelectorAll('.funding-rank-card').forEach(c=>c.classList.remove('selected'));card.classList.add('selected');loadDetectedMarket({ex:item.exchange,symbol:item.symbol});status('['+item.exchange+' '+item.symbol+'] 현재 펀딩률 '+item.rate.toFixed(4)+'% 차트 로드');};container.appendChild(card);}
}

function loadDetectedMarket(value,navigation){
 if(globalThis.ChartWorkspace?.selectActive(value,navigation))return;
 const fallback=loadedMarket||{ex:$('exchangeSelect').value,symbol:$('symbolInput').value,int:$('intervalSelect').value};
 void selectWorkspaceMarket({...fallback,...value},navigation);
}
async function selectWorkspaceMarket(m,navigation){
 $('exchangeSelect').value=m.ex;$('symbolInput').value=m.symbol;$('intervalSelect').value=m.int;
 try{
  if(navigation?.kind==='surge')triggerSurgeHighlight(navigation.coin);
  const target=navigation?.kind==='date'?Number(navigation.time):navigation?.kind==='signal'?Number(navigation.signal?.eventTime||navigation.signal?.time):null;
  const task=loadData(Number.isFinite(target)?{dateTarget:target,timeframe:m.int}:{}),id=run;
  await task;if(id!==run)return;
  if(Number.isFinite(target)&&navigation.kind==='signal')focusSignal({...navigation.signal},null,true);
 }catch(error){if(error.name!=='AbortError')status(error.message,true);}
}
const chartViewActions={};
for(const [action,id]of Object.entries({ruler:'btnRuler','ruler-settings':'rulerColorSettingsBtn',lines:'btnToggleLines',indicators:'btnIndicators'})){
 const button=$(id),handler=button.onclick;chartViewActions[action]=()=>handler.call(button);
 // 지표 메뉴는 선택된 칸의 목록을 이 화면에 크게 띄우므로(indicators.js) 칸 안으로 보내지 않습니다.
 button.onclick=event=>{if(action==='indicators'||!globalThis.ChartWorkspace?.runOnActive(action))handler.call(button,event);};
}
function loadInputMarket(){
 if(globalThis.ChartWorkspace?.selectActive({ex:$('exchangeSelect').value,symbol:$('symbolInput').value.trim().toUpperCase()})){
  if(loadedMarket){$('exchangeSelect').value=loadedMarket.ex;$('symbolInput').value=loadedMarket.symbol;}return;
 }
 void loadData();
}
globalThis.ChartWorkspace?.bind({
 workspace:chartWorkspace,host:rulerHost,symbolButton:chartSymbolLabel,touchLayout:applyTouchLayout,canPageSwipe,
 drawingTool:id=>chartDrawings.toggleTool(id),favoritesHost:host=>chartDrawings.setFavoritesHost(host),
 favoritesTarget:(index,id)=>chartDrawings.setFavoritesTarget(index,id),favoritesSnapshot:()=>chartDrawings.favoritesSnapshot(),
 favoritesState:state=>chartDrawings.syncFavorites(state),applyFavoriteEdit:command=>chartDrawings.applyFavoriteEdit(command),
 signalSnapshot:localSignalSnapshot,signalCommand:applySignalCommand,
 backtest:setChartBacktest,getMarket:()=>loadedMarket||{ex:$('exchangeSelect').value,symbol:$('symbolInput').value,int:$('intervalSelect').value},
 selectMarket:selectWorkspaceMarket,action:action=>chartViewActions[action]?.(),
 // 분할해도 1번(기준) 차트의 수집은 멈추지 않습니다. 멈추면 펀딩 기록·공식 정산 주기를 못 받아 ⚡4h 배지와 정산 주기 패널이 비었습니다.
 // 분할 중에는 수집 반복문이 최근 구간에서 스스로 멈춥니다(isMulti).
 onSplit:()=>{scannerController?.abort();fundingRankController?.abort();fundingCycleController?.abort();clearTimeout(fundingCycleTimer);},
 dispose:()=>{signalSidebar?.dispose();controller?.abort();navigationController?.abort();stopFundingUpdates();clearLocationGuide();clearTimeout(surgeHighlight.timer);clearInterval(surgeHighlight.countdownInterval);},
 schedule,syncFullscreen:syncChartFullscreen,fullscreen:toggleChartFullscreen,jumpDate:()=>$('gotoDateBtn').click(),
 setThresholds:value=>{try{applyThresholds(value);}catch(e){status(e.message,true);}},
 setChange:setChartChange
});
globalThis.ChartWorkspace?.subscribe?.(syncThresholdInputs);globalThis.ChartWorkspace?.thresholdsChanged?.(fundingThresholds);
signalSidebar=SignalSidebar.bind({workspace:globalThis.ChartWorkspace,document,formatTime:date,formatPrice:price=>typeof ScannerEngine!=='undefined'?ScannerEngine.formatPrice(price):Number(price).toFixed(4)});
$('searchBtn').onclick=loadInputMarket;$('symbolInput').onkeydown=e=>{if(e.key==='Enter')loadInputMarket();};$('exchangeSelect').onchange=loadInputMarket;
if(!globalThis.ChartWorkspace?.embedded){const sharedCatalog=globalThis.MarketCatalog?.create();globalThis.FundingArchiveUI?.bind({document,workspace:globalThis.ChartWorkspace,page:fundingPage,binancePage:async(startTime,endTime,signal)=>FundingArchive.binanceBatch(await json('https://fapi.binance.com/fapi/v1/fundingRate',{startTime,endTime,limit:1000},signal)),catalog:sharedCatalog||globalThis.MarketCatalog.create(),loadMarket:loadDetectedMarket});setupSidebarTabs();setupScanner();setupFundingRank();const sharedBacktestStore=globalThis.BacktestCache?.open();const sharedStore={get:async(k,n)=>(await sharedBacktestStore).get(k,n),put:async(k,d,o)=>(await sharedBacktestStore).put(k,d,o),deletePage:async(k)=>(await sharedBacktestStore).deletePage(k),keys:async()=>(await sharedBacktestStore).keys(),info:async()=>(await sharedBacktestStore).info()};const sharedAdapter=globalThis.BacktestCache?.adapter({candlePage,fundingPage,store:sharedStore});const resolveSharedListing=async(symbol,signal)=>{const norm=String(symbol||'').trim().toUpperCase(),base=norm.replace(/USDT$/,'');const catRow=sharedCatalog?.lookup?.('BINANCE',norm)||sharedCatalog?.lookup?.('BINANCE',base);if(catRow?.listedAt&&catRow.listedAt>1567296000)return catRow.listedAt;try{const probe=await json('https://fapi.binance.com/fapi/v1/klines',{symbol:norm,interval:'1m',startTime:0,limit:1},signal);if(Array.isArray(probe)&&probe.length&&Number.isFinite(probe[0]?.[0]))return Math.floor(probe[0][0]/1000);}catch(_){}return null;};const sharedArchive=globalThis.BacktestArchive&&globalThis.TimeframeEngine?globalThis.BacktestArchive.create({candlePage:sharedAdapter.candlePage,store:sharedStore,prefetchCount:6,resolveListing:resolveSharedListing,lower:(tf,symbol)=>1567296000}):null;const sharedBacktestData=globalThis.BacktestData?.create(sharedArchive?{...sharedAdapter,candlePage:sharedArchive.candlePage}:sharedAdapter);globalThis.ChartDashboard?.bind({workspace:chartWorkspace,selectMarket:loadDetectedMarket,chartWorkspace:globalThis.ChartWorkspace,backtestData:sharedBacktestData,onBacktestJump:async(m,time)=>{if(globalThis.ChartWorkspace?.selectActive(m,{kind:'date',time}))return;if(loadedMarket&&m.ex===loadedMarket.ex&&m.symbol===loadedMarket.symbol&&m.int===loadedMarket.int)await jumpToChartDate(time,new AbortController().signal,m.int);else await selectWorkspaceMarket(m,{kind:'date',time});}});globalThis.ChartSidebar=globalThis.WorkspaceSidebar?.bind({window:globalThis,workspace:chartWorkspace,onVisibilityChange:()=>signalSidebar?.render?.()});}
loadData();
