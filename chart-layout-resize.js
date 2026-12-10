// [화면 크기 조절] 분할 칸 사이 경계선을 끌어 칸 크기를 바꾸고, 차트 아래 가장자리를 끌어 차트(분할 전체) 세로 길이를 바꿉니다.
// - 분할 수(1~10)와 기기(PC·터치)마다 따로 저장합니다. 4분할에서 바꾼 크기는 4분할에서만, 1분할 세로 길이는 1분할에서만 쓰입니다.
// - 칸 비율은 전체화면에서도 같게 쓰고(같은 분할 수면 같은 비율), 세로 길이는 전체화면이 아닐 때만 씁니다(전체화면은 화면을 꽉 채움).
// - 칸 최대화 중에는 적용하지 않고, 최대화를 풀면 저장된 크기로 돌아갑니다.
// - 경계선·가장자리를 두 번 누르면(더블클릭·더블탭) 그 분할의 기본 크기로 돌아갑니다.
// - 칸 크기가 바뀌어도 각 칸의 확대 정도·위치(app.js 모습별 기억), 그리기(시간·가격 기준), 지표 패널 비율은 그대로 유지됩니다.
(function(root){
 'use strict';
 const KEY='funding-chart-layout-sizes-v1',GAP=2;
 const store={
  read(){try{const v=JSON.parse(root.localStorage?.getItem(KEY)||'{}');return v&&typeof v==='object'?v:{};}catch{return {};}},
  write(v){try{root.localStorage?.setItem(KEY,JSON.stringify(v));}catch{}}
 };
 // 같은 줄(행)에 있는 칸끼리 묶기: 화면 위치(top)가 거의 같은 칸들
 function groupRows(items){
  const rows=[];
  for(const it of items.slice().sort((a,b)=>a.top-b.top||a.left-b.left)){
   let row=rows.find(r=>Math.abs(r.top-it.top)<4);if(!row){row={top:it.top,bottom:it.bottom,items:[]};rows.push(row);}
   row.items.push(it);row.bottom=Math.max(row.bottom,it.bottom);
  }
  rows.sort((a,b)=>a.top-b.top);for(const r of rows)r.items.sort((a,b)=>a.left-b.left);
  return rows;
 }
 const signature=rows=>rows.map(r=>r.items.length).join('-');
 // 측정한 칸 위치 → 비율 모델 {sig, rows:[{h, cells:[칸 번호], w:[비율]}]}
 function modelFromRows(rows,width,height){
  const availH=Math.max(1,height-GAP*(rows.length-1));
  return {sig:signature(rows),rows:rows.map(r=>{const availW=Math.max(1,width-GAP*(r.items.length-1));return {h:(r.bottom-r.top)/availH,cells:r.items.map(i=>i.index),w:r.items.map(i=>(i.right-i.left)/availW)};})};
 }
 function normalize(list){const sum=list.reduce((a,b)=>a+(b>0?b:0),0)||1;return list.map(v=>Math.max(0,v)/sum);}
 // 모델 → 칸마다 픽셀 위치(반올림 누적으로 틈 없이)
 function layoutFromModel(model,width,height){
  const out=[],rowsH=normalize(model.rows.map(r=>r.h)),availH=Math.max(0,height-GAP*(model.rows.length-1));let y=0,accH=0;
  model.rows.forEach((row,ri)=>{
   accH+=rowsH[ri];const y2=ri===model.rows.length-1?height:Math.round(accH*availH+GAP*ri);const h=y2-y;
   const ws=normalize(row.w),availW=Math.max(0,width-GAP*(row.cells.length-1));let x=0,accW=0;
   row.cells.forEach((cell,ci)=>{accW+=ws[ci];const x2=ci===row.cells.length-1?width:Math.round(accW*availW+GAP*ci);out.push({cell,row:ri,col:ci,left:x,top:y,width:Math.max(0,x2-x),height:Math.max(0,h)});x=x2+GAP;});
   y=y2+GAP;
  });
  return out;
 }
 // 경계 하나를 delta(px)만큼 옮긴 새 비율. 양쪽 모두 최소 크기(minPx) 이상
 function moveBoundary(fracs,index,deltaPx,availPx,minPx){
  const f=normalize(fracs).slice(),a=f[index],b=f[index+1],pair=a+b,minF=Math.min(pair/2,minPx/Math.max(1,availPx));
  let na=a+deltaPx/Math.max(1,availPx);na=Math.max(minF,Math.min(pair-minF,na));f[index]=na;f[index+1]=pair-na;return f;
 }
 function attach({grid,workspace,doc=root.document}){
  if(!grid||!workspace||grid.__layoutResize)return null;
  const win=doc.defaultView||root,html=doc.documentElement;
  const overlay=doc.createElement('div');overlay.className='chart-split-overlay';overlay.setAttribute('aria-hidden','true');grid.append(overlay);
  const handle=doc.createElement('div');handle.className='chart-height-handle';handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','horizontal');handle.tabIndex=0;
  handle.title='끌어서 차트 세로 길이 조절 · 두 번 누르면 기본 길이';handle.setAttribute('aria-label',handle.title);handle.innerHTML='<span class="chart-height-grip"></span>';grid.after(handle);
  const state={applied:false,frame:0,drag:null};
  const touch=()=>html.classList.contains('chart-touch-device');
  const kind=()=>touch()?'touch':'desk';
  const count=()=>grid.classList.contains('four')?Number(grid.dataset.count)||1:1;
  const maximized=()=>grid.classList.contains('cell-maximized');
  const fullscreen=()=>html.classList.contains('chart-workspace-fullscreen')||workspace.classList.contains('chart-fullscreen-fallback')||Boolean(doc.fullscreenElement&&(doc.fullscreenElement===workspace||doc.fullscreenElement.contains?.(grid)));
  const cells=()=>[...grid.children].filter(el=>el.classList?.contains('chart-cell'));
  const minCell=()=>touch()?{w:90,h:90}:{w:150,h:110};
  // 칸 하나를 최대화하면 화면에는 차트 하나만 보이므로 1분할의 세로 길이를 씁니다(예: 7분할에서 늘린 길이가 최대화한 칸에 따라오지 않게).
  const sizeKey=()=>maximized()?1:count();
  const entry=()=>{const all=store.read();return all?.[kind()]?.[sizeKey()]||null;};
  const saveEntry=patch=>{const all=store.read(),k=kind(),n=sizeKey();all[k]=all[k]&&typeof all[k]==='object'?all[k]:{};const next={...(all[k][n]||{}),...patch};for(const key of Object.keys(next))if(next[key]==null)delete next[key];if(Object.keys(next).length)all[k][n]=next;else delete all[k][n];store.write(all);};
  function clearCells(){for(const el of cells())for(const p of ['position','left','top','width','height'])el.style.removeProperty(p);grid.classList.remove('chart-grid-custom');state.applied=false;}
  function measure(){
   const box=grid.getBoundingClientRect(),items=cells().map((el,index)=>{const r=el.getBoundingClientRect();return {index,top:r.top-box.top,bottom:r.bottom-box.top,left:r.left-box.left,right:r.right-box.left,width:r.width,height:r.height};}).filter(i=>i.width>0&&i.height>0);
   return {width:grid.clientWidth,height:grid.clientHeight,rows:groupRows(items)};
  }
  // ---- 세로 길이(차트 아래 가장자리) ----
  // 손잡이는 항상 차트(분할 전체) 바로 아래에(다른 코드가 차트를 감싸는 칸으로 옮겨도 따라감)
  function keepHandle(){if(handle.previousElementSibling!==grid&&grid.parentElement)grid.after(handle);}
  // PC: 차트 칸 묶음(차트+아래 손잡이+백테스트 막대) 전체 높이를 "차트 높이 + 나머지"로 정합니다(오른쪽 신호·소식 패널이 늘어나지 않게).
  function extraHeight(){const column=grid.parentElement;if(!column)return 10;let sum=0;for(const el of column.children){if(el===grid)continue;const cs=win.getComputedStyle?.(el);if(cs&&(cs.display==='none'||cs.position==='absolute'||cs.position==='fixed'))continue;sum+=el.offsetHeight||0;}return sum;}
  function applyHeight(){
   keepHandle();const h=Number(entry()?.height),on=Number.isFinite(h)&&h>0&&!fullscreen();
   if(on)workspace.style.setProperty('--chart-height-extra',extraHeight()+'px');else workspace.style.removeProperty('--chart-height-extra');
   workspace.classList.toggle('chart-height-custom',on);
   if(on)workspace.style.setProperty('--chart-custom-height',Math.round(h)+'px');else workspace.style.removeProperty('--chart-custom-height');
   handle.hidden=fullscreen();
   handle.classList.toggle('is-custom',on);
  }
  // ---- 칸 크기(경계선) ----
  function currentModel(){
   const saved=entry()?.model;if(!saved||count()<2||maximized())return null;
   const n=cells().length;if(!Array.isArray(saved.rows)||saved.rows.flatMap(r=>r.cells).length!==n)return null;return saved;
  }
  function applyCells(){
   const model=currentModel();
   if(!model){if(state.applied)clearCells();return null;}
   // 저장된 모양(줄마다 칸 수)이 지금 기본 배치와 같은지 확인(기기 방향·배치가 바뀌었으면 쓰지 않음)
   if(!state.applied){const m=measure();if(signature(m.rows)!==model.sig){return null;}}
   const width=grid.clientWidth,height=grid.clientHeight,list=cells(),boxes=layoutFromModel(model,width,height);
   grid.classList.add('chart-grid-custom');
   for(const b of boxes){const el=list[b.cell];if(!el)continue;el.style.position='absolute';el.style.left=b.left+'px';el.style.top=b.top+'px';el.style.width=b.width+'px';el.style.height=b.height+'px';}
   state.applied=true;return {model,boxes};
  }
  function splitters(layout){
   overlay.replaceChildren();if(count()<2||maximized()){overlay.hidden=true;return;}overlay.hidden=false;
   let rows;
   if(layout){rows=layout.model.rows.map((r,ri)=>{const bs=layout.boxes.filter(b=>b.row===ri);return {top:bs[0]?.top??0,bottom:(bs[0]?.top??0)+(bs[0]?.height??0),items:bs.map(b=>({left:b.left,right:b.left+b.width}))};});}
   else rows=measure().rows;
   const width=grid.clientWidth;
   const add=(cls,style,data)=>{const s=doc.createElement('div');s.className='chart-splitter '+cls;Object.assign(s.style,style);Object.assign(s.dataset,data);s.innerHTML='<span class="chart-splitter-grip"></span>';s.title='끌어서 칸 크기 조절 · 두 번 누르면 기본 크기';overlay.append(s);};
   rows.forEach((row,ri)=>{
    if(ri<rows.length-1){const y=(row.bottom+rows[ri+1].top)/2;add('chart-splitter-row',{left:'0px',width:width+'px',top:y+'px'},{kind:'row',index:String(ri)});}
    row.items.forEach((it,ci)=>{if(ci<row.items.length-1){const x=(it.right+row.items[ci+1].left)/2;add('chart-splitter-col',{top:row.top+'px',height:(row.bottom-row.top)+'px',left:x+'px'},{kind:'col',row:String(ri),index:String(ci)});}});
   });
  }
  function refresh(){state.frame=0;applyHeight();if(state.drag)return;const layout=applyCells();splitters(layout);}
  function schedule(){if(!state.frame)state.frame=win.requestAnimationFrame(refresh);}
  // ---- 끌기 ----
  function begin(event,info){
   if(event.button!==undefined&&event.button!==0)return;event.preventDefault();event.stopPropagation();
   const now=Date.now();if(info.el.__lastTap&&now-info.el.__lastTap<350){info.el.__lastTap=0;reset(info.kind);return;}info.el.__lastTap=now;
   state.drag={...info,id:event.pointerId,x:event.clientX,y:event.clientY,moved:false};info.el.setPointerCapture?.(event.pointerId);
   grid.classList.add('chart-grid-resizing');info.el.classList.add('dragging');html.classList.add('chart-layout-resizing');
  }
  function move(event){
   const d=state.drag;if(!d||d.id!==event.pointerId)return;event.preventDefault();const dx=event.clientX-d.x,dy=event.clientY-d.y;if(!d.moved&&Math.hypot(dx,dy)<3)return;d.moved=true;
   d.lastX=event.clientX;d.lastY=event.clientY;if(d.frame)return;d.frame=win.requestAnimationFrame(()=>{d.frame=0;apply(d);});
  }
  function apply(d){
   const dx=d.lastX-d.x,dy=d.lastY-d.y,min=minCell();
   if(d.kind==='height'){
    const rows=Math.max(1,(entry()?.model?.rows?.length)||measure().rows.length||1),minH=sizeKey()>1?rows*min.h+GAP*(rows-1):touch()?260:300,maxH=touch()?2600:4000;
    const h=Math.round(Math.max(minH,Math.min(maxH,d.startHeight+dy)));saveEntry({height:h});applyHeight();return;
   }
   const model=JSON.parse(JSON.stringify(d.startModel));
   if(d.kind==='row'){const availH=Math.max(1,grid.clientHeight-GAP*(model.rows.length-1));const hs=moveBoundary(model.rows.map(r=>r.h),d.index,dy,availH,min.h);model.rows.forEach((r,i)=>r.h=hs[i]);}
   else{const row=model.rows[d.row];const availW=Math.max(1,grid.clientWidth-GAP*(row.cells.length-1));row.w=moveBoundary(row.w,d.index,dx,availW,min.w);}
   saveEntry({model});state.applied=true;const layout=applyCells();if(layout)positionSplitters(layout);
  }
  // 끄는 중에는 경계선 요소를 새로 만들지 않고 자리만 옮김(잡고 있는 요소 유지)
  function positionSplitters(layout){
   const rows=layout.model.rows.map((r,ri)=>{const bs=layout.boxes.filter(b=>b.row===ri);return {top:bs[0]?.top??0,bottom:(bs[0]?.top??0)+(bs[0]?.height??0),items:bs.map(b=>({left:b.left,right:b.left+b.width}))};});
   for(const s of overlay.children){const i=Number(s.dataset.index);
    if(s.dataset.kind==='row'&&rows[i+1]){s.style.top=((rows[i].bottom+rows[i+1].top)/2)+'px';s.style.width=grid.clientWidth+'px';}
    else if(s.dataset.kind==='col'){const row=rows[Number(s.dataset.row)];if(row?.items[i+1]){s.style.left=((row.items[i].right+row.items[i+1].left)/2)+'px';s.style.top=row.top+'px';s.style.height=(row.bottom-row.top)+'px';}}}
  }
  function end(event){
   const d=state.drag;if(!d||d.id!==event.pointerId)return;if(d.el.hasPointerCapture?.(event.pointerId))d.el.releasePointerCapture(event.pointerId);
   if(d.frame){win.cancelAnimationFrame(d.frame);d.frame=0;if(d.moved)apply(d);}
   state.drag=null;grid.classList.remove('chart-grid-resizing');d.el.classList.remove('dragging');html.classList.remove('chart-layout-resizing');if(d.moved)d.el.__lastTap=0;schedule();
  }
  function reset(kind){if(kind==='height')saveEntry({height:null});else{saveEntry({model:null});clearCells();}schedule();}
  overlay.addEventListener('pointerdown',event=>{
   const el=event.target.closest?.('.chart-splitter');if(!el)return;
   let model=currentModel();if(!model||!state.applied){const m=measure();model=modelFromRows(m.rows,m.width,m.height);}
   begin(event,{el,kind:el.dataset.kind,index:Number(el.dataset.index),row:Number(el.dataset.row),startModel:model});
  });
  handle.addEventListener('pointerdown',event=>begin(event,{el:handle,kind:'height',startHeight:grid.getBoundingClientRect().height}));
  for(const el of [overlay,handle]){el.addEventListener('pointermove',move);el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);el.addEventListener('dblclick',e=>{e.preventDefault();e.stopPropagation();});}
  handle.addEventListener('keydown',event=>{if(!['ArrowUp','ArrowDown'].includes(event.key))return;event.preventDefault();const h=grid.getBoundingClientRect().height+(event.key==='ArrowDown'?20:-20);saveEntry({height:Math.round(Math.max(touch()?260:300,Math.min(touch()?2600:4000,h)))});applyHeight();});
  // ---- 다시 맞출 때 ----
  let columnObserver=null;
  function watchColumn(){try{columnObserver?.disconnect();columnObserver=new win.ResizeObserver(()=>{if(workspace.classList.contains('chart-height-custom'))schedule();});for(const el of grid.parentElement?.children||[])if(el!==grid)columnObserver.observe(el);}catch{}}
  try{new win.ResizeObserver(()=>{if(state.drag)return;schedule();}).observe(grid);}catch{}
  try{new win.MutationObserver(()=>{keepHandle();watchColumn();schedule();}).observe(workspace,{childList:true,subtree:false});}catch{}
  for(const ms of [0,400,1500])win.setTimeout(()=>{keepHandle();watchColumn();schedule();},ms);
  // 분할 수·최대화가 바뀌거나 칸이 생기고 없어질 때만 다시 배치(이 파일이 붙이는 class 변화는 무시)
  let shape=count()+'|'+maximized();
  try{new win.MutationObserver(list=>{const next=count()+'|'+maximized(),cellsChanged=list.some(m=>[...m.addedNodes,...m.removedNodes].some(n=>n!==overlay&&n.classList?.contains('chart-cell')));
   if(next!==shape||cellsChanged){shape=next;if(state.drag)return;clearCells();schedule();}}).observe(grid,{attributes:true,attributeFilter:['class','data-count'],childList:true});}catch{}
  try{new win.MutationObserver(()=>schedule()).observe(html,{attributes:true,attributeFilter:['class']});new win.MutationObserver(()=>schedule()).observe(workspace,{attributes:true,attributeFilter:['class']});}catch{}
  doc.addEventListener('fullscreenchange',()=>schedule());
  grid.__layoutResize={refresh:schedule,reset};schedule();
  return grid.__layoutResize;
 }
 const api={attach,groupRows,modelFromRows,layoutFromModel,moveBoundary,KEY};
 if(typeof module==='object'&&module.exports)module.exports=api;
 root.ChartLayoutResize=api;
})(typeof globalThis!=='undefined'?globalThis:this);
