const test=require('node:test');const assert=require('node:assert/strict');const U=require('../usd-rate.js');
test('kimchi premium is USDT / forex - 1 in percent',()=>{assert.ok(Math.abs(U.premium(1495,1468.2)-1.8253)<1e-3);assert.equal(U.premium(1495,null),null);assert.equal(U.premium(NaN,1400),null);});
test('won formatting keeps one decimal for forex and none for whole USDT prices',()=>{assert.equal(U.won(1468.24),'1,468.2');assert.equal(U.won(1495),'1,495');assert.equal(U.won(NaN),'—');});
test('forex sources parse their responses and fall back to daily sources',()=>{
 const [d,e,f]=U.FOREX_SOURCES;assert.equal(d.daily,false);assert.equal(e.daily,true);assert.equal(f.daily,true);
 assert.equal(d.parse([{basePrice:1468.2,date:'2026-12-09',time:'20:10:00'}]).value,1468.2);assert.equal(d.parse([]),null);
 assert.equal(e.parse({rates:{KRW:1466.4},time_last_update_unix:1}).value,1466.4);assert.equal(f.parse({rates:{KRW:1460},date:'2026-12-08'}).value,1460);assert.equal(f.parse({}),null);});
test('USDT comes from Upbit KRW-USDT over a websocket with a REST fallback',()=>{assert.equal(U.UPBIT_WS,'wss://api.upbit.com/websocket/v1');assert.match(U.UPBIT_REST,/markets=KRW-USDT/);});
test('in fullscreen the rate chip moves into the bottom bar (PC) or a thin row above it (phone) and returns afterwards',()=>{
 const fs=require('fs'),path=require('path');const app=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
 assert.match(app,/function placeUsdRate\(fullscreen\)/);assert.match(app,/placeUsdRate\(workspaceActive\);/);assert.match(app,/const target = !fullscreen \? home : narrow && row \? row : bar \|\| home;/);});
test('daily change: dunamu change from the signed amount (or rate+direction) and signed percent text',()=>{
 assert.ok(Math.abs(U.dunamuChange({signedChangePrice:5},1470)-5/1465*100)<1e-9);
 assert.ok(Math.abs(U.dunamuChange({changeRate:0.002,change:'FALL'},1470)+0.2)<1e-9);assert.equal(U.dunamuChange({},1470),null);
 assert.equal(U.FOREX_SOURCES[0].parse([{basePrice:1470,signedChangePrice:-3}]).change<0,true);
 assert.equal(U.pctText(0.3534),'+0.35%');assert.equal(U.pctText(-1.2),'-1.20%');assert.equal(U.pctText(NaN),'');});
test('header shows daily % for forex and USDT and colors kimchi/daily % green for + and red for -',()=>{
 const fs=require('fs'),path=require('path');const css=fs.readFileSync(path.join(__dirname,'..','chart-workspace.css'),'utf8'),src=fs.readFileSync(path.join(__dirname,'..','usd-rate.js'),'utf8');
 assert.match(src,/data-chg/);assert.match(src,/usd-rate-name">김프/);assert.match(css,/\.usd-rate \.usd-rate-premium\.pos\{color:#4ade80\}/);assert.match(css,/\.usd-rate \.usd-rate-premium\.neg\{color:#f87171\}/);assert.match(css,/\.usd-rate \.usd-rate-chg\.neg\{color:#f87171/);});
test('kimchi is a colored badge and the chip auto-fits narrow phones (wraps to two lines instead of cutting the kimchi number)',()=>{
 const fs=require('fs'),path=require('path');const css=fs.readFileSync(path.join(__dirname,'..','chart-workspace.css'),'utf8'),src=fs.readFileSync(path.join(__dirname,'..','usd-rate.js'),'utf8');
 assert.match(css,/\.usd-rate \.usd-rate-premium\.pos b\{background:#16a34a2e!important\}/);assert.match(css,/html\[data-theme="light"\] \.usd-rate \.usd-rate-premium\.pos b\[data-prem\]\{color:#15803d!important\}/);assert.match(css,/\.usd-rate \.usd-rate-premium\.neg b\[data-prem\]\{color:#f87171!important\}/);assert.match(css,/\.usd-rate\[data-fit="5"\]:not\(\.usd-rate-in-bar\)\{flex-wrap:wrap/);
 assert.match(src,/function fit\(\)\{fitFrame=0;/);assert.match(src,/let level=0;delete host\.dataset\.fit;/);assert.match(src,/innerWidth-box\.left-4/);});
