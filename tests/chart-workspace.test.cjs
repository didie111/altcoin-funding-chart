'use strict';
const Favorites=require('../coin-favorites.js');
const test=require('node:test'),assert=require('node:assert/strict'),Shared=require('../market-shared.js'),Catalog=require('../market-catalog.js'),Workspace=require('../chart-workspace.js');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('four chart subscribers share one request and cancel independently',async()=>{
 let resolve,calls=0,producerSignal;const broker=Shared.create(),first=new AbortController();
 const producer=signal=>{calls++;producerSignal=signal;return new Promise(done=>{resolve=done;});};
 const pending=[broker.request('same',producer,first.signal),...Array.from({length:3},()=>broker.request('same',producer))];
 const canceled=assert.rejects(pending[0],{name:'AbortError'});await tick();first.abort();await canceled;assert.equal(producerSignal.aborted,false);
 const value={rows:[{time:1,close:4}]};Object.defineProperty(value,'__marketFetchedAt',{value:1234});resolve(value);
 const results=await Promise.all(pending.slice(1));assert.equal(calls,1);results[0].rows[0].close=999;assert.equal(results[1].rows[0].close,4);assert.equal(results[1].__marketFetchedAt,1234);
});
test('closing all consumers aborts the request and a later chart can retry',async()=>{
 const broker=Shared.create(),abort=new AbortController();let upstream;
 const pending=broker.request('closed',signal=>{upstream=signal;return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));},abort.signal);
 const canceled=assert.rejects(pending,{name:'AbortError'});await tick();abort.abort();await canceled;assert.equal(upstream.aborted,true);
 assert.deepEqual(await broker.request('closed',async()=>({ok:true})),{ok:true});
});
test('shared cache expires, failed requests are retriable, and BingX requests are paced across charts',async()=>{
 let clock=10000,calls=0;const broker=Shared.create({now:()=>clock,wait:async ms=>{clock+=ms;}}),producer=async()=>({n:++calls});
 assert.equal((await broker.request('cached',producer,undefined,100)).n,1);assert.equal((await broker.request('cached',producer,undefined,100)).n,1);clock+=101;assert.equal((await broker.request('cached',producer,undefined,100)).n,2);
 await assert.rejects(broker.request('fail',async()=>{throw Error('failed');}));assert.equal((await broker.request('fail',producer)).n,3);
 const starts=[];await Promise.all(Array.from({length:4},()=>broker.reserveBingx(new AbortController().signal,()=>{starts.push(clock);return Promise.resolve();})));assert.deepEqual(starts.map((t,i)=>i?t-starts[i-1]:0),[0,1150,1150,1150]);
});
test('catalog follows every Bybit cursor instead of truncating the coin list at 1000',async()=>{
 const calls=[],instrument=s=>({symbol:s,status:'Trading',contractType:'LinearPerpetual',settleCoin:'USDT'});
 const catalog=Catalog.create({json:async(url,params)=>{calls.push(params);if(url.endsWith('tickers'))return {result:{list:[]}};return {result:params.cursor?{list:[instrument('LASTUSDT')],nextPageCursor:''}:{list:Array.from({length:1000},(_,i)=>instrument('COIN'+i+'USDT')),nextPageCursor:'page-2'}};}});
 const result=await catalog.load('BYBIT');assert.equal(result.rows.length,1001);assert.ok(result.rows.some(x=>x.symbol==='LASTUSDT'));assert.ok(calls.some(x=>x.cursor==='page-2'));
});
test('catalog uses only active USDT perpetual contracts and preserves unavailable prices',()=>{
 assert.equal(Catalog.normalize('BINANCE',[{symbol:'BTCUSDT',status:'TRADING',contractType:'PERPETUAL'},{symbol:'OLDUSDT',status:'BREAK',contractType:'PERPETUAL'},{symbol:'ETHUSDT',status:'TRADING',contractType:'CURRENT_QUARTER'}],[]).length,1);
 const bybit=Catalog.normalize('BYBIT',[{symbol:'NILUSDT',status:'Trading',contractType:'LinearPerpetual',settleCoin:'USDT'}],[{symbol:'NILUSDT',lastPrice:'0.08',price24hPcnt:'-.05',turnover24h:'1200'}])[0];assert.equal(bybit.change,-5);assert.equal(bybit.price,.08);
 const mexc=Catalog.normalize('MEXC',[{symbol:'NIL_USDT',state:0},{symbol:'OLD_USDT',state:1}],[{symbol:'NIL_USDT',lastPrice:null,riseFallRate:null}]);assert.equal(mexc.length,1);assert.equal(mexc[0].price,null);assert.equal(mexc[0].change,null);
 assert.equal(Catalog.normalize('BINGX',[{symbol:'NIL-USDT',status:1},{symbol:'OLD-USDT',status:0}],[]).length,1);
 assert.equal(Catalog.normalize('OKX',[{instId:'BTC-USDT-SWAP',state:'live',settleCcy:'USDT'},{instId:'BTC-USD-SWAP',state:'live',settleCcy:'BTC'}],[]).length,1);
});
test('thousands of coins are searchable and sortable while visible rows stay bounded',()=>{
 const rows=Array.from({length:20000},(_,i)=>({exchange:'BITGET',base:'COIN'+i,symbol:'COIN'+i+'USDT',volume:i,change:i%80-40}));
 assert.equal(Catalog.filter(rows,'COIN19999')[0].symbol,'COIN19999USDT');assert.equal(Catalog.filter(rows,'',new Set(['BITGET:COIN5USDT']))[0].base,'COIN5');
 for(const top of [0,52000,800000]){const range=Catalog.visibleRange(rows.length,top,420);assert.ok(range.end-range.start<=18);assert.ok(range.start>=0);assert.ok(range.end<=rows.length);}
 assert.equal(Catalog.filter(rows,'',null,'volume',-1)[0].volume,19999);
});
test('a catalog network failure is marked stale without replacing its known contracts',async()=>{
 let fail=false;const catalog=Catalog.create({json:async url=>{if(fail)throw Error('offline');return url.endsWith('contracts')?{data:[{symbol:'BTCUSDT',symbolStatus:'normal'}]}:{data:[]};}});
 const first=await catalog.load('BITGET');fail=true;const cached=await catalog.load('BITGET',undefined,{refresh:true});assert.equal(cached.stale,true);assert.equal(cached.rows[0].symbol,first.rows[0].symbol);
});
test('layout preferences validate all four independent markets and embedded URLs never recurse',()=>{
 const saved=Workspace.preferences({layout:4,markets:[{ex:'BINGX',symbol:'NILUSDT',int:'1m'},{ex:'BITGET',symbol:'BTCUSDT',int:'1h'}]});assert.equal(saved.layout,4);assert.equal(saved.markets[0].int,'1m');assert.equal(saved.markets[1].symbol,'BTCUSDT');
 const url=new URL(Workspace.embedUrl('https://example.test/index.html?old=1#fragment',saved.markets[1],1));assert.equal(url.searchParams.get('chart-embed'),'1');assert.equal(url.searchParams.get('symbol'),'BTCUSDT');assert.equal(url.searchParams.has('old'),false);
 assert.equal(Workspace.market({ex:'INVALID',symbol:'<script>',int:'unknown'}).symbol,'BTCUSDT');assert.equal(Workspace.preferences({layout:500,markets:[]}).layout,1);
});

