// 화면 색상 모드(밝은 모드 ☀ / 어두운 모드 🌙)
// 이 프로젝트의 CSS는 원래 어두운 색으로 직접 적혀 있습니다. 밝은 모드는 화면의 모든 스타일 규칙과
// 인라인 스타일의 색을 "역할"에 맞춰 바꿉니다.
//  - 배경·테두리: 어두운 색이면 밝게(명도 반전), 밝거나 강조색(주황·파랑 버튼 등)은 그대로
//  - 글자: 밝은 색이면 어둡게, 어두운 글자(노란 배지 위 검은 글자 등)는 그대로
//  - 같은 규칙에 강조색 배경이 있으면 그 규칙의 글자색은 그대로(파란 버튼의 흰 글자)
// 어두운 모드로 돌아가면 원래 값을 그대로 되돌립니다. 선택은 localStorage에 저장되고,
// 분할 칸(iframe)은 storage 이벤트로 함께 바뀝니다.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ChartTheme = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const KEY = 'funding-chart-theme-v1';
  const COLOR = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|\b(?:white|black)\b/g;
  const BG_PROPS = ['background-color', 'background-image', 'background', 'border-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'outline-color', 'outline', 'fill', 'stroke', 'column-rule-color', 'caret-color'];
  const TEXT_PROPS = ['color', '-webkit-text-fill-color'];

  function parse(text) {
    const s = text.trim().toLowerCase();
    if (s === 'white') return [255, 255, 255, 1];
    if (s === 'black') return [0, 0, 0, 1];
    if (s[0] === '#') {
      let h = s.slice(1);
      if (h.length === 3 || h.length === 4) h = [...h].map(c => c + c).join('');
      if (h.length !== 6 && h.length !== 8) return null;
      const n = i => parseInt(h.slice(i, i + 2), 16);
      return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
    }
    const m = s.match(/^(rgba?|hsla?)\(([^)]*)\)$/);
    if (!m) return null;
    const parts = m[2].replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean);
    const num = v => v.endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v);
    if (m[1].startsWith('rgb')) {
      const ch = parts.slice(0, 3).map(v => v.endsWith('%') ? num(v) * 255 : Number(v));
      const a = parts[3] === undefined ? 1 : num(parts[3]);
      return ch.every(Number.isFinite) && Number.isFinite(a) ? [...ch, a] : null;
    }
    const hue = parseFloat(parts[0]), sat = num(parts[1]), lig = num(parts[2]), a = parts[3] === undefined ? 1 : num(parts[3]);
    if (![hue, sat, lig, a].every(Number.isFinite)) return null;
    return [...hslToRgb(((hue % 360) + 360) % 360 / 360, sat, lig), a];
  }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min, s = l > .5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
  }
  function hslToRgb(h, s, l) {
    if (!s) return [l * 255, l * 255, l * 255];
    const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < .5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
  }
  function format([r, g, b, a]) {
    const c = v => Math.max(0, Math.min(255, Math.round(v)));
    return a >= 1 ? '#' + [r, g, b].map(v => c(v).toString(16).padStart(2, '0')).join('') : `rgba(${c(r)}, ${c(g)}, ${c(b)}, ${Math.round(a * 1000) / 1000})`;
  }
  // 강조색: 채도가 높고 너무 어둡지 않은 색(버튼·배지·손익 색). 배경이어도 그대로 둡니다.
  function isAccent([r, g, b]) { const [, s, l] = rgbToHsl(r, g, b); return s >= .45 && l >= .38 && l <= .8; }
  // 어두운 색을 밝은 색으로: 명도를 뒤집고, 회색 계열은 아주 살짝 푸른 흰색 쪽으로 맞춥니다.
  function lighten(rgba) {
    const [h, s, l] = rgbToHsl(rgba[0], rgba[1], rgba[2]);
    const next = Math.min(.985, Math.max(.06, 1 - l * .62));
    return [...hslToRgb(h, l < .3 ? s * .55 : s * .8, next), rgba[3]];
  }
  function darkenText(rgba) {
    const [h, s, l] = rgbToHsl(rgba[0], rgba[1], rgba[2]);
    return [...hslToRgb(h, Math.min(s, .85), Math.max(.08, Math.min(.42, 1.02 - l))), rgba[3]];
  }
  function mapColor(text, role) {
    const c = parse(text);
    if (!c) return text;
    if (role === 'text') {
      const [h, sat, l] = rgbToHsl(c[0], c[1], c[2]);
      if (l <= .5) return text;
      // 밝은 강조 글자(연두·노랑·하늘색)는 색은 살리고 흰 배경에서 읽히게 진하게
      if (isAccent(c)) return format([...hslToRgb(h, Math.min(1, sat * 1.05), Math.min(l, .36)), c[3]]);
      return format(darkenText(c));
    }
    if (isAccent(c)) return text;
    return rgbToHsl(c[0], c[1], c[2])[2] < .5 ? format(lighten(c)) : text;
  }
  function mapValue(value, role) {
    return typeof value === 'string' && value ? value.replace(COLOR, m => mapColor(m, role)) : value;
  }
  // 한 규칙(또는 인라인 스타일)의 색을 바꿉니다. 원래 값은 saved에 남겨 되돌릴 수 있게 합니다.
  function convertStyle(style, saved) {
    let keepText = false;
    const bg = style.getPropertyValue('background-color') || style.getPropertyValue('background');
    if (bg) { const first = bg.match(COLOR)?.[0], c = first && parse(first); if (c && isAccent(c) && c[3] > .6) keepText = true; }
    const changes = [];
    for (const prop of BG_PROPS) changes.push([prop, 'bg']);
    if (!keepText) for (const prop of TEXT_PROPS) changes.push([prop, 'text']);
    for (const [prop, role] of changes) {
      const value = style.getPropertyValue(prop);
      if (!value || !COLOR.test(value)) { COLOR.lastIndex = 0; continue; }
      COLOR.lastIndex = 0;
      const next = mapValue(value, role);
      if (next !== value) { saved.push([prop, value, style.getPropertyPriority(prop)]); style.setProperty(prop, next, style.getPropertyPriority(prop)); }
    }
    // 그림자와 CSS 변수에 든 색(예: --cycle-color)은 배경과 같은 규칙으로
    for (let i = 0; i < style.length; i++) {
      const prop = style[i];
      if (!prop.startsWith('--') && prop !== 'box-shadow' && prop !== 'text-shadow') continue;
      if (prop.endsWith('shadow')) continue;
      const value = style.getPropertyValue(prop);
      const next = mapValue(value, 'bg');
      if (next !== value) { saved.push([prop, value, style.getPropertyPriority(prop)]); style.setProperty(prop, next, style.getPropertyPriority(prop)); }
    }
  }
  function restoreStyle(style, saved) {
    for (let i = saved.length - 1; i >= 0; i--) { const [prop, value, priority] = saved[i]; style.setProperty(prop, value, priority); }
  }

  const ruleSaves = new Map();
  const inlineSaves = new Map();
  let current = 'dark', observer = null, listeners = new Set(), doc = null;

  function walkRules(list, visit) {
    for (const rule of Array.from(list || [])) {
      if (rule.style) visit(rule);
      if (rule.cssRules) walkRules(rule.cssRules, visit);
    }
  }
  function sheets() {
    const out = [];
    for (const sheet of Array.from(doc.styleSheets)) { try { if (sheet.cssRules) out.push(sheet); } catch { /* 다른 출처 CSS는 건너뜀 */ } }
    return out;
  }
  function convertInline(el) {
    if (!el.style || !el.getAttribute?.('style')) return;
    if (el.closest?.('.tv-lightweight-charts')) return;
    const prev = inlineSaves.get(el);
    if (prev && prev.text === el.getAttribute('style')) return;
    const saved = [];
    convertStyle(el.style, saved);
    // 바꾼 뒤의 style 글자를 기억해 두고, 어두운 모드로 돌아갈 때 그대로면 원래 값으로 되돌립니다.
    inlineSaves.set(el, {text: el.getAttribute('style'), saved});
  }
  function applyLight() {
    for (const sheet of sheets()) walkRules(sheet.cssRules, rule => {
      if (ruleSaves.has(rule)) return;
      const saved = [];
      convertStyle(rule.style, saved);
      if (saved.length) ruleSaves.set(rule, saved);
    });
    for (const el of doc.querySelectorAll('[style]')) convertInline(el);
    if (!observer && typeof MutationObserver === 'function') {
      observer = new MutationObserver(records => {
        if (current !== 'light') return;
        for (const r of records) {
          if (r.type === 'attributes') convertInline(r.target);
          else for (const node of r.addedNodes) {
            if (node.nodeType !== 1) continue;
            if (node.tagName === 'STYLE' || node.tagName === 'LINK') { setTimeout(applyLight, 0); continue; }
            convertInline(node);
            for (const el of node.querySelectorAll?.('[style]') || []) convertInline(el);
          }
        }
      });
      observer.observe(doc.documentElement, {subtree: true, childList: true, attributes: true, attributeFilter: ['style']});
    }
  }
  function applyDark() {
    observer?.disconnect(); observer = null;
    for (const [rule, saved] of ruleSaves) restoreStyle(rule.style, saved);
    ruleSaves.clear();
    for (const [el, info] of inlineSaves) if (el.isConnected && el.getAttribute('style') === info.text) restoreStyle(el.style, info.saved);
    inlineSaves.clear();
  }
  function read() { try { return root().localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch { return 'dark'; } }
  function root() { return typeof window !== 'undefined' ? window : globalThis; }
  function apply(theme, {save = true} = {}) {
    theme = theme === 'light' ? 'light' : 'dark';
    if (!doc) doc = root().document;
    if (theme !== current) {
      if (theme === 'light') { current = 'light'; applyLight(); }
      else { applyDark(); current = 'dark'; }
    }
    doc.documentElement.dataset.theme = theme;
    doc.documentElement.style.colorScheme = theme;
    if (save) { try { root().localStorage.setItem(KEY, theme); } catch { /* 저장 못 해도 화면은 바뀜 */ } }
    for (const fn of listeners) { try { fn(theme); } catch { /* 한 곳의 오류가 다른 곳을 막지 않게 */ } }
    return theme;
  }
  // 차트(캔들 배경·눈금·글자) 색. 캔들 초록/빨강은 두 모드 모두 같습니다.
  const chartColors = {
    dark: {background: '#111827', text: '#9ca3af', grid: '#1f2937', border: '#374151', separator: '#374151', separatorHover: 'rgba(59, 130, 246, 0.45)', crosshairLabel: '#374151'},
    light: {background: '#ffffff', text: '#475569', grid: '#eef2f7', border: '#cbd5e1', separator: '#cbd5e1', separatorHover: 'rgba(37, 99, 235, 0.35)', crosshairLabel: '#475569'}
  };
  function chartOptions(theme = current) {
    const c = chartColors[theme === 'light' ? 'light' : 'dark'];
    return {
      layout: {background: {type: 'solid', color: c.background}, textColor: c.text, panes: {separatorColor: c.separator, separatorHoverColor: c.separatorHover}},
      grid: {vertLines: {color: c.grid}, horzLines: {color: c.grid}},
      rightPriceScale: {borderColor: c.border}, timeScale: {borderColor: c.border},
      crosshair: {vertLine: {labelBackgroundColor: c.crosshairLabel}, horzLine: {labelBackgroundColor: c.crosshairLabel}}
    };
  }
  function init(document) {
    doc = document || root().document;
    const theme = read();
    if (theme === 'light') apply('light', {save: false});
    else doc.documentElement.dataset.theme = 'dark';
    root().addEventListener?.('storage', event => { if (event.key === KEY) apply(read(), {save: false}); });
    return theme;
  }
  // 상단 "보기 설정"의 ☀ / 🌙 버튼
  function bindToggle(container) {
    if (!container || container.querySelector('.theme-toggle')) return null;
    const group = doc.createElement('div');
    group.className = 'theme-toggle'; group.setAttribute('role', 'radiogroup'); group.setAttribute('aria-label', '화면 색상 모드');
    const make = (theme, icon, label) => {
      const b = doc.createElement('button'); b.type = 'button'; b.dataset.theme = theme; b.setAttribute('role', 'radio');
      b.title = label; b.setAttribute('aria-label', label); b.innerHTML = icon;
      b.onclick = () => apply(theme);
      return b;
    };
    const sun = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></g></svg>';
    const moon = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20.5 14.6A8.6 8.6 0 0 1 9.4 3.5a8.6 8.6 0 1 0 11.1 11.1z" fill="currentColor"/></svg>';
    const light = make('light', sun, '밝은 모드'), dark = make('dark', moon, '어두운 모드');
    group.append(light, dark);
    const sync = theme => { for (const b of [light, dark]) { const on = b.dataset.theme === theme; b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); } };
    listeners.add(sync); sync(current);
    container.append(group);
    return group;
  }
  return {
    KEY, init, apply, bindToggle, chartOptions, mapColor, mapValue, parse,
    get: () => current,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  };
});
