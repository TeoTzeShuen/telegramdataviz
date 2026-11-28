// 02 — Rhythm: weekly timeline (with range brush), 24h clock, hour × weekday heatmap, calendar.
import {
  area, axisBottom, axisLeft, brushX, curveCardinalClosed, curveMonotoneX, interpolateLab, lineRadial, max, pointer,
  scaleLinear, scaleSequentialSqrt, scaleTime, select, stack, timeMonday, timeMonth, timeWeek, timeFormat,
  type BrushBehavior, type ScaleTime, type Selection,
} from 'd3';
import { dayToDate } from '../../stats/analyze';
import type { Prepared } from '../../stats/prepare';
import type { Ctx } from '../dashboard';
import { dateLabel, esc, fmt, hourLabel, monthLabel } from '../format';
import { hideTip, showTip, tipRow } from '../tooltip';
import { head, legend, seriesOf } from './charts';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface RhythmCache {
  start: Date;
  end: Date;
  data: (Record<string, number> & { date: number })[];
  byWeek: Map<number, Record<string, number> & { date: number }>;
  series: ReturnType<ReturnType<typeof stack<Record<string, number>>>>;
  dayCounts: Map<number, number>;
  firstDay: number;
  lastDay: number;
  dayVmax: number;
}

const chatCache = new WeakMap<Prepared, RhythmCache>();

/** Precompute whole-chat weekly & daily bins once per chat without per-message Date allocations. */
function rhythmData(prep: Prepared): RhythmCache {
  let c = chatCache.get(prep);
  if (c) return c;
  const s = seriesOf(prep);
  const weeks = new Map<number, Map<number, number>>();
  const dayCounts = new Map<number, number>();
  for (const pm of prep.msgs) {
    dayCounts.set(pm.day, (dayCounts.get(pm.day) ?? 0) + 1);
    // pm.wd is Mon=0..Sun=6, so (pm.wd + 1) % 7 is days since Sunday (matches d3.timeWeek.floor)
    const wkDay = pm.day - ((pm.wd + 1) % 7);
    let row = weeks.get(wkDay);
    if (!row) weeks.set(wkDay, (row = new Map()));
    const k = s.key(pm.p);
    row.set(k, (row.get(k) ?? 0) + 1);
  }
  const firstDay = prep.msgs[0].day, lastDay = prep.msgs[prep.msgs.length - 1].day;
  const startDay = firstDay - ((prep.msgs[0].wd + 1) % 7);
  const endDay = lastDay - ((prep.msgs[prep.msgs.length - 1].wd + 1) % 7);
  const start = dayToDate(startDay), end = dayToDate(endDay);
  const data: (Record<string, number> & { date: number })[] = [];
  const byWeek = new Map<number, Record<string, number> & { date: number }>();
  for (let d = startDay; d <= endDay; d += 7) {
    const dt = +dayToDate(d);
    const row = weeks.get(d);
    const o: Record<string, number> & { date: number } = { date: dt } as never;
    for (const i of s.idx) o[i] = row?.get(i) ?? 0;
    data.push(o);
    byWeek.set(dt, o);
  }
  const series = stack<Record<string, number>>().keys(s.idx.map(String))(data);
  let dayVmax = 1;
  for (const v of dayCounts.values()) if (v > dayVmax) dayVmax = v;
  c = { start, end, data, byWeek, series, dayCounts, firstDay, lastDay, dayVmax };
  chatCache.set(prep, c);
  return c;
}

interface MountedRhythm {
  prep: Prepared;
  width: number;
  ctx: Ctx;
  aside: HTMLElement;
  tlTitle: HTMLElement;
  clockEl: HTMLElement;
  heatEl: HTMLElement;
  calSvg: SVGSVGElement;
  calMonths: { mm: number; g: SVGGElement }[];
  updateTimeline: (range: [number, number]) => void;
}

const mountedMap = new WeakMap<HTMLElement, MountedRhythm>();