test('partial backtest symbol searches rank prefixes, ignore case and keep the suggestions bounded',()=>{
 const rows=['XBTC','BTW','BTC','BTCDOM','ETH'].map((base,i)=>({exchange:'BYBIT',symbol:base+'USDT',base,volume:100-i}));
 const matches=Catalog.suggest(rows,'bt');assert.deepEqual(matches.map(r=>r.base),['BTW','BTC','BTCDOM','XBTC']);assert.equal(Catalog.suggest(rows,'bTc')[0].base,'BTC');assert.equal(Catalog.suggest(rows,'').length,0);
 assert.ok(Catalog.suggest(Array.from({length:20000},(_,i)=>({base:'BT'+i,symbol:'BT'+i+'USDT',volume:i})),'bt',1000).length<=20);
});
// Exercise the real controller without mounting chart engines or issuing network requests.
function workspaceHarness({embedded=false,saved={},signalSnapshot=null,touch=false}={}){
 const ids=new Map(),messages=[],events={},docEvents={},storage=new Map([['funding-chart-layout-v1',JSON.stringify(saved)]]);
 class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.attrs={};this.dataset={};this.classes=new Set();this.classList={add:name=>this.classes.add(name),toggle:(name,on)=>{if(on)this.classes.add(name);else this.classes.delete(name);},contains:name=>this.classes.has(name)};if(tag==='iframe')this.contentWindow={postMessage:data=>messages.push({frame:this,data})};}
  set id(value){this._id=value;ids.set(value,this);}get id(){return this._id;}
  set className(value){this.classes=new Set(value.split(' '));}
  append(...nodes){for(const node of nodes){node.remove();node.parent=this;this.children.push(node);}}
  prepend(node){node.remove();node.parent=this;this.children.unshift(node);}
  before(node){this.parent?.append(node);}
  remove(){if(this.parent){this.parent.children=this.parent.children.filter(child=>child!==this);this.parent=null;}}
  setAttribute(name,value){this.attrs[name]=String(value);}addEventListener(name,fn){this.events??={};this.events[name]=fn;}
 }
 const doc={body:new Element('body'),documentElement:new Element('html'),createElement:tag=>new Element(tag),getElementById:id=>ids.get(id),addEventListener:(name,fn)=>docEvents[name]=fn,querySelector:()=>null};
 const css=new Map();doc.documentElement.style={setProperty:(key,value)=>css.set(key,value)};
 for(const id of ['exchangeSelect','symbolInput','intervalSelect','chartWorkspace','chartTopbar','chartBody','drawingHistoryControls','chartSymbolLabel','host']){const element=new Element('div');element.id=id;doc.body.append(element);}
 ids.get('exchangeSelect').value='BITGET';ids.get('symbolInput').value='SAHARAUSDT';ids.get('intervalSelect').value='1h';
 const animation=[],parent={postMessage:data=>messages.push({data})},win={document:doc,innerWidth:390,innerHeight:800,scrollBy:(x,y)=>calls.scroll.push(y),requestAnimationFrame:fn=>animation.push(fn),matchMedia:()=>({matches:touch}),DrawingEngine:require('../drawing-engine.js'),location:new URL('https://example.test/'+(embedded?'?chart-embed=1&cell=2':'')),parent:embedded?parent:null,localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},addEventListener:(name,fn)=>events[name]=fn,CoinFavorites:Favorites,SymbolPicker:{bind:()=>({open(...args){calls.picker.push(args);}})},MarketCatalog:{create:()=>({})}};
 if(!embedded)win.parent=win;
 const calls={picker:[],schedule:0,dispose:0,split:0,fullscreen:[],market:[],navigation:[],action:[],backtest:[],signalCommands:[],scroll:[],touch:[],host:[],target:[],edit:[],state:[],tool:[]},controller=Workspace.create(win);
 controller.bind({touchLayout:value=>calls.touch.push(value),canPageSwipe:()=>true,favoritesHost:host=>calls.host.push(host),favoritesTarget:(...value)=>calls.target.push(value),favoritesSnapshot:()=>({tools:['hline'],visible:true}),applyFavoriteEdit:command=>calls.edit.push(command),favoritesState:state=>calls.state.push(state),drawingTool:tool=>calls.tool.push(tool),signalSnapshot:()=>signalSnapshot,signalCommand:value=>calls.signalCommands.push(value),workspace:ids.get('chartWorkspace'),host:ids.get('host'),symbolButton:ids.get('chartSymbolLabel'),getMarket:()=>({ex:'BITGET',symbol:'SAHARAUSDT',int:'1h'}),selectMarket:(m,n)=>{calls.market.push(m);calls.navigation.push(n);},action:a=>calls.action.push(a),backtest:value=>calls.backtest.push(value),onSplit:()=>calls.split++,dispose:()=>calls.dispose++,schedule:()=>calls.schedule++,fullscreen:options=>calls.fullscreen.push(options),syncFullscreen(){},jumpDate(){}});
 return {ids,doc,messages,calls,controller,parent,win,storage,css,resize:(width,height)=>{win.innerWidth=width;win.innerHeight=height;events.resize?.();},flush:()=>animation.splice(0).forEach(fn=>fn()),frames:()=>ids.get('chartGrid')?.children.filter(x=>x.tagName==='iframe')||[],message:(source,data,origin=win.location.origin)=>events.message({source,origin,data:{channel:'funding-chart-workspace-v1',...data}}),key:event=>docEvents.keydown({target:{closest:()=>null},preventDefault(){this.defaultPrevented=true;},...event})};
}
test('loading a panel coin into a selected remote cell immediately updates backtest subscribers',t=>{
 const h=workspaceHarness();t.after(()=>h.controller.setLayout(1));h.controller.setLayout(4);const frame=h.frames()[1];h.message(frame.contentWindow,{type:'ready'});h.message(frame.contentWindow,{type:'active'});
 const changes=[];h.controller.subscribe(()=>changes.push(h.controller.activeMarket()));
 h.controller.selectActive({ex:'BYBIT',symbol:'SNTUSDT',int:'3m'});
 assert.deepEqual(changes.at(-1),{ex:'BYBIT',symbol:'SNTUSDT',int:'3m'});assert.equal(h.controller.activeCell(),2);
 assert.equal(h.calls.market.length,0);assert.equal(h.messages.at(-1).data.type,'select');
});
test('each of the four charts maximizes in place and restores the same chart frames',t=>{
 const h=workspaceHarness();t.after(()=>h.controller.setLayout(1));h.controller.setLayout(4);const frames=h.frames(),grid=h.ids.get('chartGrid');
 assert.equal(frames.length,3);assert.equal(h.ids.get('chartCellMaximize').hidden,false);
 h.ids.get('chartCellMaximize').onclick();assert.equal(grid.classList.contains('cell-maximized'),true);assert.equal(grid.children[0].classList.contains('maximized'),true);
 assert.equal(h.controller.restoreMaximized(),true);
 for(const frame of frames){
  h.message(frame.contentWindow,{type:'maximize'});assert.equal(frame.classList.contains('maximized'),true);assert.equal(grid.children.filter(x=>x.classList.contains('maximized')).length,1);
  assert.equal(h.frames().every((f,i)=>f===frames[i]),true);assert.equal(h.calls.market.length,0);assert.equal(h.calls.dispose,0);
  h.message(frame.contentWindow,{type:'restore'});assert.equal(grid.classList.contains('cell-maximized'),false);
 }
 h.controller.requestFullscreen();assert.equal(grid.children[0].classList.contains('maximized'),true);h.controller.requestFullscreen();assert.equal(grid.classList.contains('cell-maximized'),false);
 h.controller.setLayout(1);assert.equal(h.frames().length,0);assert.equal(h.ids.get('chartCellMaximize').hidden,true);assert.equal(h.controller.requestFullscreen(),false);
});
test('Alt+Enter follows the selected chart while browser fullscreen remains separate',t=>{
 const h=workspaceHarness();t.after(()=>h.controller.setLayout(1));h.controller.setLayout(4);const frame=h.frames()[2];
 h.message(frame.contentWindow,{type:'active'});h.key({key:'Enter',altKey:true});assert.equal(frame.classList.contains('maximized'),true);
 h.ids.get('chartWorkspaceFullscreen').onclick();assert.deepEqual(h.calls.fullscreen,[{workspace:true}]);assert.equal(frame.classList.contains('maximized'),true);
 h.controller.syncWorkspaceFullscreen(true);assert.equal(h.ids.get('chartWorkspaceFullscreen').attrs['aria-pressed'],'true');
 assert.ok(h.messages.some(x=>x.data.type==='layout-state'&&x.data.maximized===3&&x.data.fullscreen));
 h.key({key:'Enter',altKey:true});assert.equal(frame.classList.contains('maximized'),false);
 h.key({key:'Enter',altKey:true,target:{closest:()=>({})}});assert.equal(frame.classList.contains('maximized'),false);
 h.message(frame.contentWindow,{type:'maximize'},'https://untrusted.test');assert.equal(frame.classList.contains('maximized'),false);
 h.message({postMessage(){}},{type:'maximize'});assert.equal(frame.classList.contains('maximized'),false);
});
test('the monitor button remains available in one-chart mode and only toggles workspace fullscreen',()=>{
 const h=workspaceHarness(),button=h.ids.get('chartWorkspaceFullscreen');assert.equal(button.hidden,false);
 assert.equal(h.ids.get('chartCellMaximize').hidden,true);button.onclick();assert.deepEqual(h.calls.fullscreen,[{workspace:true}]);
 h.controller.syncWorkspaceFullscreen(true);assert.equal(button.attrs['aria-pressed'],'true');assert.equal(button.attrs['aria-label'],'작업 영역 전체화면 해제');
 h.controller.setLayout(4);h.controller.setLayout(1);assert.equal(button.hidden,false);assert.equal(button.attrs['aria-pressed'],'true');
 h.controller.syncWorkspaceFullscreen(false);assert.equal(button.attrs['aria-label'],'작업 영역 전체화면');assert.equal(h.calls.market.length,0);
});
test('embedded chart requests use the parent and reflect maximize and restore labels',()=>{
 const h=workspaceHarness({embedded:true});assert.ok(h.messages.some(x=>x.data.type==='ready'));
 h.controller.requestFullscreen();assert.equal(h.messages.at(-1).data.type,'maximize');assert.equal(h.calls.fullscreen.length,0);
 h.message(h.parent,{type:'layout-state',maximized:2,fullscreen:true});assert.equal(h.controller.fullscreenState().active,true);assert.match(h.ids.get('chartCellMaximize').attrs['aria-label'],/4분할/);
 assert.equal(h.controller.restoreMaximized(),true);assert.equal(h.messages.at(-1).data.type,'restore');
 h.ids.get('chartWorkspaceFullscreen').onclick();assert.equal(h.messages.at(-1).data.type,'workspace-fullscreen');
 h.message(h.parent,{type:'layout-state',maximized:-1,fullscreen:true});assert.equal(h.controller.exitWorkspaceFullscreen(),true);assert.equal(h.messages.at(-1).data.type,'exit-workspace-fullscreen');
 h.message(h.parent,{type:'layout-state',maximized:-1,fullscreen:false});assert.equal(h.controller.fullscreenState().active,false);assert.equal(h.controller.restoreMaximized(),false);
 assert.equal(h.controller.exitWorkspaceFullscreen(),false);
});
test('every secondary chart receives detected coins and outside view actions without loading the first chart',t=>{
 const h=workspaceHarness();t.after(()=>h.controller.setLayout(1));h.controller.setLayout(4);
 for(const frame of h.frames()){
  h.message(frame.contentWindow,{type:'ready'});h.message(frame.contentWindow,{type:'active'});
  const previous=h.controller.activeMarket(),navigation={kind:'signal',signal:{time:1234,rate:-1}};h.messages.length=0;
  assert.equal(h.controller.selectActive({ex:'BINGX',symbol:'NILUSDT'},navigation),true);
  assert.equal(h.controller.runOnActive('ruler'),true);assert.equal(h.controller.runOnActive('ruler-settings'),true);
  assert.ok(h.messages.every(message=>message.frame===frame));
  assert.deepEqual(h.messages[0].data.market,{ex:'BINGX',symbol:'NILUSDT',int:previous.int});assert.equal(h.messages[0].data.navigation,navigation);
  assert.equal(h.calls.market.length,0);assert.equal(h.controller.runOnActive('unknown'),false);
 }
 h.ids.get('chartGrid').children[0].events.pointerdown();assert.equal(h.controller.selectActive({symbol:'BTCUSDT'}),false);
 assert.equal(h.controller.runOnActive('ruler'),false);assert.equal(h.controller.activeMarket().symbol,'SAHARAUSDT');
});
test('a selection made before a secondary chart is ready is queued and only the latest market is loaded',t=>{
 const h=workspaceHarness();t.after(()=>h.controller.setLayout(1));h.controller.setLayout(4);const frame=h.frames()[1];
 h.message(frame.contentWindow,{type:'active'});h.messages.length=0;
 h.controller.selectActive({ex:'BINGX',symbol:'BTCUSDT'});h.controller.selectActive({symbol:'NILUSDT'});h.controller.runOnActive('lines');
 assert.equal(h.messages.length,0);h.message(frame.contentWindow,{type:'ready'});
 const sent=h.messages.filter(m=>m.data.type==='select'||m.data.type==='action');
 assert.equal(sent.length,2);assert.deepEqual(sent[0].data.market,{ex:'BINGX',symbol:'NILUSDT',int:'15m'});assert.equal(sent[1].data.action,'lines');
});
test('embedded commands keep navigation details, run only known actions, and reject foreign sources',()=>{
 const h=workspaceHarness({embedded:true}),navigation={kind:'signal',signal:{time:1234}};
 h.message(h.parent,{type:'select',market:{ex:'BINGX',symbol:'NILUSDT',int:'1m'},navigation});
 assert.equal(h.calls.market[0].symbol,'NILUSDT');assert.equal(h.calls.navigation[0],navigation);
 h.message(h.parent,{type:'action',action:'ruler-settings'});h.message(h.parent,{type:'action',action:'unknown'});
 h.message({}, {type:'action',action:'ruler'});h.message(h.parent,{type:'action',action:'ruler'},'https://untrusted.test');
 assert.deepEqual(h.calls.action,['ruler-settings']);assert.equal(h.controller.selectActive({symbol:'BTCUSDT'}),false);
});
test('changing any versioned chart asset changes the embedded document URL',()=>{
 const old=Workspace.assetRevision(['app.js?v=old','drawing-renderer.js?v=1']),next=Workspace.assetRevision(['app.js?v=new','drawing-renderer.js?v=1']);
 assert.notEqual(old,next);assert.equal(Workspace.assetRevision(['app.js?v=new','drawing-renderer.js?v=1']),next);
 const url=new URL(Workspace.embedUrl('https://example.test/?build=old',{ex:'BITGET',symbol:'NILUSDT',int:'1m'},3,next));
 assert.equal(url.searchParams.get('build'),next);assert.equal(url.searchParams.get('cell'),'3');
});

