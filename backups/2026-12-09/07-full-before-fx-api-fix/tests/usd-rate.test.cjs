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