export function renderRhythm(el: HTMLElement, ctx: Ctx): void {
  const { an, prep } = ctx;
  const peak = an.hourWeek.flatMap((row, d) => row.map((v, h) => ({ v, d, h }))).sort((a, b) => b.v - a.v)[0];
  const asideHtml = peak?.v ? `The busiest hour of the week is <b>${DAYS[peak.d]} ${hourLabel(peak.h)}</b>. Brush the timeline to change the range for the whole page.` : '';
  const tlTitleHtml = `${fmt(an.totals.messages)} messages <em>between ${monthLabel(ctx.range[0])} and ${monthLabel(ctx.range[1])}</em>`;

  const prev = mountedMap.get(el);
  if (prev && prev.prep === prep && prev.width === el.clientWidth && el.contains(prev.calSvg)) {
    prev.ctx = ctx;
    prev.aside.innerHTML = asideHtml;
    prev.tlTitle.innerHTML = tlTitleHtml;
    prev.updateTimeline(ctx.range);
    prev.clockEl.innerHTML = '';
    prev.heatEl.innerHTML = '';
    clock(prev.clockEl, ctx);
    heatmap(prev.heatEl, ctx);
    const [r0, r1] = ctx.range;
    for (const m of prev.calMonths) m.g.setAttribute('opacity', m.mm >= r0 && m.mm <= r1 ? '1' : '0.3');
    return;
  }

  el.innerHTML = head('02', 'Rhythm', `When the chat <em>comes alive</em>`, asideHtml || '&nbsp;') + `
    <div class="grid">
      <div class="panel span-12"><div class="eyebrow">Messages per week</div><h3 id="tl-title">${tlTitleHtml}</h3>
        <div class="chart" id="timeline"></div>${legend(prep)}</div>
    </div>
    <div class="grid">
      <div class="panel span-4"><div class="eyebrow">The clock</div><h3>Share of each person's messages by hour</h3><div class="chart" id="clock"></div>${legend(prep)}</div>
      <div class="panel span-8"><div class="eyebrow">Hour × weekday</div><h3>The weekly pulse</h3><div class="chart" id="heat"></div></div>
    </div>
    <div class="grid">
      <div class="panel span-12"><div class="eyebrow">Every day</div><h3>The calendar <em>· click a month to zoom into it</em></h3><div class="chart" id="cal"></div></div>
    </div>`;

  const state: MountedRhythm = {
    prep,
    width: el.clientWidth,
    ctx,
    aside: el.querySelector<HTMLElement>('.section-head .aside')!,
    tlTitle: el.querySelector<HTMLElement>('#tl-title')!,
    clockEl: el.querySelector<HTMLElement>('#clock')!,
    heatEl: el.querySelector<HTMLElement>('#heat')!,
    calSvg: null!,
    calMonths: [],
    updateTimeline: () => {},
  };
  const cache = rhythmData(prep);
  state.updateTimeline = timeline(el.querySelector('#timeline')!, state, cache);
  clock(state.clockEl, ctx);
  heatmap(state.heatEl, ctx);
  const cal = calendar(el.querySelector('#cal')!, state, cache);
  state.calSvg = cal.svg;
  state.calMonths = cal.months;
  mountedMap.set(el, state);
}