test('backtest overlays and dated trade jumps follow each selected pane instead of the first chart',t=>{
 const h=workspaceHarness();h.controller.setLayout(4);t.after(()=>h.controller.setLayout(1));
 for(const frame of h.frames()){
  h.message(frame.contentWindow,{type:'ready'});h.message(frame.contentWindow,{type:'active'});h.messages.length=0;
  const value={market:{ex:'BITGET',symbol:'BTCUSDT',int:'1m'},signals:[],trades:[]};h.controller.setBacktest(value);h.controller.selectActive(value.market,{kind:'date',time:1234});
  assert.equal(h.messages.filter(m=>m.data.type==='backtest-result').length,1);assert.ok(h.messages.every(m=>m.frame===frame));assert.equal(h.calls.backtest.length,0);assert.equal(h.calls.market.length,0);
 }
});
test('a queued backtest result survives a trade navigation before its target frame is ready',t=>{
 const h=workspaceHarness();h.controller.setLayout(4);t.after(()=>h.controller.setLayout(1));const frame=h.frames()[1];h.message(frame.contentWindow,{type:'active'});
 h.controller.setBacktest({market:{ex:'BITGET',symbol:'BTCUSDT',int:'1m'},signals:[],trades:[]});h.controller.selectActive({symbol:'BTCUSDT',int:'1m'},{kind:'date',time:1234});h.messages.length=0;h.message(frame.contentWindow,{type:'ready'});
 assert.equal(h.messages.filter(m=>m.frame===frame&&m.data.type==='backtest-result').length,1);assert.equal(h.messages.filter(m=>m.frame===frame&&m.data.type==='select').length,1);
});
test('an embedded chart accepts backtest annotations only from its trusted parent',()=>{
 const h=workspaceHarness({embedded:true}),value={market:{ex:'BITGET',symbol:'BTCUSDT',int:'1m'},signals:[],trades:[]};
 h.message(h.parent,{type:'backtest-result',value},'https://foreign.test');assert.equal(h.calls.backtest.length,0);h.message({}, {type:'backtest-result',value});assert.equal(h.calls.backtest.length,0);h.message(h.parent,{type:'backtest-result',value});assert.equal(h.calls.backtest[0],value);
});

