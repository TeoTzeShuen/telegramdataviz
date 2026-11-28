// 02 — Rhythm: weekly timeline (with range brush), 24h clock, hour × weekday heatmap, calendar.
import {
  area, axisBottom, axisLeft, brushX, curveCardinalClosed, curveMonotoneX, interpolateLab, lineRadial, max, pointer,
  scaleLinear, scaleSequentialSqrt, scaleTime, select, stack, timeMonday, timeMonth, timeWeek, timeFormat,
} from 'd3';
import { dayToDate } from '../../stats/analyze';
import type { Ctx } from '../dashboard';
import { dateLabel, esc, fmt, hourLabel, monthLabel } from '../format';
import { hideTip, showTip, tipRow } from '../tooltip';
import { head, legend, seriesOf } from './charts';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function renderRhythm(el: HTMLElement, ctx: Ctx): void {
  const { an, prep } = ctx;
  const peak = an.hourWeek.flatMap((row, d) => row.map((v, h) => ({ v, d, h }))).sort((a, b) => b.v - a.v)[0];
  el.innerHTML = head('02', 'Rhythm', `When the chat <em>comes alive</em>`,
    peak?.v ? `The busiest hour of the week is <b>${DAYS[peak.d]} ${hourLabel(peak.h)}</b>. Brush the timeline to change the range for the whole page.` : '') + `
    <div class="grid">
      <div class="panel span-12"><div class="eyebrow">Messages per week</div><h3>${fmt(an.totals.messages)} messages <em>between ${monthLabel(ctx.range[0])} and ${monthLabel(ctx.range[1])}</em></h3>
        <div class="chart" id="timeline"></div>${legend(prep)}</div>
    </div>
    <div class="grid">
      <div class="panel span-4"><div class="eyebrow">The clock</div><h3>Share of each person's messages by hour</h3><div class="chart" id="clock"></div>${legend(prep)}</div>
      <div class="panel span-8"><div class="eyebrow">Hour × weekday</div><h3>The weekly pulse</h3><div class="chart" id="heat"></div></div>
    </div>
    <div class="grid">
      <div class="panel span-12"><div class="eyebrow">Every day</div><h3>The calendar <em>· click a month to zoom into it</em></h3><div class="chart" id="cal"></div></div>
    </div>`;
  timeline(el.querySelector('#timeline')!, ctx);
  clock(el.querySelector('#clock')!, ctx);
  heatmap(el.querySelector('#heat')!, ctx);
  calendar(el.querySelector('#cal')!, ctx);
}

