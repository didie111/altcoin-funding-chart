const test=require('node:test');const assert=require('node:assert');const fs=require('fs');const path=require('path');
const {buildOf}=require('../app-update.js');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
test('index.html에 배포 버전(app-build)이 있고 읽힌다',()=>{assert.match(buildOf(html),/^\d{8}-/);});
test('배포 버전과 새 버전 확인 스크립트가 같은 버전으로 실린다',()=>{const b=buildOf(html);assert.ok(html.includes('app-update.js?v='+b));assert.ok(html.includes('AppUpdate.start(document)'));});
test('buildOf는 속성 따옴표·대소문자를 가리지 않고, 없으면 빈 문자열',()=>{assert.equal(buildOf("<META name='app-build' content='x-1'>"),'x-1');assert.equal(buildOf('<html></html>'),'');assert.equal(buildOf(null),'');});
test('옛 frankfurter.app 주소를 더 이상 부르지 않는다',()=>{for(const f of ['special-markets.js','usd-rate.js','app.js'])assert.ok(!fs.readFileSync(path.join(__dirname,'..',f),'utf8').includes('https://api.frankfurter.app'),f);});