test('signal sidebar follows all four selected cells and settings commands never reach another chart',t=>{
 const local={market:{ex:'BITGET',symbol:'SAHARAUSDT',int:'1h'},revision:1,settings:{rsi:false,fundingRsi:true},strategy:[]};
 const h=workspaceHarness({signalSnapshot:local});h.controller.setLayout(4);t.after(()=>h.controller.setLayout(1));
 for(const [i,frame]of h.frames().entries()){
  const state={market:{ex:'BITGET',symbol:['BTCUSDT','ETHUSDT','SOLUSDT'][i],int:'1m'},revision:3,settings:{rsi:true,fundingRsi:false},strategy:[{time:100}]};
  h.message(frame.contentWindow,{type:'market',market:state.market,revision:3});h.message(frame.contentWindow,{type:'ready'});h.message(frame.contentWindow,{type:'signals',value:state});h.message(frame.contentWindow,{type:'active'});
  assert.equal(h.controller.activeSignals(),state);assert.equal(h.controller.activeMarket().symbol,state.market.symbol);h.messages.length=0;
  assert.equal(h.controller.signalCommand({kind:'settings',patch:{rsi:false}},i+1,state.market,3),true);
  assert.equal(h.messages.length,1);assert.equal(h.messages[0].frame,frame);assert.equal(h.messages[0].data.type,'signal-command');assert.equal(h.calls.signalCommands.length,0);assert.equal(h.calls.market.length,0);assert.equal(local.settings.rsi,false);
 }
 h.ids.get('chartGrid').children[0].events.pointerdown();assert.equal(h.controller.activeSignals(),local);
 assert.equal(h.controller.signalCommand({kind:'settings',patch:{rsi:true}},0,local.market,1),true);assert.equal(h.calls.signalCommands.length,1);
});
test('signal subscriptions send only the active pane and discard stale or foreign coin snapshots and clicks',t=>{
 const h=workspaceHarness();h.controller.setLayout(4);t.after(()=>h.controller.setLayout(1));const frame=h.frames()[0],other=h.frames()[1],market={ex:'BITGET',symbol:'BTCUSDT',int:'1m'};
 h.message(frame.contentWindow,{type:'market',market,revision:4});h.message(frame.contentWindow,{type:'ready'});h.message(other.contentWindow,{type:'ready'});h.messages.length=0;h.message(frame.contentWindow,{type:'active'});
 const watched=h.messages.filter(m=>m.data.type==='signals-watch'&&m.data.enabled);assert.equal(watched.length,1);assert.equal(watched[0].frame,frame);
 const state={market,revision:4,settings:{rsi:true}};h.message(frame.contentWindow,{type:'signals',value:state});assert.equal(h.controller.activeSignals(),state);
 for(const value of [{...state,revision:3},{...state,market:{...market,symbol:'ETHUSDT'}}])h.message(frame.contentWindow,{type:'signals',value});assert.equal(h.controller.activeSignals(),state);
 h.message(frame.contentWindow,{type:'signals',value:{...state,settings:{rsi:false}}},'https://untrusted.test');assert.equal(h.controller.activeSignals(),state);
 h.message({}, {type:'signals',value:state});assert.equal(h.controller.activeSignals(),state);
 h.message(other.contentWindow,{type:'active'});h.messages.length=0;assert.equal(h.controller.signalCommand({kind:'settings',patch:{rsi:false}},1,market,4),false);assert.equal(h.messages.length,0);
 h.message(frame.contentWindow,{type:'active'});h.message(frame.contentWindow,{type:'market',market,revision:5});assert.equal(h.controller.activeSignals(),null);
 h.message(frame.contentWindow,{type:'signals',value:state});assert.equal(h.controller.activeSignals(),null);
});
test('embedded signal settings and focus commands require the current market, revision and trusted parent',()=>{
 const state={market:{ex:'BITGET',symbol:'SAHARAUSDT',int:'1h'},revision:7,settings:{rsi:true}},h=workspaceHarness({embedded:true,signalSnapshot:state});h.messages.length=0;
 h.controller.signalsChanged();assert.equal(h.messages.length,0);h.message(h.parent,{type:'signals-watch',enabled:true});assert.equal(h.messages.at(-1).data.value,state);
 h.message(h.parent,{type:'signals-watch',enabled:false});h.messages.length=0;h.controller.signalsChanged();assert.equal(h.messages.length,0);
 const command={kind:'settings',patch:{rsi:false}},message={type:'signal-command',command,market:state.market,revision:7};
 h.message(h.parent,{...message,revision:6});h.message(h.parent,{...message,market:{...state.market,symbol:'BTCUSDT'}});h.message({},message);h.message(h.parent,message,'https://untrusted.test');assert.equal(h.calls.signalCommands.length,0);
 h.message(h.parent,message);assert.deepEqual(h.calls.signalCommands,[command]);assert.equal(h.calls.market.length,0);
});

