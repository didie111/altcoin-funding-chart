'use strict';
const ChartData = (() => {
  // History must not replace a newer live candle with an older page snapshot.
  function mergeHistory(bars, rows) {
    const values = new Map(rows.map(bar => [bar.time, bar]));
    for (const bar of bars) values.set(bar.time, bar);
    return [...values.values()].sort((a,b) => a.time-b.time);
  }
  function mergeLive(bars, rows, step, now=Date.now()/1000, endOfBar=time=>time+step) {
    const result=bars.slice(),changed=[];
    for (const row of [...rows].sort((a,b)=>a.time-b.time)) {
      let lo=0,hi=result.length;while(lo<hi){const mid=(lo+hi)>>>1;if(result[mid].time<row.time)lo=mid+1;else hi=mid;}
      const old=result[lo]?.time===row.time?result[lo]:null;
      if (old && (row.fetchedAt??Infinity)<(old.fetchedAt??0)) continue;
      const bar=old && endOfBar(row.time)>now ? {...row, open:old.open,
        high:Math.max(old.high,row.high), low:Math.min(old.low,row.low), volume:Math.max(old.volume,row.volume)} : row;
      if (!old || ['open','high','low','close','volume'].some(key=>old[key]!==bar[key])) changed.push(bar);
      if(old)result[lo]=bar;else result.splice(lo,0,bar);
    }
    return {bars:result,changed};
  }
  function historyRequests(bars, range, step, now=Date.now()/1000, calendar={}) {
    if (!bars.length || !range) return [];
    const margin=80, span=Math.max(100,range.to-range.from), requests=[],shift=calendar.shift||((time,n)=>time+n*step),endOfBar=calendar.end||((time)=>time+step);
    const add=(end,from,to,direction)=>requests.push({end:Math.floor(end*1000)-1,from,to,direction});
    if (range.from<margin) add(bars[0].time,shift(bars[0].time,-2000),shift(bars[0].time,-1),'older');
    const start=Math.max(1,Math.floor(range.from)-margin), end=Math.min(bars.length-1,Math.ceil(range.to)+margin);
    for(let i=start;i<=end;i++) {
      const left=bars[i-1].time, right=bars[i].time;
      if (right-left<=step*1.5) continue;
      const edge=i>(range.from+range.to)/2 ? Math.min(right,shift(left,Math.max(300,Math.ceil(span*2)))) : right;
      add(edge,endOfBar(left),shift(right,-1),'gap');
      if(requests.length>=3) break;
    }
    if(range.to>bars.length-1-margin && endOfBar(bars.at(-1).time)<(calendar.start?calendar.start(now):Math.floor(now/step)*step))
      add(now,endOfBar(bars.at(-1).time),now,'newer');
    return requests;
  }
  function countdown(time, interval, now=Date.now()/1000, closing=time+interval) {
    const remaining=Math.max(0,Math.ceil(closing-now));
    const h=Math.floor(remaining/3600),m=Math.floor(remaining%3600/60),s=remaining%60;
    const pad=v=>String(v).padStart(2,'0');
    // 하루 넘게 남으면 트레이딩뷰처럼 '21d 11h'(예전 '515:43:45'는 가격표를 넓혔습니다)
    if (h >= 24) return `${Math.floor(h/24)}d ${h%24}h`;
    return h ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }
  function currentCycle(quote, official, records, now=Date.now()/1000) {
    if(!quote || !Number.isFinite(quote.fetchedAt)) return null;
    const last=records.at(-1),before=records.at(-2),earlier=records.at(-3);
    const observed=last&&before?(last.time-before.time)/3600:null,prior=before&&earlier?(before.time-earlier.time)/3600:null;
    const repeated=observed===prior&&[1,2,4,6,8,12,24].includes(observed)?observed:null;
    const hours=quote.hours??official??repeated;
    if(!(hours>0))return null;
    const end=quote.nextTime??(last?last.time+hours*3600:null);
    if(!end || end<=quote.fetchedAt || end-hours*3600>quote.fetchedAt)return null;
    // Only the unsettled period confirmed by this quote; never fill old gaps.
    return {start:Math.max(end-hours*3600,last?.time??-Infinity),end:Math.min(end,now+1),hours,
      source:quote.hours||official?'official':'observed'};
  }
  function withCurrentCycle(previous,period){
    if(!period)return previous;
    const observed=previous?.observedHours??(!previous?.current?previous?.hours:null);
    return {hours:observed>0?Math.min(observed,period.hours):period.hours,observedHours:observed??null,current:true,source:period.source,mixed:previous?.mixed===true};
  }
  // 거래소가 준 가격 자릿수(호가 단위)만큼만 소수점을 표시합니다. 0.17119 → 5자리, 1.234 → 3자리.
  // 부동소수 오차(0.1+0.2)는 8자리에서 반올림한 뒤 끝의 0을 지워 셉니다. 최소 2자리, 최대 8자리.
  function pricePrecision(bars,limit=500){
    let digits=2;const start=Math.max(0,(bars?.length||0)-limit);
    for(let i=start;i<(bars?.length||0);i++){const b=bars[i];
      for(const v of [b.open,b.high,b.low,b.close]){
        if(!Number.isFinite(v))continue;const text=Math.abs(v).toFixed(8).replace(/0+$/,''),dot=text.indexOf('.');
        const d=dot<0?0:text.length-dot-1;if(d>digits)digits=d;if(digits>=8)return 8;
      }
    }
    return digits;
  }
  // 펀딩비(%)는 끝자리 0을 지우되 소수 4자리는 유지합니다. 0.008900% → 0.0089%, -0.012345% 그대로.
  // 휴대폰 가격축은 digits=4로 불러 축 폭을 줄입니다(-0.012345% → -0.0123, % 생략).
  function fundingPercent(v,digits=6){
    if(!Number.isFinite(v))return '';
    let text=v.toFixed(Math.max(4,Math.min(6,digits)));const dot=text.indexOf('.');
    while(text.length>dot+5&&text.endsWith('0'))text=text.slice(0,-1);
    // 휴대폰(digits=4)은 패널 이름 '펀딩비 (%)'에 단위가 있어 축 글자에서 %를 뺍니다.
    return (text==='-0.0000'?'0.0000':text)+(digits<6?'':'%');
  }
  return {mergeHistory,mergeLive,historyRequests,countdown,currentCycle,withCurrentCycle,pricePrecision,fundingPercent};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=ChartData;
