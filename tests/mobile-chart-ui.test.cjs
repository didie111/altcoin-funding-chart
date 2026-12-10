'use strict';
// 2026-12-07 모바일 차트 개선: 가격축 자릿수·폭, 지표 이름 두 번 탭, 상단 막대 짧은 정산 배지
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ChartData = require('../chart-data.js');

const plain = v => JSON.parse(JSON.stringify(v));
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

test('price axis precision follows the exchange price digits instead of a fixed 8 decimals', () => {
  const bar = v => ({open: v, high: v, low: v, close: v});
  assert.equal(ChartData.pricePrecision([bar(0.17119), bar(0.1 + 0.07)]), 5);
  assert.equal(ChartData.pricePrecision([bar(65000.1), bar(64000)]), 2, 'at least two decimals');
  assert.equal(ChartData.pricePrecision([bar(1.234)]), 3);
  assert.equal(ChartData.pricePrecision([bar(0.00001234)]), 8, 'never more than 8 decimals');
  assert.equal(ChartData.pricePrecision([]), 2);
  assert.equal(ChartData.pricePrecision([{open: NaN, high: 1.5, low: 1.25, close: 1.5}]), 2);
});

test('funding axis labels trim trailing zeros, keep 4 decimals, and drop % only in the compact phone form', () => {
  assert.equal(ChartData.fundingPercent(0.0089), '0.0089%');
  assert.equal(ChartData.fundingPercent(-0.012345), '-0.012345%');
  assert.equal(ChartData.fundingPercent(0), '0.0000%');
  assert.equal(ChartData.fundingPercent(0.0089, 4), '0.0089');
  assert.equal(ChartData.fundingPercent(-0.012345, 4), '-0.0123');
  assert.equal(ChartData.fundingPercent(-0.0000001, 4), '0.0000');
  assert.equal(ChartData.fundingPercent(NaN), '');
});

test('touch screens and PC let the price axis shrink to its labels like the exchange chart; PC split cells use short labels', () => {
  const app = read('app.js');
  const source = app.slice(app.indexOf('var compactTouchAxis;'), app.indexOf('function endRulerDrag()'));
  const applied = [];
  const ctx = {pageTouchScroll: false, compactTouchOverview: false, compactAxisLabels: false, rulerInteraction() {}, queueMicrotask: fn => fn(), schedule() {},
    chart: {applyOptions: o => applied.push(o)}};
  vm.createContext(ctx);
  vm.runInContext(source + ';this.layout=applyTouchLayout;this.labels=()=>compactAxisLabels;', ctx);
  ctx.layout({pageScroll: true, overview: false, touch: true});
  assert.deepEqual(plain(applied.at(-1)), {layout: {fontSize: 11}, rightPriceScale: {minimumWidth: 0}});
  assert.equal(ctx.compactAxisLabels, true);
  ctx.layout({pageScroll: false, overview: false, touch: false});
  assert.deepEqual(plain(applied.at(-1)), {layout: {fontSize: 12}, rightPriceScale: {minimumWidth: 0}});
  assert.equal(ctx.compactAxisLabels, false);
  ctx.layout({pageScroll: false, overview: false, touch: false, split: true});
  assert.deepEqual(plain(applied.at(-1)), {layout: {fontSize: 11}, rightPriceScale: {minimumWidth: 0}});
  assert.equal(ctx.compactAxisLabels, true);
  ctx.layout({pageScroll: true, overview: true, touch: true});
  assert.deepEqual(plain(applied.at(-1)), {layout: {fontSize: 10}, rightPriceScale: {minimumWidth: 42}});
  const count = applied.length;
  ctx.layout({pageScroll: true, overview: true, touch: true});
  assert.equal(applied.length, count, 'no re-apply when nothing changed');
});