test('top input bulk paste and Enter open exact symbols in the active cell without loading an invalid chart',()=>{
 const h=workspaceHarness();h.controller.setLayout(4);const frame=h.frames()[1];h.message(frame.contentWindow,{type:'ready'});h.message(frame.contentWindow,{type:'active'});const text='AKEUSDT\n1000TOSHIUSDT\nBIRBUSDT',event={clipboardData:{getData:()=>text},preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}};h.ids.get('symbolInput').events.paste(event);assert.equal(event.prevented,true);assert.equal(event.stopped,true);assert.equal(h.calls.picker.at(-1)[1],2);assert.equal(h.calls.picker.at(-1)[2].query,text);assert.equal(h.calls.market.length,0);h.ids.get('symbolInput').value='AKEUSDT BIRBUSDT';h.ids.get('symbolInput').events.keydown({...event,key:'Enter'});assert.equal(h.calls.picker.at(-1)[2].query,'AKEUSDT BIRBUSDT');h.controller.setLayout(1);
});

test('mobile overview, workspace fullscreen, and single-chart focus have independent layout state',t=>{
 const phone=workspaceHarness({touch:true}),desktop=workspaceHarness();t.after(()=>{phone.controller.setLayout(1);desktop.controller.setLayout(1);});
 assert.deepEqual(phone.calls.touch.at(-1),{pageScroll:true,overview:false,touch:true,split:false});
 phone.controller.setLayout(4);desktop.controller.setLayout(4);
 assert.deepEqual(phone.calls.touch.at(-1),{pageScroll:true,overview:true,touch:true,split:true});
 assert.deepEqual(desktop.calls.touch.at(-1),{pageScroll:false,overview:false,touch:false,split:true});
 phone.controller.syncWorkspaceFullscreen(true);
 assert.deepEqual(phone.calls.touch.at(-1),{pageScroll:false,overview:true,touch:true,split:true});
 const frame=phone.frames()[1];phone.message(frame.contentWindow,{type:'maximize'});
 assert.deepEqual(phone.calls.touch.at(-1),{pageScroll:false,overview:false,touch:true,split:false});
 phone.controller.syncWorkspaceFullscreen(false);
 assert.deepEqual(phone.calls.touch.at(-1),{pageScroll:true,overview:false,touch:true,split:false});
 phone.controller.restoreMaximized();
 assert.deepEqual(phone.calls.touch.at(-1),{pageScroll:true,overview:true,touch:true,split:true});
 const child=workspaceHarness({embedded:true,touch:true});
 assert.deepEqual(child.calls.touch.at(-1),{pageScroll:true,overview:true,touch:true,split:true});
 child.message(child.parent,{type:'layout-state',maximized:2,fullscreen:false});
 assert.deepEqual(child.calls.touch.at(-1),{pageScroll:true,overview:false,touch:true,split:false});
});

