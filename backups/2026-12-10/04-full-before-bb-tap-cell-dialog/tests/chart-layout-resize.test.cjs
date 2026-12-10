const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs'),path=require('path');
const L=require('../chart-layout-resize.js');
test('cells are grouped into rows by their top edge and turned into fractions',()=>{
 const items=[{index:0,top:0,bottom:100,left:0,right:98},{index:1,top:0,bottom:100,left:100,right:200},{index:2,top:102,bottom:200,left:0,right:200}];
 const rows=L.groupRows(items);assert.deepEqual(rows.map(r=>r.items.map(i=>i.index)),[[0,1],[2]]);
 const m=L.modelFromRows(rows,200,200);assert.equal(m.sig,'2-1');assert.ok(Math.abs(m.rows[0].w[0]-98/198)<1e-9);});
test('a model lays cells out with 2px gaps and no holes or overflow',()=>{
 const boxes=L.layoutFromModel({rows:[{h:.3,cells:[0,1,2],w:[.2,.5,.3]},{h:.7,cells:[3,4],w:[.5,.5]}]},1000,600);
 assert.equal(boxes.length,5);const r0=boxes.filter(b=>b.row===0);assert.equal(r0.at(-1).left+r0.at(-1).width,1000);assert.equal(r0[1].left,r0[0].left+r0[0].width+2);
 const last=boxes.filter(b=>b.row===1)[0];assert.equal(last.top+last.height,600);assert.equal(last.top,r0[0].top+r0[0].height+2);});
test('moving a boundary keeps both neighbours at least the minimum size and the pair total unchanged',()=>{
 const f=L.moveBoundary([.5,.5],0,-1000,1000,150);assert.ok(Math.abs(f[0]-.15)<1e-9);assert.ok(Math.abs(f[0]+f[1]-1)<1e-9);
 const g=L.moveBoundary([.25,.25,.5],1,100,1000,100);assert.ok(Math.abs(g[1]-.35)<1e-9&&Math.abs(g[2]-.4)<1e-9&&g[0]===.25);});
test('workspace attaches the resizer; sizes are stored per device and split count; height ignored in fullscreen',()=>{
 const ws=fs.readFileSync(path.join(__dirname,'..','chart-workspace.js'),'utf8'),src=fs.readFileSync(path.join(__dirname,'..','chart-layout-resize.js'),'utf8'),css=fs.readFileSync(path.join(__dirname,'..','chart-workspace.css'),'utf8'),html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 assert.match(ws,/win\.ChartLayoutResize\?\.attach\?\.\(\{grid,workspace:api\.workspace,doc\}\)/);assert.match(html,/chart-layout-resize\.js\?v=/);
 assert.match(src,/on=Number\.isFinite\(h\)&&h>0&&!fullscreen\(\)/);assert.match(src,/if\(!saved\|\|count\(\)<2\|\|maximized\(\)\)return null;/);
 assert.match(css,/#chartGrid\.chart-grid-resizing iframe\{pointer-events:none\}/);assert.match(css,/html:not\(\.chart-mobile-page\) #chartWorkspace\.chart-height-custom\{/);});
test('a maximized cell (one chart on screen) uses the 1-split height, not the split layout height',()=>{
 const src=fs.readFileSync(path.join(__dirname,'..','chart-layout-resize.js'),'utf8');
 assert.match(src,/const sizeKey=\(\)=>maximized\(\)\?1:count\(\);/);assert.match(src,/return all\?\.\[kind\(\)\]\?\.\[sizeKey\(\)\]\|\|null;/);});
