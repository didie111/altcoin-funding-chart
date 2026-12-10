// 새 버전 알림: 열어 둔 화면이 옛 파일(브라우저 캐시)로 돌고 있으면 위쪽 가운데에 "새로고침" 안내를 띄웁니다.
// - index.html의 <meta name="app-build">와 서버의 최신 index.html(캐시 없이)을 비교합니다.
// - 처음 열 때, 5분마다, 탭으로 돌아올 때 확인합니다. 분할 칸(iframe) 안에서는 돌지 않습니다.
(function(root){
  'use strict';
  const buildOf=html=>(/<meta\s+name=["']app-build["']\s+content=["']([^"']+)["']/i.exec(String(html||''))||[])[1]||'';
  function start(doc=root.document){
    if(!doc||/[?&]chart-embed=1/.test(root.location?.search||''))return null;
    const current=buildOf(doc.documentElement?.outerHTML||'');
    if(!current||typeof root.fetch!=='function')return null;
    let shown=false,busy=false,last=0;
    const show=next=>{
      if(shown)return;shown=true;
      const bar=doc.createElement('div');
      bar.className='app-update-bar';bar.setAttribute('role','status');
      bar.innerHTML='<span>새 버전이 올라왔어요</span><button type="button" class="app-update-reload">새로고침</button><button type="button" class="app-update-close" aria-label="닫기">×</button>';
      bar.title='지금 화면은 이전 버전('+current+')입니다. 새 버전: '+next;
      bar.querySelector('.app-update-reload').onclick=()=>root.location.reload();
      bar.querySelector('.app-update-close').onclick=()=>bar.remove();
      doc.body.appendChild(bar);
    };
    const check=async()=>{
      const now=Date.now();
      if(shown||busy||now-last<60000)return;busy=true;last=now;
      try{
        const url=new URL(root.location.href);url.hash='';url.search='?update-check='+now;
        const r=await root.fetch(url.href,{cache:'no-store',credentials:'omit'});
        if(r.ok){const next=buildOf(await r.text());if(next&&next!==current)show(next);}
      }catch{}finally{busy=false;}
    };
    root.setTimeout(check,4000);
    root.setInterval(check,300000);
    doc.addEventListener('visibilitychange',()=>{if(doc.visibilityState==='visible')check();});
    return {check,current};
  }
  const api={buildOf,start};
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.AppUpdate=api;
})(typeof globalThis!=='undefined'?globalThis:this);