test('one favorite toolbar follows the active chart and child changes go through the workspace',t=>{
 const h=workspaceHarness();h.controller.setLayout(4);t.after(()=>h.controller.setLayout(1));
 const grid=h.ids.get('chartGrid'),frames=h.frames();assert.equal(h.calls.host.at(-1),grid);
 for(const frame of frames)h.message(frame.contentWindow,{type:'ready'});
 h.message(frames[1].contentWindow,{type:'active'});h.messages.length=0;
 assert.equal(h.controller.drawOnActive('hline'),true);
 assert.deepEqual(h.messages.map(({frame,data})=>[frame,data.type,data.tool]),[[frames[1],'drawing-tool-select','hline']]);
 h.message(frames[1].contentWindow,{type:'drawing-tool-state',tool:'hline'});
 h.message(frames[0].contentWindow,{type:'drawing-tool-state',tool:'trend'});
 assert.deepEqual(h.calls.target.at(-1),[2,'hline']);
 h.message(frames[0].contentWindow,{type:'active'});assert.deepEqual(h.calls.target.at(-1),[1,'trend']);
 h.message(frames[1].contentWindow,{type:'drawing-favorite-edit',command:{kind:'visibility'}},'https://foreign.test');
 assert.equal(h.calls.edit.length,0);
 h.message(frames[1].contentWindow,{type:'drawing-favorite-edit',command:{kind:'visibility'}});
 assert.deepEqual(h.calls.edit,[{kind:'visibility'}]);
 h.messages.length=0;h.controller.favoritesChanged();
 assert.deepEqual(h.messages.filter(m=>m.data.type==='drawing-favorites-state').map(m=>m.frame),frames);
 h.controller.setLayout(1);assert.equal(h.calls.host.at(-1),null);assert.equal(h.controller.drawOnActive('hline'),false);
 const child=workspaceHarness({embedded:true});
 child.message(child.parent,{type:'drawing-tool-select',tool:'hline'});
 child.message(child.parent,{type:'drawing-tool-select',tool:'constructor'});
 assert.deepEqual(child.calls.tool,['hline']);
 assert.equal(child.controller.editFavorite({kind:'visibility'}),true);assert.equal(child.messages.at(-1).data.type,'drawing-favorite-edit');
});

