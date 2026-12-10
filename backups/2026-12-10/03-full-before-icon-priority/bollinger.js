(function(root,factory){'use strict';if(typeof module==='object'&&module.exports)module.exports=factory();else root.BollingerEngine=factory();})(typeof self!=='undefined'?self:this,function(){
 'use strict';
 // 볼린저 밴드: 중간선 = 최근 length개 기준가의 단순이동평균, 위·아래 밴드 = 중간선 ± mult × 표준편차(모집단, 트레이딩뷰 ta.stdev와 같음).
 // 차트(indicators.js)와 백테스팅(backtest-engine.js)이 같은 계산을 씁니다.
 const DEFAULTS=Object.freeze({length:20,mult:2,source:'close',middleColor:'#f59e0b',bandColor:'#3b82f6',lineWidth:1,fill:true,fillOpacity:10});
 const SOURCES=['close','open','high','low','hl2','hlc3','ohlc4'];
 const SOURCE_LABELS={close:'종가',open:'시가',high:'고가',low:'저가',hl2:'(고+저)/2',hlc3:'(고+저+종)/3',ohlc4:'(시+고+저+종)/4'};
 function price(bar,source){
  switch(source){case 'open':return bar.open;case 'high':return bar.high;case 'low':return bar.low;case 'hl2':return (bar.high+bar.low)/2;case 'hlc3':return (bar.high+bar.low+bar.close)/3;case 'ohlc4':return (bar.open+bar.high+bar.low+bar.close)/4;default:return bar.close;}
 }
 const color=(value,fallback)=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value:fallback;
 function normalize(input={}){
  const s={...DEFAULTS,...(input&&typeof input==='object'?input:{})};
  const int=(v,min,max,d)=>{const n=Math.round(Number(v));return Number.isFinite(n)?Math.min(max,Math.max(min,n)):d;};
  const num=(v,min,max,d)=>{const n=Number(v);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):d;};
  return {length:int(s.length,2,500,DEFAULTS.length),mult:Math.round(num(s.mult,.1,10,DEFAULTS.mult)*100)/100,source:SOURCES.includes(s.source)?s.source:DEFAULTS.source,
   middleColor:color(s.middleColor,DEFAULTS.middleColor),bandColor:color(s.bandColor,DEFAULTS.bandColor),lineWidth:int(s.lineWidth,1,4,DEFAULTS.lineWidth),fill:s.fill!==false,fillOpacity:int(s.fillOpacity,0,60,DEFAULTS.fillOpacity)};
 }
 // count개의 봉에 대해 계산합니다. valueAt(i): i번째 기준가, breakAt(i): i번째 봉 앞에 데이터 공백이 있으면 true(창을 새로 시작).
 function calculate(count,valueAt,{length=DEFAULTS.length,mult=DEFAULTS.mult}={},breakAt=null){
  const middle=new Float64Array(count).fill(NaN),upper=new Float64Array(count).fill(NaN),lower=new Float64Array(count).fill(NaN);
  if(!Number.isSafeInteger(length)||length<1)throw Error('볼린저 밴드 기간을 확인하세요.');
  const window=new Float64Array(length);let filled=0,head=0;
  for(let i=0;i<count;i++){
   if(breakAt&&i>0&&breakAt(i)){filled=0;head=0;}
   const v=valueAt(i);if(!Number.isFinite(v)){filled=0;head=0;continue;}
   window[head]=v;head=(head+1)%length;if(filled<length)filled++;
   if(filled<length)continue;
   // 창 안의 값으로 매번 다시 합산해 누적 오차 없이 계산합니다(아주 작은 가격의 코인도 정확).
   let sum=0;for(let k=0;k<length;k++)sum+=window[k];const mean=sum/length;
   let sq=0;for(let k=0;k<length;k++){const d=window[k]-mean;sq+=d*d;}const sd=Math.sqrt(sq/length);
   middle[i]=mean;upper[i]=mean+mult*sd;lower[i]=mean-mult*sd;
  }
  return {middle,upper,lower};
 }
 function fromBars(bars,settings={}){const s=normalize(settings);return calculate(bars.length,i=>price(bars[i],s.source),s);}
 return {DEFAULTS,SOURCES,SOURCE_LABELS,normalize,price,calculate,fromBars};
});
