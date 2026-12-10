'use strict';

const RsiEngine = (() => {
  const defaults = {
    length: 14,
    source: 'close',
    divergence: true,
    overbought: 70,
    oversold: 30,
    maType: 'SMA',
    maLength: 14,
    bbMult: 2,
    rsiColor: '#7e57c2',
    maColor: '#facc15',
    bullColor: '#4caf50',
    bearColor: '#ef4444',
    upperLevel:70, middleLevel:50, lowerLevel:30,
    upperColor:'#787b86', middleColor:'#787b86', lowerColor:'#787b86',
    fillColor: '#7e57c2',
    upperWidth:1, middleWidth:1, lowerWidth:1,
    upperStyle:2, middleStyle:2, lowerStyle:2,
    showUpperLine:true, showMiddleLine:true, showLowerLine:true,
    lineWidth: 2,
    showRsi: true,
    showMa: true,
    showBands: true,
    showFill: true,
    showBull: true,
    showBear: true,
    timeframes: Object.keys(TimeframeEngine.seconds),
    alerts: false
  };

  const sources = ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4', 'hlcc4'];
  const maTypes = ['None', 'SMA', 'SMA + Bollinger Bands', 'EMA', 'SMMA (RMA)', 'WMA', 'VWMA'];

  function normalize(input = {}) {
    const s = { ...defaults, ...input };

    for (const key of ['length', 'maLength']) {
      if (!Number.isSafeInteger(s[key]) || s[key] < 1) {
        throw Error('RSI와 이동평균 길이는 1 이상의 정수여야 합니다.');
      }
    }

    if (!sources.includes(s.source) || !maTypes.includes(s.maType)) {
      throw Error('지원하지 않는 RSI 설정입니다.');
    }

    if (
      ![s.overbought, s.oversold].every(Number.isFinite) ||
      s.oversold < 0 ||
      s.overbought > 100 ||
      s.oversold >= s.overbought
    ) {
      throw Error('과매도 < 과매수, 0~100 범위로 입력하세요.');
    }

    if (!Number.isFinite(s.bbMult) || s.bbMult < 0.001 || s.bbMult > 50) {
      throw Error('BB 표준편차 배수는 0.001~50 범위입니다.');
    }

    for (const key of ['rsiColor', 'maColor', 'bullColor', 'bearColor','upperColor','middleColor','lowerColor','fillColor']) {
      if (!/^#[0-9a-f]{6}$/i.test(s[key])) {
        s[key] = defaults[key];
      }
    }

    for(const key of ['upper','middle','lower']){
      if(!Number.isFinite(s[key+'Level'])||s[key+'Level']<0||s[key+'Level']>100)throw Error('RSI 기준선은 0~100 범위로 입력하세요.');
      s[key+'Width']=[1,2,3,4].includes(s[key+'Width'])?s[key+'Width']:1;
      s[key+'Style']=[0,1,2,3].includes(s[key+'Style'])?s[key+'Style']:2;
    }
    if(s.lowerLevel>=s.upperLevel)throw Error('하단 기준선은 상단 기준선보다 작아야 합니다.');
    s.lineWidth = [1, 2, 3, 4].includes(s.lineWidth) ? s.lineWidth : 2;
    s.timeframes = Array.isArray(s.timeframes)
      ? s.timeframes.filter(v => defaults.timeframes.includes(v))
      : [...defaults.timeframes];

    for (const key of [
      'divergence',
      'showUpperLine','showMiddleLine','showLowerLine',
      'showRsi',
      'showMa',
      'showBands',
      'showFill',
      'showBull',
      'showBear',
      'alerts'
    ]) {
      s[key] = Boolean(s[key]);
    }

    return s;
  }

  const empty = n => new Float64Array(n).fill(NaN);

  function rma(values, length) {
    const out = empty(values.length);
    let sum = 0;
    let count = 0;
    let value = NaN;

    for (let i = 0; i < values.length; i++) {
      const v = values[i];

      if (Number.isFinite(v)) {
        if (Number.isNaN(value)) {
          sum += v;
          if (++count === length) value = sum / length;
        } else {
          value = v / length + (1 - 1 / length) * value;
        }
      }

      out[i] = value;
    }

    return out;
  }

  function average(values, length, type, volumes) {
    if (type === 'SMMA (RMA)') {
      return rma(values, length);
    }

    const out = empty(values.length);

    if (type === 'None') {
      return out;
    }

    let ema = NaN;
    let sum = 0;
    let weighted = 0;
    let volumeSum = 0;
    let head = 0;

    const indices = [];
    const alpha = 2 / (length + 1);

    for (let i = 0; i < values.length; i++) {
      const v = values[i];

      if (type === 'EMA') {
        if (Number.isFinite(v)) {
          ema = Number.isNaN(ema) ? v : alpha * v + (1 - alpha) * ema;
        }
        out[i] = ema;
        continue;
      }

      if (!Number.isFinite(v)) {
        continue;
      }

      const count = indices.length - head;

      if (type === 'WMA') {
        weighted += (count < length ? count + 1 : length) * v - (count < length ? 0 : sum);
      }

      const weight = type === 'VWMA' ? volumes[i] : 1;
      sum += v * weight;
      volumeSum += weight;
      indices.push(i);

      if (indices.length - head > length) {
        const old = indices[head++];
        const oldWeight = type === 'VWMA' ? volumes[old] : 1;
        sum -= values[old] * oldWeight;
        volumeSum -= oldWeight;
      }

      if (indices.length - head === length) {
        out[i] =
          type === 'WMA'
            ? weighted / (length * (length + 1) / 2)
            : volumeSum
              ? sum / volumeSum
              : NaN;
      }
    }

    return out;
  }

  function standardDeviation(values, length) {
    const out = empty(values.length);
    const indices = [];
    let head = 0;
    let sum = 0;
    let squares = 0;

    for (let i = 0; i < values.length; i++) {
      const v = values[i];

      if (!Number.isFinite(v)) {
        continue;
      }

      indices.push(i);
      sum += v;
      squares += v * v;

      if (indices.length - head > length) {
        const old = values[indices[head++]];
        sum -= old;
        squares -= old * old;
      }

      if (indices.length - head === length) {
        out[i] = Math.sqrt(
          Math.max(0, squares / length - (sum / length) ** 2)
        );
      }
    }

    return out;
  }

  function pivots(values, bars, settings) {
    const signals = [];
    const bullCond = new Uint8Array(values.length);
    const bearCond = new Uint8Array(values.length);

    let previousLow = null;
    let previousHigh = null;

    for (let p = 5; p + 5 < values.length; p++) {
      const value = values[p];

      if (!Number.isFinite(value)) {
        continue;
      }

      let low = true;
      let high = true;

      for (let j = p - 5; j <= p + 5; j++) {
        if (j === p || !Number.isFinite(values[j])) {
          continue;
        }

        if (j < p ? values[j] < value : values[j] <= value) {
          low = false;
        }

        if (j < p ? values[j] > value : values[j] >= value) {
          high = false;
        }
      }

      const confirmedIndex = p + 5;

      if (low) {
        const prev = previousLow;
        const distance = prev
          ? confirmedIndex - prev.confirmedIndex - 1
          : -1;

        if (
          settings.divergence &&
          prev &&
          distance >= 5 &&
          distance <= 60 &&
          value > prev.value &&
          bars[p].low < bars[prev.index].low &&
          (value <= settings.oversold || prev.value <= settings.oversold)
        ) {
          signals.push({
            type: 'bull',
            fromIndex: prev.index,
            toIndex: p,
            fromValue: prev.value,
            value,
            confirmedIndex,
            time: bars[p].time,
            confirmedTime: bars[confirmedIndex].time
          });

          bullCond[confirmedIndex] = 1;
        }

        previousLow = {
          index: p,
          value,
          confirmedIndex
        };
      }

      if (high) {
        const prev = previousHigh;
        const distance = prev
          ? confirmedIndex - prev.confirmedIndex - 1
          : -1;

        if (
          settings.divergence &&
          prev &&
          distance >= 5 &&
          distance <= 60 &&
          value < prev.value &&
          bars[p].high > bars[prev.index].high &&
          (value >= settings.overbought || prev.value >= settings.overbought)
        ) {
          signals.push({
            type: 'bear',
            fromIndex: prev.index,
            toIndex: p,
            fromValue: prev.value,
            value,
            confirmedIndex,
            time: bars[p].time,
            confirmedTime: bars[confirmedIndex].time
          });

          bearCond[confirmedIndex] = 1;
        }

        previousHigh = {
          index: p,
          value,
          confirmedIndex
        };
      }
    }

    return {
      signals,
      bullCond,
      bearCond
    };
  }

  function calculate(bars, input = {}) {
    const settings = normalize(input);
    const n = bars.length;
    const step=settings.barSeconds;
    if(step>0&&!input.segment){
      const boundaries=[0];for(let i=1;i<n;i++)if(bars[i].time-bars[i-1].time>step*1.5)boundaries.push(i);
      if(boundaries.length>1){
        const result={rsi:empty(n),ma:empty(n),upper:empty(n),lower:empty(n),up:empty(n),down:empty(n),bullCond:new Uint8Array(n),bearCond:new Uint8Array(n),signals:[],settings};boundaries.push(n);
        for(let k=0;k<boundaries.length-1;k++){
          const begin=boundaries[k],part=calculate(bars.slice(begin,boundaries[k+1]),{...settings,segment:true});
          for(const key of ['rsi','ma','upper','lower','up','down','bullCond','bearCond'])result[key].set(part[key],begin);
          for(const signal of part.signals)result.signals.push({...signal,fromIndex:signal.fromIndex+begin,toIndex:signal.toIndex+begin,confirmedIndex:signal.confirmedIndex+begin});
        }
        return result;
      }
    }
    const changes = empty(n);
    const gains = empty(n);
    const losses = empty(n);

    const source = bars.map(b =>
      settings.source === 'hl2'
        ? (b.high + b.low) / 2
        : settings.source === 'hlc3'
          ? (b.high + b.low + b.close) / 3
          : settings.source === 'ohlc4'
            ? (b.open + b.high + b.low + b.close) / 4
            : settings.source === 'hlcc4'
              ? (b.high + b.low + b.close * 2) / 4
              : b[settings.source]
    );

    for (let i = 1; i < n; i++) {
      changes[i] = source[i] - source[i - 1];
      gains[i] = Math.max(changes[i], 0);
      losses[i] = -Math.min(changes[i], 0);
    }

    const up = rma(gains, settings.length);
    const down = rma(losses, settings.length);
    const rsi = empty(n);

    for (let i = 0; i < n; i++) {
      if (Number.isFinite(up[i]) && Number.isFinite(down[i])) {
        rsi[i] =
          down[i] === 0
            ? 100
            : up[i] === 0
              ? 0
              : 100 - 100 / (1 + up[i] / down[i]);
      }
    }

    const ma = average(
      rsi,
      settings.maLength,
      settings.maType,
      bars.map(b => b.volume)
    );

    const upper = empty(n);
    const lower = empty(n);

    if (settings.maType === 'SMA + Bollinger Bands') {
      const stdev = standardDeviation(rsi, settings.maLength);

      for (let i = 0; i < n; i++) {
        upper[i] = ma[i] + stdev[i] * settings.bbMult;
        lower[i] = ma[i] - stdev[i] * settings.bbMult;
      }
    }

    return {
      rsi,
      ma,
      upper,
      lower,
      up,down,
      ...pivots(rsi, bars, settings),
      settings
    };
  }

  function sourceValue(b,s){return s.source==='hl2'?(b.high+b.low)/2:s.source==='hlc3'?(b.high+b.low+b.close)/3:s.source==='ohlc4'?(b.open+b.high+b.low+b.close)/4:s.source==='hlcc4'?(b.high+b.low+b.close*2)/4:b[s.source];}
  function update(cache,bars,from){
    const s=cache.settings,n=bars.length;
    if((s.barSeconds>0&&bars.slice(from).some((bar,k)=>bar.time-bars[from+k-1].time>s.barSeconds*1.5))||from<=s.length||!Number.isFinite(cache.up?.[from-1])||!Number.isFinite(cache.down?.[from-1]))return calculate(bars,s);
    for(const key of ['rsi','ma','upper','lower','up','down']){
      if(cache[key].length!==n){const next=empty(n);next.set(cache[key].subarray(0,n));cache[key]=next;}
    }
    for(const key of ['bullCond','bearCond']){if(cache[key].length!==n){const next=new Uint8Array(n);next.set(cache[key].subarray(0,n));cache[key]=next;}cache[key].fill(0,from);}
    for(let i=from;i<n;i++){
      const change=sourceValue(bars[i],s)-sourceValue(bars[i-1],s);
      const up=Math.max(change,0)/s.length+(1-1/s.length)*cache.up[i-1],down=Math.max(-change,0)/s.length+(1-1/s.length)*cache.down[i-1];
      cache.up[i]=up;cache.down[i]=down;cache.rsi[i]=down===0?100:up===0?0:100-100/(1+up/down);
      const value=cache.rsi[i],type=s.maType,length=s.maLength;
      let ma=NaN,samples=[];
      if(type==='EMA')ma=Number.isFinite(cache.ma[i-1])?2/(length+1)*value+(1-2/(length+1))*cache.ma[i-1]:value;
      else if(type==='SMMA (RMA)'&&Number.isFinite(cache.ma[i-1]))ma=value/length+(1-1/length)*cache.ma[i-1];
      else if(type!=='None'){
        for(let j=i;j>=0&&samples.length<length;j--)if(Number.isFinite(cache.rsi[j]))samples.push(j);
        if(samples.length===length){samples.reverse();let sum=0,weight=0;for(let k=0;k<samples.length;k++){const j=samples[k],w=type==='WMA'?k+1:type==='VWMA'?bars[j].volume:1;sum+=cache.rsi[j]*w;weight+=w;}ma=weight?sum/weight:NaN;}
      }
      cache.ma[i]=ma;cache.upper[i]=cache.lower[i]=NaN;
      if(type==='SMA + Bollinger Bands'&&samples.length===length){let sum=0,squares=0;for(const j of samples){sum+=cache.rsi[j];squares+=cache.rsi[j]**2;}const sd=Math.sqrt(Math.max(0,squares/length-(sum/length)**2));cache.upper[i]=ma+sd*s.bbMult;cache.lower[i]=ma-sd*s.bbMult;}
    }
    // Any pivot affected by a modified bar confirms at that bar or later.
    // The Pine comparison is limited to 60 bars, so 80 bars retain all valid predecessors.
    const begin=Math.max(0,from-80),tail=pivots(cache.rsi.subarray(begin),bars.slice(begin),s);
    cache.signals=cache.signals.filter(signal=>signal.confirmedIndex<from);
    for(const signal of tail.signals){const confirmedIndex=signal.confirmedIndex+begin;if(confirmedIndex<from)continue;cache.signals.push({...signal,fromIndex:signal.fromIndex+begin,toIndex:signal.toIndex+begin,confirmedIndex});}
    for(let i=from;i<n;i++){cache.bullCond[i]=tail.bullCond[i-begin];cache.bearCond[i]=tail.bearCond[i-begin];}
    return cache;
  }

  return {
    defaults,
    sources,
    maTypes,
    normalize,
    rma,
    average,
    standardDeviation,
    pivots,
    calculate,
    update
  };
})();