function timeline(el: HTMLElement, state: MountedRhythm, cache: RhythmCache): (range: [number, number]) => void {
  const { prep } = state;
  const s = seriesOf(prep);
  const W = el.clientWidth, H = 250, m = { t: 10, r: 8, b: 26, l: 40 };
  const { start, end, byWeek, series } = cache;
  const x: ScaleTime<number, number> = scaleTime().domain([start, end]).range([m.l, W - m.r]);
  const y = scaleLinear().domain([0, max(series[series.length - 1], (d) => d[1]) || 1]).nice().range([H - m.b, m.t]);
  const svg = select(el).append('svg').attr('width', W).attr('height', H);
  svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`).call(axisBottom(x).ticks(timeMonth.every(Math.max(1, Math.ceil(timeMonth.count(start, end) / (W / 80))))!).tickFormat((d) => { const dt = d as Date; return dt.getMonth() === 0 ? String(dt.getFullYear()) : timeFormat('%b')(dt); }).tickSizeOuter(0));
  svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(axisLeft(y).ticks(4).tickSize(-(W - m.l - m.r))).call((g) => g.select('.domain').remove()).call((g) => g.selectAll('.tick line').attr('class', 'grid-line'));
  const a = area<{ 0: number; 1: number; data: Record<string, number> }>().x((d) => x(d.data.date)).y0((d) => y(d[0])).y1((d) => y(d[1])).curve(curveMonotoneX);
  const clipId = `tl-clip-${Math.random().toString(36).slice(2)}`;
  const clipRect = svg.append('clipPath').attr('id', clipId).append('rect').attr('y', 0).attr('height', H);
  const layers = series.map((sr, i) => ({ sr, color: s.color(s.idx[i]) }));
  svg.append('g').selectAll('path').data(layers).join('path').attr('d', (d) => a(d.sr as never)).attr('fill', (d) => d.color).attr('opacity', 0.16);
  svg.append('g').attr('clip-path', `url(#${clipId})`).selectAll('path').data(layers).join('path').attr('d', (d) => a(d.sr as never)).attr('fill', (d) => d.color).attr('opacity', 0.9)
    .attr('stroke', '#0f0d17').attr('stroke-width', 1);

  // crosshair + tooltip
  const cross = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).attr('stroke', 'rgba(255,255,255,.35)').attr('stroke-dasharray', '2 3').style('display', 'none').style('pointer-events', 'none');
  const fmtW = timeFormat('%d %b %Y');
  // brush: drag to set the page range (snapped to months)
  const brush: BrushBehavior<unknown> = brushX().extent([[m.l, m.t], [W - m.r, H - m.b]]).on('end', (e) => {
    if (!e.sourceEvent) return;
    if (!e.selection) return state.ctx.setRange([prep.monthStart, prep.monthEnd]);
    const [d0, d1] = (e.selection as [number, number]).map((v) => x.invert(v));
    const toM = (d: Date) => d.getFullYear() * 12 + d.getMonth();
    state.ctx.setRange([Math.max(prep.monthStart, toM(d0)), Math.min(prep.monthEnd, toM(d1))]);
  });
  const bg: Selection<SVGGElement, unknown, null, undefined> = svg.append('g').attr('class', 'brush').call(brush);
  bg.selectAll('.selection').attr('fill', 'rgba(200,241,105,0.06)').attr('stroke', 'rgba(200,241,105,0.6)');
  svg.on('mousemove', (e) => {
    const [px] = pointer(e);
    const d = timeWeek.floor(x.invert(px));
    const row = byWeek.get(+d);
    if (!row) return;
    cross.style('display', null).attr('x1', x(d)).attr('x2', x(d));
    const total = s.idx.reduce((t, i) => t + row[i], 0);
    showTip(e, `<div class="t">Week of ${fmtW(d)}</div>` + s.idx.map((i) => tipRow(s.color(i), esc(s.label(i)), fmt(row[i]))).join('') + tipRow(null, 'Total', fmt(total)));
  }).on('mouseleave', () => { cross.style('display', 'none'); hideTip(); });

  const update = (range: [number, number]) => {
    const x0 = x(new Date(Math.floor(range[0] / 12), range[0] % 12, 1));
    const x1 = x(new Date(Math.floor((range[1] + 1) / 12), (range[1] + 1) % 12, 1));
    clipRect.attr('x', x0).attr('width', Math.max(0, x1 - x0));
    if (range[0] !== prep.monthStart || range[1] !== prep.monthEnd) bg.call(brush.move, [Math.max(m.l, x0), Math.min(W - m.r, x1)]);
    else bg.call(brush.move, null);
  };
  update(state.ctx.range);
  return update;
}

