(function(root,factory){
 'use strict';const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;
 else root.ChartWorkspace=api.create(root);
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const exchangeIds=['BINANCE','BYBIT','BINGX','BITGET','MEXC','OKX','SPECIAL'],timeframes=['1m','3m','5m','15m','30m','1h','2h','4h','1d','1w','1M'],channel='funding-chart-workspace-v1',storageKey='funding-chart-layout-v1',maxCells=10;
 // 분할 칸마다 따로 저장하는 차트 설정(하단 지표·RSI, 오른쪽 신호 설정, 1차/극단 경고). 1번 칸은 기존 키, n번 칸은 키+':cell'+(n-1).
 const cellSettingKeys=['funding-chart-studies-v1','funding-chart-signal-settings-v1','funding-chart-thresholds-v1'];
 const layoutCount=value=>Number.isInteger(value)&&value>=1&&value<=maxCells?value:1;
 const cellIntervals=['4h','1h','15m','5m','1d','30m','2h','1w','3m','1m'];
 function market(value,fallback={ex:'BINANCE',symbol:'BTCUSDT',int:'4h'}){return {ex:exchangeIds.includes(value?.ex)?value.ex:fallback.ex,symbol:typeof value?.symbol==='string'&&/^[A-Z0-9_-]{1,48}$/.test(value.symbol)?value.symbol:fallback.symbol,int:timeframes.includes(value?.int)?value.int:fallback.int};}
 function preferences(value){return {layout:layoutCount(value?.layout),markets:Array.isArray(value?.markets)?value.markets.slice(0,maxCells).map(m=>m?market(m):null):[]};}
 // 새로 만든 분할 칸은 1번(기준) 차트의 지표·신호·경고 설정을 복제합니다. 그린 선은 코인별 저장이라 복제하지 않습니다.
 // 새로 생기는 칸에 기준 차트 설정을 복제합니다. 단, 그 칸이 예전에 쓰던 자기 설정(지표·패널 높이·신호·경고값)이 있으면 그대로 둡니다
 // (예: 5분할에서 꾸민 5번 칸 → 4분할 → 다시 5분할이면 5번 칸 설정 그대로).
 function seedCellSettings(storage,index){if(!storage||!(index>0))return;for(const base of cellSettingKeys){try{if(storage.getItem(base+':cell'+index)!==null)continue;const value=storage.getItem(base);if(value!==null&&value!==undefined)storage.setItem(base+':cell'+index,value);}catch{}}}
 function assetRevision(sources){let hash=2166136261;for(const char of sources.join('|')){hash^=char.charCodeAt(0);hash=Math.imul(hash,16777619);}return (hash>>>0).toString(36);}
 function embedUrl(href,value,index,revision){const url=new URL(href);url.hash='';url.search='';url.searchParams.set('chart-embed','1');url.searchParams.set('cell',String(index));if(revision)url.searchParams.set('build',revision);const m=market(value);for(const [key,v]of Object.entries(m))url.searchParams.set(key,v);return url.href;}
 function normalMobileViewport(previous,width,height,angle){
  if(!(Number.isFinite(width)&&width>0&&Number.isFinite(height)&&height>0))return previous;
  const rotated=Number.isFinite(angle)&&Number.isFinite(previous?.angle)&&angle!==previous.angle;
  // Some in-app browsers resize the WebView itself while hiding their bars,
  // which also changes svh. Only a new screen width or a rotation resets it.
  if(previous&&!rotated&&Math.abs(previous.width-width)<8)return previous;
  return {width,height:Math.round(height),angle};
 }
 function forwardPageSwipes(surface,enabled,scroll){
  // All chart surfaces reserve native gestures. Only a one-finger vertical
  // swipe on the plot is routed to the page when it is outside fullscreen.
  // Screen coordinates stay put even as scrolling moves the iframe itself.
  const point=t=>({x:Number.isFinite(t.screenX)?t.screenX:t.clientX,y:Number.isFinite(t.screenY)?t.screenY:t.clientY});
  let drag=null;
  surface.addEventListener('touchstart',event=>{
   const t=event.touches[0];
   if(event.touches.length!==1||!enabled(t)||event.target.closest?.('[data-panel-ui],[data-chart-nav],[data-chart-fullscreen],[data-pane-scale],[data-drawing-ui]')){drag=null;return;}
   const {x,y}=point(t);drag={id:t.identifier,x,y,last:y,axis:null};
  },{capture:true,passive:true});
  surface.addEventListener('touchmove',event=>{
   if(!drag)return;
   const t=event.touches[0];
   if(event.touches.length!==1||t.identifier!==drag.id||!enabled()){drag=null;return;}
   const {x,y}=point(t);
   if(!drag.axis){
    const dx=Math.abs(x-drag.x),dy=Math.abs(y-drag.y);
    if(dx+dy<5)return;
    // Match the chart library's drag direction threshold.
    drag.axis=dy>=dx*.5?'y':'x';
   }
   if(drag.axis!=='y'||!event.cancelable)return;
   event.preventDefault();event.stopPropagation();
   const delta=drag.last-y;drag.last=y;if(delta)scroll(delta);
  },{capture:true,passive:false});
  for(const type of ['touchend','touchcancel'])surface.addEventListener(type,()=>{drag=null;},{capture:true,passive:true});
 }
 function create(win){
  const doc=win.document,$=id=>doc.getElementById(id),params=new URLSearchParams(win.location.search),embedded=params.get('chart-embed')==='1';
  const touchQuery=win.matchMedia?.('(hover: none), (pointer: coarse)'),isTouch=()=>touchQuery?.matches===true;
  let saved;try{saved=preferences(JSON.parse(win.localStorage.getItem(storageKey)||'{}'));}catch{saved=preferences();}
  let mode=1,embeddedCount=4,api,grid,firstCell,picker,toggle,active=0,frames=[],startup=[],disposed=false,statusNode,maximized=-1,workspaceFullscreen=false,maximizeButton,workspaceButton;
  const ownCell=embedded?Number(params.get('cell')):0;
  const markets=saved.markets;
  const controls=[],drawingTools=[],listeners=new Set(),actions=new Set(['ruler','ruler-settings','lines','indicators']);
  const knownTool=id=>typeof id==='string'&&Object.hasOwn(win.DrawingEngine?.catalog||{},id);
  let pageDelta=0,pageScrollFrame=null,mobileViewport=null,layoutMenu=null,catalog=null,changeTimer=null,changeSoon=null,changeBusy=false;
  const cellThresholds=[];
  const signalViews=[],signalRevisions=[],signalListeners=new Set();let signalsWatched=false;
  const sameMarket=(a,b)=>a&&b&&a.ex===b.ex&&a.symbol===b.symbol&&a.int===b.int;
  function notifySignals(){for(const listener of signalListeners)listener();}
  function signalsChanged(){if(embedded){if(signalsWatched)send({type:'signals',value:api?.signalSnapshot?.()});}else if(active===0)notifySignals();}
  function activeSignals(){return hasRemoteTarget()?signalViews[active]||null:api?.signalSnapshot?.()||null;}
  function watchSignals(){if(!embedded)for(const frame of frames)if(frame.chartReady)frame.contentWindow.postMessage({channel,type:'signals-watch',enabled:Number(frame.dataset.chartCell)===active},win.location.origin);}
  function signalCommand(command,index=active,expectedMarket,revision){
   if(embedded||index!==active||!['settings','filter','page','focus'].includes(command?.kind))return false;
   const target=hasRemoteTarget()?market(markets[index],current()):current();if(expectedMarket&&!sameMarket(target,expectedMarket))return false;
   if(index===0||mode===1){if(revision!==undefined&&revision!==api?.signalSnapshot?.()?.revision)return false;api?.signalCommand?.(command);return true;}
   const frame=frames.find(f=>Number(f.dataset.chartCell)===index);if(!frame?.chartReady)return false;
   deliver(frame,{type:'signal-command',command,market:target,revision});return true;
  }
  function notify(){for(const listener of listeners)listener();}
  // 1차/극단 경고값: 상단 입력칸은 선택한 칸의 값을 보여 주고, 바꾸면 그 칸에만 적용됩니다.
  const validThresholds=value=>value&&Number.isFinite(value.warn)&&Number.isFinite(value.ext)&&value.ext<=value.warn?{warn:value.warn,ext:value.ext}:null;
  function thresholdsChanged(value){const v=validThresholds(value);if(embedded&&v)send({type:'thresholds',value:v});}
  function activeThresholds(){return hasRemoteTarget()?cellThresholds[active]||null:null;}
  function setActiveThresholds(value,index=active){const v=validThresholds(value);if(!v||embedded||mode<2||!(index>0))return false;const frame=frames.find(f=>Number(f.dataset.chartCell)===index);if(!frame)return false;cellThresholds[index]=v;deliver(frame,{type:'thresholds-set',value:v});notify();return true;}
  let lastControls='';
  if(embedded)doc.documentElement.classList.add('chart-embedded');
  // [분할 칸 설정창을 1분할 크기로] 칸 안에서 설정창(dialog)을 열면 바깥 페이지에 알려, 그동안 이 칸을 화면 전체 크기로 띄웁니다.
  // 설정창이 칸 크기에 갇혀 작게 나오던 문제. 닫으면 원래 칸 크기로 돌아갑니다.
  if(embedded&&win.HTMLDialogElement&&!win.HTMLDialogElement.prototype.__cellDialogPatched){
   const proto=win.HTMLDialogElement.prototype,showModal=proto.showModal,show=proto.show;proto.__cellDialogPatched=true;
   const openCount=()=>[...doc.querySelectorAll('dialog[open]')].length;
   const report=()=>send({type:'cell-dialog',open:openCount()>0});
   const watch=dialog=>{if(dialog.__cellDialogWatched)return;dialog.__cellDialogWatched=true;dialog.addEventListener('close',()=>setTimeout(report,0));};
   // 칸이 화면 전체로 커질 때까지 설정창을 투명하게 두었다가 한 번에 보여 줍니다(작은 칸에 먼저 떴다가 커지는 깜빡임 방지).
   const full=()=>{try{return win.innerWidth>=win.parent.innerWidth-2&&win.innerHeight>=win.parent.innerHeight-2;}catch{return true;}};
   const hold=dialog=>{if(full())return;dialog.classList.add('cell-dialog-pending');let done=false,timer=0;const reveal=()=>{if(done)return;done=true;clearTimeout(timer);win.removeEventListener('resize',onResize);dialog.classList.remove('cell-dialog-pending');};
    const onResize=()=>{if(full())win.requestAnimationFrame(reveal);};win.addEventListener('resize',onResize);timer=win.setTimeout(reveal,700);};
   proto.showModal=function(...args){watch(this);hold(this);send({type:'cell-dialog',open:true});return showModal.apply(this,args);};
   proto.show=function(...args){watch(this);hold(this);send({type:'cell-dialog',open:true});return show.apply(this,args);};
  }
  function syncMobileViewport(){
   if(embedded||disposed||!isTouch()||workspaceFullscreen)return;
   const next=normalMobileViewport(mobileViewport,doc.documentElement.clientWidth||win.innerWidth,win.innerHeight,win.screen?.orientation?.angle??win.orientation);
   if(next===mobileViewport)return;
   mobileViewport=next;
   doc.documentElement.style.setProperty('--chart-mobile-viewport-height',next.height+'px');
  }
  function refreshPresentation(){
   const touch=isTouch(),overview=touch&&(embedded||mode>1)&&maximized<0,pageScroll=touch&&!workspaceFullscreen;
   doc.documentElement.classList.toggle('chart-touch-device',touch);
   doc.documentElement.classList.toggle('chart-workspace-fullscreen',workspaceFullscreen===true);
   doc.documentElement.classList.toggle('chart-touch-overview',overview);
   doc.documentElement.classList.toggle('chart-mobile-page',pageScroll&&!embedded);
   syncMobileViewport();
   api?.touchLayout?.({pageScroll,overview,touch,split:(embedded||mode>1)&&maximized<0});
  }
  refreshPresentation();
  const explicit=params.has('symbol')||params.has('ex')||params.has('int'),initial=embedded||explicit?market(Object.fromEntries(['ex','symbol','int'].map(k=>[k,params.get(k)]))):markets[0];
  if(initial){$('exchangeSelect').value=initial.ex;$('symbolInput').value=initial.symbol;$('intervalSelect').value=initial.int;}
  function send(message){if(embedded&&win.parent!==win)win.parent.postMessage({channel,...message},win.location.origin);}
  function persist(){if(embedded)return;try{win.localStorage.setItem(storageKey,JSON.stringify({layout:mode,markets}));}catch{}}
  function applyControls(){const state=controls[active];if(!state)return;for(const [id,key]of [['btnRuler','ruler'],['btnToggleLines','lines']]){const button=$(id);button?.classList.toggle('active',state[key]);button?.setAttribute('aria-pressed',String(state[key]));}}
  function syncFavoritesTarget(){if(!embedded)api?.favoritesTarget?.(mode>1?active:null,active>0?drawingTools[active]||'cross':null);}
  function selected(index){const changed=active!==index;active=index;firstCell?.classList.toggle('selected',index===0);for(const frame of frames)frame.classList.toggle('selected',Number(frame.dataset.chartCell)===index);applyControls();syncFavoritesTarget();notify();if(changed){watchSignals();notifySignals();}}
  function controlsChanged(value){const state={ruler:value.ruler===true,lines:value.lines===true},key=JSON.stringify(state);controls[ownCell]=state;if(embedded&&key!==lastControls)send({type:'controls',state});lastControls=key;if(!embedded)applyControls();}
  function hasRemoteTarget(){return !embedded&&mode>1&&active>0;}
  function deliver(frame,message){if(frame.chartReady)frame.contentWindow.postMessage({channel,...message},win.location.origin);else{frame.chartQueue??=[];if(message.type==='select')frame.chartQueue=frame.chartQueue.filter(item=>item.type==='backtest-result').slice(-1);frame.chartQueue.push(message);}}
  function sendFavorites(frame){
   const state=api?.favoritesSnapshot?.();if(frame.chartReady&&state)deliver(frame,{type:'drawing-favorites-state',state});
  }
  function favoritesChanged(){if(!embedded)for(const frame of frames)sendFavorites(frame);}
  function editFavorite(command){if(!embedded)return false;send({type:'drawing-favorite-edit',command});return true;}
  function drawingToolChanged(tool){if(embedded&&knownTool(tool))send({type:'drawing-tool-state',tool});}
  function drawOnActive(tool){
   if(!hasRemoteTarget()||!knownTool(tool))return false;
   const frame=frames.find(f=>Number(f.dataset.chartCell)===active);if(!frame)return false;
   deliver(frame,{type:'drawing-tool-select',tool});return true;
  }
  function scrollPage(delta){
   if(!isTouch()||workspaceFullscreen||!Number.isFinite(delta)||Math.abs(delta)>win.innerHeight)return;
   pageDelta+=delta;if(pageScrollFrame!==null)return;
   pageScrollFrame=win.requestAnimationFrame(()=>{
    pageScrollFrame=null;const delta=pageDelta;pageDelta=0;
    if(isTouch()&&!workspaceFullscreen&&delta)win.scrollBy(0,delta);
   });
  }
  function expandControl(button,pressed,label,kind='chart'){
   if(!button)return;button.title=label;button.setAttribute('aria-label',label);button.setAttribute('aria-pressed',String(pressed));
   const shape=kind==='workspace'
    ?'<rect x="2" y="3" width="16" height="11" rx="1.5"/><path d="M10 14v4m-4 0h8'+(pressed?'M7 8.5h6':'')+'"/>'
    :pressed?'<rect x="3" y="3" width="14" height="14" rx="1"/><path d="M10 3v14M3 10h14"/>'
    :'<rect x="3" y="3" width="14" height="14" rx="1"/><path d="m6 14 8-8M9 6h5v5"/>';
   button.innerHTML='<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+shape+'</svg>';
  }
  function fullscreenState(){return embedded||mode>1?{active:maximized===ownCell,label:maximized===ownCell?(embedded?embeddedCount:mode)+'분할로 돌아가기 (Alt+Enter)':'이 차트 최대화 (Alt+Enter)'}:null;}
  function updateControls(){const state=fullscreenState();if(maximizeButton)maximizeButton.hidden=!state;if(workspaceButton)workspaceButton.hidden=false;expandControl(maximizeButton,Boolean(state?.active),state?.label||'이 차트 최대화 (Alt+Enter)');expandControl(workspaceButton,workspaceFullscreen,workspaceFullscreen?'작업 영역 전체화면 해제':'작업 영역 전체화면','workspace');}
  function broadcastLayout(){if(!embedded)for(const frame of frames)frame.contentWindow.postMessage({channel,type:'layout-state',maximized,fullscreen:workspaceFullscreen,count:mode},win.location.origin);}
  function syncWorkspaceFullscreen(value){if(embedded||workspaceFullscreen===value)return;workspaceFullscreen=value;refreshPresentation();updateControls();broadcastLayout();}
  function setMaximized(index){
   if(embedded||mode<2||!Number.isInteger(index)||index< -1||index>=mode)return;
   if(index>0&&!frames.some(frame=>Number(frame.dataset.chartCell)===index))return;
   maximized=index;grid.classList.toggle('cell-maximized',index>=0);firstCell.classList.toggle('maximized',index===0);
   for(const frame of frames)frame.classList.toggle('maximized',Number(frame.dataset.chartCell)===index);
   if(index>=0)selected(index);refreshPresentation();updateControls();broadcastLayout();api.syncFullscreen?.();api.schedule();
  }
  function toggleMaximized(index){setMaximized(maximized===index?-1:index);}
  function restoreMaximized(){if(maximized<0)return false;if(embedded)send({type:'restore'});else setMaximized(-1);return true;}
  function requestFullscreen(){if(embedded){send({type:'maximize'});return true;}if(mode>1){toggleMaximized(0);return true;}return false;}
  function requestWorkspaceFullscreen(){if(embedded)send({type:'workspace-fullscreen'});else void api.fullscreen({workspace:true});}
  function exitWorkspaceFullscreen(){if(!embedded||!workspaceFullscreen)return false;send({type:'exit-workspace-fullscreen'});return true;}
  function current(){return market(api?.getMarket()||{ex:$('exchangeSelect').value,symbol:$('symbolInput').value,int:$('intervalSelect').value});}
  function openPicker(options={}){if(embedded){send({type:'picker',market:current()});return;}picker?.open(mode>1?markets[active]||current():current(),mode>1?active:0,options);}
  function choose(value,index=0,navigation){const m=market(value,markets[index]||current());if(index===0){api.selectMarket(m,navigation);return;}const frame=frames.find(f=>Number(f.dataset.chartCell)===index);if(frame){markets[index]=m;signalViews[index]=null;persist();if(active===index){notify();notifySignals();}deliver(frame,{type:'select',market:m,navigation});}}
  function setBacktest(value,index=active){if(embedded)return;if(mode===1||index===0){api.backtest?.(value);return;}const frame=frames.find(f=>Number(f.dataset.chartCell)===index);if(frame)deliver(frame,{type:'backtest-result',value});}
  function selectActive(value,navigation){if(!hasRemoteTarget())return false;choose(value,active,navigation);return true;}
  // 지금 선택된 분할 칸의 창(같은 출처 iframe). 지표 메뉴를 바깥(전체) 화면에 크게 띄울 때 씁니다.
  function activeWindow(){if(!hasRemoteTarget())return null;const frame=frames.find(f=>Number(f.dataset.chartCell)===active);try{return frame?.contentWindow||null;}catch{return null;}}
  function runOnActive(action){if(!hasRemoteTarget()||!actions.has(action))return false;const frame=frames.find(f=>Number(f.dataset.chartCell)===active);if(!frame)return false;deliver(frame,{type:'action',action});return true;}
  function layoutLabel(count){return (count>1?'⊞ '+count+'분할':'⊞ 분할')+' ▾';}
  function setLayout(next,{restore=false}={}){
   if(embedded||!api)return;next=layoutCount(Number(next));if(mode===next)return;if(maximized>=0)setMaximized(-1);const previous=mode;mode=next;const multi=mode>1;
   doc.body.classList.toggle('chart-layout-four',multi);api.workspace.classList.toggle('chart-quad',multi);grid.classList.toggle('four',multi);grid.dataset.count=String(mode);
   api.favoritesHost?.(multi?grid:null);refreshPresentation();
   toggle.setAttribute('aria-pressed',String(multi));toggle.title=multi?mode+'분할 화면 · 분할 수 바꾸기':'화면 분할 (2~10분할)';toggle.setAttribute('aria-label',toggle.title);toggle.textContent=layoutLabel(mode);toggle.dataset.short='⊞'+(mode>1?mode:'')+'▾';toggle.dataset.mini='⊞▾';
   for(const timer of startup)clearTimeout(timer);startup=[];
   for(const frame of frames.filter(f=>Number(f.dataset.chartCell)>=mode)){frame.contentWindow.postMessage({channel,type:'dispose'},win.location.origin);frame.remove();const index=Number(frame.dataset.chartCell);signalViews[index]=null;signalRevisions[index]=null;drawingTools[index]=undefined;cellThresholds[index]=undefined;}
   frames=frames.filter(f=>Number(f.dataset.chartCell)<mode);
   if(!multi){signalViews.length=0;signalRevisions.length=0;drawingTools.length=0;cellThresholds.length=0;selected(0);}
   else{
    const primary=current();markets[0]=primary;const revision=assetRevision(Array.from(doc.querySelectorAll?.('script[src],link[rel="stylesheet"]')||[],element=>element.src||element.href));
    const intervals=[primary.int,...cellIntervals.filter(v=>v!==primary.int)];
    for(let index=Math.max(1,previous);index<mode;index++){
     // 사용자가 분할을 늘리면 기준 차트 설정을 새 칸에 복제하고, 저장된 분할을 다시 여는 경우에는 칸별 설정을 그대로 씁니다.
     if(!restore)seedCellSettings(win.localStorage,index);
     const m=market(markets[index]||{...primary,int:intervals[index]});markets[index]=m;
     const frame=doc.createElement('iframe');frame.className='chart-cell chart-frame';frame.dataset.chartCell=String(index);frame.title=(index+1)+'번 독립 차트';frame.setAttribute('allow','fullscreen');frame.referrerPolicy='same-origin';grid.append(frame);frames.push(frame);
     startup.push(setTimeout(()=>{if(mode>index&&frame.isConnected)frame.src=embedUrl(win.location.href,m,index,revision);},(index-Math.max(1,previous))*350));
    }
    api.onSplit?.();if(active>=mode)selected(0);else selected(active);
   }
   updateControls();broadcastLayout();api.syncFullscreen?.();persist();api.schedule();
  }
  function closeLayoutMenu(){layoutMenu?.remove();layoutMenu=null;toggle?.setAttribute('aria-expanded','false');}
  function openLayoutMenu(){
   if(layoutMenu){closeLayoutMenu();return;}
   const menu=doc.createElement('div');menu.className='chart-layout-menu';menu.setAttribute('role','menu');menu.setAttribute('aria-label','화면 분할 선택');menu.dataset.chartLayoutMenu='true';
   for(let count=1;count<=maxCells;count++){
    const item=doc.createElement('button');item.type='button';item.setAttribute('role','menuitemradio');item.setAttribute('aria-checked',String(count===mode));item.dataset.layoutCount=String(count);
    const icon=doc.createElement('span');icon.className='chart-layout-icon';icon.dataset.count=String(count);for(let i=0;i<count;i++)icon.append(doc.createElement('i'));
    const label=doc.createElement('span');label.textContent=count===1?'1화면':count+'분할';item.append(icon,label);
    item.onclick=()=>{closeLayoutMenu();setLayout(count);};menu.append(item);
   }
   // 전체화면 중에는 전체화면 요소 밖(body)에 붙인 메뉴가 화면에 보이지 않으므로 작업 영역 안에 붙입니다.
   const fullscreenHost=doc.fullscreenElement||(api.workspace.classList?.contains('chart-fullscreen-fallback')?api.workspace:null);(fullscreenHost||doc.body).append(menu);const box=toggle.getBoundingClientRect?.();
   // 버튼 오른쪽 끝에 맞추되, 화면 왼쪽·오른쪽·아래로 넘치면 화면 안으로 밀어 넣습니다(10분할처럼 버튼이 왼쪽 좁은 칸에 있을 때 메뉴가 잘리던 문제).
   if(box&&win.innerWidth>700){const width=menu.offsetWidth||370,height=menu.offsetHeight||170,left=Math.max(8,Math.min(Math.round(box.right-width),win.innerWidth-width-8));let top=Math.round(box.bottom+4);if(top+height>win.innerHeight-8)top=box.top-height-4>=8?Math.round(box.top-height-4):Math.max(8,win.innerHeight-height-8);
    menu.style.right='auto';menu.style.left=left+'px';menu.style.top=top+'px';}
   layoutMenu=menu;toggle.setAttribute('aria-expanded','true');
  }
  // 24시간 변동률: 기준 페이지가 거래소별 시세 목록(코인 검색과 같은 자료, 30초 캐시)을 한 번만 받아 각 칸의 코인 값을 넘겨 줍니다.
  function cellMarkets(){const list=[{index:0,market:current()}];if(mode>1)for(const frame of frames){const index=Number(frame.dataset.chartCell);if(markets[index])list.push({index,market:markets[index],frame});}return list;}
  async function refreshChanges(){
   if(embedded||disposed||changeBusy||typeof catalog?.load!=='function')return;if(doc.hidden)return;changeBusy=true;
   try{
    const cells=cellMarkets(),byExchange=new Map();
    // 달러·김프 칸: 위쪽 달러 시세(실시간)의 하루 등락률(환율·USDT)과 김프 값을 씁니다.
    const rate=(()=>{try{return win.__usdRate?.state||null;}catch{return null;}})(),fx=rate?.forex,usdt=rate?.usdt,prem=Number.isFinite(fx)&&fx>0&&Number.isFinite(usdt)?(usdt/fx-1)*100:null;
    byExchange.set('SPECIAL',new Map([['USDTKRW',{change:rate?.usdtChange,price:usdt}],['USDKRW',{change:rate?.forexChange,price:fx}],['KIMCHI',{change:prem,price:prem}]]));
    for(const ex of new Set(cells.map(c=>c.market.ex))){if(ex==='SPECIAL')continue;try{const result=await catalog.load(ex);byExchange.set(ex,new Map((result?.rows||[]).map(r=>[r.symbol,r])));}catch{byExchange.set(ex,null);}}
    if(disposed)return;
    for(const cell of cells){const row=byExchange.get(cell.market.ex)?.get(cell.market.symbol),value={market:cell.market,change:Number.isFinite(row?.change)?row.change:null,price:Number.isFinite(row?.price)?row.price:null,at:Date.now()};
     if(cell.index===0)api?.setChange?.(value);else if(cell.frame)deliver(cell.frame,{type:'change',value});}
   }finally{changeBusy=false;}
  }
  function scheduleChanges(delay=600){if(embedded)return;clearTimeout(changeSoon);changeSoon=setTimeout(()=>{void refreshChanges();},delay);changeSoon?.unref?.();}
  function marketChanged(value){scheduleChanges();const m=market(value);if(embedded)send({type:'market',market:m,revision:value.id});else{markets[0]=m;persist();notify();if(active===0)notifySignals();}const badge=$('chartExchangeBadge');if(badge)badge.textContent=m.ex==='SPECIAL'?(m.symbol==='USDKRW'?'환율':'업비트'):({BINANCE:'Binance',BYBIT:'Bybit',BINGX:'BingX',BITGET:'Bitget',MEXC:'MEXC',OKX:'OKX'})[m.ex];}
  function reportStatus(text,error){if(statusNode){statusNode.hidden=!error;statusNode.textContent=error?text:'';statusNode.title=text;}}
  function bind(options){
   api=options;
   const badge=doc.createElement('span');badge.id='chartExchangeBadge';badge.className='chart-market-exchange';api.symbolButton.before(badge);
   api.symbolButton.setAttribute('aria-haspopup','dialog');api.symbolButton.title='코인 목록 열기';
   api.symbolButton.onclick=()=>{if(embedded)send({type:'picker',market:current()});else picker.open(current(),0);};
   statusNode=doc.createElement('div');statusNode.className='chart-cell-status';statusNode.setAttribute('role','status');statusNode.hidden=true;api.host.append(statusNode);
   const dateButton=doc.createElement('button');dateButton.id='chartCellDate';dateButton.type='button';dateButton.className='chart-cell-date';dateButton.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v4m8-4v4M3 10h18M3 14V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/><path d="M2 19h9m-3-3 3 3-3 3"/></svg>';dateButton.title='날짜로 이동';dateButton.setAttribute('aria-label','날짜로 이동');dateButton.onclick=()=>api.jumpDate();$('drawingHistoryControls').append(dateButton);
   maximizeButton=doc.createElement('button');maximizeButton.id='chartCellMaximize';maximizeButton.type='button';maximizeButton.className='chart-workspace-control';maximizeButton.onclick=()=>{if(embedded)send({type:'maximize'});else toggleMaximized(0);};
   workspaceButton=doc.createElement('button');workspaceButton.id='chartWorkspaceFullscreen';workspaceButton.type='button';workspaceButton.className='chart-workspace-control';workspaceButton.onclick=requestWorkspaceFullscreen;$('drawingHistoryControls').append(maximizeButton,workspaceButton);
   doc.addEventListener('keydown',event=>{if(event.defaultPrevented||!event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.key!=='Enter'||event.target?.closest?.('input,textarea,select,[contenteditable="true"]')||doc.querySelector('dialog[open]'))return;event.preventDefault();if(embedded)send({type:'maximize'});else if(mode>1)toggleMaximized(maximized>=0?maximized:active);else void api.fullscreen({workspace:true});});
   forwardPageSwipes(api.host,touch=>!disposed&&isTouch()&&!workspaceFullscreen&&api.canPageSwipe?.(touch)===true,
    embedded?delta=>send({type:'page-scroll',delta}):delta=>{if(maximized<=0)scrollPage(delta);});
   if(embedded){
    doc.addEventListener('pointerdown',()=>send({type:'active'}),{capture:true,passive:true});doc.addEventListener('focusin',()=>send({type:'active'}));
    win.addEventListener('message',event=>{if(event.origin!==win.location.origin||event.source!==win.parent||event.data?.channel!==channel)return;
     if(event.data.type==='backtest-result')api.backtest?.(event.data.value);
     else if(event.data.type==='signals-watch'){signalsWatched=event.data.enabled===true;signalsChanged();}
     else if(event.data.type==='signal-command'&&sameMarket(event.data.market,current())&&event.data.revision===api?.signalSnapshot?.()?.revision&&['settings','filter','page','focus'].includes(event.data.command?.kind))api.signalCommand?.(event.data.command);
     else if(event.data.type==='select')api.selectMarket(market(event.data.market,current()),event.data.navigation);
     else if(event.data.type==='action'&&actions.has(event.data.action))api.action?.(event.data.action);
     else if(event.data.type==='drawing-tool-select'&&knownTool(event.data.tool))api.drawingTool?.(event.data.tool);
     else if(event.data.type==='drawing-favorites-state')api.favoritesState?.(event.data.state);
     else if(event.data.type==='change'&&event.data.value)api.setChange?.(event.data.value);
     else if(event.data.type==='thresholds-set'&&validThresholds(event.data.value))api.setThresholds?.(validThresholds(event.data.value));
     else if(event.data.type==='dispose'){disposed=true;api.dispose();}
     else if(event.data.type==='layout-state'){maximized=Number.isInteger(event.data.maximized)&&event.data.maximized>=-1&&event.data.maximized<maxCells?event.data.maximized:-1;if(Number.isInteger(event.data.count))embeddedCount=layoutCount(event.data.count);workspaceFullscreen=event.data.fullscreen===true;refreshPresentation();updateControls();api.syncFullscreen?.();}
    });
   }else{
    grid=doc.createElement('div');grid.id='chartGrid';firstCell=doc.createElement('section');firstCell.className='chart-cell chart-cell-main selected';firstCell.setAttribute('aria-label','1번 독립 차트');firstCell.append($('chartTopbar'),$('chartBody'));grid.append(firstCell);api.workspace.prepend(grid);
    // 칸 경계선·차트 아래 가장자리 끌어서 크기 조절(분할 수별 저장)
    try{win.ChartLayoutResize?.attach?.({grid,workspace:api.workspace,doc});}catch(error){console.warn('화면 크기 조절을 시작하지 못했습니다',error);}
    firstCell.addEventListener('pointerdown',event=>{if(event?.target?.closest?.('#cellIndicatorsBtn'))return;selected(0);},{capture:true,passive:true});firstCell.addEventListener('focusin',event=>{if(event?.target?.closest?.('#cellIndicatorsBtn,.indicator-add-menu'))return;selected(0);});
    try{catalog=win.MarketCatalog.create();}catch{}
    picker=win.SymbolPicker.bind({host:api.workspace,catalog,onSelect:choose});
    if($('coinFavoritesOpen'))$('coinFavoritesOpen').onclick=()=>openPicker();
    const bulkInput=(event,text)=>{if((win.CoinFavorites?.parse(text).symbols.length||0)<2)return false;event.preventDefault();event.stopImmediatePropagation();openPicker({query:text});return true;};
    $('symbolInput').addEventListener('paste',event=>bulkInput(event,event.clipboardData?.getData('text')||''));
    $('symbolInput').addEventListener('keydown',event=>{if(event.key==='Enter')bulkInput(event,$('symbolInput').value);},{capture:true});
    $('searchBtn')?.addEventListener('click',event=>bulkInput(event,$('symbolInput').value),{capture:true});
    toggle=doc.createElement('button');toggle.id='chartLayoutToggle';toggle.type='button';toggle.className='chart-layout-toggle';toggle.textContent=layoutLabel(1);toggle.dataset.short='⊞▾';toggle.setAttribute('aria-label','화면 분할 (2~10분할)');toggle.title='화면 분할 (2~10분할)';toggle.setAttribute('aria-pressed','false');toggle.setAttribute('aria-haspopup','menu');toggle.onclick=openLayoutMenu;$('drawingHistoryControls').append(toggle);
    win.addEventListener('pointerdown',event=>{if(layoutMenu&&!event.target?.closest?.('.chart-layout-menu,#chartLayoutToggle'))closeLayoutMenu();},{capture:true});
    win.addEventListener('keydown',event=>{if(event.key==='Escape'&&layoutMenu)closeLayoutMenu();});
    win.addEventListener('message',event=>{
     if(event.origin!==win.location.origin||event.data?.channel!==channel)return;
     const frame=frames.find(f=>f.contentWindow===event.source);if(!frame)return;const index=Number(frame.dataset.chartCell),data=event.data;
     if(data.type==='cell-dialog'){const on=!!data.open;frame.classList.toggle('chart-cell-dialog-open',on);doc.documentElement.classList.toggle('chart-cell-dialog-active',frames.some(f=>f.classList.contains('chart-cell-dialog-open')));return;}
     if(data.type==='market'){markets[index]=market(data.market);scheduleChanges();signalViews[index]=null;signalRevisions[index]=Number.isInteger(data.revision)?data.revision:null;persist();if(active===index){notify();notifySignals();}}
     else if(data.type==='signals'){
      const value=data.value;if(!value||!sameMarket(value.market,markets[index])||value.revision!==signalRevisions[index])return;
      signalViews[index]=value;if(active===index)notifySignals();
     }
     else if(data.type==='controls'){controls[index]={ruler:data.state?.ruler===true,lines:data.state?.lines===true};applyControls();}
     else if(data.type==='picker'){selected(index);markets[index]=market(data.market);picker.open(markets[index],index);}
     else if(data.type==='active')selected(index);
     else if(data.type==='maximize')toggleMaximized(index);
     else if(data.type==='restore')setMaximized(-1);
     else if(data.type==='workspace-fullscreen')void api.fullscreen({workspace:true});
     else if(data.type==='exit-workspace-fullscreen'&&workspaceFullscreen)void api.fullscreen({workspace:true});
     else if(data.type==='drawing-tool-state'&&knownTool(data.tool)){drawingTools[index]=data.tool;if(active===index)syncFavoritesTarget();}
     else if(data.type==='drawing-favorite-edit')api.applyFavoriteEdit?.(data.command);
     else if(data.type==='thresholds'&&validThresholds(data.value)){cellThresholds[index]=validThresholds(data.value);if(active===index)notify();}
     else if(data.type==='page-scroll'&&(maximized<0||maximized===index))scrollPage(data.delta);
     else if(data.type==='ready'){scheduleChanges(200);frame.chartReady=true;for(const message of frame.chartQueue||[])deliver(frame,message);frame.chartQueue=[];broadcastLayout();sendFavorites(frame);watchSignals();}
    });
    if(saved.layout>1)setLayout(saved.layout,{restore:true});
    changeTimer=setInterval(()=>{void refreshChanges();},60000);changeTimer?.unref?.();scheduleChanges(1500);
   }
   refreshPresentation();touchQuery?.addEventListener?.('change',refreshPresentation);
   if(!embedded)win.addEventListener('resize',syncMobileViewport,{passive:true});
   updateControls();marketChanged(current());if(embedded)send({type:'ready'});api.syncFullscreen?.();
   win.addEventListener('pagehide',()=>{disposed=true;api.dispose();},{once:true});
  }
  return {openPicker,embedded,bind,marketChanged,reportStatus,selectActive,runOnActive,activeWindow,controlsChanged,drawOnActive,drawingToolChanged,editFavorite,favoritesChanged,setBacktest,signalsChanged,activeSignals,signalCommand,subscribeSignals:listener=>{signalListeners.add(listener);return ()=>signalListeners.delete(listener);},activeCell:()=>active,subscribe:listener=>{listeners.add(listener);return ()=>listeners.delete(listener);},activeMarket:()=>hasRemoteTarget()?market(markets[active],current()):current(),isMulti:()=>embedded||mode>1,layoutCount:()=>embedded?embeddedCount:mode,
   // 이 칸이 지금 어떤 크기로 보이는지(분할 수·이 칸 최대화·전체화면). 칸마다 이 조합별로 확대·위치를 따로 기억합니다.
   presentationKey:()=>(embedded?embeddedCount:mode)+'|'+(maximized>=0&&maximized===ownCell?'max':'')+'|'+(workspaceFullscreen||!!doc.fullscreenElement?'fs':''),thresholdsChanged,activeThresholds,setActiveThresholds,visible:()=>!disposed&&!doc.hidden,requestFullscreen,requestWorkspaceFullscreen,exitWorkspaceFullscreen,restoreMaximized,fullscreenState,syncWorkspaceFullscreen,setLayout};
 }
 return {create,market,preferences,embedUrl,assetRevision,forwardPageSwipes,normalMobileViewport,seedCellSettings,cellSettingKeys,maxCells};
});