function manager() {
  const ctx = {LC: {}, chart: {}, manualPriceSpans: new WeakMap(), schedule() {}};
  vm.createContext(ctx);
  vm.runInContext(read('timeframes.js') + '\nlet funding=null,fundingLive=null;\n' + read('indicators.js') + '\nthis.managerClass=StudyPanelManager;', ctx);
  const m = Object.create(ctx.managerClass.prototype);
  m.toolsOpen = null;
  m.titleTap = {id: null, time: 0};
  m.headers = new Map([['rsi', {}], ['funding', {}]]);
  m.scaleControls = new Map([['rsi', {}]]);
  m.positions = 0;
  m.position = () => { m.positions++; };
  return m;
}

test('double-tapping an indicator name pins its move/maximize tools; one more tap hides them', () => {
  const m = manager();
  m.titleTapped('rsi', 1000);
  assert.equal(m.toolsOpen, null, 'a single tap does nothing');
  m.titleTapped('rsi', 1300);
  assert.equal(m.toolsOpen, 'rsi', 'second tap within 450ms opens');
  assert.equal(m.headers.get('rsi').__posSig, null, 'headers are redrawn');
  m.titleTapped('rsi', 5000);
  assert.equal(m.toolsOpen, null, 'one tap while open closes');
  m.titleTapped('rsi', 6000);
  m.titleTapped('rsi', 6600);
  assert.equal(m.toolsOpen, null, 'slow taps are not a double tap');
  m.titleTapped('funding', 7000);
  m.titleTapped('rsi', 7100);
  assert.equal(m.toolsOpen, null, 'taps on two different names are not a double tap');
  m.titleTapped('rsi', 7200);
  assert.equal(m.toolsOpen, 'rsi');
  m.titleTapped('funding', 9000);
  m.titleTapped('funding', 9200);
  assert.equal(m.toolsOpen, 'funding', 'opening another panel moves the tools there');
});

