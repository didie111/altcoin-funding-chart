'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),ChartDrawings=require('../chart-drawings.js'),E=require('../drawing-engine.js');
function harness(tool='trend'){
 const m=Object.create(ChartDrawings.prototype),captures=new Set(),pane={id:'price',top:0,bottom:300,height:300,visible:true,series:{coordinateToPrice:y=>y}};
 Object.assign(m,{tool,selected:null,draft:null,gesture:null,preview:null,marketRun:1,preferences:{color:'#60a5fa',width:2,dash:0,stay:false,magnet:0},store:new E.Store(null),host:{getBoundingClientRect:()=>({left:0,top:0}),setPointerCapture:id=>captures.add(id),hasPointerCapture:id=>captures.has(id),releasePointerCapture:id=>captures.delete(id)},api:{schedule:()=>{},interaction:()=>{},status:()=>{},step:()=>60,data:()=>[{time:0},{time:1000}],windowStart:()=>0,chart:{timeScale:()=>({width:()=>1000,coordinateToLogical:x=>x})}},sync:()=>{},refreshUI:()=>{},changed:()=>{},hit:()=>null,layout:()=>[pane],project:p=>({x:p.time,y:p.price}),point:e=>({x:e.clientX,y:e.clientY,pane,anchor:{time:e.clientX,price:e.clientY}}),setTool:id=>{m.tool=id;m.cancel();}});
 m.store.switchMarket('BINGX:BTCUSDT');
 const event=(x,y)=>({button:0,pointerId:1,clientX:x,clientY:y,target:{closest:()=>false},preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}});
 return {m,event,captures};
}
test('two clicks create one trend with one undo entry and return to the normal cursor',()=>{
 const {m,event,captures}=harness();m.onDown(event(100,80));m.onUp(event(100,80));assert.equal(m.store.state.items.length,0);m.onMove(event(220,50));m.onDown(event(220,50));m.onUp(event(220,50));assert.equal(m.store.state.items.length,1);assert.deepEqual(m.store.state.items[0].points,[{time:100,price:80},{time:220,price:50}]);assert.equal(m.store.past.length,1);assert.equal(m.tool,'cross');assert.equal(captures.size,0);
});
test('drag creation produces a single completed shape and never leaves chart input captured',()=>{
 const {m,event,captures}=harness('rectangle');m.onDown(event(80,40));m.onMove(event(240,130));m.onUp(event(240,130));assert.equal(m.store.state.items[0].tool,'rectangle');assert.equal(m.store.state.items[0].points[1].time,240);assert.equal(m.store.past.length,1);assert.equal(captures.size,0);
});
test('an active ruler captures on the native chart element and releases it when finished',()=>{
 const {m,event,captures}=harness('ruler'),chartPointers=new Set(),el={setPointerCapture:p=>chartPointers.add(p),hasPointerCapture:p=>chartPointers.has(p),releasePointerCapture:p=>chartPointers.delete(p)};
 m.api.chart.chartElement=()=>el;
 m.onDown(event(100,80));assert.ok(m.usesRuler());assert.equal(captures.size,0);assert.ok(chartPointers.has(1));
 m.onMove(event(220,50));m.onUp(event(220,50));assert.equal(chartPointers.size,0);assert.ok(m.measurement);assert.equal(m.usesRuler(),false);
});
test('a three-point channel waits for its offset and continuous drawing keeps its tool',()=>{
 const {m,event}=harness('parallel');m.preferences.stay=true;m.onDown(event(60,100));m.onUp(event(60,100));m.onDown(event(250,70));m.onUp(event(250,70));assert.equal(m.store.state.items.length,0);m.onDown(event(100,180));m.onUp(event(100,180));assert.equal(m.store.state.items[0].points.length,3);assert.equal(m.tool,'parallel');assert.equal(m.draft,null);
});
test('freehand samples its path once and canceled gestures add no history',()=>{
 const {m,event}=harness('brush');m.onDown(event(20,20));m.onMove(event(30,40));m.onMove(event(45,30));m.onUp(event(45,30));assert.equal(m.store.state.items[0].points.length,3);assert.equal(m.store.past.length,1);
 const other=harness('trend');other.m.onDown(other.event(50,50));other.m.onMove(other.event(120,100));other.m.cancel();assert.equal(other.m.store.state.items.length,0);assert.equal(other.m.store.past.length,0);assert.equal(other.captures.size,0);
});
test('horizontal lines need one click and normal empty-chart clicks remain available for panning',()=>{
 const h=harness('hline');h.m.onDown(h.event(50,60));assert.equal(h.m.store.state.items.length,1);assert.equal(h.m.store.state.items[0].points.length,1);
 const e=h.event(200,80);h.m.onDown(e);assert.equal(e.stopped,undefined);assert.equal(h.m.gesture,null);
});
test('locked drawings can be selected without starting a move or changing the undo stack',()=>{
 const {m,event}=harness('cross'),item={id:'locked',tool:'trend',pane:'price',points:[{time:50,price:50},{time:100,price:70}],locked:true};m.store.add(item);m.hit=()=>({item:m.store.state.items[0],pane:{id:'price'},handle:-1});const before=m.store.past.length;m.onDown(event(75,60));assert.equal(m.selected,'locked');assert.equal(m.gesture,null);assert.equal(m.store.past.length,before);
});
test('a completed ruler stays fixed until unlocked, then moves without disappearing or adding a stored drawing',()=>{
 const {m,event}=harness('ruler');m.onDown(event(100,80));m.onMove(event(220,50));m.onUp(event(220,50));
 assert.ok(m.measurement);assert.equal(m.measurement.locked,true);assert.equal(m.store.state.items.length,0);
 const original=E.clone(m.measurement.points);
 m.hit=()=>({item:m.measurement,pane:{id:'price'},handle:-1});
 m.onDown(event(150,65));m.onMove(event(170,85));m.onUp(event(170,85));
 assert.deepEqual(m.measurement.points,original);assert.equal(m.gesture,null);
 m.setRulerLocked(false);m.onDown(event(150,65));m.onMove(event(170,85));m.onUp(event(170,85));
 assert.deepEqual(m.measurement.points,original.map(p=>({time:p.time+20,price:p.price+20})));
 assert.equal(m.preview,null);assert.equal(m.store.state.items.length,0);assert.equal(m.store.past.length,0);
 m.setRulerLocked(true);const moved=E.clone(m.measurement.points);
 m.onDown(event(170,85));assert.equal(m.gesture,null);assert.deepEqual(m.measurement.points,moved);
});

