const test=require('node:test');const assert=require('node:assert/strict');
const R=require('../market-risk.js');const C=require('../market-catalog.js');
const now=Date.UTC(2026,11,10)/1000;
test('바이낸스 주식·원자재(TRADIFI_PERPETUAL)도 종목 목록에 들어오고 종류·테마 정보가 붙는다',()=>{
 const rows=C.normalize('BINANCE',[{symbol:'TSLAUSDT',status:'TRADING',contractType:'TRADIFI_PERPETUAL',underlyingType:'EQUITY',underlyingSubType:['TradFi']},{symbol:'PEPEUSDT',status:'TRADING',contractType:'PERPETUAL',underlyingType:'COIN',underlyingSubType:['Meme']},{symbol:'OLDUSDT',status:'SETTLING',contractType:'PERPETUAL'}],[]);
 assert.deepEqual(rows.map(r=>r.base).sort(),['PEPE','TSLA']);const t=rows.find(r=>r.base==='TSLA');assert.equal(t.tradfi,true);assert.equal(t.utype,'EQUITY');assert.deepEqual(rows.find(r=>r.base==='PEPE').tags,['Meme']);});
test('분류: 코인/주식·원자재/상장 전/신규/테마, 다른 거래소는 코인 테마만 빌려 씀',()=>{
 const rows=R.enrich([{exchange:'BINANCE',base:'SOL',utype:'COIN',tags:['Layer-1']},{exchange:'BYBIT',base:'SOL'},{exchange:'BINANCE',base:'ANT',utype:'PREMARKET',tradfi:true,tags:['TradFi']},{exchange:'BYBIT',base:'ANT'},{exchange:'BINANCE',base:'XAU',utype:'COMMODITY',tradfi:true,listedAt:now-5*86400}]);
 assert.deepEqual(rows[1].tags,['Layer-1']);assert.equal(rows[3].utype,undefined);
 assert.ok(R.inCategory(rows[0],'crypto',now)&&!R.inCategory(rows[0],'tradfi',now));assert.ok(R.inCategory(rows[2],'premarket',now)&&!R.inCategory(rows[2],'tradfi',now));
 assert.ok(R.inCategory(rows[4],'tradfi',now)&&R.inCategory(rows[4],'new',now));assert.ok(R.inCategory(rows[1],'tag:Layer-1',now));
 assert.deepEqual(R.themeTags(rows).map(t=>t.tag),['Layer-1']);});
test('안정·보통·위험은 사실 기준(운영 기간·상장 기간·거래대금·상품 종류)으로 정하고 근거를 함께 준다',()=>{
 const a=r=>R.assess(r,now).level;
 assert.equal(a({base:'BTC',volume:5e9,utype:'COIN'}),'safe');
 assert.equal(a({base:'BTC',volume:1e6,utype:'COIN'}),'risk');
 assert.equal(a({base:'1000PEPE',volume:5e8,utype:'COIN',tags:['Meme']}),'risk');
 assert.equal(a({base:'NEWX',volume:5e8,listedAt:now-30*86400}),'risk');
 assert.equal(a({base:'FOO',volume:5e8,listedAt:now-900*86400}),'mid');
 assert.equal(a({base:'XAU',volume:9e7,utype:'COMMODITY',tradfi:true}),'safe');
 assert.equal(a({base:'NVDL',volume:9e7,utype:'EQUITY',tradfi:true}),'risk');
 assert.equal(a({base:'ANT',volume:9e8,utype:'PREMARKET',tradfi:true}),'risk');
 assert.equal(a({base:'ZZZ',volume:9e7,utype:'EQUITY',tradfi:true}),'mid');
 const t=R.title(R.assess({base:'ETH',volume:4e9},now));assert.match(t,/2015년 출시/);assert.match(t,/투자 권유가 아닙니다/);});