test('touch double tap never opens settings, mouse double click still does, and the CSS keeps hover tools off on touch', () => {
  const src = read('indicators.js');
  assert.match(src, /title\.ondblclick = \(\) => \{\s*if \(this\.titlePointer === 'touch' \|\| this\.titlePointer === 'pen'\) return;\s*this\.openSettings\(p\.id\);/);
  const css = read('chart-workspace.css');
  assert.match(css, /\.chart-touch-device \.pane-header\.pane-hover:not\(\.pane-tools-open\):not\(\.pane-maximized\) \.pane-move-tools\{opacity:0;visibility:hidden\}/);
  assert.match(css, /\.pane-header\.pane-tools-open \.pane-move-tools\{opacity:1;visibility:visible\}/);
  assert.doesNotMatch(css, /pane-scale-controls:not\(\.tools-open\)/, 'A/L buttons stay visible on touch screens');
  assert.match(read('index.html'), /@media\(hover:none\),\(pointer:coarse\)\{\.pane-scale-controls\{opacity:1;pointer-events:auto\}\}/);
});

test('the funding cycle badge keeps its full text and adds a short phone label', () => {
  const app = read('app.js');
  const source = app.slice(app.indexOf('function updateCycleBadge(){'), app.indexOf('const CYCLE_EXCHANGES='));
  const badge = {style: {}, dataset: {}, classList: {toggle() {}}};
  const ctx = {cycleBadge: badge, cycleTransitions: [], officialCycle: {hours: 4}, otherCycles: [{ex: 'BYBIT', name: 'Bybit', hours: 1}],
    currentCyclePeriod: () => null, cycleColor: () => '#f59e0b', $: () => ({value: 'BINANCE', selectedOptions: [{text: 'Binance'}]})};
  vm.createContext(ctx);
  vm.runInContext(source + ';this.update=updateCycleBadge;', ctx);
  ctx.update();
  assert.match(badge.textContent, /공식 현재 · Bybit 1h · Binance 4h/);
  assert.equal(badge.dataset.short, '⚡ 정산 4h · 최단 1h');
  ctx.otherCycles = [];
  ctx.update();
  assert.equal(badge.dataset.short, '⚡ 정산 4h');
});

// 2026-12-07 (2차): 2~10분할, 칸별 설정 복제, 칸별 경고값, 터치 조준점 그리기
const Workspace = require('../chart-workspace.js');
function splitHarness(saved = {}, extra = {}) {
  const ids = new Map(), messages = [], storage = new Map([['funding-chart-layout-v1', JSON.stringify(saved)], ...Object.entries(extra)]);
  class El {
    constructor(tag) { this.tagName = tag; this.children = []; this.attrs = {}; this.dataset = {}; this.classes = new Set(); this.classList = {add: n => this.classes.add(n), toggle: (n, on) => on ? this.classes.add(n) : this.classes.delete(n), contains: n => this.classes.has(n)}; if (tag === 'iframe') this.contentWindow = {postMessage: data => messages.push({frame: this, data})}; }
    set id(v) { this._id = v; ids.set(v, this); } get id() { return this._id; }
    set className(v) { this.classes = new Set(v.split(' ')); }
    append(...n) { for (const x of n) { x.remove(); x.parent = this; this.children.push(x); } }
    prepend(x) { x.remove(); x.parent = this; this.children.unshift(x); }
    before(x) { this.parent?.append(x); }
    remove() { if (this.parent) { this.parent.children = this.parent.children.filter(c => c !== this); this.parent = null; } }
    setAttribute(k, v) { this.attrs[k] = String(v); } addEventListener() {}
  }
  const doc = {body: new El('body'), documentElement: new El('html'), createElement: t => new El(t), getElementById: id => ids.get(id), addEventListener() {}, querySelector: () => null};
  doc.documentElement.style = {setProperty() {}};
  for (const id of ['exchangeSelect', 'symbolInput', 'intervalSelect', 'chartWorkspace', 'chartTopbar', 'chartBody', 'drawingHistoryControls', 'chartSymbolLabel', 'host']) { const e = new El('div'); e.id = id; doc.body.append(e); }
  const win = {document: doc, innerWidth: 1400, innerHeight: 900, requestAnimationFrame() {}, matchMedia: () => ({matches: false}), DrawingEngine: require('../drawing-engine.js'), location: new URL('https://example.test/'), localStorage: {getItem: k => storage.has(k) ? storage.get(k) : null, setItem: (k, v) => storage.set(k, v)}, addEventListener() {}, SymbolPicker: {bind: () => ({open() {}})}, MarketCatalog: {create: () => ({})}};
  win.parent = win;
  const controller = Workspace.create(win);
  controller.bind({touchLayout() {}, workspace: ids.get('chartWorkspace'), host: ids.get('host'), symbolButton: ids.get('chartSymbolLabel'), getMarket: () => ({ex: 'BINANCE', symbol: 'POWERUSDT', int: '4h'}), selectMarket() {}, schedule() {}, dispose() {}, onSplit() {}, syncFullscreen() {}, fullscreen() {}});
  const frames = () => ids.get('chartGrid').children.filter(x => x.tagName === 'iframe');
  return {controller, storage, frames, ids, messages};
}

test('layouts from 1 to 10 cells are saved and the grid carries the cell count', t => {
  assert.equal(Workspace.preferences({layout: 7}).layout, 7);
  assert.equal(Workspace.preferences({layout: 11}).layout, 1);
  assert.equal(Workspace.preferences({layout: 10, markets: Array(12).fill({ex: 'BINANCE', symbol: 'BTCUSDT', int: '1h'})}).markets.length, 10);
  const h = splitHarness(); t.after(() => h.controller.setLayout(1));
  h.controller.setLayout(7);
  assert.equal(h.frames().length, 6);
  assert.equal(h.ids.get('chartGrid').dataset.count, '7');
  assert.equal(h.ids.get('chartLayoutToggle').textContent, '⊞ 7분할 ▾');
  assert.equal(JSON.parse(h.storage.get('funding-chart-layout-v1')).layout, 7);
  h.controller.setLayout(3);
  assert.deepEqual(h.frames().map(f => f.dataset.chartCell), ['1', '2']);
  h.controller.setLayout(10);
  assert.equal(h.frames().length, 9);
  assert.equal(new Set(h.frames().map(f => f.dataset.chartCell)).size, 9);
});

test('new split cells copy the base chart indicators, signal settings and thresholds; drawings and reopened layouts are not overwritten', t => {
  const base = {'funding-chart-studies-v1': '{"order":["price","rsi"]}', 'funding-chart-signal-settings-v1': '{"combo":true}', 'funding-chart-thresholds-v1': '{"warn":-1,"ext":-3}', 'funding-chart-drawings-v1:BINANCE:POWERUSDT': '{"items":[1]}'};
  const h = splitHarness({}, base); t.after(() => h.controller.setLayout(1));
  h.controller.setLayout(2);
  for (const key of Workspace.cellSettingKeys) assert.equal(h.storage.get(key + ':cell1'), base[key]);
  assert.equal(h.storage.get('funding-chart-studies-v1:cell2'), undefined);
  assert.equal([...h.storage.keys()].filter(k => k.startsWith('funding-chart-drawings-v1')).length, 1, 'drawings are not copied');
  h.storage.set('funding-chart-studies-v1:cell1', '{"order":["price"]}');
  h.controller.setLayout(4);
  assert.equal(h.storage.get('funding-chart-studies-v1:cell1'), '{"order":["price"]}', 'growing keeps existing cells');
  assert.equal(h.storage.get('funding-chart-studies-v1:cell3'), base['funding-chart-studies-v1']);
  const reopened = splitHarness({layout: 4}, {'funding-chart-studies-v1': 'base', 'funding-chart-studies-v1:cell2': 'own'}); t.after(() => reopened.controller.setLayout(1));
  assert.equal(reopened.frames().length, 3);
  assert.equal(reopened.storage.get('funding-chart-studies-v1:cell2'), 'own', 'a saved layout reopens with each cell\'s own settings');
});

test('threshold edits go to the chosen split cell only', t => {
  const h = splitHarness(); t.after(() => h.controller.setLayout(1));
  assert.equal(h.controller.setActiveThresholds({warn: -1, ext: -2}, 1), false, 'no split yet');
  h.controller.setLayout(4);
  assert.equal(h.controller.setActiveThresholds({warn: -1, ext: -3}, 0), false, 'the base chart applies its own value');
  assert.equal(h.controller.setActiveThresholds({warn: -1, ext: 0}, 2), false, 'extreme must be at or below the first warning');
  assert.equal(h.controller.setActiveThresholds({warn: -1, ext: -3}, 2), true);
  const frame = h.frames().find(f => f.dataset.chartCell === '2');
  assert.deepEqual(plain(frame.chartQueue.at(-1)), {type: 'thresholds-set', value: {warn: -1, ext: -3}});
});

test('touch drawing: drag moves the aim, taps place points, and the second tap finishes a trend line', () => {
  const Drawings = require('../chart-drawings.js'), E = require('../drawing-engine.js');
  const d = Object.create(Drawings.prototype), finished = [];
  d.tool = 'trend'; d.aim = {x: 100, y: 50}; d.draft = null; d.store = {state: {hidden: false}}; d.api = {status() {}, schedule() {}};
  d.host = {getBoundingClientRect: () => ({left: 0, top: 0})};
  d.plotBounds = () => ({width: 300, bottom: 200, layout: [{id: 'price', top: 0, bottom: 200, height: 200}]});
  d.point = e => ({anchor: {time: e.clientX, price: 1000 - e.clientY}, pane: {id: 'price'}});
  d.newItem = (tool, p) => ({id: 'x', tool, pane: p.pane.id, points: [p.anchor]});
  d.finish = item => { finished.push(E.clone(item)); d.draft = null; };
  const g = {x: 10, y: 10, ax: 100, ay: 50, moved: false};
  d.moveAim(g, {clientX: 12, clientY: 13});
  assert.deepEqual(d.aim, {x: 100, y: 50}, 'tiny movement is a tap, not a drag');
  d.placeAim();
  assert.deepEqual(d.draft.points, [{time: 100, price: 950}]);
  d.moveAim({...g, moved: false}, {clientX: 410, clientY: 400});
  assert.deepEqual(d.aim, {x: 299, y: 199}, 'aim stays inside the plot');
  assert.deepEqual(d.current, {time: 299, price: 801}, 'the preview follows the aim');
  d.placeAim();
  assert.equal(finished.length, 1);
  assert.deepEqual(finished[0].points, [{time: 100, price: 950}, {time: 299, price: 801}]);
});

test('undo and redo follow the order of drawing and indicator changes', () => {
  const Drawings = require('../chart-drawings.js'), E = require('../drawing-engine.js');
  const store = new E.Store(null); store.switchMarket('BINANCE:POWERUSDT');
  const studies = {past: [], future: [], undone: [], redone: [],
    canUndo() { return this.past.length > 0; }, canRedo() { return this.future.length > 0; },
    lastAt() { return this.past.at(-1)?.at || 0; }, lastUndoneAt() { return this.future.at(-1)?.undoneAt || 0; },
    undo() { const a = this.past.pop(); a.undoneAt = require('../drawing-engine.js').stamp(); this.future.push(a); this.undone.push(a.name); },
    redo() { const a = this.future.pop(); this.past.push(a); this.redone.push(a.name); }};
  const d = Object.create(Drawings.prototype);
  Object.assign(d, {store, api: {history: () => studies, status() {}, schedule() {}}, cancel() {}, changed() {}, refreshUI() {}});
  store.add({id: 'a', tool: 'trend', pane: 'price', points: [{time: 1, price: 1}, {time: 2, price: 2}]});
  studies.past.push({name: 'remove-volume', at: E.stamp()});
  d.undo();
  assert.deepEqual(studies.undone, ['remove-volume'], 'the newer indicator change is undone first');
  assert.equal(store.state.items.length, 1);
  d.undo();
  assert.equal(store.state.items.length, 0, 'then the older drawing');
  d.redo();
  assert.equal(store.state.items.length, 1, 'redo restores the most recently undone action first');
  assert.deepEqual(studies.redone, []);
  d.redo();
  assert.deepEqual(studies.redone, ['remove-volume']);
});

test('undo/redo arrows stay visible in split cells and phone overview', () => {
  const css = read('chart-workspace.css');
  assert.match(css, /:not\(#drawingUndo\):not\(#drawingRedo\)(:not\(#cellIndicatorsBtn\))?\{display:none!important\}/);
  assert.doesNotMatch(css, /#drawingHistoryControls :is\(#drawingUndo,#drawingRedo,#drawingObjectsToggle\)\{display:none/);
  assert.match(css, /#drawingHistoryControls :is\(#drawingUndo,#drawingRedo\)\{display:flex!important;position:absolute;top:auto;bottom:2px/);
});

test('the funding cycle badge is never hidden by layout rules (split cells use the short ⚡4h form)', () => {
  const css = read('chart-workspace.css') + read('chart-drawings.css') + read('dashboard.css');
  const hiding = css.split('}').filter(rule => /#cycle-badge(?!\[hidden\])[^{,]*(,|\{)/.test(rule) && /display:none/.test(rule.split('{')[1] || ''));
  assert.deepEqual(hiding, [], 'no CSS rule hides #cycle-badge');
  assert.match(css, /#cycle-badge:not\(\.expanded\)::after\{content:attr\(data-tiny\)/);
  assert.match(read('app.js'), /cycleBadge\.dataset\.tiny=/);
});

test('the main chart keeps loading funding history and its settlement cycle when the screen is split', () => {
  const app = read('app.js');
  const onSplit = app.slice(app.indexOf(' onSplit:'), app.indexOf('\n', app.indexOf(' onSplit:')));
  assert.doesNotMatch(onSplit, /controller\?\.abort\(\)[;,]?(?!.*Controller)/, 'onSplit must not abort the chart data controller');
  assert.doesNotMatch(onSplit, /(^|[^a-zA-Z])controller\?\.abort/);
});

test('the cycle badge falls back to the current funding cycle when the official lookup has no value', () => {
  const app = read('app.js');
  const source = app.slice(app.indexOf('function updateCycleBadge(){'), app.indexOf('const CYCLE_EXCHANGES='));
  const badge = {style: {}, dataset: {}, classList: {toggle() {}}};
  const ctx = {cycleBadge: badge, cycleTransitions: [], officialCycle: null, otherCycles: [], currentCyclePeriod: () => ({hours: 4, source: 'official'}),
    cycleColor: () => '#f59e0b', $: () => ({value: 'BINGX', selectedOptions: [{text: 'BingX'}]})};
  vm.createContext(ctx);
  vm.runInContext(source + ';this.update=updateCycleBadge;', ctx);
  ctx.update();
  assert.equal(badge.hidden, false);
  assert.match(badge.textContent, /BingX 4h/);
  assert.equal(badge.dataset.tiny, '⚡4h');
  ctx.currentCyclePeriod = () => ({hours: 2, source: 'observed'});
  ctx.update();
  assert.match(badge.textContent, /BingX 2h 추정/);
  ctx.currentCyclePeriod = () => null;
  ctx.update();
  assert.equal(badge.hidden, true, 'no cycle information at all keeps the badge hidden');
});

test('the selected-drawing edit bar keeps a user position inside the chart and resets to the default spot', () => {
  const Drawings = require('../chart-drawings.js');
  const d = Object.create(Drawings.prototype);
  const bar = {hidden: false, offsetWidth: 200, offsetHeight: 35, style: {left: '', top: '', transform: ''}};
  d.objectBar = bar; d.host = {clientWidth: 400, clientHeight: 300}; d.preferences = {objectBarPosition: {left: 350, top: -20}};
  d.placeObjectBar();
  assert.deepEqual({...bar.style}, {left: '196px', top: '4px', transform: 'none'}, 'clamped inside the chart');
  d.preferences.objectBarPosition = null;
  d.placeObjectBar();
  assert.deepEqual({...bar.style}, {left: '', top: '', transform: ''}, 'reset returns to the CSS default (top centre)');
  const css = read('chart-drawings.css');
  assert.match(css, /\.drawing-floating\{z-index:55\}/, 'floating bars stay above pane separators (z 50) and below menus (z 60)');
  assert.match(read('chart-drawings.js'), /makeDialogMovable\(this\.dialog,'settingsDialogPosition'\);this\.makeDialogMovable\(document\.getElementById\('rulerColorsDialog'\),'rulerDialogPosition'\)/);
});

test('price scales keep their drag-to-stretch on phones (split view too); chart touches never scroll the page', () => {
  const app = read('app.js');
  assert.match(app, /function canPageSwipe\(touch\)\{return false;\}/);
  assert.match(app, /axisPressedMouseMove:\{time:!active,price:true\}/);
  assert.doesNotMatch(app, /axisSwipeScrollsPage/);
});

test('the live price / countdown label is always drawn above drawing price labels (below the crosshair label)', () => {
  const html = read('index.html'), drawings = read('chart-drawings.css');
  const z = (text, sel) => Number(text.match(new RegExp(sel + '\\s*\\{[^}]*z-index:(\\d+)'))[1]);
  assert.ok(z(html, '#barCountdown') > z(drawings, '#drawingAxisLabels'));
  assert.ok(z(html, '#barCountdown') < z(drawings, '#chartCursorPrice'));
});

test('a finished ruler moves only by its box and arrows, not by its info label', () => {
  const R = require('../drawing-renderer.js');
  const item = {id: 'r', tool: 'ruler', points: [{time: 1, price: 100}, {time: 2, price: 110}], color: '#60a5fa', width: 2};
  const g = R.geometry(item, {width: 600, height: 400, labelHeight: 420, rows: [], step: 60, visible: () => true, rulerColors: {}, project: p => ({x: p.time === 1 ? 100 : 300, y: p.price === 100 ? 300 : 150})});
  assert.ok(g.labelBoxes.length >= 1, 'the ruler still draws its info label');
  for (const box of g.labelBoxes) assert.ok(!g.boxes.includes(box), 'the label is not a grab box');
  assert.equal(R.hit(g, {x: 200, y: 220}), true, 'inside the ruler box still grabs');
  assert.match(read('chart-drawings.js'), /if\(entry\.item\.tool!=='ruler'&&\(entry\.geometry\.labelBoxes/);
});
