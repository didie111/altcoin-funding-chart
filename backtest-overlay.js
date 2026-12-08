(function(root,factory){'use strict';if(typeof module==='object'&&module.exports)module.exports=factory(require('./backtest-engine.js'),require('./timeframes.js'));else root.BacktestOverlay=factory(root.BacktestEngine,TimeframeEngine);})(typeof globalThis!=='undefined'?globalThis:this,function(E,T){
 'use strict';
 const clean=s=>String(s||'').replace(/[-_]/g,'');
 function displayTimeframe(result){const source=result.market,view=result.displayMarket;return view&&view.ex===source?.ex&&clean(view.symbol)===clean(source.symbol)&&Object.hasOwn(T.seconds,view.int)?view.int:source?.int;}
 function matches(result,market){return result&&market&&result.market?.ex===market.ex&&clean(result.market.symbol)===clean(market.symbol)&&displayTimeframe(result)===market.int;}
 function lower(rows,time,key='time'){let lo=0,hi=rows.length;while(lo<hi){const mid=(lo+hi)>>>1;if(rows[mid][key]<time)lo=mid+1;else hi=mid;}return lo;}
 const levels=[['avgPrice','평단','#8ab8ff'],['takeProfit','TP 익절','#34d399'],['stopLoss','SL 손절','#fb7185']];
 const entryTypes={
  initial:['첫 BUY','#60a5fa'],step_pct:['직전 체결가 대비 하락','#fbbf24'],
  rsi_cross_up:['테스트 주기 RSI 상향 돌파','#22d3ee'],rsi_cross_up_1m:['1분봉 고정 RSI 상향 돌파','#c4b5fd'],
  rsi_oversold:['RSI 과매도 이하 마감','#f9a8d4'],bar:['다음 봉마다 진입','#5eead4']
 };
 const displaySections=[
  {label:'거래 가격선',items:[...levels,['exit','청산 체결','#e2e8f0'],['tails','짧은 선 연장','#94a3b8']]},
  {label:'진입 신호와 체결',items:Object.entries(entryTypes).map(([key,[label,color]])=>[key,label,color])}
 ];
 const displayKey='backtest-chart-display-v1',displayEvent='backtest-chart-display',keys=displaySections.flatMap(s=>s.items.map(([key])=>key));
 function displayOptions(input){return Object.fromEntries(keys.map(key=>[key,input?.[key]!==false]));}
 function readDisplay(storage){try{return displayOptions(JSON.parse((storage??globalThis.localStorage)?.getItem(displayKey)||'null'));}catch{return displayOptions();}}
 function entryTrace(result,trade,index){
  const entry=trade.entries[index],config=result.config||{},signal=entry?.signal,first=index===0;
  if(!entry)return null;
  const candidate=signal?.kind||(first?config.entryTrigger:config.splitTrigger),kind=typeof candidate==='string'?candidate:null,key=first?'initial':kind;
  if(!Object.hasOwn(entryTypes,key))return null;
  const timeframe=signal?.timeframe||(kind==='rsi_cross_up_1m'?'1m':config.timeframe||result.market?.int);
  const time=signal?.time??(first?trade.fundingCondition?.signalTime:entry.time)??entry.time;
  const barTime=signal?.barTime??(Object.hasOwn(T.seconds,timeframe)&&Number.isFinite(time)?T.shift(time,timeframe,-1):null);
  const referencePrice=signal?.referencePrice??(kind==='step_pct'&&Number.isFinite(config.splitStepPct)&&Number.isFinite(trade.entries[index-1]?.price)?trade.entries[index-1].price*(1-config.splitStepPct/100):null);
  const threshold=signal?.threshold??(kind?.startsWith('rsi_')?config.rsiOversold:null);
  const rsiName=kind==='rsi_cross_up_1m'?'1분 RSI':kind==='rsi_cross_up'&&timeframe==='1m'?'1분 RSI':'RSI';
  const gradeNote=signal?.supportGrade==='box'?' · 박스권 복귀':signal?.supportGrade==='normal'?' · 일반 지지':'';
  const short=kind==='bb_reentry'?'볼린저 아래 밴드 복귀':kind==='div_wick'?'꼬리 다이버전스'+gradeNote:kind==='div_regular'?'일반 다이버전스'+gradeNote:kind==='step_pct'?(Number.isFinite(config.splitStepPct)?'하락 '+config.splitStepPct+'%':'추가 하락'):kind==='bar'?'매 봉':kind==='rsi_oversold'?'RSI ≤ '+(threshold??'설정선'):kind?.startsWith('rsi_')?rsiName+' '+(threshold??'설정선')+'↑':'';
  const label=first?'첫 BUY'+(short?' · '+short:''):(entry.step??index+1)+'차 · '+short;
  return {key,kind,label,color:entryTypes[key][1],timeframe,time,barTime,referencePrice,threshold,rsi:signal?.rsi,previousRsi:signal?.previousRsi,low:signal?.low,close:signal?.close,lower:signal?.lower,previousLower:signal?.previousLower,previousClose:signal?.previousClose};
 }
 function markers(result,bars,display,{nativeEntries=true}={}){
  if(!result||!bars.length)return [];const interval=displayTimeframe(result),rows=result.signals||[],visible=rows.slice(lower(rows,bars[0].time),lower(rows,T.end(bars.at(-1).time,interval))),groups=[],entries=new Map();
  for(const s of visible){const exit=s.type==='EXIT',key=exit?'exit':s.type==='BUY_INITIAL'?'initial':result.config?.splitTrigger;
   if(display?.[key]===false||!exit&&!nativeEntries)continue;
   const i=T.indexAt(bars,s.time,interval);if(i<0)continue;const time=bars[i].time,marker={time,position:exit?'aboveBar':'belowBar',color:s.type==='BUY_INITIAL'?'#60a5fa':s.type==='DCA_BUY'?'#22d3ee':s.reason==='STOP_LOSS'?'#fb7185':s.reason==='TAKE_PROFIT'?'#34d399':'#c4b5fd',shape:exit?'arrowDown':'arrowUp',text:E.signalLabel(s)};
   if(exit){groups.push({marker});continue;}
   let group=entries.get(time);if(!group){group={marker,initial:false,steps:[]};entries.set(time,group);groups.push(group);}if(s.type==='BUY_INITIAL')group.initial=true;else group.steps.push(s.step);
  }
  const stride=Math.max(1,Math.ceil(groups.length/180));return groups.filter((_,i)=>i%stride===0).map(g=>{if(g.steps?.length){const first=Math.min(...g.steps),last=Math.max(...g.steps);g.marker.text=(g.initial?'BUY 1 · ':'')+'DCA '+first+(last>first?'–'+last:'');g.marker.color='#22d3ee';}return g.marker;});
 }
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 function geometry(result,{chart,series,bars,width,height,display}){
  const scene={segments:[],exits:[],entries:[],groups:[]};if(!result?.trades?.length||!bars.length||width<=0||height<=0)return scene;
  const scale=chart.timeScale(),range=scale.getVisibleRange();if(!range)return scene;
  const interval=displayTimeframe(result),from=Number(range.from),to=T.end(Number(range.to),interval),spacing=scale.options().barSpacing;
  if(!Number.isFinite(from)||!Number.isFinite(to)||!(spacing>0))return scene;
  // Use the chart's real time coordinates, including when older price pages
  // are prepended or the rendered data window changes. Never snap a gap to a bar.
  const x=time=>{let i=lower(bars,time);if(i>=bars.length||bars[i].time>time)i--;if(i<0)return null;
   let bar=bars[i],anchor=scale.timeToCoordinate(bar.time);
   // The right edge is the end of the final visible candle. The next candle
   // may exist in history but not in the chart's current render window yet.
   if(!Number.isFinite(anchor)&&time===bar.time&&i>0&&T.end(bars[i-1].time,interval)===time){bar=bars[i-1];anchor=scale.timeToCoordinate(bar.time);}
   const end=T.end(bar.time,interval);if(time>end)return null;
   return Number.isFinite(anchor)?anchor+(time-bar.time)/(end-bar.time)*spacing:null;
  };
  // The candle that actually filled the exit (wicks included) and the TP/SL level
  // that was in force, so the chart shows the real touch or gap instead of a guess.
  const exitCandle=trade=>{const i=T.indexAt(bars,trade.exitTime,interval),bar=i>=0?bars[i]:null,cx=bar?scale.timeToCoordinate(bar.time):null,
   last=trade.entries.at(-1),level=trade.exitReason==='STOP_LOSS'?last?.stopLoss:trade.exitReason==='TAKE_PROFIT'?last?.takeProfit:null,levelY=Number.isFinite(level)&&level>0?series.priceToCoordinate(level):null,out={level:Number.isFinite(level)?level:null,levelY:Number.isFinite(levelY)?levelY:null};
   if(bar&&Number.isFinite(bar.high)&&Number.isFinite(bar.low)&&Number.isFinite(cx)){const top=series.priceToCoordinate(bar.high),bottom=series.priceToCoordinate(bar.low);if(Number.isFinite(top)&&Number.isFinite(bottom))out.range={x:cx,top:Math.min(top,bottom),bottom:Math.max(top,bottom)};}
   return out;};
  const trades=result.trades,last=lower(trades,to,'entryTime');let index=Math.max(lower(trades,from,'exitTime'),last-80);
  for(;index<last;index++){
   const trade=trades[index],tradeId=trade.id??index+1,phases=[];
   for(let j=0;j<trade.entries.length;j++){
    const entry=trade.entries[j],next=trade.entries[j+1],until=next?.time??trade.exitTime;
    if(entry.time>=from&&Number.isFinite(entry.price)&&entry.price>0){
     const trace=entryTrace(result,trade,j);
     if(trace&&display?.[trace.key]!==false){
      const px=x(entry.time),py=series.priceToCoordinate(entry.price);
      let signal=null;
      if(Number.isFinite(trace.barTime)&&trace.barTime>=from&&trace.barTime<to){
       const sx=x(trace.barTime),source=trace.timeframe===interval?bars[lower(bars,trace.barTime)]:null;
       const signalPrice=trace.referencePrice??trace.close??(source?.time===trace.barTime?source.close:null);
       const sy=Number.isFinite(signalPrice)?series.priceToCoordinate(signalPrice):null;
       if(Number.isFinite(sx)&&sx>=0&&sx<=width&&Number.isFinite(sy)&&sy>=0&&sy<=height)signal={x:sx,y:sy};
      }
      const fill=entry.time<to&&Number.isFinite(px)&&Number.isFinite(py)&&px>=0&&px<=width&&py>=0&&py<=height?{x:px,y:py}:null;
      // 다이버전스 진입: 두 번째 저점과 직전 저점을 잇는 선을 가격 차트에 그려 어디서 발생했는지 보이게 한다.
      let div=null;const ds=entry.signal;
      if(ds&&String(ds.kind).startsWith('div_')&&Number.isFinite(ds.pivotTime)&&Number.isFinite(ds.previousPivotTime)&&Number.isFinite(ds.low)&&Number.isFinite(ds.previousLow)){
       const x1=x(ds.previousPivotTime),x2=x(ds.pivotTime),y1=series.priceToCoordinate(ds.previousLow),y2=series.priceToCoordinate(ds.low);
       if([x1,x2,y1,y2].every(Number.isFinite)){
        div={x1,y1,x2,y2,wick:ds.kind==='div_wick',grade:ds.supportGrade,zone:null,box:null};
        // 지지로 본 가격대(저점 ±허용 폭)와, 박스권 복귀 등급이면 그 박스를 같이 그려 어디를 지지로 판단했는지 보이게 한다.
        const zh=Number.isFinite(ds.supportZoneHigh)?series.priceToCoordinate(ds.supportZoneHigh):null,zl=Number.isFinite(ds.supportZoneLow)?series.priceToCoordinate(ds.supportZoneLow):null;
        const bx1=Number.isFinite(ds.supportBoxFrom)?x(ds.supportBoxFrom):null,bx2=Number.isFinite(ds.supportBoxTo)?x(ds.supportBoxTo):null;
        if(Number.isFinite(zh)&&Number.isFinite(zl)&&ds.supportGrade!=='none')div.zone={x1:Math.max(0,Number.isFinite(bx1)?bx1:x1-60),y1:Math.min(zh,zl),y2:Math.max(zh,zl)};
        const bh=Number.isFinite(ds.supportBoxHigh)?series.priceToCoordinate(ds.supportBoxHigh):null,bl=Number.isFinite(ds.supportBoxLow)?series.priceToCoordinate(ds.supportBoxLow):null;
        if(ds.supportGrade==='box'&&Number.isFinite(bh)&&Number.isFinite(bl)&&Number.isFinite(bx2))div.box={x1:Math.max(0,Number.isFinite(bx1)?bx1:0),x2:bx2,y1:Math.min(bh,bl),y2:Math.max(bh,bl)};
       }
      }
      if(fill||signal)scene.entries.push({fill,signal,div,tradeId,step:entry.step??j+1,value:entry.price,...trace});
     }
    }
    if(until<from||entry.time>=to)continue;
    // Clip the dates before projection: a spanning position can start outside
    // the loaded chart window, but its visible part still has exact coordinates.
    const a=x(Math.max(from,entry.time)),b=x(Math.min(to,until));if(!Number.isFinite(a)||!Number.isFinite(b))continue;
    const x1=Math.max(0,a);let x2=Math.min(width,b);if(x2<x1)continue;
    // A phase that ends quickly still gets a readable average line: at least 20 candles long.
    const minLength=Math.max(24,20*spacing);if(next&&x2-x1<minLength)x2=Math.min(width,x1+minLength);
    // The muted tail is a display aid after the actual exit. Never extend a
    // previous average or TP/SL into the next DCA phase or the next trade.
    const following=trades[index+1]?.entryTime,followingX=Number.isFinite(following)&&following<to?x(following):null;
    const tailEnd=display?.tails!==false&&!next&&until<to&&x2-x1<minLength?Math.max(x2,Math.min(width,x1+minLength,Number.isFinite(followingX)?followingX-3:width)):x2;
    const group={tradeId,step:entry.step??j+1,lines:[]};
    for(const [key,label,color]of levels){
     const value=entry[key];if(display?.[key]===false||!Number.isFinite(value)||value<=0)continue;const y=series.priceToCoordinate(value);if(!Number.isFinite(y)||y<0||y>height)continue;
     const line={x1,x2,tailEnd,y,value,label:key==='avgPrice'?group.step+'차 '+label:label,color,tradeId,step:group.step,key};scene.segments.push(line);group.lines.push(line);
    }
    if(group.lines.length)phases.push(group);
   }
   // Identify the average that was in force before each later fill. Keep TP
   // and SL labels on the latest visible phase to avoid covering the candles.
   for(let j=0;j<phases.length-1;j++){
    const phase=phases[j],average=phase.lines.find(line=>line.key==='avgPrice');
    if(average&&average.x2-average.x1>=20)scene.groups.push({...phase,prior:true,lines:[average]});
   }
   for(let j=0;j<phases.length-1;j++)for(const line of phases[j].lines)line.prior=true;
   if(phases.length)scene.groups.push(phases.at(-1));
   if(display?.exit!==false&&trade.exitTime>=from&&trade.exitTime<to){const px=x(trade.exitTime),py=series.priceToCoordinate(trade.exitPrice);
    if(Number.isFinite(px)&&Number.isFinite(py)&&px>=0&&px<=width&&py>=0&&py<=height)scene.exits.push({x:px,y:py,color:trade.exitReason==='STOP_LOSS'?'#fb7185':trade.exitReason==='TAKE_PROFIT'?'#34d399':'#c4b5fd',tradeId,reason:trade.exitReason,returnPct:trade.returnPct,price:trade.exitPrice,netPnl:trade.netPnl,...exitCandle(trade)});
   }
  }return scene;
 }
 // Candle boxes (sorted by x) let labels find empty chart space. A label may
 // only cover candles when no free spot exists; prior-phase labels never do.
 function candleBoxes({chart,series,bars,width}){
  const out=[],scale=chart?.timeScale?.(),range=scale?.getVisibleRange?.();if(!range||!bars?.length)return {boxes:out,half:0};
  const half=Math.max(1,(scale.options().barSpacing||0)*.4);
  for(let i=Math.max(0,lower(bars,Number(range.from))-1);i<bars.length&&bars[i].time<=Number(range.to);i++){
   const b=bars[i];if(!Number.isFinite(b.high)||!Number.isFinite(b.low))continue;
   const cx=scale.timeToCoordinate(b.time),y1=series.priceToCoordinate(b.high),y2=series.priceToCoordinate(b.low);
   if(Number.isFinite(cx)&&Number.isFinite(y1)&&Number.isFinite(y2)&&cx>=-half&&cx<=width+half)out.push({x:cx-half,y:Math.min(y1,y2),width:half*2,height:Math.abs(y2-y1)+1});
  }return {boxes:out,half};
 }
 function labelLayout(groups,{width,height,measure,format,blocked}){
  const labels=[],padding=4,top=22,boxes=blocked?.boxes||[],reach=(blocked?.half||0)*2;if(width<60||height<top+16+padding)return labels;
  const overlaps=(a,b)=>a.x<b.x+b.width+3&&a.x+a.width+3>b.x&&a.y<b.y+b.height+3&&a.y+a.height+3>b.y;
  // Area of candles under a label. Candles are sorted by x, so only scan the label's columns.
  const covered=box=>{let lo=0,hi=boxes.length;while(lo<hi){const mid=(lo+hi)>>>1;if(boxes[mid].x<box.x-reach)lo=mid+1;else hi=mid;}
   let area=0;for(;lo<boxes.length&&boxes[lo].x<box.x+box.width;lo++){const c=boxes[lo],w=Math.min(box.x+box.width,c.x+c.width)-Math.max(box.x,c.x),h=Math.min(box.y+box.height,c.y+c.height)-Math.max(box.y,c.y);if(w>0&&h>0)area+=w*h;}return area;};
  // Recent visible trades get first choice when the chart is very dense. Bounds
  // and text measurement come from this pane, so split/fullscreen sizes agree.
  for(const group of [...groups].reverse())for(const line of [...group.lines].sort((a,b)=>a.y-b.y)){
   if(labels.length>=48)return labels;const lineHeight=line.big?22:16;let text=line.noValue?line.label:line.label+' '+format(line.value)+(line.exitPnl?' · '+line.exitPnl+' USDT'+(line.gapNote||''):''),w=Math.ceil(measure(text,line.big))+10;
   const compact=line.compact||(line.key==='avgPrice'?line.label+' '+format(line.value):'');
   if(w>width-2*padding&&compact){text=compact;w=Math.ceil(measure(text,line.big))+10;}
   if(w>width-2*padding)continue;const labelEnd=line.tailEnd??line.x2,anchorX=clamp(group.prior?(line.x1+line.x2)/2:line.x2,padding,width-padding),anchorY=line.y;
   const positions=group.prior?[line.x1+3,clamp(anchorX-w/2,padding,width-padding-w),line.x2-w-3]:[labelEnd+6,line.x2-w-4,line.x1-w-8,clamp(anchorX-w/2,padding,width-padding-w)];let best=null;
   for(const left of positions){if(left<padding||left+w>width-padding)continue;
    for(const offset of [0,-18,18,-36,36,-54,54,-72,72,-90,90]){const box={x:left,y:clamp(anchorY-lineHeight/2+offset,top,height-padding-lineHeight),width:w,height:lineHeight};
     if(labels.some(other=>overlaps(box,other)))continue;
     const cost=covered(box)+Math.abs(offset)*.01;if(!best||cost<best.cost)best={box,cost};
     if(cost<1)break;
    }if(best&&best.cost<1)break;
   }
   // A label that would sit on candles is dropped for prior phases and fill notes; the line itself stays visible.
   // Entry notes may cover a little of a candle (never most of it); earlier-average labels never do.
   if(best&&(best.cost<1||(group.prior?best.cost<best.box.width*best.box.height*.15:!line.compact||best.cost<best.box.width*best.box.height*.3)))labels.push({...best.box,text,color:line.color,anchorX,anchorY,tradeId:group.tradeId,key:line.key,big:!!line.big,fillStep:line.fillStep,prior:!!group.prior,line});
  }return labels;
 }
 function draw(ctx,result,options){
  const {chart,width,height,series}=options,scene=geometry(result,options);if(!scene.segments.length&&!scene.exits.length&&!scene.entries.length)return;
  ctx.save();try{
   ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip();ctx.font='10.5px sans-serif';ctx.setLineDash([]);ctx.lineCap='round';
   const stroke=(x1,y1,x2,y2,color,weight)=>{ctx.strokeStyle=color;ctx.lineWidth=weight;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();};
   const dot=(p,color,r)=>{ctx.fillStyle=color;ctx.beginPath();ctx.arc(p.x,p.y,r,0,2*Math.PI);ctx.fill();};
   // Entry notes ("2차 · 하락 7%") sit beside each fill; the first BUY is larger.
   // Exit notes: TP/SL, return %, fill price and net P&L beside the exact exit candle.
   const exitName={TAKE_PROFIT:'TP 익절',STOP_LOSS:'SL 손절'},signed=(v,d)=>Number.isFinite(v)?(v>0?'+':v<0?'−':'')+Math.abs(v).toFixed(d):'—';
   const exits=scene.exits.slice(-18).map(p=>{const name=exitName[p.reason]||'청산',pct=Number.isFinite(p.returnPct)?' '+signed(p.returnPct,2)+'%':'',short=name.slice(0,2)+pct;
    return {tradeId:p.tradeId,lines:[{x1:p.x-8,x2:p.x,tailEnd:p.x+8,y:p.y,color:p.color,key:'exit',tradeId:p.tradeId,value:p.price,label:name+pct,noValue:false,exitPnl:Number.isFinite(p.netPnl)?signed(p.netPnl,2):'',gapNote:Number.isFinite(p.level)&&(p.reason==='STOP_LOSS'&&p.price<p.level*.9995||p.reason==='TAKE_PROFIT'&&p.price>p.level*1.0005)?' · 시가 갭':'',compact:short,fillStep:'exit'}]};});
   const fills=scene.entries.filter(e=>e.fill).slice(-18).map(e=>({tradeId:e.tradeId,lines:[{...e,x1:e.fill.x-8,x2:e.fill.x,tailEnd:e.fill.x+8,y:e.fill.y,compact:e.label,noValue:true,big:e.key==='initial',fillStep:e.step}]}));
   const formatter=series.priceFormatter(),font=big=>big?'bold 14px sans-serif':'10.5px sans-serif',labels=labelLayout([...scene.groups.map(g=>{const out=scene.exits.find(p=>p.tradeId===g.tradeId&&!g.prior);return out?{...g,lines:g.lines.filter(l=>!(l.key==='takeProfit'&&out.reason==='TAKE_PROFIT'||l.key==='stopLoss'&&out.reason==='STOP_LOSS'))}:g;}),...fills,...exits],{width,height,measure:(text,big)=>{ctx.font=font(big);const w=ctx.measureText(text).width;ctx.font=font(false);return w;},format:value=>formatter.format(value),blocked:candleBoxes(options)});
   // Zoomed in, a label can cover the whole line. Keep it readable by
   // continuing every line 20 candles past the right edge of its own label.
   const reach=20*(chart.timeScale().options().barSpacing||0);
   for(const label of labels){if(label.fillStep!==undefined)continue;const line=label.line,end=Math.min(width,label.x+label.width+reach);
    if(label.x<line.x2){if(line.x2<end)line.x2=end;}else if((line.tailEnd??line.x2)<end)line.tailEnd=end;}
   for(const s of scene.segments){
    if(s.prior&&s.key!=='avgPrice')continue;// replaced TP/SL levels are no longer active; hiding them keeps the chart clear
    // Earlier averages are thin and slightly faint so the current phase stands out.
    const weight=s.prior?1:1.5;
    if(s.tailEnd>s.x2){ctx.globalAlpha=s.prior?.8:.75;stroke(s.x2,s.y,s.tailEnd,s.y,s.color,weight);ctx.globalAlpha=1;}
    if(s.tailEnd>s.x2||s.x2===s.x1)dot({x:s.x2,y:s.y},s.color,1.8);
    if(s.x2>s.x1){if(s.prior)ctx.globalAlpha=.8;stroke(s.x1,s.y,s.x2,s.y,s.color,weight);ctx.globalAlpha=1;}
   }
   for(const e of scene.entries){
    if(e.div?.zone){const z=e.div.zone,green=e.div.grade==='box';ctx.save();ctx.globalAlpha=.12;ctx.fillStyle=green?'#34d399':'#9ca3af';ctx.fillRect(z.x1,z.y1,Math.max(1,e.div.x2-z.x1),Math.max(1,z.y2-z.y1));ctx.globalAlpha=.7;ctx.font='10px sans-serif';ctx.textAlign='left';ctx.textBaseline='bottom';ctx.fillStyle=green?'#34d399':'#9ca3af';ctx.fillText('지지 구간',z.x1+3,z.y1-2);ctx.restore();}
    if(e.div?.box){const b=e.div.box;ctx.save();ctx.globalAlpha=.9;ctx.setLineDash([4,3]);const bx2=Math.max(b.x1+1,b.x2),by2=Math.max(b.y1+1,b.y2);stroke(b.x1,b.y1,bx2,b.y1,'#34d399',1);stroke(bx2,b.y1,bx2,by2,'#34d399',1);stroke(bx2,by2,b.x1,by2,'#34d399',1);stroke(b.x1,by2,b.x1,b.y1,'#34d399',1);ctx.setLineDash([]);ctx.font='bold 10px sans-serif';ctx.textAlign='left';ctx.textBaseline='top';ctx.fillStyle='#34d399';ctx.fillText('박스권',b.x1+3,b.y2+3);ctx.restore();}
    if(e.div){const d=e.div,tone=d.wick?'#fbbf24':'#60a5fa';ctx.save();ctx.globalAlpha=.95;ctx.setLineDash([5,3]);stroke(d.x1,d.y1,d.x2,d.y2,tone,1.5);ctx.setLineDash([]);dot({x:d.x1,y:d.y1},tone,3.2);dot({x:d.x2,y:d.y2},tone,3.8);
     ctx.font='bold 10px sans-serif';ctx.textAlign='center';ctx.textBaseline='top';ctx.fillStyle=tone;ctx.fillText('저점1',d.x1,d.y1+6);ctx.fillText('저점2',d.x2,d.y2+6);ctx.restore();}
    const {fill,signal,color}=e;
    if(signal&&fill&&fill.x-signal.x>=5){ctx.globalAlpha=.44;stroke(signal.x,signal.y,fill.x,signal.y,color,1);stroke(fill.x,signal.y,fill.x,fill.y,color,1);ctx.globalAlpha=1;}
    if(signal&&(!fill||Math.hypot(fill.x-signal.x,fill.y-signal.y)>=5)){
     const {x,y}=signal;ctx.fillStyle='#111827';ctx.strokeStyle=color;ctx.lineWidth=1.5;ctx.beginPath();
     ctx.moveTo(x,y-4);ctx.lineTo(x+4,y);ctx.lineTo(x,y+4);ctx.lineTo(x-4,y);ctx.lineTo(x,y-4);ctx.fill();ctx.stroke();
    }
    if(fill){stroke(fill.x-6,fill.y,fill.x+6,fill.y,color,1.6);dot(fill,'#111827',3.6);dot(fill,color,2.6);}
   }
   // Exit candle: bracket over the full high-low range, the TP/SL level across the candle, and a dashed gap to the fill when it opened past the level.
   const barHalf=Math.max(3,(chart.timeScale().options().barSpacing||0)*.45);
   for(const p of scene.exits){
    if(Number.isFinite(p.levelY)){if(Math.abs(p.levelY-p.y)>3){ctx.globalAlpha=.75;ctx.setLineDash([3,3]);stroke(p.x,p.levelY,p.x,p.y,p.color,1.2);ctx.setLineDash([]);ctx.globalAlpha=1;}stroke(p.x-barHalf-5,p.levelY,p.x+barHalf+5,p.levelY,p.color,1.8);}
    if(p.range){const bx=p.range.x+barHalf+6;ctx.globalAlpha=.9;stroke(bx-4,p.range.top,bx,p.range.top,p.color,1.6);stroke(bx,p.range.top,bx,p.range.bottom,p.color,1.6);stroke(bx-4,p.range.bottom,bx,p.range.bottom,p.color,1.6);ctx.globalAlpha=1;}
   }
   for(const p of scene.exits){dot(p,'#111827',4.8);dot(p,p.color,3.4);}
   // Fills whose note found no room keep just their step number.
   if(scene.entries.length<=40){ctx.font='bold 9px sans-serif';ctx.textAlign='center';ctx.textBaseline='bottom';ctx.shadowColor='#0b1020';ctx.shadowBlur=3;
    for(const e of scene.entries)if(e.fill&&!labels.some(l=>l.fillStep===e.step&&l.tradeId===e.tradeId)){ctx.fillStyle=e.color;ctx.fillText(String(e.step),e.fill.x,e.fill.y-5);}ctx.shadowBlur=0;ctx.font='10.5px sans-serif';}
   ctx.textAlign='left';ctx.textBaseline='middle';ctx.lineWidth=1;
   for(const label of labels){
    const edgeX=clamp(label.anchorX,label.x,label.x+label.width),edgeY=clamp(label.anchorY,label.y,label.y+label.height);
    ctx.globalAlpha=.7;ctx.strokeStyle=label.color;ctx.beginPath();ctx.moveTo(label.anchorX,label.anchorY);ctx.lineTo(edgeX,edgeY);ctx.stroke();ctx.globalAlpha=1;
    ctx.fillStyle='#111827b8';ctx.fillRect(label.x,label.y,label.width,label.height);ctx.fillStyle=label.color;ctx.fillRect(label.x,label.y,2,label.height);ctx.font=font(label.big);ctx.fillText(label.text,label.x+5,label.y+label.height/2);ctx.font=font(false);
   }
  }finally{ctx.restore();}
 }
 function create(getState){
  let attached=null;
  // The native series renderer runs after the chart has resolved its current
  // scales. An independent requestAnimationFrame canvas can read the old scale
  // during data replacement, vertical zoom, resizing or a historical date jump.
  const renderer={draw:target=>{if(!attached)return;const {result,market,bars,display}=getState();if(!matches(result,market))return;
   target.useMediaCoordinateSpace(({context,mediaSize})=>draw(context,result,{chart:attached.chart,series:attached.series,bars,display,width:mediaSize.width,height:mediaSize.height}));
  }},views=[{zOrder:()=> 'top',renderer:()=>renderer}];
  return {attached:parameters=>{attached=parameters;parameters.requestUpdate();},detached:()=>{attached=null;},paneViews:()=>views,updateAllViews(){},invalidate:()=>attached?.requestUpdate()};
 }
 return {matches,markers,geometry,candleBoxes,labelLayout,draw,create,entryTrace,displaySections,displayOptions,readDisplay,displayKey,displayEvent};
});
