'use strict';
// 2026-12-08 ☀ 밝은 모드 / 🌙 어두운 모드
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const T = require('../theme.js');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const L = hex => { const [r, g, b] = T.parse(hex); const max = Math.max(r, g, b) / 255, min = Math.min(r, g, b) / 255; return (max + min) / 2; };

test('light mode turns dark backgrounds light and light text dark', () => {
  for (const bg of ['#111827', '#1f2937', '#0f172a', '#374151']) assert.ok(L(T.mapColor(bg, 'bg')) > .8, bg + ' becomes a light surface');
  for (const fg of ['#e2e8f0', '#cbd5e1', '#f3f4f6', '#fff']) assert.ok(L(T.mapColor(fg, 'text')) < .45, fg + ' becomes dark text');
});

test('accent colours keep their meaning: orange badge, blue button, green/red stay', () => {
  for (const c of ['#f59e0b', '#2563eb', '#22c55e', '#ef4444', '#10b981']) assert.equal(T.mapColor(c, 'bg'), c);
  assert.equal(T.mapColor('#111827', 'text'), '#111827', 'dark text on a yellow badge stays dark');
  const green = T.parse(T.mapColor('#4ade80', 'text'));
  assert.ok(green[1] > green[0] && green[1] > green[2], 'light green text stays green but darker');
  assert.ok(L(T.mapColor('#4ade80', 'text')) <= .37);
});

test('colours inside borders, gradients and rgba keep transparency', () => {
  assert.match(T.mapValue('1px solid #374151', 'bg'), /^1px solid #[0-9a-f]{6}$/);
  assert.match(T.mapValue('#0f172ae6', 'bg'), /^rgba\(\d+, \d+, \d+, 0\.902\)$/);
  assert.equal(T.mapValue('linear-gradient(#111827,#2563eb)', 'bg').split(',')[1], '#2563eb)');
});

test('chart canvas colours follow the theme; candles are unchanged', () => {
  assert.equal(T.chartOptions('light').layout.background.color, '#ffffff');
  assert.equal(T.chartOptions('dark').layout.background.color, '#111827');
  const app = read('app.js');
  assert.match(app, /ChartTheme\.subscribe\(\(\)=>\{chart\.applyOptions\(ChartTheme\.chartOptions\(\)\)/);
  assert.match(app, /ChartTheme\.bindToggle\(\$\('btnIndicators'\)\.parentElement\)/);
  assert.match(read('index.html'), /<script src="theme\.js\?v=[^"]+"><\/script>\s*<script>ChartTheme\.init\(document\)/);
});

test('pane dividers show which one is being dragged (blue line and "⇕ 높이 조절" tag) and a clear hover colour', () => {
  assert.match(T.chartOptions('dark').layout.panes.separatorHoverColor, /^rgba\(59, 130, 246/);
  assert.match(T.chartOptions('light').layout.panes.separatorHoverColor, /^rgba\(37, 99, 235/);
  const app = read('app.js');
  assert.match(app, /closest\?\.\('td\[colspan="3"\]'\)/);
  assert.match(app, /classList\.add\('pane-separator-active'\)/);
  for (const t of ['pointerup', 'pointercancel', 'blur']) assert.ok(app.includes(`'${t}'`), t + ' clears the highlight');
  const css = read('chart-workspace.css');
  assert.match(css, /td\[colspan="3"\]\.pane-separator-active::after\{content:"⇕ 높이 조절"/);
  assert.match(css, /\.chart-touch-device #unified-chart td\[colspan="3"\]>div:last-child\{top:-8px!important;height:15px!important\}/);
});