class RsiPanePrimitive {
  constructor(getState) {
    this.getState = getState;

    this.views = ['bottom', 'top'].map(layer => ({
      zOrder: () => layer,
      renderer: () => ({
        draw: target =>
          target.useMediaCoordinateSpace(scope => this.draw(scope, layer))
      })
    }));
  }

  attached(params) {
    this.chart = params.chart;
    this.series = params.series;
    this.requestUpdate = params.requestUpdate;
  }

  detached() {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  paneViews() {
    return this.getState().visible ? this.views : [];
  }

  update() {
    this.requestUpdate?.();
  }

  draw({ context: ctx, mediaSize: { width, height } }, layer) {
    const state = this.getState();
    const cache = state.cache;
    const s = state.settings;

    if (!this.chart || !cache || !state.visible) {
      return;
    }

    const time = this.chart.timeScale();
    const range = time.getVisibleLogicalRange();

    if (!range) {
      return;
    }

    const start = Math.max(
      state.start,
      Math.floor(range.from) + state.start - 1
    );
    const end = Math.min(
      state.end - 1,
      Math.ceil(range.to) + state.start + 1
    );

    const x = i => time.logicalToCoordinate(i - state.start);
    const y = v => this.series.priceToCoordinate(v);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.clip();

    if (layer === 'bottom') {
      if (s.showFill) {
        const top = y(s.upperLevel);
        const bottom = y(s.lowerLevel);

        if (top !== null && bottom !== null) {
          const hex = (s.fillColor || '#7e57c2').replace('#', '');
          const r = parseInt(hex.substring(0, 2), 16);
          const g = parseInt(hex.substring(2, 4), 16);
          const b = parseInt(hex.substring(4, 6), 16);
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.22)`;
          ctx.fillRect(0, Math.min(top, bottom), width, Math.abs(bottom - top));
        }
      }

      const fill = (a, b, color) => {
        let segment = [];

        const paint = () => {
          if (segment.length < 2) {
            segment = [];
            return;
          }

          ctx.beginPath();
          ctx.moveTo(segment[0][0], segment[0][1]);

          for (const p of segment) {
            ctx.lineTo(p[0], p[1]);
          }

          for (let j = segment.length - 1; j >= 0; j--) {
            ctx.lineTo(segment[j][0], segment[j][2]);
          }

          ctx.closePath();
          ctx.fillStyle = color;
          ctx.fill();
          segment = [];
        };

        for (let i = start; i <= end; i++) {
          if (
            !Number.isFinite(a[i]) ||
            (typeof b !== 'number' && !Number.isFinite(b[i]))
          ) {
            paint();
            continue;
          }

          const px = x(i);
          const ay = y(a[i]);
          const by = y(typeof b === 'number' ? b : b[i]);

          if (px !== null && ay !== null && by !== null) {
            segment.push([px, ay, by]);
          }
        }

        paint();
      };



      if (s.showFill && s.showBands && s.maType === 'SMA + Bollinger Bands') {
        fill(cache.upper, cache.lower, '#4caf501a');
      }
    } else {
      let lo = 0;
      let hi = cache.signals.length;

      while (lo < hi) {
        const m = (lo + hi) >>> 1;

        if (cache.signals[m].toIndex < start) {
          lo = m + 1;
        } else {
          hi = m;
        }
      }

      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let j = lo; j < cache.signals.length; j++) {
        const d = cache.signals[j];

        if (d.toIndex > end + 61) {
          break;
        }

        if (d.fromIndex > end) {
          continue;
        }

        if (d.type === 'bull' ? !s.showBull : !s.showBear) {
          continue;
        }

        const x1 = x(d.fromIndex);
        const x2 = x(d.toIndex);
        const y1 = y(d.fromValue);
        const y2 = y(d.value);

        if ([x1, x2, y1, y2].some(v => v === null)) {
          continue;
        }

        const color = d.type === 'bull' ? s.bullColor : s.bearColor;

        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        if (x2 < 0 || x2 > width || y2 < 0 || y2 > height) {
          continue;
        }

        const label = d.type === 'bull' ? 'Bull' : 'Bear';
        const labelY = d.type === 'bull' ? y2 + 15 : y2 - 15;

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - 4, d.type === 'bull' ? y2 + 6 : y2 - 6);
        ctx.lineTo(x2 + 4, d.type === 'bull' ? y2 + 6 : y2 - 6);
        ctx.closePath();
        ctx.fill();

        ctx.fillRect(x2 - 19, labelY - 9, 38, 18);
        ctx.fillStyle = '#fff';
        ctx.fillText(label, x2, labelY);
      }
    }

    ctx.restore();
  }
}

// 볼린저 밴드 위·아래 밴드 사이를 옅게 칠합니다(가격 패널, 캔들 아래 층).
class BollingerFillPrimitive {
  constructor(getState) {
    this.getState = getState;
    this.view = {zOrder: () => 'bottom', renderer: () => ({draw: target => target.useMediaCoordinateSpace(scope => this.draw(scope))})};
  }
  attached(params) { this.chart = params.chart; this.series = params.series; this.requestUpdate = params.requestUpdate; }
  detached() { this.chart = null; this.series = null; this.requestUpdate = null; }
  paneViews() { const st = this.getState(); return st.visible && st.settings.fill && st.settings.fillOpacity > 0 ? [this.view] : []; }
  update() { this.requestUpdate?.(); }
  draw({context: ctx, mediaSize: {width, height}}) {
    const st = this.getState(), cache = st.cache;
    if (!this.chart || !this.series || !cache || !st.visible) return;
    const range = this.chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const start = Math.max(st.start, Math.floor(range.from) + st.start - 1), end = Math.min(st.end - 1, Math.ceil(range.to) + st.start + 1);
    const x = i => this.chart.timeScale().logicalToCoordinate(i - st.start), y = v => this.series.priceToCoordinate(v);
    const hex = st.settings.bandColor.replace('#', ''), rgb = [0, 2, 4].map(k => parseInt(hex.substring(k, k + 2), 16));
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, width, height); ctx.clip();
    ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${st.settings.fillOpacity / 100})`;
    let seg = [];
    const paint = () => { if (seg.length > 1) { ctx.beginPath(); ctx.moveTo(seg[0][0], seg[0][1]); for (const q of seg) ctx.lineTo(q[0], q[1]); for (let j = seg.length - 1; j >= 0; j--) ctx.lineTo(seg[j][0], seg[j][2]); ctx.closePath(); ctx.fill(); } seg = []; };
    for (let i = start; i <= end; i++) {
      if (!Number.isFinite(cache.upper[i]) || !Number.isFinite(cache.lower[i])) { paint(); continue; }
      const px = x(i), a = y(cache.upper[i]), b = y(cache.lower[i]);
      if (px !== null && a !== null && b !== null) seg.push([px, a, b]);
    }
    paint(); ctx.restore();
  }
}

class StudyPanelManager {
  constructor() {
    this.panels = new Map([
      ['price', {
        id: 'price',
        title: '가격',
        members: [candles],
        stretch: 6,
        active: true,
        hidden: false
      }],
      ['volume', {
        id: 'volume',
        title: '거래량',
        members: [volume],
        stretch: 1.5,
        active: true,
        hidden: false
      }],
      ['funding', {
        id: 'funding',
        title: '펀딩비 (%)',
        members: [funding, fundingLive],
        stretch: 2.5,
        active: true,
        hidden: false
      }],
      ['cycle', {
        id: 'cycle',
        title: '정산 주기 (관측·시간)',
        members: [settlementCycle],
        stretch: 1.5,
        active: true,
        hidden: false
      }],
      ['rsi', {
        id: 'rsi',
        title: 'RSI Div',
        members: [],
        stretch: 3,
        active: false,
        hidden: false
      }]
    ]);

    this.order = ['price', 'volume', 'funding', 'rsi', 'cycle'];
    this.maximized = null;
    this.cache = null;
    this.cacheBars = null;
    this.cacheKey = '';
    this.settings = RsiEngine.normalize();
    // 분할 칸마다 따로 저장합니다(app.js의 chartCellSuffix). 칸 저장값이 없으면 기준(1번) 차트 값을 씁니다.
    this.storageKey = 'funding-chart-studies-v1' + (globalThis.chartCellSuffix || '');
    this.lastAlertTime = null;

    let saved = null;

    try {
      saved = JSON.parse(localStorage.getItem(this.storageKey) ?? localStorage.getItem('funding-chart-studies-v1'));

      if (saved?.rsi) {
        const settings={...saved.rsi};
        if(!saved.calendarVersion && Array.isArray(settings.timeframes) && ['1m','3m','5m','15m','30m','1h','2h','4h','1d'].every(v=>settings.timeframes.includes(v))) settings.timeframes=Object.keys(TimeframeEngine.seconds);
        if(!saved.navigationVersion && Array.isArray(settings.timeframes) && ['15m','1h','4h','1d'].every(v=>settings.timeframes.includes(v))) settings.timeframes=Object.keys(TimeframeEngine.seconds);
        this.settings = RsiEngine.normalize(settings);
      }
    } catch {}

    this.create('rsi');
    // 볼린저 밴드: 별도 패널이 아니라 가격(캔들) 패널 위에 겹쳐 그립니다. 선 3개는 가격 패널의 members에 함께 들어가
    // 패널 이동·최대화·숨기기 때 캔들과 같이 움직입니다. 켜고 끄기는 this.bb.active / hidden으로 따로 관리합니다.
    this.bb = {active: false, hidden: false, settings: BollingerEngine.normalize(saved?.bb?.settings), cache: null, cacheBars: null, cacheKey: ''};
    if (saved?.bb) { this.bb.active = saved.bb.active === true; this.bb.hidden = saved.bb.hidden === true; }
    {
      const price = this.panels.get('price'), pane = candles.getPane().paneIndex();
      const line = () => chart.addSeries(LC.LineSeries, {lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, visible: false, priceScaleId: 'right'}, pane);
      this.bbSeries = [line(), line(), line()];
      this.bbFill = new BollingerFillPrimitive(() => ({visible: this.bbVisible(), cache: this.bb.cache, settings: this.bb.settings, start: windowStart, end: windowEnd}));
      this.bbSeries[0].attachPrimitive(this.bbFill);
      price.members.push(...this.bbSeries);
      this.applyBollingerStyle();
    }

    if (saved) {
      for (const [id, p] of this.panels) {
        const pref = saved.panels?.[id];

        if (!pref) {
          continue;
        }

        p.hidden = Boolean(pref.hidden);

        if (Number.isFinite(pref.stretch) && pref.stretch > 0) {
          p.stretch = pref.stretch;
        }

        if (id !== 'price' && pref.active === false) {
          this.remove(id, false);
        }
      }

      if (Array.isArray(saved.order)) {
        this.order = [
          ...new Set([
            ...saved.order.filter(id => this.panels.get(id)?.active),
            'price',
            ...this.order.filter(id => this.panels.get(id)?.active)
          ])
        ];
      }
    }

    if(!saved?.navigationVersion && this.panels.get('rsi').active){
      this.order=this.order.filter(id=>id!=='rsi');
      this.order.splice(Math.min(3,this.order.length),0,'rsi');
    }

    this.layer = document.createElement('div');
    this.layer.className = 'panel-controls-layer';
    rulerHost.append(this.layer);

    this.headers = new Map();
    this.scaleControls = new Map();
    // 터치 화면: 지표 이름을 두 번 탭하면 위/아래/최대화 버튼을 고정해서 보여 주고, 다시 한 번 탭하면 숨깁니다. (A/L 버튼은 항상 보임)
    this.toolsOpen = null;
    this.titleTap = {id: null, time: 0};
    // 지표 변경 기록(실행 취소/다시 실행). 지표 추가·삭제·이동·숨기기·RSI 설정이 대상입니다.
    this.history = {past: [], future: [], last: null, restoring: false};
    this.titlePointer = 'mouse';
    // 분할 칸은 처음 열 때 자기 지표 저장값을 만들어 둡니다(이후 기준 차트 변경을 따라가지 않음).
    try {
      if (globalThis.chartCellSuffix && localStorage.getItem(this.storageKey) === null && saved) localStorage.setItem(this.storageKey, JSON.stringify(saved));
    } catch {}
    this.buildAddMenu();
    this.bindSettings();
    this.applyOrder();
    this.applyVisibility();
    this.refresh();
    this.history.last = this.historySnapshot();

    document.addEventListener('pointerdown', e => {
      if (!e.target.closest?.('[data-panel-ui],#btnIndicators,#cellIndicatorsBtn')) {
        this.closeMenus();
      }
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        this.closeMenus();

        if (this.maximized && !document.querySelector('dialog[open]')) {
          this.restoreMaximized();
        }
      }
    });

    // 구분선으로 패널 높이를 바꾼 뒤 저장(마우스뿐 아니라 휴대폰 손가락·펜도). 예전에는 마우스만 저장돼 휴대폰은 새로고침하면 높이가 처음으로 돌아갔습니다.
    const saveAfterResize = () => {
      if (!this.maximized) {
        this.save();
      }
      schedule();
    };
    document.addEventListener('mouseup', saveAfterResize);
    document.addEventListener('touchend', saveAfterResize, {passive: true});
    document.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') saveAfterResize(); }, {passive: true});

    rulerHost.addEventListener('pointermove', schedule);
  }

  primary(panel) {
    return panel?.members[0] || null;
  }

  // 메인(가격) 차트가 화면에 있고 감추기 상태인지 — 이때는 다른 패널의 버튼을 모두 숨기고
  // 메인 차트에는 '보이기' 버튼만 남깁니다.
  priceCollapsed() {
    const price = this.panels.get('price');

    if (!price?.hidden) {
      return false;
    }

    return chart.panes().some(pane => this.panelForPane(pane)?.id === 'price');
  }

  active() {
    return [...this.panels.values()].filter(p => p.active);
  }

  ordered() {
    return this.active().sort(
      (a, b) =>
        this.primary(a).getPane().paneIndex() -
        this.primary(b).getPane().paneIndex()
    );
  }

  panelForPane(pane) {
    if (this.maximized) {
      return this.panels.get(this.maximized.id);
    }

    const members = pane.getSeries();

    return this.active().find(p => members.includes(this.primary(p))) || null;
  }

  isVisible(panel) {
    return (
      panel.active &&
      !panel.hidden &&
      (!this.maximized || this.maximized.id === panel.id) &&
      (
        panel.id !== 'rsi' ||
        this.settings.timeframes.includes($('intervalSelect').value)
      )
    );
  }

  visibleMembers(panel) {
    const visible = this.isVisible(panel);
    const s = this.settings;

    if (panel.id === 'price') return panel.members.map((_, i) => visible && (i === 0 || (this.bb.active && !this.bb.hidden)));

    return panel.members.map((_, i) =>
      visible &&
      (
        panel.id !== 'rsi' ||
        (
          i === 0
            ? s.showRsi
            : i === 1
              ? s.showMa && s.maType !== 'None'
              : s.showBands && s.maType === 'SMA + Bollinger Bands'
        )
      )
    );
  }

  syncPrimary() {
    paneScaleSeries = chart
      .panes()
      .map(p => this.primary(this.panelForPane(p)))
      .filter(Boolean);
  }

  create(id) {
    const p = this.panels.get(id);

    if (!p || p.active) {
      return;
    }

    const index = chart.panes().length;

    if (id === 'volume') {
      volume = chart.addSeries(
        LC.HistogramSeries,
        {
          priceFormat: { type: 'volume' },
          lastValueVisible: false
        },
        index
      );

      p.members = [volume];
    }

    if (id === 'funding') {
      funding = chart.addSeries(
        LC.HistogramSeries,
        {
          priceFormat: {
            type: 'custom',
            minMove: .000001,
            formatter: v => ChartData.fundingPercent(v, globalThis.compactAxisLabels ? 4 : 6)
          },
          lastValueVisible: false
        },
        index
      );

      funding.createPriceLine({
        price: 0,
        color: '#6b7280',
        lineWidth: 1,
        lineStyle: LC.LineStyle.Dotted,
        axisLabelVisible: false
      });

      fundingLive = chart.addSeries(LC.LineSeries, fundingLiveOptions(), index);
      p.members = [funding, fundingLive];
    }

    if (id === 'cycle') {
      settlementCycle = chart.addSeries(
        LC.HistogramSeries,
        {
          priceFormat: {
            type: 'custom',
            minMove: 1,
            formatter: v => globalThis.compactAxisLabels ? Number(v.toFixed(1)) + 'h' : Number(v.toFixed(2)) + '시간'
          },
          lastValueVisible: false,
          priceLineVisible: false
        },
        index
      );

      cycleMarkers = LC.createSeriesMarkers(settlementCycle, []);
      p.members = [settlementCycle];
    }

    if (id === 'rsi') {
      const options = {
        color: this.settings.rsiColor,
        lineWidth: this.settings.lineWidth,
        priceFormat: {
          type: 'price',
          precision: 2,
          minMove: .01
        },
        priceLineVisible: false,
        crosshairMarkerVisible: true
      };

      const rsi = chart.addSeries(
        LC.LineSeries,
        {
          ...options,
          autoscaleInfoProvider: original => {
            const info = original();

            return info?.priceRange
              ? {
                  ...info,
                  priceRange: {
                    minValue: Math.min(0, info.priceRange.minValue),
                    maxValue: Math.max(100, info.priceRange.maxValue)
                  }
                }
              : null;
          }
        },
        index
      );

      const ma = chart.addSeries(
        LC.LineSeries,
        {
          ...options,
          color: this.settings.maColor,
          lastValueVisible: false
        },
        index
      );

      const upper = chart.addSeries(
        LC.LineSeries,
        {
          ...options,
          color: '#4caf50',
          lineWidth: 1,
          lastValueVisible: false
        },
        index
      );

      const lower = chart.addSeries(
        LC.LineSeries,
        {
          ...options,
          color: '#4caf50',
          lineWidth: 1,
          lastValueVisible: false
        },
        index
      );

      p.members = [rsi, ma, upper, lower];

      p.referenceLines=['upper','middle','lower'].map(key=>rsi.createPriceLine({
        price:this.settings[key+'Level'],color:this.settings[key+'Color'],lineWidth:this.settings[key+'Width'],lineStyle:this.settings[key+'Style'],lineVisible:this.settings['show'+key[0].toUpperCase()+key.slice(1)+'Line'],axisLabelVisible:false
      }));

      p.primitive = new RsiPanePrimitive(() => ({
        cache: this.cache,
        settings: this.settings,
        start: windowStart,
        end: windowEnd,
        visible: this.isVisible(p)
      }));

      rsi.attachPrimitive(p.primitive);
    }

    p.active = true;
    this.primary(p).getPane().setStretchFactor(p.stretch);

    if (!this.order.includes(id)) {
      this.order.push(id);
    }
  }

  add(id) {
    this.restoreMaximized();
    this.create(id);
    this.applyOrder();
    this.applyVisibility();

    if (all.length) {
      renderWindow(
        (windowStart + windowEnd) / 2,
        false,
        240,
        this.absoluteRange()
      );
    }

    this.closeMenus();
    this.refresh();
    this.save();
    status(this.panels.get(id).title + ' 지표 추가');
  }

  remove(id, persist = true) {
    const p = this.panels.get(id);

    if (!p?.active || id === 'price') {
      return;
    }
    if (this.toolsOpen === id) this.toolsOpen = null;

    this.restoreMaximized();

    if (id === 'rsi' && p.primitive) {
      this.primary(p).detachPrimitive(p.primitive);
      p.primitive = null;
    }

    if (id === 'cycle') {
      cycleMarkers?.detach();
      cycleMarkers = null;
    }

    for (const member of p.members) {
      manualPriceSpans.delete(member);
      chart.removeSeries(member);
    }

    p.members = [];
    p.active = false;

    if (id === 'volume') volume = null;
    if (id === 'funding') {funding = null; fundingLive = null;}
    if (id === 'cycle') settlementCycle = null;

    this.order = this.order.filter(v => v !== id);
    this.headers?.get(id)?.remove();
    this.headers?.delete(id);
    this.scaleControls?.get(id)?.remove();
    this.scaleControls?.delete(id);

    this.refresh();

    if (persist) {
      this.closeMenus();
      this.save();
      status(p.title + ' 지표 삭제 · 상단 지표 버튼에서 다시 추가할 수 있습니다.');
    }
  }

  absoluteRange() {
    const r = chart.timeScale().getVisibleLogicalRange();

    return r
      ? {
          from: r.from + windowStart,
          to: r.to + windowStart
        }
      : null;
  }

  applyOrder() {
    if (this.orderFrame) {
      return;
    }

    this.orderFrame = requestAnimationFrame(() => {
      this.orderFrame = 0;

      if (this.maximized) {
        return;
      }

      this.order
        .filter(id => this.panels.get(id)?.active)
        .forEach((id, i) => {
          this.primary(this.panels.get(id)).getPane().moveTo(i);
        });

      this.refresh();
    });
  }

  move(id, direction) {
    this.restoreMaximized();

    const ids = this.order.filter(v => this.panels.get(v)?.active);
    const from = ids.indexOf(id);
    const to =
      direction === 'top'
        ? 0
        : direction === 'bottom'
          ? ids.length - 1
          : Math.max(
              0,
              Math.min(
                ids.length - 1,
                from + (direction === 'up' ? -1 : 1)
              )
            );

    if (from < 0 || from === to) {
      return;
    }

    ids.splice(from, 1);
    ids.splice(to, 0, id);
    this.order = ids;
    this.applyOrder();
    this.refresh();
    this.closeMenus();
    this.save();
  }

  captureScale(p) {
    const series = this.primary(p);
    series.coordinateToPrice(0);

    const scale = series.priceScale();

    return {
      range: scale.getVisibleRange(),
      options: {
        ...scale.options(),
        scaleMargins: {
          ...scale.options().scaleMargins
        }
      },
      stretch: series.getPane().getStretchFactor()
    };
  }

  maximize(id) {
    if (this.maximized) {
      const same = this.maximized.id === id;
      this.restoreMaximized();

      if (same) {
        return;
      }
    }

    const p = this.panels.get(id);

    if (!p?.active) {
      return;
    }

    const states = new Map(
      this.active().map(item => [item.id, this.captureScale(item)])
    );

    this.maximized = {
      id,
      states,
      order: this.order.filter(v => this.panels.get(v)?.active)
    };

    for (const other of this.active()) {
      if (other.id !== id) {
        for (const member of other.members) {
          member.applyOptions({
            visible: false,
            priceScaleId: 'park-' + other.id
          });
          member.moveToPane(this.primary(p).getPane().paneIndex());
        }
      }
    }

    this.primary(p).getPane().setStretchFactor(1);
    this.closeMenus();
    this.refresh();
    p.primitive?.update();
    schedule();
  }

  restoreMaximized() {
    const saved = this.maximized;

    if (!saved) {
      return;
    }

    this.maximized = null;

    for (const id of saved.order) {
      const p = this.panels.get(id);
      const state = saved.states.get(id);

      if (!p?.active) {
        continue;
      }

      if (id !== saved.id) {
        const pane = chart.addPane(true);

        for (const member of p.members) {
          member.moveToPane(pane.paneIndex());
          member.applyOptions({
            priceScaleId: 'right'
          });
        }

        pane.setPreserveEmptyPane(false);

        const scale = this.primary(p).priceScale();
        scale.applyOptions(state.options);

        if (!state.options.autoScale && state.range) {
          scale.setVisibleRange(state.range);
        }
      }

      this.primary(p).getPane().setStretchFactor(state.stretch);
    }

    this.order = saved.order;
    this.applyOrder();
    this.applyVisibility();
    this.refresh();
    schedule();
  }

  toggleHidden(id) {
    const p = this.panels.get(id);
    p.hidden = !p.hidden;
    this.closeMenus();
    this.applyVisibility();
    this.refresh();
    this.save();
  }

  applyVisibility() {
    for (const p of this.active()) {
      const flags = this.visibleMembers(p);
      p.members.forEach((member, i) => {
        member.applyOptions({
          visible: flags[i]
        });
      });
      p.primitive?.update();
    }
  }

  resetAxis(id) {
    const p = this.panels.get(id);

    if (!p?.active) {
      return;
    }

    resetCustomPriceRange(this.primary(p));
    schedule();
  }

  ensureCache(previous=null,from=null) {
    const s = this.settings;
    const key = JSON.stringify([
      s.length,
      s.source,
      s.divergence,
      s.overbought,
      s.oversold,
      s.maType,
      s.maLength,
      s.bbMult
    ]);

    if (this.cacheBars === all && this.cacheKey === key) {
      return;
    }

    this.cache = previous&&this.cacheBars===previous&&this.cacheKey===key&&from!==null
      ? RsiEngine.update(this.cache,all,from) : RsiEngine.calculate(all,{...s,barSeconds:TimeframeEngine.seconds[$('intervalSelect').value]});
    this.cacheBars = all;
    this.cacheKey = key;

    const latestTime = all.at(-1)?.time;

    if (s.alerts && this.lastAlertTime !== null) {
      const fresh = this.cache.signals.filter(
        d => d.confirmedTime > this.lastAlertTime
      );
      const newest = fresh.at(-1);

      if (newest) {
        status(
          'RSI ' +
          (newest.type === 'bull' ? 'Bull' : 'Bear') +
          ' 다이버전스 확인 · ' +
          date(newest.confirmedTime)
        );
      }
    }

    this.lastAlertTime = latestTime ?? null;
  }

  // ---- 볼린저 밴드 ----
  bbVisible() {
    const price = this.panels.get('price');
    return Boolean(this.bb.active && !this.bb.hidden && price && this.isVisible(price));
  }

  applyBollingerStyle() {
    const s = this.bb.settings;
    this.bbSeries?.forEach((series, k) => series.applyOptions({color: k === 1 ? s.middleColor : s.bandColor, lineWidth: s.lineWidth}));
    this.bbFill?.update();
  }

  ensureBollinger() {
    const s = this.bb.settings, key = [s.length, s.mult, s.source].join('|');
    if (this.bb.cacheBars === all && this.bb.cacheKey === key) return;
    this.bb.cache = BollingerEngine.calculate(all.length, i => BollingerEngine.price(all[i], s.source), s);
    this.bb.cacheBars = all;
    this.bb.cacheKey = key;
  }

  renderBollinger(part) {
    if (!this.bb.active) { this.bbSeries?.forEach(series => series.setData([])); this.bb.cache = null; this.bb.cacheBars = null; this.updateBollingerLegend(); return; }
    this.ensureBollinger();
    const arrays = [this.bb.cache.upper, this.bb.cache.middle, this.bb.cache.lower];
    this.bbSeries.forEach((series, k) => series.setData(part.map((bar, i) => Number.isFinite(arrays[k][windowStart + i]) ? {time: bar.time, value: arrays[k][windowStart + i]} : {time: bar.time})));
    this.applyVisibility();
    this.bbFill.update();
    this.updateBollingerLegend();
  }

  updateBollingerLive(from, oldLast) {
    if (!this.bb.active) return;
    this.ensureBollinger();
    const arrays = [this.bb.cache.upper, this.bb.cache.middle, this.bb.cache.lower];
    // 기준가가 바뀐 봉부터 기간만큼 뒤 봉까지 평균·표준편차가 달라집니다.
    for (let i = Math.max(windowStart, from); i < windowEnd; i++) {
      const bar = all[i];
      this.bbSeries.forEach((series, k) => series.update(Number.isFinite(arrays[k][i]) ? {time: bar.time, value: arrays[k][i]} : {time: bar.time}, bar.time < oldLast));
    }
    this.bbFill.update();
    this.updateBollingerLegend();
  }

  bollingerTitle() {
    const s = this.bb.settings;
    return 'BB ' + s.length + ' ' + s.mult + (s.source === 'close' ? '' : ' ' + BollingerEngine.SOURCE_LABELS[s.source]);
  }

  updateBollingerLegend(time = null) {
    const el = this.bbLegend;
    if (!el) return;
    const title = this.bollingerTitle();
    if (el.__title !== title) { el.__title = title; el.querySelector('.panel-title').textContent = title; }
    const cache = this.bb.cache, index = time === null ? all.length - 1 : lowerBound(all, Number(time));
    let text = '';
    if (cache && index >= 0) {
      const f = v => { if (!Number.isFinite(v)) return '—'; try { return candles.priceFormatter().format(v); } catch { return String(+v.toPrecision(6)); } };
      text = Number.isFinite(cache.middle[index]) ? f(cache.upper[index]) + ' · ' + f(cache.middle[index]) + ' · ' + f(cache.lower[index]) : '계산 대기';
    }
    const values = el.querySelector('.panel-values');
    if (values.textContent !== text) values.textContent = text;
  }

  addBollinger() {
    if (this.bb.active) return;
    this.restoreMaximized();
    this.bb.active = true; this.bb.hidden = false;
    this.bb.cacheBars = null;
    this.renderBollinger(all.slice(windowStart, windowEnd));
    this.closeMenus(); this.refresh(); this.save();
  }

  removeBollinger() {
    if (!this.bb.active) return;
    this.bb.active = false;
    this.renderBollinger([]);
    this.applyVisibility();
    this.closeMenus(); this.refresh(); this.save();
  }

  toggleBollingerHidden() {
    this.bb.hidden = !this.bb.hidden;
    this.applyVisibility(); this.bbFill.update();
    this.closeMenus(); this.refresh(); this.save();
  }

  buildBollingerLegend() {
    const row = document.createElement('div');
    row.className = 'pane-header overlay-legend bb-legend';
    row.dataset.panelUi = 'true';
    row.dataset.overlayId = 'bb';
    const left = document.createElement('div');
    left.className = 'pane-header-left';
    const title = document.createElement('button');
    title.type = 'button'; title.className = 'panel-title'; title.title = '볼린저 밴드 · 더블클릭: 설정';
    title.ondblclick = () => this.openBollingerSettings();
    const values = document.createElement('span');
    values.className = 'panel-values';
    values.title = '위 밴드 · 중간선 · 아래 밴드';
    const tools = document.createElement('span');
    tools.className = 'pane-tools';
    tools.append(
      this.button('hide', '볼린저 밴드 숨기기 / 보이기', 'eye', () => this.toggleBollingerHidden()),
      this.button('settings', '볼린저 밴드 설정', 'gear', () => this.openBollingerSettings()),
      this.button('remove', '볼린저 밴드 삭제', 'trash', () => this.removeBollinger())
    );
    left.append(title, values, tools);
    row.append(left);
    for (const type of ['pointerdown', 'dblclick', 'wheel']) row.addEventListener(type, e => e.stopPropagation());
    this.layer.append(row);
    this.bbLegend = row;
    this.updateBollingerLegend();
  }

  positionBollingerLegend(layout) {
    const row = this.bbLegend;
    if (!row) return;
    const price = this.panels.get('price'), item = layout.find(v => this.panelForPane(chart.panes()[v.index])?.id === 'price');
    const show = this.bb.active && item && !this.priceCollapsed() && (!this.maximized || this.maximized.id === 'price') && item.height > 70;
    if (!show) { if (!row.hidden) { row.hidden = true; row.__posSig = null; } return; }
    const top = item.top + 4 + (this.headers.get('price')?.offsetHeight || 24) + 2 + 'px', width = Math.max(0, chart.timeScale().width() - 12) + 'px', off = this.bb.hidden || !this.isVisible(price);
    const sig = [top, width, off].join('|');
    if (row.__posSig === sig && !row.hidden) return;
    row.__posSig = sig; row.hidden = false; row.style.top = top; row.style.width = width;
    row.classList.toggle('study-hidden', off);
    row.querySelector('[data-panel-action="hide"]').setAttribute('aria-pressed', String(off));
  }

  openBollingerSettings() {
    this.closeMenus();
    let dialog = document.getElementById('bbSettingsDialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'bbSettingsDialog';
      dialog.setAttribute('aria-labelledby', 'bbSettingsTitle');
      const sources = BollingerEngine.SOURCES.map(v => '<option value="' + v + '">' + BollingerEngine.SOURCE_LABELS[v] + '</option>').join('');
      dialog.innerHTML = '<div class="settings-heading"><h2 id="bbSettingsTitle">볼린저 밴드 설정</h2><button type="button" data-bb-close aria-label="설정 닫기">×</button></div>'
        + '<form id="bbSettingsForm" method="dialog"><div class="settings-body">'
        + '<div class="settings-row"><label for="bbLength">기간</label><input id="bbLength" name="period" type="number" min="2" max="500" step="1" required></div>'
        + '<div class="settings-row"><label for="bbMult">표준편차 배수</label><input id="bbMult" name="mult" type="number" min="0.1" max="10" step="0.1" required></div>'
        + '<div class="settings-row"><label for="bbSource">기준 가격</label><select id="bbSource" name="source">' + sources + '</select></div>'
        + '<div class="settings-row"><label for="bbMiddleColor">중간선 색</label><input id="bbMiddleColor" name="middleColor" type="color"></div>'
        + '<div class="settings-row"><label for="bbBandColor">위·아래 밴드 색</label><input id="bbBandColor" name="bandColor" type="color"></div>'
        + '<div class="settings-row"><label for="bbLineWidth">선 굵기</label><select id="bbLineWidth" name="lineWidth"><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="4">4</option></select></div>'
        + '<div class="settings-row"><label for="bbFill">밴드 사이 채우기</label><input id="bbFill" name="fill" type="checkbox"></div>'
        + '<div class="settings-row"><label for="bbFillOpacity">채우기 진하기 (%)</label><input id="bbFillOpacity" name="fillOpacity" type="number" min="0" max="60" step="1"></div>'
        + '<p class="bb-settings-note">이 차트 칸에만 적용됩니다. 기본값: 기간 20 · 배수 2 · 종가</p>'
        + '</div><div class="settings-footer"><button type="button" class="secondary" data-bb-default>기본값</button><button type="button" class="secondary" data-bb-close>취소</button><button type="submit">확인</button></div></form>';
      document.body.append(dialog);
      const form = dialog.querySelector('form');
      for (const b of dialog.querySelectorAll('[data-bb-close]')) b.onclick = () => dialog.close();
      dialog.querySelector('[data-bb-default]').onclick = () => this.fillBollingerForm(form, BollingerEngine.normalize());
      form.onsubmit = e => {
        e.preventDefault();
        if (!form.reportValidity()) return;
        const el = form.elements;
        this.bb.settings = BollingerEngine.normalize({length: Number(el.period.value), mult: Number(el.mult.value), source: el.source.value, middleColor: el.middleColor.value, bandColor: el.bandColor.value, lineWidth: Number(el.lineWidth.value), fill: el.fill.checked, fillOpacity: Number(el.fillOpacity.value)});
        this.bb.cacheBars = null;
        this.applyBollingerStyle();
        this.renderBollinger(all.slice(windowStart, windowEnd));
        dialog.close(); this.refresh(); this.save();
      };
    }
    this.fillBollingerForm(dialog.querySelector('form'), this.bb.settings);
    dialog.showModal();
  }

  fillBollingerForm(form, s) {
    const el = form.elements;
    el.period.value = s.length; el.mult.value = s.mult; el.source.value = s.source; el.middleColor.value = s.middleColor; el.bandColor.value = s.bandColor; el.lineWidth.value = String(s.lineWidth); el.fill.checked = s.fill; el.fillOpacity.value = s.fillOpacity;
  }

  render(part) {
    this.renderBollinger(part);
    const p = this.panels.get('rsi');

    if (!p.active) {
      return;
    }

    this.ensureCache();

    const arrays = [
      this.cache.rsi,
      this.cache.ma,
      this.cache.upper,
      this.cache.lower
    ];

    p.members.forEach((series, k) => {
      series.setData(
        part.map((bar, i) =>
          Number.isFinite(arrays[k][windowStart + i])
            ? {
                time: bar.time,
                value: arrays[k][windowStart + i]
              }
            : {
                time: bar.time
              }
        )
      );
    });

    this.applyVisibility();
    p.primitive.update();
    this.updateLegend();
  }

  updateLive(rows,previous,from,oldLast){
    this.updateBollingerLive(from,oldLast);
    const p=this.panels.get('rsi');if(!p.active)return;
    this.ensureCache(previous,from);
    const arrays=[this.cache.rsi,this.cache.ma,this.cache.upper,this.cache.lower];
    // RSI/averages may also change for the small number of bars after a correction.
    for(let i=Math.max(windowStart,from);i<windowEnd;i++){
      const bar=all[i];p.members.forEach((series,k)=>series.update(Number.isFinite(arrays[k][i])?{time:bar.time,value:arrays[k][i]}:{time:bar.time},bar.time<oldLast));
    }
    this.applyVisibility();p.primitive.update();this.updateLegend();
  }
  applyReferenceLines(){
    const p=this.panels.get('rsi');if(!p.active)return;
    ['upper','middle','lower'].forEach((key,i)=>p.referenceLines[i].applyOptions({price:this.settings[key+'Level'],color:this.settings[key+'Color'],lineWidth:this.settings[key+'Width'],lineStyle:this.settings[key+'Style'],lineVisible:this.settings['show'+key[0].toUpperCase()+key.slice(1)+'Line']}));
  }

  clearData() {
    this.cache = null;
    this.cacheBars = null;
    if (this.bb) { this.bb.cache = null; this.bb.cacheBars = null; }

    const context = [
      $('exchangeSelect').value,
      $('symbolInput').value.toUpperCase(),
      $('intervalSelect').value
    ].join(':');

    if (this.alertContext !== context) {
      this.lastAlertTime = null;
    }

    this.alertContext = context;

    for (const p of this.active()) {
      for (const member of p.members) {
        member.setData([]);
      }
    }

    this.refresh();
  }

  updateFundingLegend() {
    const values = this.headers?.get('funding')?.querySelector('.panel-values');
    if (values) {values.textContent = fundingLegend(); values.style.color = '#fbbf24';values.title='거래소의 현재 미정산율 · 일반 화면 약 10초, 4분할 약 20초마다 조회 · 막대는 해당 봉 안의 확정 정산율 중 최저값';}
  }

  updateLegend(time = null) {
    this.updateFundingLegend();
    this.updateBollingerLegend(time);
    const p = this.panels.get('rsi');
    const header = this.headers?.get('rsi');

    if (!p.active || !header) {
      return;
    }

    const index =
      time === null
        ? all.length - 1
        : lowerBound(all, Number(time));

    const rsi = this.cache?.rsi[index];
    const ma = this.cache?.ma[index];
    const s = this.settings;
    const values = header.querySelector('.panel-values');

    const valueText = Number.isFinite(rsi)
      ? rsi.toFixed(2) +
        (Number.isFinite(ma) && s.maType !== 'None'
          ? ' / ' + ma.toFixed(2)
          : '')
      : '계산 대기';

    // 값이 바뀔 때만 DOM에 씀 (크로스헤어 이동마다 불필요한 스타일 재계산 방지)
    if (values.textContent !== valueText) {
      values.textContent = valueText;
    }

    const titleEl = header.querySelector('.panel-title');
    const titleText = `RSI Div ${s.length} ${s.source} ${s.overbought} ${s.oversold}`;

    if (titleEl.textContent !== titleText) {
      titleEl.textContent = titleText;
    }
  }

  button(action, title, icon, callback) {
    const b = document.createElement('button');

    b.type = 'button';
    b.dataset.panelAction = action;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = StudyPanelManager.icons[icon];

    b.onclick = e => {
      e.stopPropagation();
      callback();
    };

    return b;
  }

  header(p) {
    const header = document.createElement('div');
    header.className = 'pane-header';
    header.dataset.panelUi = 'true';
    header.dataset.panelId = p.id;

    const left = document.createElement('div');
    left.className = 'pane-header-left';

    const title = document.createElement('button');
    title.className = 'panel-title';
    title.type = 'button';
    title.textContent = p.title;
    title.title = p.id === 'rsi' ? 'RSI 설정' : p.id === 'funding' ? '막대: 해당 봉 안의 확정 정산율 중 최저값 · 노란선: 조회한 현재 미정산율 · 더블클릭: 패널 설정' : p.id === 'cycle' ? '과거 봉: 거래소가 제공한 정산 주기가 있으면 우선하고, 없으면 연속 정산 기록의 간격을 관측합니다. 확인되지 않은 단발 간격은 표시하지 않습니다. 최신 미정산 구간은 공식 현재 주기를 우선합니다. 기록 누락 시 확인 불가입니다.' : '패널 설정';
    title.addEventListener('pointerdown', e => {
      this.titlePointer = e.pointerType || 'mouse';
    });
    title.onclick = () => {
      if (this.titlePointer === 'touch' || this.titlePointer === 'pen') this.titleTapped(p.id);
    };
    // 마우스 더블클릭은 기존처럼 설정을 엽니다. 터치의 두 번 탭은 버튼 표시에만 씁니다.
    title.ondblclick = () => {
      if (this.titlePointer === 'touch' || this.titlePointer === 'pen') return;
      this.openSettings(p.id);
    };
    left.append(title);

    const values = document.createElement('span');
    values.className = 'panel-values';
    left.append(values);

    const tools = document.createElement('span');
    tools.className = 'pane-tools';

    tools.append(
      this.button(
        'hide',
        '지표 숨기기 / 보이기',
        'eye',
        () => this.toggleHidden(p.id)
      ),
      this.button(
        'settings',
        '설정',
        'gear',
        () => this.openSettings(p.id)
      )
    );

    if (p.id !== 'price') {
      tools.append(
        this.button(
          'remove',
          '지표 삭제',
          'trash',
          () => this.remove(p.id)
        )
      );
    }

    tools.append(
      this.button(
        'more',
        '패널 메뉴',
        'more',
        () => this.openMenu(p.id, header)
      )
    );

    left.append(tools);
    header.append(left);

    const right = document.createElement('div');
    right.className = 'pane-move-tools';

    right.append(
      this.button(
        'up',
        '패널을 위로 이동',
        'up',
        () => this.move(p.id, 'up')
      ),
      this.button(
        'down',
        '패널을 아래로 이동',
        'down',
        () => this.move(p.id, 'down')
      ),
      this.button(
        'maximize',
        '패널 최대화 / 복원',
        'maximize',
        () => this.maximize(p.id)
      )
    );

    header.append(right);

    for (const type of ['pointerdown', 'dblclick', 'wheel']) {
      header.addEventListener(type, e => e.stopPropagation());
    }

    this.layer.append(header);
    this.headers.set(p.id, header);

    return header;
  }

  titleTapped(id, now = Date.now()) {
    if (this.toolsOpen === id) {
      this.setToolsOpen(null);
    } else if (this.titleTap.id === id && now - this.titleTap.time <= 450) {
      this.setToolsOpen(id);
    } else {
      this.titleTap = {id, time: now};
      return;
    }
    this.titleTap = {id: null, time: 0};
  }

  setToolsOpen(id) {
    this.toolsOpen = id;
    for (const h of this.headers.values()) h.__posSig = null;
    for (const c of this.scaleControls.values()) c.__posSig = null;
    this.position();
    schedule();
  }

  toggleScale(id, action) {
    const p = this.panels.get(id);
    const series = this.primary(p);
    if (!series || !this.isVisible(p)) return;

    const scale = series.priceScale();
    if (action === 'auto') {
      if (scale.options().autoScale) {
        scale.applyOptions({autoScale: false});
      } else {
        resetCustomPriceRange(series);
        scale.applyOptions({scaleMargins: {top: 0.12, bottom: 0.12}});
      }
    } else if (action === 'log') {
      const mode = scale.options().mode === LC.PriceScaleMode.Logarithmic
        ? LC.PriceScaleMode.Normal : LC.PriceScaleMode.Logarithmic;
      resetCustomPriceRange(series);
      scale.applyOptions({mode});
    }
    schedule();
  }

  createScaleControls(p) {
    const controls = document.createElement('div');
    controls.className = 'pane-scale-controls';
    controls.dataset.panelUi = 'true';
    controls.dataset.paneScale = 'true';
    controls.dataset.panelId = p.id;
    controls.hidden = true;
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', p.title + ' 축 정렬');

    for (const [action, label, title] of [
      ['auto', 'A', '자동 정렬 켜기 / 끄기'],
      ['log', 'L', '로그 스케일 켜기 / 끄기']
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.panelScale = action;
      button.textContent = label;
      button.title = p.title + ' · ' + title;
      button.setAttribute('aria-label', button.title);
      button.onclick = e => {
        e.stopPropagation();
        this.toggleScale(p.id, action);
      };
      controls.append(button);
    }
    for (const type of ['pointerdown', 'dblclick', 'wheel']) {
      controls.addEventListener(type, e => e.stopPropagation());
    }
    this.layer.append(controls);
    this.scaleControls.set(p.id, controls);
  }

  // A·L 버튼이 실시간 가격표(초록/빨강 라벨) 위에 겹치면 라벨을 위아래로 끌어 가격축을 조절할 수 없었습니다(좁은 분할 칸).
  // 기본은 패널 아래쪽, 라벨과 겹치면 패널 위쪽, 둘 다 겹치면(아주 낮은 패널) 라벨 바로 아래나 위로 비켜 둡니다.
  // [아이콘 우선순위] 전체화면 버튼(⛶)이 제일 우선: A·L이 그 자리와 겹치면 패널 위쪽으로 올리고, 그래도 겹치면 이 패널의 A·L만 숨깁니다.
  fullscreenBlock(item, controls, top) {
    const zone = document.getElementById('chartFullscreenZone');
    if (!zone || zone.hidden || !zone.offsetWidth) return false;
    const host = zone.offsetParent || zone.parentElement;
    const hb = host?.getBoundingClientRect(), zb = zone.getBoundingClientRect();
    if (!hb || !zb.width) return false;
    const zl = zb.left - hb.left, zt = zb.top - hb.top, zr = zl + zb.width, zbtm = zt + zb.height;
    const left = chart.timeScale().width() + 4, w = controls.offsetWidth || 44, h = controls.offsetHeight || 26;
    return left < zr && left + w > zl && top < zbtm && top + h > zt;
  }

  scaleControlTop(p, item, controls) {
    const raw = this.scaleControlTopRaw(p, item, controls);
    if (controls.__beside || !this.fullscreenBlock(item, controls, raw)) return raw;
    const up = item.top + 2;
    if (!this.fullscreenBlock(item, controls, up) && up + (controls.offsetHeight || 26) <= item.bottom) return up;
    controls.__yieldFullscreen = true;
    return raw;
  }

  scaleControlTopRaw(p, item, controls) {
    const bottomTop = Math.max(item.top + 2, item.bottom - 28);
    const label = p.id === 'price' ? document.getElementById('barCountdown') : null;
    if (!label || label.hidden) return bottomTop;
    const lt = parseFloat(label.style.top), lh = label.offsetHeight || 30;
    if (!Number.isFinite(lt)) return bottomTop;
    const h = controls.offsetHeight || 26, clear = t => t + h + 1 <= lt || t >= lt + lh + 1;
    for (const t of [bottomTop, item.top + 2]) if (clear(t)) return t;
    // 패널이 너무 낮아 위아래 어디에 둬도 겹치면, 가격축 바로 왼쪽(차트 안 오른쪽 끝)에 둡니다. 다른 패널·구분선을 침범하지 않습니다.
    controls.__beside = true;
    return Math.max(item.top + 1, Math.min(item.bottom - h, bottomTop));
  }

  positionScaleControls(layout) {
    const visibleIds = new Set();
    const left = chart.timeScale().width() + 4 + 'px';
    for (const item of layout) {
      const p = this.panelForPane(chart.panes()[item.index]);
      const controls = this.scaleControls.get(p?.id);
      if (!controls) continue;
      visibleIds.add(p.id);

      const options = this.primary(p).priceScale().options();
      const auto = Boolean(options.autoScale);
      const log = options.mode === LC.PriceScaleMode.Logarithmic;
      const hidden = !this.isVisible(p) || item.height < 28;
      const hover = hoveredPriceAxisPaneIndex === item.index;
      const open = this.toolsOpen === p.id;
      controls.__beside = false;
      controls.__yieldFullscreen = false;
      const top = this.scaleControlTop(p, item, controls) + 'px';
      const ownLeft = controls.__beside ? Math.max(2, chart.timeScale().width() - (controls.offsetWidth || 44) - 3) + 'px' : left;
      // 이름표 도구를 펼친 동안(이름 두 번 톡)은 A·L을 잠시 숨겨 도구 버튼이 모두 보이게 합니다.
      const yieldToTools = controls.__beside && open;
      const sig = [ownLeft, top, hidden, hover, auto, log, open, yieldToTools, controls.__yieldFullscreen].join('|');
      if (controls.__posSig === sig) continue;

      controls.__posSig = sig;
      controls.hidden = hidden || yieldToTools || controls.__yieldFullscreen;
      controls.style.left = ownLeft;
      controls.style.top = top;
      controls.classList.toggle('beside-axis', controls.__beside);
      // A·L을 가격축 왼쪽에 둘 때는 그 패널 이름표(가격 · 👁 ⚙ …)가 그 자리까지 오지 않게 폭을 줄여 겹치지 않게 합니다.
      const header = this.headers.get(p.id);
      if (header) {
        const room = controls.__beside && !yieldToTools ? Math.max(40, chart.timeScale().width() - (controls.offsetWidth || 44) - 10) : 0;
        header.style.maxWidth = room ? room + 'px' : '';
        header.classList.toggle('scale-beside', Boolean(room));
        // 자리가 모자란 이름표 버튼은 반쯤 잘려 보이지 않게 통째로 숨깁니다(이름을 두 번 톡하면 다시 모두 보임).
        const headerLeft = header.getBoundingClientRect().left;
        for (const b of header.querySelectorAll('.pane-tools > button')) {
          b.classList.remove('scale-room-hidden');
          if (room && b.getBoundingClientRect().right - headerLeft > room) b.classList.add('scale-room-hidden');
        }
      }
      controls.classList.toggle('axis-hover', hover);
      controls.classList.toggle('tools-open', open);
      for (const [action, pressed] of [['auto', auto], ['log', log]]) {
        const button = controls.querySelector('[data-panel-scale="' + action + '"]');
        button.classList.toggle('active', pressed);
        button.setAttribute('aria-pressed', String(pressed));
      }
    }
    for (const [id, controls] of this.scaleControls) {
      if (!visibleIds.has(id)) {
        controls.hidden = true;
        controls.__posSig = null;
      }
    }
  }

  refresh() {
    this.syncPrimary();

    if (!this.layer) {
      return;
    }

    if (!this.bbLegend) this.buildBollingerLegend();

    for (const p of this.active()) {
      if (!this.headers.has(p.id)) {
        this.header(p);
      }
      if (!this.scaleControls.has(p.id)) {
        this.createScaleControls(p);
      }
    }

    this.position();
    this.updateLegend();
    this.renderAddMenu();
    schedule();
  }

  position() {
    if (!this.layer) {
      return;
    }

    const layout = getPaneLayout();
    this.positionScaleControls(layout);
    const visibleIds = new Set();
    const collapsed = this.priceCollapsed();

    for (const item of layout) {
      const p = this.panelForPane(chart.panes()[item.index]);

      if (!p) {
        continue;
      }

      // 메인 차트 감추기 중에는 다른 패널의 버튼(헤더) 전체를 보이지 않게 함
      if (collapsed && p.id !== 'price') {
        continue;
      }

      visibleIds.add(p.id);

      const h = this.headers.get(p.id);

      if (!h) {
        continue;
      }

      const index = layout.findIndex(v => v.index === item.index);
      const top = item.top + 4 + 'px';
      const width = Math.max(0, chart.timeScale().width() - 12) + 'px';
      const isPriceCollapsed = collapsed && p.id === 'price';
      const studyHidden = !this.isVisible(p);
      const isMax = this.maximized?.id === p.id;
      const upDisabled = !this.maximized && index === 0;
      const downDisabled = !this.maximized && index === layout.length - 1;

      // 화면에 영향을 주는 값이 하나도 안 바뀌었으면 DOM을 건드리지 않음 (줌/스크롤 중 매 프레임 스타일 재계산 방지)
      const toolsOpen = this.toolsOpen === p.id;
      const sig = [top, width, hoveredPaneIndex === item.index, isMax, isPriceCollapsed, studyHidden, upDisabled, downDisabled, toolsOpen].join('|');

      if (h.__posSig === sig && !h.hidden) {
        continue;
      }

      h.__posSig = sig;
      h.hidden = false;
      h.classList.toggle('pane-hover', hoveredPaneIndex === item.index);
      h.classList.toggle('pane-maximized', isMax);
      h.classList.toggle('pane-tools-open', toolsOpen);
      h.classList.toggle('price-collapsed', isPriceCollapsed);
      h.querySelector('[data-panel-action="hide"]').title =
        isPriceCollapsed ? '메인 차트 보이기' : '지표 숨기기 / 보이기';
      h.style.top = top;
      h.style.width = width;
      h.classList.toggle('study-hidden', studyHidden);
      h.querySelector('[data-panel-action="hide"]').setAttribute(
        'aria-pressed',
        String(studyHidden)
      );
      h.querySelector('[data-panel-action="maximize"]').setAttribute(
        'aria-pressed',
        String(isMax)
      );
      h.querySelector('[data-panel-action="up"]').disabled = upDisabled;
      h.querySelector('[data-panel-action="down"]').disabled = downDisabled;
    }

    for (const [id, h] of this.headers) {
      if (!visibleIds.has(id)) {
        h.hidden = true;
        h.__posSig = null;
      }
    }

    this.positionBollingerLegend(layout);
  }

  openMenu(id, header) {
    this.closeMenus();

    const p = this.panels.get(id);
    const menu = document.createElement('div');

    menu.className = 'panel-menu';
    menu.dataset.panelUi = 'true';
    menu.dataset.panelMenu = id;

    for (const [label, fn] of [
      ['맨 위로 이동', () => this.move(id, 'top')],
      ['맨 아래로 이동', () => this.move(id, 'bottom')],
      ['가격축 자동 정렬', () => this.resetAxis(id)],
      ['패널 최대화 / 복원', () => this.maximize(id)],
      [p.hidden ? '보이기' : '숨기기', () => this.toggleHidden(id)]
    ]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = () => {
        fn();
        this.closeMenus();
      };
      menu.append(b);
    }

    if (id !== 'price') {
      const b = document.createElement('button');
      b.textContent = '지표 삭제';
      b.className = 'danger';
      b.onclick = () => this.remove(id);
      menu.append(b);
    }

    const r = header.getBoundingClientRect();
    menu.style.left = Math.min(r.left + 140, innerWidth - 200) + 'px';
    menu.style.top = Math.min(r.bottom + 4, innerHeight - 240) + 'px';

    document.body.append(menu);
    this.menu = menu;
    menu.querySelector('button').focus();
  }

  closeMenus() {
    this.menu?.remove();
    this.menu = null;

    if (this.addMenu) {
      this.addMenu.hidden = true;
    }

    this.menuAnchor?.setAttribute('aria-expanded', 'false');
    this.menuAnchor = null;
    this.menuSource = null;
    $('btnIndicators')?.setAttribute('aria-expanded', 'false');
  }

  buildAddMenu() {
    this.addMenu = document.createElement('div');
    this.addMenu.className = 'panel-menu indicator-add-menu';
    this.addMenu.dataset.panelUi = 'true';
    this.addMenu.hidden = true;
    this.addMenu.setAttribute('role', 'menu');
    document.body.append(this.addMenu);
    this.menuSource = null;
    // 이 차트(칸)의 지표 목록과 추가 동작. 분할 칸(iframe)의 목록을 바깥 화면의 메뉴가 그대로 보여 줄 때도 씁니다.
    const own = {items: () => this.addMenuItems(), run: key => this.runAddMenuItem(key)};
    globalThis.chartIndicatorSource = own;
    globalThis.chartIndicatorMenu = {open: (source, rect, anchor) => this.openAddMenu(source, rect, anchor), close: () => this.closeMenus()};

    // 상단 "지표 ＋": 분할 화면이면 선택된 칸의 목록을, 아니면 이 차트의 목록을 이 화면(전체 폭)에 띄웁니다.
    // (예전에는 분할 칸 안에 띄워 좁은 칸에 메뉴 글자가 잘렸습니다.)
    $('btnIndicators').onclick = () => {
      if (!this.addMenu.hidden) { this.closeMenus(); return; }
      let source = own;
      try { source = globalThis.ChartWorkspace?.activeWindow?.()?.chartIndicatorSource || own; } catch {}
      this.openAddMenu(source, $('btnIndicators').getBoundingClientRect(), $('btnIndicators'));
    };

    // 전체화면에서는 위쪽 "지표 ＋"가 보이지 않으므로 1번(기준) 칸 위쪽 막대에 "지표＋" 버튼을 둡니다(전체화면일 때만 보임).
    // 위쪽 "지표 ＋"와 똑같이 지금 선택된 칸의 목록을 띄웁니다(메뉴 맨 위에 "추가할 차트: N번 칸" 표시). 다른 칸의 이름 자리는 줄이지 않습니다.
    if (!globalThis.ChartWorkspace?.embedded) {
      const cellButton = document.createElement('button');
      cellButton.type = 'button';
      cellButton.id = 'cellIndicatorsBtn';
      cellButton.className = 'cell-indicators-button';
      cellButton.textContent = '지표＋';
      cellButton.title = '선택한 차트에 지표 추가 / 관리';
      cellButton.setAttribute('aria-label', '선택한 차트에 지표 추가 / 관리');
      cellButton.setAttribute('aria-haspopup', 'menu');
      cellButton.dataset.panelUi = 'true';
      cellButton.onclick = event => {
        event.stopPropagation();
        if (!this.addMenu.hidden) { this.closeMenus(); return; }
        let source = own;
        try { source = globalThis.ChartWorkspace?.activeWindow?.()?.chartIndicatorSource || own; } catch {}
        this.openAddMenu(source, cellButton.getBoundingClientRect(), cellButton);
      };
      $('drawingHistoryControls')?.prepend(cellButton);
    }
    window.addEventListener('blur', () => { if (!this.addMenu.hidden) setTimeout(() => { if (document.activeElement?.tagName === 'IFRAME') this.closeMenus(); }, 0); });
  }

  addMenuItems() {
    const cell = globalThis.ChartWorkspace?.embedded ? Number(new URLSearchParams(location.search).get('cell')) : 0;
    const market = (typeof loadedMarket !== 'undefined' && loadedMarket) || null;
    const split = cell > 0 || Boolean(document.querySelector('.chart-quad'));
    const target = market && split ? (cell + 1) + '번 칸 · ' + String(market.symbol || '').replace(/USDT$/i, '') + ' ' + ($('intervalSelect').selectedOptions[0]?.text || market.int) : null;
    const items = [{key: 'bb', text: (this.bb.active ? '✓ ' : '＋ ') + '볼린저 밴드' + (this.bb.active ? ' · 추가됨' : ' · 가격 위'), disabled: this.bb.active}];
    for (const p of this.panels.values()) if (p.id !== 'price') items.push({key: p.id, text: (p.active ? '✓ ' : '＋ ') + p.title + (p.active ? ' · 추가됨' : ''), disabled: Boolean(p.active)});
    return {target, items};
  }

  runAddMenuItem(key) {
    if (key === 'bb') this.addBollinger();
    else if (this.panels.has(key) && key !== 'price') this.add(key);
  }

  openAddMenu(source, rect, anchor = null) {
    this.closeMenus();
    this.menuSource = source;
    this.menuAnchor = anchor;
    // 전체화면이면 전체화면 요소 안에 붙여야 보입니다.
    const host = document.fullscreenElement || document.querySelector('.chart-fullscreen-fallback') || document.body;
    if (this.addMenu.parentElement !== host) host.append(this.addMenu);
    this.renderAddMenu();
    this.addMenu.hidden = false;
    this.addMenu.style.maxHeight = '';
    const width = this.addMenu.offsetWidth || 240, height = this.addMenu.offsetHeight || 260;
    const left = Math.max(8, Math.min(rect.left, innerWidth - width - 8));
    let top = rect.bottom + 6;
    if (top + height > innerHeight - 8) top = rect.top - height - 6 >= 8 ? rect.top - height - 6 : Math.max(8, innerHeight - height - 8);
    this.addMenu.style.left = left + 'px';
    this.addMenu.style.top = top + 'px';
    this.addMenu.style.maxHeight = Math.max(120, innerHeight - top - 8) + 'px';
    anchor?.setAttribute('aria-expanded', 'true');
    $('btnIndicators')?.setAttribute('aria-expanded', anchor === $('btnIndicators') ? 'true' : 'false');
  }

  renderAddMenu() {
    if (!this.addMenu || this.addMenu.hidden && !this.menuSource) {
      return;
    }

    const source = this.menuSource || globalThis.chartIndicatorSource;
    let data;
    try { data = source.items(); } catch { this.closeMenus(); return; }

    this.addMenu.replaceChildren();

    const heading = document.createElement('strong');
    heading.textContent = '지표 추가 / 관리';
    this.addMenu.append(heading);

    // 분할 화면이면 지금 선택된 칸(코인·타임프레임)에만 추가된다는 것을 알려 줍니다.
    if (data.target) {
      const target = document.createElement('small');
      target.className = 'indicator-add-target';
      target.textContent = '추가할 차트: ' + data.target;
      this.addMenu.append(target);
    }

    for (const item of data.items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = item.text;
      b.disabled = item.disabled;
      b.onclick = () => {
        try { source.run(item.key); } catch {}
        this.closeMenus();
      };
      this.addMenu.append(b);
    }
  }

  historySnapshot() {
    const panels = {};
    for (const p of this.panels.values()) panels[p.id] = {active: Boolean(p.active), hidden: Boolean(p.hidden)};
    return JSON.stringify({order: this.order.filter(id => this.panels.get(id)?.active), panels, rsi: this.settings, bb: {active: this.bb.active, hidden: this.bb.hidden, settings: this.bb.settings}});
  }

  recordHistory() {
    const snap = this.historySnapshot(), h = this.history;
    if (h.last !== null && snap !== h.last && !h.restoring) {
      h.past.push({before: h.last, after: snap, at: globalThis.DrawingEngine?.stamp?.() ?? Date.now()});
      if (h.past.length > 100) h.past.shift();
      h.future = [];
      if (typeof chartDrawings !== 'undefined') chartDrawings?.refreshUI?.();
    }
    h.last = snap;
  }

  canUndo() { return this.history.past.length > 0; }
  canRedo() { return this.history.future.length > 0; }
  lastAt() { return this.history.past.at(-1)?.at || 0; }
  lastUndoneAt() { return this.history.future.at(-1)?.undoneAt || 0; }
  undo() { const a = this.history.past.pop(); if (!a) return false; a.undoneAt = globalThis.DrawingEngine?.stamp?.() ?? Date.now(); this.history.future.push(a); this.restoreSnapshot(a.before); return true; }
  redo() { const a = this.history.future.pop(); if (!a) return false; this.history.past.push(a); this.restoreSnapshot(a.after); return true; }

  restoreSnapshot(json) {
    let state;
    try { state = JSON.parse(json); } catch { return; }
    const h = this.history;
    h.restoring = true;
    try {
      this.restoreMaximized();
      for (const [id, want] of Object.entries(state.panels || {})) {
        const p = this.panels.get(id);
        if (!p || id === 'price') continue;
        if (want.active && !p.active) this.add(id);
        else if (!want.active && p.active) this.remove(id);
      }
      for (const [id, want] of Object.entries(state.panels || {})) {
        const p = this.panels.get(id);
        if (p?.active && Boolean(p.hidden) !== Boolean(want.hidden)) this.toggleHidden(id);
      }
      if (state.rsi && JSON.stringify(state.rsi) !== JSON.stringify(this.settings)) {
        this.settings = RsiEngine.normalize(state.rsi);
        const p = this.panels.get('rsi');
        if (p?.active) {
          p.members[0].applyOptions({color: this.settings.rsiColor, lineWidth: this.settings.lineWidth});
          p.members[1].applyOptions({color: this.settings.maColor});
          this.render(all.slice(windowStart, windowEnd));
        }
        this.applyReferenceLines();
        this.applyVisibility();
      }
      if (Array.isArray(state.order)) {
        this.order = [...new Set([...state.order.filter(id => this.panels.get(id)?.active), ...this.order.filter(id => this.panels.get(id)?.active)])];
        this.applyOrder();
      }
      if (state.bb) {
        const nextSettings = BollingerEngine.normalize(state.bb.settings), styleChanged = JSON.stringify(nextSettings) !== JSON.stringify(this.bb.settings);
        const changed = styleChanged || Boolean(state.bb.active) !== this.bb.active || Boolean(state.bb.hidden) !== this.bb.hidden;
        if (changed) {
          this.bb.settings = nextSettings; this.bb.active = Boolean(state.bb.active); this.bb.hidden = Boolean(state.bb.hidden); this.bb.cacheBars = null;
          this.applyBollingerStyle(); this.renderBollinger(this.bb.active ? all.slice(windowStart, windowEnd) : []); this.applyVisibility();
        }
      }
      this.refresh();
      this.save();
    } finally {
      h.restoring = false;
      h.last = this.historySnapshot();
    }
    schedule();
  }

  save() {
    this.recordHistory();
    const panels = {};

    for (const p of this.panels.values()) {
      if (p.active && !this.maximized) {
        p.stretch = this.primary(p).getPane().getStretchFactor();
      }

      panels[p.id] = {
        active: p.active,
        hidden: p.hidden,
        stretch: p.stretch
      };
    }

    try {
      localStorage.setItem(
        this.storageKey,
        JSON.stringify({
          navigationVersion: 1,
          calendarVersion: 1,
          order: this.order,
          panels,
          rsi: this.settings,
          bb: {active: this.bb.active, hidden: this.bb.hidden, settings: this.bb.settings}
        })
      );
    } catch {}
  }

  openSettings(id) {
    this.closeMenus();
    this.settingsPanel = id;

    if (id === 'rsi') {
      const form = $('rsiSettingsForm');

      for (const [key, value] of Object.entries(this.settings)) {
        const input = form.elements.namedItem(key);

        if (!input) {
          continue;
        }

        if (input.type === 'checkbox') {
          input.checked = value;
        } else {
          input.value = value;
        }
      }

      for (const input of form.querySelectorAll('[name="timeframes"]')) {
        input.checked = this.settings.timeframes.includes(input.value);
      }

      this.switchSettingsTab('inputs');
      this.updateMaInputs();
      $('rsi-settings-error').textContent = '';
      $('rsiSettingsDialog').showModal();
    } else {
      const scale = this.primary(this.panels.get(id)).priceScale();

      $('axisSettingsTitle').textContent =
        this.panels.get(id).title + ' · 가격축 설정';
      $('axisAuto').checked = scale.options().autoScale;
      $('axisInvert').checked = scale.options().invertScale;
      $('axisSettingsDialog').showModal();
    }
  }

  switchSettingsTab(tab) {
    for (const b of $('rsiSettingsDialog').querySelectorAll('[data-settings-tab]')) {
      b.setAttribute(
        'aria-selected',
        String(b.dataset.settingsTab === tab)
      );
    }

    for (const body of $('rsiSettingsDialog').querySelectorAll('[data-settings-body]')) {
      body.hidden = body.dataset.settingsBody !== tab;
    }
  }

  updateMaInputs() {
    const type = $('rsiSettingsForm').elements.maType.value;
    $('rsiSettingsForm').elements.maLength.disabled = type === 'None';
    $('rsiSettingsForm').elements.bbMult.disabled =
      type !== 'SMA + Bollinger Bands';
  }

  bindSettings() {
    for (const b of document.querySelectorAll('[data-close-dialog]')) {
      b.onclick = () => $(b.dataset.closeDialog).close();
    }

    for (const b of $('rsiSettingsDialog').querySelectorAll('[data-settings-tab]')) {
      b.onclick = () => this.switchSettingsTab(b.dataset.settingsTab);
    }

    $('rsiSettingsForm').elements.maType.onchange = () =>
      this.updateMaInputs();

    $('rsiDefaults').onclick = () => {
      const old = this.settings;
      this.settings = RsiEngine.normalize();
      const form = $('rsiSettingsForm');

      for (const [key, value] of Object.entries(this.settings)) {
        const input = form.elements.namedItem(key);

        if (!input) {
          continue;
        }

        if (input.type === 'checkbox') {
          input.checked = value;
        } else {
          input.value = value;
        }
      }

      for (const input of form.querySelectorAll('[name="timeframes"]')) {
        input.checked = true;
      }

      this.settings = old;
      this.updateMaInputs();
    };

    $('rsiSettingsForm').onsubmit = e => {
      e.preventDefault();

      const f = e.currentTarget;
      const next = { ...this.settings };

      for (const key of [
        'length',
        'maLength',
        'overbought',
        'oversold',
        'bbMult',
        'lineWidth',
        'upperLevel','middleLevel','lowerLevel','upperWidth','middleWidth','lowerWidth','upperStyle','middleStyle','lowerStyle'
      ]) {
        next[key] = Number(f.elements.namedItem(key).value);
      }

      for (const key of [
        'source',
        'maType',
        'rsiColor',
        'maColor',
        'bullColor',
        'bearColor','upperColor','middleColor','lowerColor','fillColor'
      ]) {
        const el = f.elements.namedItem(key);
        if (el) next[key] = el.value;
      }

      for (const key of [
        'divergence',
        'showUpperLine','showMiddleLine','showLowerLine',
        'showRsi',
        'showMa',
        'showBands',
        'showFill',
        'showBull',
        'showBear',
        'alerts'
      ]) {
        next[key] = f.elements.namedItem(key).checked;
      }

      next.timeframes = [
        ...f.querySelectorAll('[name="timeframes"]:checked')
      ].map(input => input.value);

      try {
        this.settings = RsiEngine.normalize(next);
      } catch (error) {
        $('rsi-settings-error').textContent = error.message;
        return;
      }

      const p = this.panels.get('rsi');

      if (p.active) {
        p.members[0].applyOptions({
          color: this.settings.rsiColor,
          lineWidth: this.settings.lineWidth
        });
        p.members[1].applyOptions({
          color: this.settings.maColor
        });
        this.render(all.slice(windowStart, windowEnd));
      }

      this.applyReferenceLines();
      this.applyVisibility();
      this.refresh();
      this.save();
      $('rsiSettingsDialog').close();
    };

    $('axisSettingsForm').onsubmit = e => {
      e.preventDefault();

      const p = this.panels.get(this.settingsPanel);

      if (p?.active) {
        const series = this.primary(p);

        if ($('axisAuto').checked) {
          resetCustomPriceRange(series);
        }

        series.priceScale().applyOptions({
          autoScale: $('axisAuto').checked,
          invertScale: $('axisInvert').checked
        });
      }

      schedule();
      $('axisSettingsDialog').close();
    };
  }
}

StudyPanelManager.icons = Object.fromEntries(
  Object.entries({
    eye: '<path d="M2 8s4-5 6-5 6 5 6 5-4 5-6 5-6-5-6-5Z"/><circle cx="8" cy="8" r="2"/>',
    gear: '<path d="m6 2-1 2-2 1-1 2 1 3 2 1 1 2h3l1-2 2-1 1-3-1-2-2-1-1-2Z"/><circle cx="7.5" cy="7.5" r="2"/>',
    trash: '<path d="M3 4h10M6 2h4M4 4l1 10h6l1-10M7 6v5M9 6v5"/>',
    up: '<path d="m4 9 4-4 4 4M8 5v8"/>',
    down: '<path d="m4 7 4 4 4-4M8 3v8"/>',
    maximize: '<path d="M6 2H2v4M10 2h4v4M14 10v4h-4M6 14H2v-4"/>',
    more: '<circle cx="3" cy="8" r=".7"/><circle cx="8" cy="8" r=".7"/><circle cx="13" cy="8" r=".7"/>'
  }).map(([key, path]) => [
    key,
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">' +
      path +
      '</svg>'
  ])
);

if (typeof module !== 'undefined' && module.exports) {
  module.exports = RsiEngine;
}