function clock(el: HTMLElement, ctx: Ctx): void {
  const { an, prep } = ctx;
  const s = seriesOf(prep);
  const W = Math.min(el.clientWidth, 400), H = W, R = W / 2 - 34, r0 = R * 0.28;
  const svg = select(el).append('svg').attr('width', el.clientWidth).attr('height', H);
  const g = svg.append('g').attr('transform', `translate(${el.clientWidth / 2},${H / 2})`);
  const people = s.idx.filter((i) => i >= 0).slice(0, 4).filter((i) => an.people[i].messages > 0);
  const shares = people.map((i) => an.people[i].hours.map((v) => v / an.people[i].messages));
  const rMax = max(shares.flat()) || 0.1;
  const r = scaleLinear().domain([0, rMax]).range([r0, R]);
  const angle = (h: number) => (h / 24) * Math.PI * 2;
  for (const t of r.ticks(3).slice(1)) g.append('circle').attr('r', r(t)).attr('fill', 'none').attr('stroke', 'rgba(255,255,255,.06)');
  for (let h = 0; h < 24; h += 3) {
    const a = angle(h) - Math.PI / 2;
    g.append('line').attr('x1', Math.cos(a) * r0).attr('y1', Math.sin(a) * r0).attr('x2', Math.cos(a) * (R + 4)).attr('y2', Math.sin(a) * (R + 4)).attr('stroke', 'rgba(255,255,255,.06)');
    g.append('text').attr('class', 'tick-label').attr('x', Math.cos(a) * (R + 18)).attr('y', Math.sin(a) * (R + 18)).attr('text-anchor', 'middle').attr('dominant-baseline', 'middle').text(hourLabel(h));
  }
  const rl = lineRadial<number>().angle((_, h) => angle(h)).radius((v) => r(v)).curve(curveCardinalClosed.tension(0.3));
  people.forEach((p, k) => {
    g.append('path').attr('d', rl(shares[k])!).attr('fill', s.color(p)).attr('fill-opacity', 0.06).attr('stroke', s.color(p)).attr('stroke-width', 2).attr('stroke-linejoin', 'round');
  });
  // centre: overall peak hour
  const total = new Array(24).fill(0);
  an.people.forEach((pv) => pv.hours.forEach((v, h) => (total[h] += v)));
  const peak = total.indexOf(Math.max(...total));
  g.append('text').attr('text-anchor', 'middle').attr('y', -2).attr('font-family', 'var(--serif)').attr('font-size', 30).attr('fill', 'var(--text)').text(hourLabel(peak));
  g.append('text').attr('text-anchor', 'middle').attr('y', 16).attr('class', 'tick-label').text('PEAK HOUR');
  // hover wedges
  for (let h = 0; h < 24; h++) {
    const a0 = angle(h - 0.5) - Math.PI / 2, a1 = angle(h + 0.5) - Math.PI / 2;
    g.append('path').attr('d', `M${Math.cos(a0) * r0},${Math.sin(a0) * r0}L${Math.cos(a0) * R},${Math.sin(a0) * R}A${R},${R} 0 0 1 ${Math.cos(a1) * R},${Math.sin(a1) * R}L${Math.cos(a1) * r0},${Math.sin(a1) * r0}Z`)
      .attr('fill', 'transparent')
      .on('mousemove', (e) => showTip(e, `<div class="t">${hourLabel(h)} – ${hourLabel((h + 1) % 24)}</div>` + people.map((p, k) => tipRow(s.color(p), esc(s.label(p)), `${(shares[k][h] * 100).toFixed(1)}%`)).join('')))
      .on('mouseleave', hideTip);
  }
}

function heatmap(el: HTMLElement, ctx: Ctx): void {
  const hw = ctx.an.hourWeek;
  const W = el.clientWidth, ml = 40, mt = 62, mr = 70, cw = (W - ml - mr) / 24, ch = Math.max(cw, 40), H = mt + ch * 7 + 28;
  const vmax = max(hw.flat()) || 1;
  const color = scaleSequentialSqrt(interpolateLab('#1b1728', '#c4b8ff')).domain([0, vmax]);
  const svg = select(el).append('svg').attr('width', W).attr('height', H);
  const cells = hw.flatMap((row, d) => row.map((v, h) => ({ v, d, h })));
  svg.selectAll('rect.cell').data(cells).join('rect').attr('class', 'cell')
    .attr('x', (c) => ml + c.h * cw + 1).attr('y', (c) => mt + c.d * ch + 1)
    .attr('width', cw - 2).attr('height', ch - 2).attr('rx', 5)
    .attr('fill', (c) => (c.v ? color(c.v) : '#14111e'))
    .on('mousemove', (e, c) => showTip(e, `<div class="t">${DAYS[c.d]} · ${hourLabel(c.h)}</div>${tipRow(null, 'Messages', fmt(c.v))}`))
    .on('mouseleave', hideTip);
  // marginal totals: by hour on top, by weekday on the right
  const byHour = Array.from({ length: 24 }, (_, h) => hw.reduce((s, row) => s + row[h], 0));
  const byDay = hw.map((row) => row.reduce((s, v) => s + v, 0));
  const yh = scaleLinear().domain([0, max(byHour) || 1]).range([0, mt - 14]);
  const xd = scaleLinear().domain([0, max(byDay) || 1]).range([0, mr - 22]);
  svg.selectAll('rect.hb').data(byHour).join('rect').attr('class', 'hb')
    .attr('x', (_, h) => ml + h * cw + 3).attr('width', cw - 6).attr('y', (v) => mt - 8 - yh(v)).attr('height', (v) => yh(v)).attr('rx', 3).attr('fill', '#9d8cff').attr('opacity', 0.75)
    .on('mousemove', (e, v) => showTip(e, `<div class="t">${hourLabel(byHour.indexOf(v))}, all week</div>${tipRow(null, 'Messages', fmt(v))}`)).on('mouseleave', hideTip);
  svg.selectAll('rect.db').data(byDay).join('rect').attr('class', 'db')
    .attr('x', ml + 24 * cw + 10).attr('y', (_, d) => mt + d * ch + ch * 0.2).attr('height', ch * 0.6).attr('width', (v) => xd(v)).attr('rx', 3).attr('fill', '#9d8cff').attr('opacity', 0.75)
    .on('mousemove', (e, v) => showTip(e, `<div class="t">${DAYS[byDay.indexOf(v)]}s</div>${tipRow(null, 'Messages', fmt(v))}`)).on('mouseleave', hideTip);
  svg.selectAll('.dl').data(DAYS).join('text').attr('class', 'tick-label').attr('x', 0).attr('y', (_, i) => mt + i * ch + ch / 2 + 3).text((d) => d);
  for (let h = 0; h < 24; h += 3) svg.append('text').attr('class', 'tick-label').attr('x', ml + h * cw + cw / 2).attr('y', H - 8).attr('text-anchor', 'middle').text(hourLabel(h));
}

