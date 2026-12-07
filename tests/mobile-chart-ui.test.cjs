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

test('touch screens let the price axis shrink to its labels; desktop keeps the 100px axis', () => {
  const app = read('app.js');
  const source = app.slice(app.indexOf('let compactTouchAxis=null;'), app.indexOf('function endRulerDrag()'));
  const applied = [];
  const ctx = {pageTouchScroll: false, compactTouchOverview: false, compactAxisLabels: false, rulerInteraction() {}, schedule() {},
    chart: {applyOptions: o => applied.push(o)}};
  vm.createContext(ctx);
  vm.runInContext(source + ';this.layout=applyTouchLayout;this.labels=()=>compactAxisLabels;', ctx);
  ctx.layout({pageScroll: true, overview: false, touch: true});
  assert.deepEqual(plain(applied.at(-1)), {layout: {fontSize: 11}, rightPriceScale: {minimumWidth: 0}});
  assert.equal(ctx.compactAxisLabels, true);
  ctx.layout({pageScroll: false, overview: false, touch: false});
  assert.deepEqual(plain(applied.at(-1)), {layout: {fontSize: 12}, rightPriceScale: {minimumWidth: 100}});
  assert.equal(ctx.compactAxisLabels, false);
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
  assert.match(css, /\.chart-touch-device \.pane-scale-controls:not\(\.tools-open\)\{opacity:0;pointer-events:none\}/);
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
