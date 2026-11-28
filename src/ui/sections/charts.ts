// Small shared chart bits.
import { max, scaleBand, scaleLinear, select } from 'd3';
import type { Prepared } from '../../stats/prepare';
import { esc, fmt, monthLabel } from '../format';
import { hideTip, showTip, tipRow } from '../tooltip';

export const head = (num: string, kicker: string, title: string, aside = '') => `
  <div class="section-head">
    <div><div class="eyebrow">${num} — ${kicker}</div><h2>${title}</h2></div>
    ${aside ? `<div class="aside">${aside}</div>` : ''}
  </div>`;

/** Every person beyond this many is folded into "Others" in per-person charts. */
export const MAX_SERIES = 6;
export const OTHERS = '#6b6880';

/** Per-person series indices: top N people, then -1 for "others" if needed. */
export function seriesOf(prep: Prepared): { idx: number[]; label: (i: number) => string; color: (i: number) => string; key: (p: number) => number } {
  const n = Math.min(prep.people.length, MAX_SERIES);
  const others = prep.people.length > MAX_SERIES;
  const idx = [...Array(n).keys(), ...(others ? [-1] : [])];
  return {
    idx,
    label: (i) => (i < 0 ? 'Others' : prep.people[i].name),
    color: (i) => (i < 0 ? OTHERS : prep.people[i].color),
    key: (p) => (p < n ? p : -1),
  };
}

export function legend(prep: Prepared): string {
  const s = seriesOf(prep);
  return `<div class="legend">${s.idx.map((i) => `<span><i class="dot" style="background:${s.color(i)}"></i>${esc(s.label(i))}</span>`).join('')}</div>`;
}

/** Stacked monthly bars over the whole chat with the selected range highlighted. */
export function sparkBars(el: HTMLElement, prep: Prepared, monthly: { month: number; byPerson: number[] }[], range: [number, number]): void {
  const W = el.clientWidth || 330, H = 64;
  const s = seriesOf(prep);
  const rows = monthly.map((m) => {
    const vals = new Map<number, number>();
    m.byPerson.forEach((c, p) => vals.set(s.key(p), (vals.get(s.key(p)) ?? 0) + c));
    return { month: m.month, vals, total: m.byPerson.reduce((a, b) => a + b, 0) };
  });
  const x = scaleBand<number>().domain(rows.map((r) => r.month)).range([0, W]).paddingInner(0.25);
  const y = scaleLinear().domain([0, max(rows, (r) => r.total) || 1]).range([H - 14, 0]);
  const svg = select(el).append('svg').attr('width', W).attr('height', H);
  const g = svg.selectAll('g').data(rows).join('g').attr('transform', (r) => `translate(${x(r.month)},0)`)
    .attr('opacity', (r) => (r.month >= range[0] && r.month <= range[1] ? 1 : 0.28));
  g.each(function (r) {
    let y0 = y(0);
    for (const i of s.idx) {
      const v = r.vals.get(i) ?? 0;
      if (!v) continue;
      const h = y(0) - y(v);
      select(this).append('rect').attr('x', 0).attr('width', x.bandwidth()).attr('y', y0 - h).attr('height', Math.max(0, h - 1)).attr('rx', 1.5).attr('fill', s.color(i));
      y0 -= h;
    }
  });
  g.append('rect').attr('width', x.bandwidth() + 2).attr('height', H).attr('fill', 'transparent')
    .on('mousemove', (e, r) => showTip(e, `<div class="t">${monthLabel(r.month)}</div>` + s.idx.filter((i) => r.vals.get(i)).map((i) => tipRow(s.color(i), esc(s.label(i)), fmt(r.vals.get(i)!))).join('') || 'none'))
    .on('mouseleave', hideTip);
  const first = rows[0], last = rows[rows.length - 1];
  if (first) {
    svg.append('text').attr('class', 'tick-label').attr('x', 0).attr('y', H - 2).text(monthLabel(first.month));
    svg.append('text').attr('class', 'tick-label').attr('x', W).attr('y', H - 2).attr('text-anchor', 'end').text(monthLabel(last.month));
  }
}