test('a split chart forwards both directions of vertical swipes but leaves horizontal drags and pinches with the chart',()=>{
 const events={},deltas=[];let enabled=true;
 Workspace.forwardPageSwipes({addEventListener:(name,fn)=>{events[name]=fn;}},()=>enabled,delta=>deltas.push(delta));
 const at=(x,y,id=1)=>({clientX:x,clientY:y,identifier:id}),event=(...touches)=>({touches,target:{closest:()=>null},cancelable:true,preventDefault(){this.prevented=true;},stopPropagation(){}});
 events.touchstart(event(at(50,100)));const up=event(at(52,50)),down=event(at(51,90));
 events.touchmove(up);events.touchmove(down);assert.ok(up.prevented&&down.prevented);assert.deepEqual(deltas,[50,-40]);
 events.touchend();events.touchstart(event(at(30,50)));const horizontal=event(at(70,52));events.touchmove(horizontal);assert.equal(horizontal.prevented,undefined);
 events.touchstart(event(at(30,50)));const pinch=event(at(30,30),at(70,20,2));events.touchmove(pinch);assert.equal(pinch.prevented,undefined);
 enabled=false;events.touchstart(event(at(30,50)));events.touchmove(event(at(30,20)));assert.deepEqual(deltas,[50,-40]);
});