function calendar(el: HTMLElement, state: MountedRhythm, cache: RhythmCache): { svg: SVGSVGElement; months: { mm: number; g: SVGGElement }[] } {
  const { prep } = state;
  const { dayCounts: counts, firstDay, lastDay, dayVmax: vmax } = cache;
  const y0 = dayToDate(firstDay).getFullYear(), y1 = dayToDate(lastDay).getFullYear();
  const W = el.clientWidth, ml = 52, cell = Math.min(19, (W - ml) / 54), rowH = cell * 7 + 34;
  const color = scaleSequentialSqrt(interpolateLab('#1d2a14', '#d6ff7a')).domain([0, vmax]);
  const svg = select(el).append('svg').attr('width', W).attr('height', (y1 - y0 + 1) * rowH);
  const fmtM = timeFormat('%b');
  const toDay = (d: Date) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
  const [r0, r1] = state.ctx.range;
  const months: { mm: number; g: SVGGElement }[] = [];

  for (let yr = y0; yr <= y1; yr++) {
    const g = svg.append('g').attr('transform', `translate(${ml},${(yr - y0) * rowH + 18})`);
    g.append('text').attr('x', -ml).attr('y', cell * 3.5).attr('font-family', 'var(--serif)').attr('font-size', 22).attr('fill', 'var(--text-2)').text(yr);
    const jan1 = new Date(yr, 0, 1);
    const col = (d: Date) => timeMonday.count(timeMonday.floor(jan1), d);
    const row = (d: Date) => (d.getDay() + 6) % 7;
    const mStarts = timeMonth.range(jan1, new Date(yr + 1, 0, 1));
    // Group rects by month so range changes only toggle 12*years opacity attributes instead of rebuilding rects
    for (const mStart of mStarts) {
      const mm = yr * 12 + mStart.getMonth();
      const days: Date[] = [];
      for (let d = new Date(mStart); d.getMonth() === mStart.getMonth(); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) days.push(d);
      const mg = g.append('g').attr('opacity', mm >= r0 && mm <= r1 ? 1 : 0.3);
      months.push({ mm, g: mg.node()! });
      mg.selectAll('rect').data(days).join('rect')
        .attr('x', (d) => col(d) * cell).attr('y', (d) => row(d) * cell)
        .attr('width', cell - 2).attr('height', cell - 2).attr('rx', 3)
        .attr('data-d', (d) => toDay(d))
        .attr('data-m', mm)
        .attr('fill', (d) => {
          const dn = toDay(d);
          if (dn < firstDay || dn > lastDay) return 'rgba(255,255,255,.015)';
          const c = counts.get(dn) ?? 0;
          return c ? color(c) : '#15121f';
        })
        .style('cursor', 'pointer');
    }
    g.selectAll('.ml').data(mStarts).join('text').attr('class', 'tick-label')
      .attr('x', (d) => col(d) * cell).attr('y', -6).text((d) => fmtM(d).toUpperCase());
  }

  // One delegated listener pair for the entire calendar instead of 3 listeners per day rect
  const svgNode = svg.node()!;
  svgNode.addEventListener('mousemove', (e) => {
    const t = e.target as SVGElement;
    if (t.tagName !== 'rect' || !t.dataset.d) return hideTip();
    const dn = +t.dataset.d;
    showTip(e, `<div class="t">${dateLabel(dayToDate(dn))}</div>${tipRow(null, 'Messages', fmt(counts.get(dn) ?? 0))}`);
  });
  svgNode.addEventListener('mouseleave', hideTip);
  svgNode.addEventListener('click', (e) => {
    const t = e.target as SVGElement;
    if (t.tagName !== 'rect' || !t.dataset.m) return;
    const mm = +t.dataset.m;
    if (mm >= prep.monthStart && mm <= prep.monthEnd) state.ctx.setRange([mm, mm]);
  });
  return { svg: svgNode, months };
}
