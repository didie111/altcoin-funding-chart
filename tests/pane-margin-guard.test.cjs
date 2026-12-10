const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const path=require('path');const vm=require('vm');
const source=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
function load(){const start=source.indexOf('function clampAutoscaleMargins(');const end=source.indexOf('// indicators.js(StudyPanelManager)');assert.ok(start>0&&end>start);
 const context={};vm.createContext(context);vm.runInContext(source.slice(start,end).replace(/\(\(\)=>\{const proto=[\s\S]*$/,''),context);return context.clampAutoscaleMargins;}
const series=(height,top=.2,bottom=.1)=>({getPane:()=>({getHeight:()=>height}),priceScale:()=>({options:()=>({scaleMargins:{top,bottom}})})});
test('marker margins stay unchanged when the pane is tall enough',()=>{const clamp=load();const info={priceRange:null,margins:{above:24,below:24}};assert.equal(clamp(series(300),info),info);});
test('marker margins shrink on a squeezed pane so the price scale never flips',()=>{const clamp=load();
 for(const height of [120,60,30,8,0]){const out=clamp(series(height),{priceRange:null,margins:{above:40,below:30}});const usable=height*(1-.3);
  assert.ok(out.margins.above+out.margins.below<=usable*.5+1e-9,`height ${height}`);assert.ok(usable-out.margins.above-out.margins.below>=0);
  if(height>0)assert.ok(Math.abs(out.margins.above/out.margins.below-40/30)<1e-9);}});
test('infos without margins pass through untouched',()=>{const clamp=load();const info={priceRange:{minValue:1,maxValue:2}};assert.equal(clamp(series(10),info),info);assert.equal(clamp(series(10),null),null);});
test('the guard wraps every primitive attached to any series',()=>{assert.match(source,/proto\.attachPrimitive=function\(primitive\)/);assert.ok(source.indexOf('proto.__marginGuard=true')<source.indexOf('LC.createSeriesMarkers('));});
test('touch users pin the bottom-pane navigation with a single tap instead of a long press',()=>{
 assert.match(source,/hoveredPaneIndex===bottomPane\.index \|\| navTouchPinned/);
 assert.match(source,/e\.pointerType==='touch'\|\|e\.pointerType==='pen'/);
 const css=fs.readFileSync(path.join(__dirname,'..','chart-workspace.css'),'utf8');
 assert.match(css,/\.chart-touch-device #chartNavigation button\{width:32px/);assert.match(css,/\.chart-touch-overview #chartNavigation button\{width:22px/);});
test('timeframe changes join undo/redo in the order they happened',()=>{
 assert.match(source,/globalThis\.timeframeUndo\?\.record\(loadedMarket\)/);assert.match(source,/history:\(\)=>chartHistory/);
 const start=source.indexOf('var timeframeUndo=');const end=source.indexOf('// 지표 패널 매니저 (indicators.js)');let clock=0;const loads=[];
 const context={globalThis:{DrawingEngine:{stamp:()=>++clock}},duration:{'1m':60,'3m':180,'4h':14400},loadData:o=>{loads.push(o.timeframe);return Promise.resolve();},status(){},$:()=>({options:[]}),studyPanels:null,chartDrawings:null};
 vm.createContext(context);vm.runInContext(source.slice(start,end)+';globalThis.T=timeframeUndo;globalThis.H=chartHistory;',context);
 const T=context.globalThis.T,H=context.globalThis.H,m=int=>({ex:'BINANCE',symbol:'BTC',int});
 T.record(m('4h'));T.record(m('1m'));T.record(m('3m'));assert.equal(T.past.length,2);
 assert.ok(H.canUndo());H.undo();assert.deepEqual(loads,['1m']);T.record(m('1m'));assert.equal(T.past.length,1,'applying an undo must not record a new step');
 H.undo();T.record(m('4h'));assert.deepEqual(loads,['1m','4h']);assert.ok(!H.canUndo());H.redo();T.record(m('1m'));assert.deepEqual(loads,['1m','4h','1m']);
 T.record({ex:'BINANCE',symbol:'ETH',int:'5m'});assert.equal(T.past.length,1,'switching coins is not a timeframe step');});
test('pressing the tool in use again turns it off (toolbar, favorites, split cells)',()=>{
 const d=fs.readFileSync(path.join(__dirname,'..','chart-drawings.js'),'utf8');
 assert.match(d,/toggleTool\(id\)\{if\(E\.catalog\[id\]&&this\.tool===id&&!\['cross','pointer'\]\.includes\(id\)\)\{this\.setTool\('cross'\)/);
 assert.match(d,/\(\)=>this\.toggleTool\(this\.activeGroup\.get\(group\)\)/);assert.match(d,/if\(!this\.api\.drawOnActive\?\.\(id\)\)this\.toggleTool\(id\)/);
 assert.match(source,/drawingTool:id=>chartDrawings\.toggleTool\(id\)/);});
test('an inverted price scale is repaired every frame while keeping the manual range',()=>{
 assert.match(source,/function draw\(\)\{try\{repairInvertedScales\(\);\}catch\{\}/);
 assert.match(source,/if\(!o\.autoScale&&!again\)invertedScaleRestore\.set\(series,\{from:r\.from,to:r\.to\}\);scale\.applyOptions\(\{autoScale:true\}\)/);
 assert.match(source,/for\(const \[series,range\] of invertedScaleRestore\)\{invertedScaleRestore\.delete\(series\);try\{series\.priceScale\(\)\.setVisibleRange\(range\)/);});
test('live updates follow the newest bar whenever it is on screen (like TradingView)',()=>{
 assert.match(source,/followLatest:windowEnd===all\.length&&range\.to>=lastLocal-\.5/);
 assert.match(source,/if\(view\?\.followLatest&&Number\.isFinite\(view\.rightGap\)/);});
test('the indicator menu opens in the outer page for the selected cell and works in fullscreen',()=>{
 const ind=fs.readFileSync(path.join(__dirname,'..','indicators.js'),'utf8'),ws=fs.readFileSync(path.join(__dirname,'..','chart-workspace.js'),'utf8');
 assert.match(ind,/activeWindow\?\.\(\)\?\.chartIndicatorSource/);assert.match(ind,/document\.fullscreenElement \|\| document\.querySelector\('\.chart-fullscreen-fallback'\) \|\| document\.body/);
 assert.match(ws,/function activeWindow\(\)/);assert.match(ws,/chart-workspace-fullscreen/);
 assert.match(source,/action==='indicators'\|\|!globalThis\.ChartWorkspace\?\.runOnActive\(action\)/);});
test('zoom, right gap and pane heights survive a reload (touch included)',()=>{
 const ind=fs.readFileSync(path.join(__dirname,'..','indicators.js'),'utf8');
 assert.match(ind,/document\.addEventListener\('touchend', saveAfterResize/);assert.match(ind,/pointerType !== 'mouse'\) saveAfterResize\(\)/);
 assert.match(source,/else openSavedChartView\(\);/);assert.match(source,/const CHART_VIEW_KEY='funding-chart-view-v1'/);
 assert.match(source,/if\(!all\.length\|\|changingWindow\|\|chartViewRestoring\|\|layoutResizing\|\|!loadedMarket\?\.int\)return;/);});
test('A (auto) and L (log) button states per pane survive a reload',()=>{
 assert.match(source,/const PANE_SCALE_KEY='funding-chart-pane-scales-v1'/);
 assert.match(source,/else openSavedChartView\(\);restorePaneScales\(\);\}/);
 assert.match(source,/try\{rememberPaneScales\(\);\}catch\{\}/);
 assert.match(source,/sameMarket&&want\.range&&want\.range\.to>want\.range\.from\?want\.range:carried\|\|scale\.getVisibleRange\(\)/);});
test('늘린 지표 축은 거래소·종목·타임프레임마다 따로 기억하고, 처음 가는 타임프레임은 같은 종목 축을 이어받음',()=>{
 const vm=require('vm');const pick=s=>source.slice(source.indexOf('function '+s+'('),source.indexOf('\nfunction ',source.indexOf('function '+s+'(')+5));
 const ctx={cellRead:()=>null};vm.createContext(ctx);vm.runInContext(pick('paneScaleStore')+pick('paneScalePick')+pick('paneScaleCarry')+';this.store=paneScaleStore;this.pick=paneScalePick;this.carry=paneScaleCarry;',ctx);
 const items=ctx.store({market:'BINANCE|BTCUSDT|4h',panels:{rsi:{auto:false,range:{from:10,to:90}}}});
 assert.ok(items['BINANCE|BTCUSDT|4h'],'예전 저장 형식도 읽음');
 items['BINANCE|BTCUSDT|1h']={at:5,panels:{volume:{auto:false,range:{from:0,to:200},vmax:100}}};items['BINANCE|ETHUSDT|4h']={at:9,panels:{}};
 assert.equal(ctx.pick(items,'BINANCE|BTCUSDT|4h').mode,'symbol','다른 타임프레임에서 더 최근에 바꾼 축을 이어받음');assert.equal(ctx.pick(items,'BINANCE|BTCUSDT|1h').mode,'exact');
 assert.equal(ctx.pick(items,'BINANCE|BTCUSDT|15m').mode,'symbol');assert.equal(ctx.pick(items,'BINANCE|BTCUSDT|15m').entry.at,5,'같은 종목 중 가장 최근');
 assert.equal(ctx.pick(items,'BINANCE|SOLUSDT|4h').mode,'other');
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.carry('volume',{range:{from:0,to:200},vmax:100},'symbol',25))),{from:0,to:50},'거래량은 화면 최대 거래량 비율로');
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.carry('price',{range:{from:1,to:2}},'symbol',0))),{from:1,to:2});
 assert.equal(ctx.carry('price',{range:{from:1,to:2}},'other',0),null,'다른 종목 가격 범위는 이어받지 않음');
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.carry('rsi',{range:{from:5,to:95}},'other',0))),{from:5,to:95},'RSI는 0~100이라 다른 종목도 유지');
 assert.match(source,/PANE_SCALE_LIMIT=80/);assert.match(source,/cellWrite\(PANE_SCALE_KEY,\{market:state\.market,panels:items\[state\.market\]\.panels,items\}\)/);});
test('the split layout menu is pushed back inside the screen instead of being cut off',()=>{
 const ws=fs.readFileSync(path.join(__dirname,'..','chart-workspace.js'),'utf8');
 assert.match(ws,/left=Math\.max\(8,Math\.min\(Math\.round\(box\.right-width\),win\.innerWidth-width-8\)\)/);assert.match(ws,/menu\.style\.right='auto';menu\.style\.left=left\+'px'/);});
test('A/L controls step away from the live price label so the axis under it can be dragged',()=>{
 const ind=fs.readFileSync(path.join(__dirname,'..','indicators.js'),'utf8');
 assert.match(ind,/scaleControlTop\(p, item, controls\)/);assert.match(ind,/controls\.__beside = true;/);assert.match(ind,/const yieldToTools = controls\.__beside && open;/);});
test('touch devices fill the browser view instead of true fullscreen so the phone navigation bar stays, and Back closes it',()=>{
 assert.match(source,/function useViewportFill\(\)\{try\{return matchMedia\('\(hover: none\) and \(pointer: coarse\)'\)\.matches;/);
 assert.match(source,/history\.pushState\(\{\.\.\.\(history\.state \|\| \{\}\), chartFill: true\}/);assert.match(source,/addEventListener\('popstate'/);});
test('narrow phone cells show short timeframe names so the coin name stays readable',()=>{
 assert.match(source,/o\.dataset\.full\.replace\(\/\\s\*\\\(\[\^\)\]\*\\\)\\s\*\$\/,''\)/);
 const css=fs.readFileSync(path.join(__dirname,'..','chart-workspace.css'),'utf8');assert.match(css,/#chartTopbar #chartSymbolLabel\{min-width:34px!important/);});
test('분할 수를 바꿔도 트레이딩뷰처럼 캔들 폭·위치 유지(최소 폭에 걸렸던 값 복원, 크기 바뀌는 동안 저장 안 함, 다시 생긴 칸 설정 유지)',()=>{
 assert.match(source,/const layoutViews=new Map\(\)/);assert.match(source,/Math\.min\(80,desiredSpacing\?\?target\.spacing\)/);assert.match(source,/lockVisibleTimeRangeOnResize:false/);
 assert.match(source,/next\[loadedMarket\.int\+'@'\+viewPresentation\(\)\]=next\[loadedMarket\.int\]/);
 assert.match(source,/return ok\(stored\['\*'\]\)\|\|ok\(stored\[int\]\)/);
 const ws=fs.readFileSync(path.join(__dirname,'..','chart-workspace.js'),'utf8');
 assert.match(ws,/presentationKey:\(\)=>/);assert.match(ws,/if\(storage\.getItem\(base\+':cell'\+index\)!==null\)continue;/);});

test('타임프레임을 바꿔도 트레이딩뷰처럼 캔들 폭 유지, 최신이면 최신, 과거면 보던 날짜(왼쪽 끝) 유지',()=>{
 assert.match(source,/function captureTimeframeCarry\(\)/);assert.match(source,/function applyTimeframeCarry\(carry\)/);
 assert.match(source,/loadedMarket\.symbol===symbol&&loadedMarket\.int!==\$\('intervalSelect'\)\.value\)\{try\{timeframeCarry=captureTimeframeCarry\(\);/);
 assert.match(source,/const v=carry\?\{barSpacing:carry\.spacing,rightGap:carry\.rightGap,span:carry\.span\}:savedChartView\(\);/);
 assert.match(source,/&&!chartDateFocus\?\.carry\?chartDateFocus\?\.time:null/);});
test('분할을 바꿔 칸이 다시 만들어져도(30분 안) 보던 날짜로 조용히 돌아오고, 최신 봉은 오른쪽에 놓인다',()=>{
 assert.match(source,/async function restoreSavedPosition\(v,id\)/);assert.match(source,/v\.follow===false&&Number\.isFinite\(v\.leftTime\)&&Date\.now\(\)-\(Number\(v\.at\)\|\|0\)<1800000/);
 assert.match(source,/rng=center>=all\.length-1\?\{from:ix\+gap-width,to:ix\+gap\}:centeredRange\(ix,width\)/);});
test('지표 구분선: 위·아래 어느 쪽으로 끌어도 이어진 패널들이 차례로 줄어든다(지표 최소 12px, 가격 40px, 합계 유지)',()=>{
 const start=source.indexOf('const PANE_MIN_HEIGHT='),end=source.indexOf('(()=>{const host=$(\'unified-chart\');let active=null,drag=null;');
 const f=new Function(source.slice(start,end)+';return cascadePaneHeights;')();
 assert.deepEqual(f([200,31,52,62,32],0,200),[329,12,12,12,12]);
 assert.deepEqual(f([200,31,52,62,32],2,-300),[40,12,12,281,32]);
 assert.deepEqual(f([100,100],0,500),[188,12]);assert.deepEqual(f([100,100],0,-500),[40,160]);
 const sum=a=>a.reduce((x,y)=>x+y,0);assert.equal(sum(f([224,56,93,112,56],3,-100)),sum([224,56,93,112,56]));
 assert.match(source,/for\(const type of \['mousedown','touchstart'\]\)host\.addEventListener\(type,event=>\{if\(separatorOf\(event\)\)/);});
test('좁은 칸에서 위쪽 등락률 배지가 숨겨지면 작은 등락률을 따로 보여 준다',()=>{
 assert.match(source,/chartChangeMini\.id='chartChangeMini'/);assert.match(source,/const show=!chartChange\.hidden&&getComputedStyle\(chartChange\)\.display==='none';/);});

test('좁은 칸 등락률은 코인 이름 버튼 바로 아래(위쪽 막대를 늘려서) 보여 준다',()=>{
 assert.match(source,/bar\.classList\.toggle\('has-change-under',show\)/);const css=require('fs').readFileSync(require('path').join(__dirname,'..','chart-workspace.css'),'utf8');assert.match(css,/#chartTopbar\.has-change-under\{height:auto!important;padding-bottom:19px!important\}/);assert.doesNotMatch(css,/#chartTopbar\.has-change-under\{position:relative/);});
test('버튼이 지표 구분선 끌기 영역(z 50)보다 위라서 먼저 눌린다(전체화면·이름 접기·이름표 버튼·A/L)',()=>{
 const css=require('fs').readFileSync(require('path').join(__dirname,'..','chart-workspace.css'),'utf8');
 assert.match(css,/#chartFullscreenZone,#chartLegendToggle\{z-index:52!important\}/);assert.match(css,/#unified-chart \.panel-controls-layer\{z-index:51\}/);});
test('볼린저 이름표: 휴대폰 두 번 탭은 다른 지표처럼 도구 펼치기, 마우스 더블클릭은 설정',()=>{
 const ind=require('fs').readFileSync(require('path').join(__dirname,'..','indicators.js'),'utf8');
 assert.match(ind,/this\.titleTapped\('bb'\)/);assert.match(ind,/row\.classList\.toggle\('pane-tools-open', open\);/);assert.match(ind,/if \(this\.bbLegend\) this\.bbLegend\.__posSig = null;/);});
test('분할 칸에서 설정창을 열면 그 칸을 화면 전체로 띄웠다가 닫으면 원래대로',()=>{
 const ws=require('fs').readFileSync(require('path').join(__dirname,'..','chart-workspace.js'),'utf8'),css=require('fs').readFileSync(require('path').join(__dirname,'..','chart-workspace.css'),'utf8');
 assert.match(ws,/proto\.showModal=function\(\.\.\.args\)\{watch\(this\);hold\(this\);send\(\{type:'cell-dialog',open:true\}\)/);assert.match(ws,/if\(data\.type==='cell-dialog'\)/);
 assert.match(css,/#chartGrid \.chart-cell\.chart-cell-dialog-open\{position:fixed!important;/);});
test('분할 칸 설정창은 칸이 화면 전체로 커질 때까지 숨겼다가 한 번에 보인다',()=>{
 const ws=require('fs').readFileSync(require('path').join(__dirname,'..','chart-workspace.js'),'utf8'),css=require('fs').readFileSync(require('path').join(__dirname,'..','chart-workspace.css'),'utf8');
 assert.match(ws,/dialog\.classList\.add\('cell-dialog-pending'\)/);assert.match(ws,/proto\.showModal=function\(\.\.\.args\)\{watch\(this\);hold\(this\);/);assert.match(css,/dialog\.cell-dialog-pending\{visibility:hidden!important/);});
