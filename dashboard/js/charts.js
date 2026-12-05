// ECharts helpers: theme from CSS tokens, lifecycle management, shared chart builders.
/* global echarts */
import { fmt } from './state.js';

const live = new Set();
export const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const series = () => [1, 2, 3, 4, 5, 6, 7, 8].map(i => css(`--s${i}`));
export function seqRamp() {
  // 7 steps, low → high. In dark mode low values recede toward the dark surface.
  return isDark()
    ? ['#0d366b', '#184f95', '#256abf', '#3987e5', '#6da7ec', '#9ec5f4', '#cde2fb']
    : ['#cde2fb', '#9ec5f4', '#6da7ec', '#3987e5', '#256abf', '#184f95', '#0d366b'];
}
export function divRamp() { // red (negative) … neutral … blue (positive)
  const mid = css('--mid');
  // 9 slots; with 4 steps per arm the outermost (index 0 / 8) is unused by quantile scales.
  return ['#8a1f1f', '#b52f2f', '#e06060', '#f2b0ad', mid, '#b7d3f6', '#6da7ec', '#2a78d6', '#184f95'];
}
export const isDark = () => {
  const t = document.documentElement.dataset.theme;
  if (t) return t === 'dark';
  return matchMedia('(prefers-color-scheme: dark)').matches;
};

function base() {
  const text2 = css('--text-2'), grid = css('--grid'), muted = css('--muted'), surface = css('--surface'), border = css('--border'), text = css('--text');
  return {
    color: series(),
    textStyle: { fontFamily: css('--font') || 'Inter', color: text2 },
    grid: { left: 8, right: 16, top: 28, bottom: 8, containLabel: true },
    tooltip: {
      backgroundColor: surface, borderColor: border, textStyle: { color: text, fontSize: 12 },
      extraCssText: 'box-shadow:0 4px 16px rgba(0,0,0,.12);border-radius:8px;',
    },
    legend: { textStyle: { color: text2 }, icon: 'roundRect', itemWidth: 12, itemHeight: 8, top: 0, left: 0 },
    _axis: {
      axisLine: { lineStyle: { color: grid } }, axisTick: { show: false },
      axisLabel: { color: muted, fontSize: 11 }, splitLine: { lineStyle: { color: grid } },
    },
  };
}
export function axis(extra = {}) { return { ...base()._axis, ...extra, axisLabel: { ...base()._axis.axisLabel, ...(extra.axisLabel || {}) } }; }

export function chart(el, option, handlers = {}) {
  if (!el) return null;
  let c = echarts.getInstanceByDom(el);
  if (!c) {
    c = echarts.init(el, null, { renderer: 'canvas' });
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el);
    c.__ro = ro;
    live.add(c);
  }
  const b = base(); delete b._axis;
  c.setOption({ ...b, ...option, tooltip: { ...b.tooltip, ...(option.tooltip || {}) }, legend: option.legend === false ? { show: false } : { ...b.legend, ...(option.legend || {}) } }, true);
  c.off('click'); c.off('datazoom'); c.off('legendselectchanged');
  for (const [ev, fn] of Object.entries(handlers)) c.on(ev, fn);
  return c;
}
export function disposeAll() {
  live.forEach(c => { try { c.__ro?.disconnect(); c.dispose(); } catch (e) {} });
  live.clear();
}
export function empty(el, msg = 'No trips match these filters.') {
  if (!el) return;
  const c = echarts.getInstanceByDom(el); if (c) { c.__ro?.disconnect(); live.delete(c); c.dispose(); }
  el.innerHTML = `<div class="empty">${msg}</div>`;
}

export const valueFmt = {
  n: v => fmt.n(v), usd: v => fmt.usd(v), usd2: v => fmt.usd2(v), pct: v => fmt.pct(v), pct0: v => fmt.pct(v, 0), mph: v => fmt.mph(v), min: v => fmt.min(v), mi: v => fmt.mi(v),
};

// Bar data ends: 4px radius at the data end only.
export const barStyle = (horizontal = false) => ({ borderRadius: horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0] });

export function sparkline(el, data, color) {
  return chart(el, {
    grid: { left: 0, right: 0, top: 4, bottom: 2 }, legend: false,
    xAxis: { type: 'category', show: false, data: data.map(d => d[0]) },
    yAxis: { type: 'value', show: false, scale: true },
    tooltip: { trigger: 'axis', formatter: p => `${p[0].name}<br><b>${p[0].data.label ?? p[0].value}</b>`, axisPointer: { type: 'line', lineStyle: { color: css('--muted') } } },
    series: [{ type: 'line', data: data.map(d => ({ value: d[1], label: d[2] })), showSymbol: false, lineStyle: { width: 2, color }, areaStyle: { color, opacity: 0.08 } }],
  });
}
