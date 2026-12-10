// [종목 분류 · 안정/보통/위험 표시]
// 1) 분류: 바이낸스 선물 종목 정보(underlyingType, underlyingSubType, contractType)로 코인·주식·원자재·지수·외환·상장 전·테마를 나눕니다.
//    다른 거래소의 같은 코인은 바이낸스의 "코인" 분류(테마)를 빌려 씁니다. 주식 분류는 이름이 겹칠 수 있어 빌려 쓰지 않습니다.
// 2) 안정·보통·위험: 미래 가격을 맞히는 예측이 아니라, 확인할 수 있는 사실(운영 기간, 상장 기간, 거래대금, 밈·상장 전·레버리지 상품 여부,
//    대형 우량 기업·금·은 여부)로만 정합니다. 모든 판단 근거를 그대로 보여 주고, "투자 권유가 아님"을 함께 적습니다.
//    무기한 선물은 레버리지 상품이라 "안정"이어도 원금 이상 손실이 날 수 있습니다.
(function(root){
 'use strict';
 // 출시 연도(사실). 5년 넘게 운영되며 살아남은 대형 코인만. 시가총액 순위처럼 자주 바뀌는 값은 쓰지 않습니다.
 const COIN_SINCE={BTC:2009,LTC:2011,XRP:2012,DOGE:2013,XLM:2014,XMR:2014,DASH:2014,ETH:2015,ETC:2016,ZEC:2016,BNB:2017,ADA:2017,TRX:2017,LINK:2017,BCH:2017,EOS:2018,XTZ:2018,ATOM:2019,ALGO:2019,HBAR:2019,FIL:2020,SOL:2020,DOT:2020,AVAX:2020,UNI:2020,AAVE:2020,NEAR:2020};
 // 오래된 대형 우량 기업·대표 지수 추종 상품(기초자산 기준). 레버리지 ETF는 아래 목록으로 따로 '위험'.
 const LARGE_EQUITY=new Set(['AAPL','MSFT','NVDA','TSLA','GOOGL','GOOG','AMZN','META','AVGO','TSM','BRK','JPM','V','MA','WMT','COST','ORCL','NFLX','AMD','INTC','IBM','KO','PEP','JNJ','XOM','LLY','UNH','ASML','SAP','QCOM','CSCO','ADBE','CRM','TXN','SPY','QQQ','DIA','IWM','SOXX','SMH','VOO','VTI']);
 const SAFE_COMMODITY=new Set(['XAU','XAG','PAXG','XAUT']);
 // 2배·3배 레버리지/인버스 ETF(알려진 것). 기초자산이 우량해도 상품 구조상 위험.
 const LEVERAGED=new Set(['TSLL','TSLQ','NVDL','NVDU','NVDX','AMDL','MSTU','MSTX','MSTZ','CONL','TQQQ','SQQQ','SOXL','SOXS','AAPU','METU','GGLL','AMZU','MSFU','PLTU','HOOX','ANUU','UPRO','SPXL','SPXS','LABU','FNGU','BITX','ETHU']);
 const TYPE_LABEL={COIN:'코인',EQUITY:'미국 주식',KR_EQUITY:'한국 주식',HK_EQUITY:'홍콩 주식',CN_EQUITY:'중국 주식',COMMODITY:'원자재',INDEX:'지수',FX:'외환',PREMARKET:'상장 전'};
 const TAG_LABEL={'AI':'AI','Layer-1':'레이어1','Layer-2':'레이어2','Meme':'밈','DeFi':'디파이','Gaming':'게임','Infrastructure':'인프라','RWA':'실물자산(RWA)','Payment':'결제','PoW':'작업증명(PoW)','Storage':'저장소','Metaverse':'메타버스','Chinese':'중국계','Alpha':'알파','NFT':'NFT','Privacy':'프라이버시','Oracle':'오라클','DePIN':'디핀(DePIN)','SocialFi':'소셜파이','Launchpool':'런치풀','Launchpad':'런치패드','Pre-Market':'프리마켓','Index':'지수','TradFi':'전통금융'};
 const tagLabel=t=>TAG_LABEL[t]||t;
 const isTradfi=row=>!!row?.tradfi||['EQUITY','KR_EQUITY','HK_EQUITY','CN_EQUITY','COMMODITY','FX'].includes(row?.utype);
 const isPremarket=row=>row?.utype==='PREMARKET'||(row?.tags||[]).includes('Pre-Market');
 const DAY=86400;
 // 다른 거래소 종목에 바이낸스 코인 분류(테마) 빌려 주기. 원본 행은 바꾸지 않고 새 행을 돌려줍니다.
 function enrich(rows){
  const coinMeta=new Map();
  for(const r of rows||[])if(r.exchange==='BINANCE'&&r.utype==='COIN')coinMeta.set(r.base,r);
  return (rows||[]).map(r=>{if(r.exchange==='BINANCE'||r.utype)return r;const m=coinMeta.get(r.base);return m?{...r,utype:'COIN',tags:m.tags||[],borrowed:true}:r;});
 }
 // 분류 버튼 목록
 const CATEGORIES=[['all','전체'],['new','신규 상장'],['crypto','코인'],['tradfi','주식·원자재'],['premarket','상장 전']];
 function inCategory(row,cat,now=Date.now()/1000){
  if(!cat||cat==='all')return true;
  if(cat==='new')return Number.isFinite(row.listedAt)&&now-row.listedAt<=30*DAY;
  if(cat==='crypto')return !isTradfi(row)&&!isPremarket(row);
  if(cat==='tradfi')return isTradfi(row)&&!isPremarket(row);
  if(cat==='premarket')return isPremarket(row);
  if(cat.startsWith('tag:'))return (row.tags||[]).includes(cat.slice(4));
  return true;
 }
 function themeTags(rows){const count=new Map();for(const r of rows||[])for(const t of r.tags||[])if(t&&t!=='TradFi')count.set(t,(count.get(t)||0)+1);return [...count].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).map(([tag,n])=>({tag,label:tagLabel(tag),count:n}));}
 // 안정·보통·위험 판단(사실 기준). reasons는 화면 설명에 그대로 씁니다.
 function assess(row,now=Date.now()/1000){
  const base=String(row?.base||'').toUpperCase().replace(/^1000+|^1M/,''),vol=Number(row?.volume),tags=row?.tags||[],reasons=[];
  const listedDays=Number.isFinite(row?.listedAt)?Math.floor((now-row.listedAt)/DAY):null;
  const year=new Date(now*1000).getUTCFullYear();
  if(isPremarket(row))return {level:'risk',label:'위험',reasons:['상장 전 종목(정식 상장 전 가격) — 기준 가격이 없어 크게 움직일 수 있음']};
  if(isTradfi(row)){
   const type=TYPE_LABEL[row.utype]||'전통자산';
   if(LEVERAGED.has(base))return {level:'risk',label:'위험',reasons:[type+' · 2배·3배 레버리지/인버스 상품 — 매일 다시 맞추는 구조라 오래 보유하면 손실이 커질 수 있음']};
   if(row.utype==='COMMODITY'&&SAFE_COMMODITY.has(base))reasons.push('원자재(금·은) — 수천 년 가치 저장 수단');
   else if(LARGE_EQUITY.has(base))reasons.push(type+' · 오래된 대형 우량 기업/대표 지수 상품');
   if(reasons.length&&!(Number.isFinite(vol)&&vol<1e6))return {level:'safe',label:'안정',reasons:[...reasons,'기초자산 기준 판단 · 선물 레버리지 위험은 별도']};
   if(Number.isFinite(vol)&&vol<1e6)return {level:'risk',label:'위험',reasons:[type+' · 24시간 거래대금 '+(vol/1e6).toFixed(2)+'M USDT — 매우 적어 가격이 크게 튈 수 있음']};
   return {level:'mid',label:'보통',reasons:[type+' · 기초자산 정보 부족(대형 우량 목록에 없음)']};
  }
  if(tags.includes('Meme')||/^(1000|1M)/.test(String(row?.base||'')))reasons.push('밈 코인 — 실사용보다 관심도에 따라 가격이 움직임');
  if(listedDays!==null&&listedDays<180)reasons.push('선물 상장 '+listedDays+'일 — 가격 이력이 짧음');
  if(Number.isFinite(vol)&&vol<3e6)reasons.push('24시간 거래대금 '+(vol/1e6).toFixed(2)+'M USDT — 적어서 가격 급변·청산 위험');
  if(reasons.length)return {level:'risk',label:'위험',reasons};
  const since=COIN_SINCE[base];
  if(since&&year-since>=5){
   const r=[since+'년 출시 · '+(year-since)+'년 넘게 운영된 대형 코인'];
   if(Number.isFinite(vol)&&vol>=30e6)return {level:'safe',label:'안정',reasons:[...r,'24시간 거래대금 '+(vol/1e6).toFixed(0)+'M USDT — 충분']};
   return {level:'mid',label:'보통',reasons:[...r,'다만 이 거래소 거래대금이 적음']};
  }
  return {level:'mid',label:'보통',reasons:['오래 검증된 대형 코인 목록에 없음(나쁘다는 뜻은 아님)']};
 }
 const NOTE='확인 가능한 사실(운영 기간·상장 기간·거래대금·상품 종류) 기준이며 미래 가격 예측이나 투자 권유가 아닙니다. 무기한 선물은 레버리지로 원금 이상 손실이 날 수 있습니다.';
 function title(result){return (result.label==='안정'?'상대적으로 안정: ':result.label==='위험'?'위험: ':'보통: ')+result.reasons.join(' · ')+'\n'+NOTE;}
 const api={assess,title,enrich,inCategory,themeTags,tagLabel,CATEGORIES,TYPE_LABEL,NOTE,isTradfi,isPremarket};
 if(typeof module==='object'&&module.exports)module.exports=api;
 root.MarketRisk=api;
})(typeof globalThis!=='undefined'?globalThis:this);
