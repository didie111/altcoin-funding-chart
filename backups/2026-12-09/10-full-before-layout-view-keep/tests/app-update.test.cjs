const test=require('node:test');const assert=require('node:assert');const fs=require('fs');const path=require('path');
const {buildOf}=require('../app-update.js');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
test('index.html에 배포 버전(app-build)이 있고 읽힌다',()=>{assert.match(buildOf(html),/^\d{8}-/);});
test('배포 버전과 새 버전 확인 스크립트가 같은 버전으로 실린다',()=>{const b=buildOf(html);assert.ok(html.includes('app-update.js?v='+b));assert.ok(html.includes('AppUpdate.start(document)'));});
test('buildOf는 속성 따옴표·대소문자를 가리지 않고, 없으면 빈 문자열',()=>{assert.equal(buildOf("<META name='app-build' content='x-1'>"),'x-1');assert.equal(buildOf('<html></html>'),'');assert.equal(buildOf(null),'');});
test('옛 frankfurter.app 주소를 더 이상 부르지 않는다',()=>{for(const f of ['special-markets.js','usd-rate.js','app.js'])assert.ok(!fs.readFileSync(path.join(__dirname,'..',f),'utf8').includes('https://api.frankfurter.app'),f);});
test('종목 선택: 현재가 칸을 눌러 정렬하고, 달러·김프 검색 행은 즐겨찾기·일괄 작업에서 빠진다',()=>{
 const src=fs.readFileSync(path.join(__dirname,'..','symbol-picker.js'),'utf8');
 assert.match(src,/\[last,'price'\]/);assert.match(src,/SPECIAL_KEYS/);assert.match(src,/'김프'/);assert.match(src,/'달러'/);assert.match(src,/'업비트'/);
 assert.match(src,/toggleFavorite\(index,range=false\)\{const row=filtered\[index\];if\(!row\|\|isSpecial\(row\)\)return;/);
 assert.match(src,/filtered\.filter\(r=>!isSpecial\(r\)\)\.map\(F\.marketKey\),true/);});
test('달러 시세: 마지막 값을 저장해 바로 보여 주고, 느린 출처는 4초만 기다린다',()=>{
 const src=fs.readFileSync(path.join(__dirname,'..','usd-rate.js'),'utf8');assert.match(src,/usd-rate-last-v1/);assert.match(src,/timed\(s\.url,4000\)/);assert.match(src,/else void pollRest\(\)/);});