function timeline(el: HTMLElement, ctx: Ctx): void {
  const { prep } = ctx;
  const s = seriesOf(prep);
  const W = el.clientWidth, H = 250, m = { t: 10, r: 8, b: 26, l: 40 };
  // weekly bins over the full chat
  const weeks = new Map<number, Map<number, number>>();
  for (const pm of prep.msgs) {
    const wk = +timeWeek.floor(new Date(pm.m.ts));
    let row = weeks.get(wk);
    if (!row) weeks.set(wk, (row = new Map()));
    const k = s.key(pm.p);
    row.set(k, (row.get(k) ?? 0) + 1);
  }
  const start = timeWeek.floor(new Date(prep.msgs[0].m.ts)), end = timeWeek.floor(new Date(prep.msgs[prep.msgs.length - 1].m.ts));
  const data = timeWeek.range(start, timeWeek.offset(end, 1)).map((d) => {
    const row = weeks.get(+d);
    const o: Record<string, number> & { date: number } = { date: +d } as never;
    for (const i of s.idx) o[i] = row?.get(i) ?? 0;
    return o;
  });
  const series = stack<Record<string, number>>().keys(s.idx.map(String))(data);
  const x = scaleTime().domain([start, end]).range([m.l, W - m.r]);
  const y = scaleLinear().domain([0, max(series[series.length - 1], (d) => d[1]) || 1]).nice().range([H - m.b, m.t]);
  const svg = select(el).append('svg').attr('width', W).attr('height', H);
  svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`).call(axisBottom(x).ticks(timeMonth.every(Math.max(1, Math.ceil(timeMonth.count(start, end) / (W / 80))))!).tickFormat((d) => { const dt = d as Date; return dt.getMonth() === 0 ? String(dt.getFullYear()) : timeFormat('%b')(dt); }).tickSizeOuter(0));
  svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(axisLeft(y).ticks(4).tickSize(-(W - m.l - m.r))).call((g) => g.select('.domain').remove()).call((g) => g.selectAll('.tick line').attr('class', 'grid-line'));
  const a = area<{ 0: number; 1: number; data: Record<string, number> }>().x((d) => x(d.data.date)).y0((d) => y(d[0])).y1((d) => y(d[1])).curve(curveMonotoneX);
  const x0 = x(new Date(Math.floor(ctx.range[0] / 12), ctx.range[0] % 12, 1));
  const x1 = x(new Date(Math.floor((ctx.range[1] + 1) / 12), (ctx.range[1] + 1) % 12, 1));
  const clipId = `tl-clip-${Math.random().toString(36).slice(2)}`;
  svg.append('clipPath').attr('id', clipId).append('rect').attr('x', x0).attr('width', Math.max(0, x1 - x0)).attr('y', 0).attr('height', H);
  const layers = series.map((sr, i) => ({ sr, color: s.color(s.idx[i]) }));
  svg.append('g').selectAll('path').data(layers).join('path').attr('d', (d) => a(d.sr as never)).attr('fill', (d) => d.color).attr('opacity', 0.16);
  svg.append('g').attr('clip-path', `url(#${clipId})`).selectAll('path').data(layers).join('path').attr('d', (d) => a(d.sr as never)).attr('fill', (d) => d.color).attr('opacity', 0.9)
    .attr('stroke', '#0f0d17').attr('stroke-width', 1);

  // crosshair + tooltip
  const cross = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).attr('stroke', 'rgba(255,255,255,.35)').attr('stroke-dasharray', '2 3').style('display', 'none').style('pointer-events', 'none');
  const fmtW = timeFormat('%d %b %Y');
  // brush: drag to set the page range (snapped to months)
  const brush = brushX().extent([[m.l, m.t], [W - m.r, H - m.b]]).on('end', (e) => {
    if (!e.sourceEvent) return;
    if (!e.selection) return ctx.setRange([prep.monthStart, prep.monthEnd]);
    const [d0, d1] = (e.selection as [number, number]).map((v) => x.invert(v));
    const toM = (d: Date) => d.getFullYear() * 12 + d.getMonth();
    ctx.setRange([Math.max(prep.monthStart, toM(d0)), Math.min(prep.monthEnd, toM(d1))]);
  });
  const bg = svg.append('g').attr('class', 'brush').call(brush);
  bg.selectAll('.selection').attr('fill', 'rgba(200,241,105,0.06)').attr('stroke', 'rgba(200,241,105,0.6)');
  if (ctx.range[0] !== prep.monthStart || ctx.range[1] !== prep.monthEnd) bg.call(brush.move, [Math.max(m.l, x0), Math.min(W - m.r, x1)]);
  svg.on('mousemove', (e) => {
    const [px] = pointer(e);
    const d = timeWeek.floor(x.invert(px));
    const row = data.find((r) => r.date === +d);
    if (!row) return;
    cross.style('display', null).attr('x1', x(d)).attr('x2', x(d));
    const total = s.idx.reduce((t, i) => t + row[i], 0);
    showTip(e, `<div class="t">Week of ${fmtW(d)}</div>` + s.idx.map((i) => tipRow(s.color(i), esc(s.label(i)), fmt(row[i]))).join('') + tipRow(null, 'Total', fmt(total)));
  }).on('mouseleave', () => { cross.style('display', 'none'); hideTip(); });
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

function calendar(el: HTMLElement, ctx: Ctx): void {
  const { prep } = ctx;
  // counts over the whole chat, so the calendar shows context outside the selected range
  const counts = new Map<number, number>();
  for (const pm of prep.msgs) counts.set(pm.day, (counts.get(pm.day) ?? 0) + 1);
  const firstDay = prep.msgs[0].day, lastDay = prep.msgs[prep.msgs.length - 1].day;
  const y0 = dayToDate(firstDay).getFullYear(), y1 = dayToDate(lastDay).getFullYear();
  const W = el.clientWidth, ml = 52, cell = Math.min(19, (W - ml) / 54), rowH = cell * 7 + 34;
  const vmax = max([...counts.values()]) || 1;
  const color = scaleSequentialSqrt(interpolateLab('#1d2a14', '#d6ff7a')).domain([0, vmax]);
  const svg = select(el).append('svg').attr('width', W).attr('height', (y1 - y0 + 1) * rowH);
  const fmtM = timeFormat('%b');
  const toDay = (d: Date) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
  const inRange = (d: Date) => {
    const mm = d.getFullYear() * 12 + d.getMonth();
    return mm >= ctx.range[0] && mm <= ctx.range[1];
  };
  for (let yr = y0; yr <= y1; yr++) {
    const g = svg.append('g').attr('transform', `translate(${ml},${(yr - y0) * rowH + 18})`);
    g.append('text').attr('x', -ml).attr('y', cell * 3.5).attr('font-family', 'var(--serif)').attr('font-size', 22).attr('fill', 'var(--text-2)').text(yr);
    const jan1 = new Date(yr, 0, 1);
    const days = timeMonth.range(jan1, new Date(yr + 1, 0, 1)).flatMap((mStart) => {
      const out: Date[] = [];
      for (let d = new Date(mStart); d.getMonth() === mStart.getMonth(); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) out.push(d);
      return out;
    });
    const col = (d: Date) => timeMonday.count(timeMonday.floor(jan1), d);
    const row = (d: Date) => (d.getDay() + 6) % 7;
    g.selectAll('rect').data(days).join('rect')
      .attr('x', (d) => col(d) * cell).attr('y', (d) => row(d) * cell)
      .attr('width', cell - 2).attr('height', cell - 2).attr('rx', 3)
      .attr('fill', (d) => {
        const dn = toDay(d);
        if (dn < firstDay || dn > lastDay) return 'rgba(255,255,255,.015)';
        const c = counts.get(dn) ?? 0;
        return c ? color(c) : '#15121f';
      })
      .attr('opacity', (d) => (inRange(d) ? 1 : 0.3))
      .style('cursor', 'pointer')
      .on('mousemove', (e, d) => showTip(e, `<div class="t">${dateLabel(d)}</div>${tipRow(null, 'Messages', fmt(counts.get(toDay(d)) ?? 0))}`))
      .on('mouseleave', hideTip)
      .on('click', (_, d) => {
        const mm = d.getFullYear() * 12 + d.getMonth();
        if (mm >= prep.monthStart && mm <= prep.monthEnd) ctx.setRange([mm, mm]);
      });
    g.selectAll('.ml').data(timeMonth.range(jan1, new Date(yr + 1, 0, 1))).join('text').attr('class', 'tick-label')
      .attr('x', (d) => col(d) * cell).attr('y', -6).text((d) => fmtM(d).toUpperCase());
  }
}