test('only a visible mobile frame can scroll the outer page and it cannot do so in workspace fullscreen',t=>{
 const h=workspaceHarness({touch:true});h.controller.setLayout(4);t.after(()=>h.controller.setLayout(1));const [a,b]=h.frames();
 h.message(a.contentWindow,{type:'page-scroll',delta:80});h.message(b.contentWindow,{type:'page-scroll',delta:-20});
 h.message(a.contentWindow,{type:'page-scroll',delta:999999});h.flush();assert.deepEqual(h.calls.scroll,[60]);
 h.message(b.contentWindow,{type:'maximize'});h.message(a.contentWindow,{type:'page-scroll',delta:80});h.flush();assert.deepEqual(h.calls.scroll,[60]);
 h.message(b.contentWindow,{type:'page-scroll',delta:-30});h.flush();assert.deepEqual(h.calls.scroll,[60,-30]);
 h.controller.syncWorkspaceFullscreen(true);h.message(b.contentWindow,{type:'page-scroll',delta:80});h.flush();assert.deepEqual(h.calls.scroll,[60,-30]);
});

test('vertical gestures use the finger position on screen even as the chart moves beneath it',()=>{
 const h=workspaceHarness({touch:true}),events=h.ids.get('host').events;
 const touch=(clientY,screenY)=>({clientX:120,screenX:120,clientY,screenY,identifier:1});
 const event=t=>({touches:[t],target:{closest:()=>null},cancelable:true,preventDefault(){},stopPropagation(){}});
 events.touchstart(event(touch(180,500)));
 events.touchmove(event(touch(150,470)));h.flush();
 // After the parent moves, clientY is unchanged. The finger still moves.
 events.touchmove(event(touch(150,445)));h.flush();
 events.touchmove(event(touch(150,462)));h.flush();
 assert.deepEqual(h.calls.scroll,[30,25,-17]);
 h.controller.syncWorkspaceFullscreen(true);events.touchmove(event(touch(150,400)));h.flush();
 assert.deepEqual(h.calls.scroll,[30,25,-17]);
});
test('normal mobile chart height survives browser chrome and fullscreen changes, then fits a rotated screen',t=>{
 const h=workspaceHarness({touch:true}),key='--chart-mobile-viewport-height';t.after(()=>h.controller.setLayout(1));
 assert.equal(h.css.get(key),'800px');
 for(const height of [720,840,740,800]){h.resize(390,height);assert.equal(h.css.get(key),'800px');}
 h.controller.setLayout(4);assert.equal(h.css.get(key),'800px');
 h.controller.syncWorkspaceFullscreen(true);h.resize(390,844);assert.equal(h.css.get(key),'800px');
 h.controller.syncWorkspaceFullscreen(false);assert.equal(h.css.get(key),'800px');
 h.resize(844,390);assert.equal(h.css.get(key),'390px');
 h.resize(844,335);assert.equal(h.css.get(key),'390px');
 assert.equal(workspaceHarness().css.has(key),false);
 assert.equal(workspaceHarness({embedded:true,touch:true}).css.has(key),false);
});