test('starting a price-axis drag with the ruler selected does not capture input or clear an existing measurement',()=>{
 const {m,event,captures}=harness('ruler');m.point=ChartDrawings.prototype.point;
 const measurement={id:'measured',tool:'ruler',pane:'price',points:[{time:100,price:80},{time:220,price:50}],locked:true};m.measurement=measurement;
 for(const y of [80,290]){const e=event(1050,y);m.onDown(e);assert.equal(e.prevented,undefined);assert.equal(e.stopped,undefined);assert.equal(m.gesture,null);assert.equal(m.draft,null);assert.equal(captures.size,0);assert.equal(m.measurement,measurement);assert.equal(m.tool,'ruler');}
 assert.equal(m.store.state.items.length,0);assert.equal(m.store.past.length,0);
});
test('selected drawings glow with handles; locked ones show lock squares and a 잠김 badge; hover changes the cursor',()=>{
 const fs=require('fs'),path=require('path');const src=fs.readFileSync(path.join(__dirname,'..','chart-drawings.js'),'utf8');
 assert.match(src,/function selectionMarks\(/);assert.match(src,/잠김<\/text>/);assert.match(src,/drawing-\$\{selected\?'select':'hover'\}-glow-/);
 assert.match(src,/if\(selected&&ownPane\)svg\+=selectionMarks\(item,geometry,\{locked:this\.store\.state\.locked\|\|item\.locked/);
 assert.match(src,/hover\(event\)\{if\(event\.pointerType!=='mouse'/);});
test('favorites toolbar floats on the top layer so it can be moved anywhere on screen (saved relative to the chart, double tap resets)',()=>{
 const fs=require('fs'),path=require('path');const src=fs.readFileSync(path.join(__dirname,'..','chart-drawings.js'),'utf8'),css=fs.readFileSync(path.join(__dirname,'..','chart-drawings.css'),'utf8');
 assert.match(src,/favoritesRoot\(\)\{/);assert.match(src,/if\(bar\.parentElement!==root\)root\.append\(bar\)/);assert.match(src,/resetFavoritesPosition\(\)\{this\.preferences\[this\.favoritesKey\(\)\]=null/);
 assert.match(src,/window\.addEventListener\('scroll',again,\{passive:true,capture:true\}\)/);assert.match(css,/#drawingFavorites\.drawing-favorites-free\{position:fixed;z-index:58/);});
test('favorites toolbar has a thick outer border in dark and light themes',()=>{
 const fs=require('fs'),path=require('path');const css=fs.readFileSync(path.join(__dirname,'..','chart-drawings.css'),'utf8');
 assert.match(css,/#drawingFavorites\{border:2px solid #5b8def;/);assert.match(css,/html\[data-theme="light"\] #drawingFavorites\{border-color:#2563eb;/);});
