// 03 — People: head-to-head (DMs) or leaderboard + reply chord (groups), and share of voice over time.
import { arc, area, axisBottom, axisLeft, chord, curveMonotoneX, descending, ribbon, scaleLinear, scalePoint, select, stack, stackOffsetExpand } from 'd3';
import type { PersonView } from '../../stats/analyze';
import type { Ctx } from '../dashboard';
import { duration, esc, fmt, hourLabel, monthLabel, monthShort, pct } from '../format';
import { hideTip, showTip, tipRow } from '../tooltip';
import { head, legend, seriesOf } from './charts';

export function renderPeople(el: HTMLElement, ctx: Ctx): void {
  const { prep, an } = ctx;
  const isDm = prep.people.length === 2;
  const active = an.people.filter((p) => p.messages > 0).length;
  el.innerHTML = head('03', 'People', isDm ? `Two people, <em>side by side</em>` : `Who carries <em>the conversation</em>`,
    isDm ? 'Every habit, measured against each other. The brighter number wins the row.' : `${active} of ${prep.people.length} members spoke in this range.`) +
    (isDm
      ? `<div class="grid"><div class="panel span-12"><div class="eyebrow">Head to head</div><div class="h2h" id="h2h"></div></div></div>`
      : `<div class="grid"><div class="panel span-7"><div class="eyebrow">Leaderboard</div><h3>Everyone, ranked by messages</h3><div id="board"></div></div>
         <div class="panel span-5"><div class="eyebrow">Reply network</div><h3>Who quote-replies to whom</h3><div class="note">Ribbon width = replies in both directions. Hover for the split.</div><div class="chart" id="chord"></div></div></div>`) +
    `<div class="grid"><div class="panel span-12"><div class="eyebrow">Share of voice</div><h3>How the balance shifts <em>month by month</em></h3><div class="chart" id="share"></div>${legend(prep)}</div></div>`;
  if (isDm) headToHead(el.querySelector('#h2h')!, ctx);
  else {
    board(el.querySelector('#board')!, ctx);
    replyChord(el.querySelector('#chord')!, ctx);
  }
  shareOfVoice(el.querySelector('#share')!, ctx);
}

function headToHead(el: HTMLElement, ctx: Ctx): void {
  const { prep, an } = ctx;
  const [a, b] = an.people;
  const rows: [string, (p: PersonView) => number, (v: number) => string, boolean?][] = [
    ['Messages', (p) => p.messages, fmt],
    ['Words', (p) => p.words, fmt],
    ['Words per message', (p) => p.avgWords, (v) => v.toFixed(1)],
    ['Median reply time', (p) => p.medianReplySec ?? NaN, duration, true],
    ['Conversations started', (p) => p.starts, fmt],
    ['Triple-texts (3+ in a row)', (p) => p.doubleTexts, fmt],
    ['Late night (12–5am)', (p) => p.lateNight, fmt],
    ['Questions asked', (p) => p.questions, fmt],
    ['Quote-replies', (p) => an.replies[p.p][1 - p.p], fmt],
    ['Emoji used', (p) => p.emoji, fmt],
    ['Stickers', (p) => p.stickers, fmt],
    ['Voice & video notes', (p) => p.voice, fmt],
    ['Photos, videos & files', (p) => p.media - p.stickers - p.voice, fmt],
    ['Links shared', (p) => p.links, fmt],
    ['Reactions given', (p) => p.reactionsGiven, fmt],
    ['Reactions received', (p) => p.reactionsReceived, fmt],
  ];
  const pa = prep.people[a.p], pb = prep.people[b.p];
  let html = `<div class="h2h-head"><div class="who" style="color:${pa.color}">${esc(pa.name)}</div><div></div><div class="who" style="color:${pb.color}">${esc(pb.name)}</div></div>`;
  for (const [label, get, f, lowerWins] of rows) {
    const va = get(a), vb = get(b);
    if ((!va && !vb) || (Number.isNaN(va) && Number.isNaN(vb))) continue;
    const m = Math.max(va || 0, vb || 0) || 1;
    const aWins = lowerWins ? va < vb : va > vb;
    const tie = va === vb;
    html += `<div class="h2h-row">
      <div class="val l ${tie ? '' : aWins ? 'win' : 'lose'}">${Number.isNaN(va) ? '—' : f(va)}</div>
      <div class="bar l"><i style="width:${((va || 0) / m) * 100}%;background:${pa.color}"></i></div>
      <div class="lab">${label}</div>
      <div class="bar r"><i style="width:${((vb || 0) / m) * 100}%;background:${pb.color}"></i></div>
      <div class="val r ${tie ? '' : !aWins ? 'win' : 'lose'}">${Number.isNaN(vb) ? '—' : f(vb)}</div></div>`;
  }
  // peak hours row (not comparable as a bar)
  html += `<div class="h2h-row"><div class="val l">${hourLabel(a.peakHour)}</div><div></div><div class="lab">Peak hour</div><div></div><div class="val r">${hourLabel(b.peakHour)}</div></div>`;
  el.innerHTML = html;
}

function board(el: HTMLElement, ctx: Ctx): void {
  const { prep, an } = ctx;
  const ps = an.people.filter((p) => p.messages > 0).sort((x, y) => y.messages - x.messages);
  const top = ps[0]?.messages || 1;
  const total = an.totals.messages || 1;
  el.innerHTML = `<table class="board"><thead><tr><th>Person</th><th>Messages</th><th>Share</th><th>Words/msg</th><th>Reply</th><th>Starts</th><th>Late night</th><th>Media</th><th>Reactions got</th><th>Peak</th></tr></thead><tbody>
    ${ps.map((p) => {
      const pp = prep.people[p.p];
      return `<tr><td class="name"><i class="dot" style="background:${pp.color}"></i>${esc(pp.name)}</td>
        <td class="barcell"><div class="mini"><i style="width:${(p.messages / top) * 100}%;background:${pp.color}"></i>${fmt(p.messages)}</div></td>
        <td>${pct(p.messages / total)}</td><td>${p.avgWords.toFixed(1)}</td><td>${duration(p.medianReplySec)}</td>
        <td>${fmt(p.starts)}</td><td>${fmt(p.lateNight)}</td><td>${fmt(p.media)}</td><td>${fmt(p.reactionsReceived)}</td><td>${hourLabel(p.peakHour)}</td></tr>`;
    }).join('')}</tbody></table>`;
}

function replyChord(el: HTMLElement, ctx: Ctx): void {
  const { prep, an } = ctx;
  const idx = an.people.map((p, i) => ({ i, n: p.messages })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 8).map((x) => x.i);
  const matrix = idx.map((i) => idx.map((j) => an.replies[i][j]));
  if (!matrix.flat().some((v) => v > 0)) {
    el.innerHTML = '<div class="note">No quote-replies in this range.</div>';
    return;
  }
  const W = el.clientWidth, H = Math.min(W, 420), R = Math.min(W, H) / 2 - 40;
  const chords = chord().padAngle(0.04).sortSubgroups(descending)(matrix);
  const svg = select(el).append('svg').attr('width', W).attr('height', H);
  const g = svg.append('g').attr('transform', `translate(${W / 2},${H / 2})`);
  const col = (k: number) => prep.people[idx[k]].color;
  const name = (k: number) => esc(prep.people[idx[k]].name);
  g.append('g').selectAll('path').data(chords).join('path')
    .attr('d', ribbon<unknown, unknown>().radius(R - 6) as never)
    .attr('fill', (d) => col(d.source.index)).attr('fill-opacity', 0.55).attr('stroke', '#0f0d17').attr('stroke-width', 0.5)
    .on('mousemove', function (e, d) {
      select(this).attr('fill-opacity', 0.9);
      showTip(e, `<div class="t">Replies</div>${tipRow(col(d.source.index), `${name(d.source.index)} → ${name(d.target.index)}`, fmt(d.source.value))}${d.source.index !== d.target.index ? tipRow(col(d.target.index), `${name(d.target.index)} → ${name(d.source.index)}`, fmt(d.target.value)) : ''}`);
    })
    .on('mouseleave', function () { select(this).attr('fill-opacity', 0.55); hideTip(); });
  const groups = g.append('g').selectAll('g').data(chords.groups).join('g');
  groups.append('path').attr('d', arc<{ startAngle: number; endAngle: number }>().innerRadius(R - 4).outerRadius(R + 4).cornerRadius(3) as never).attr('fill', (d) => col(d.index));
  groups.append('text')
    .each(function (d) { (d as unknown as { a: number }).a = (d.startAngle + d.endAngle) / 2; })
    .attr('transform', (d) => {
      const a = (d.startAngle + d.endAngle) / 2;
      return `rotate(${(a * 180) / Math.PI - 90}) translate(${R + 12}) ${a > Math.PI ? 'rotate(180)' : ''}`;
    })
    .attr('text-anchor', (d) => ((d.startAngle + d.endAngle) / 2 > Math.PI ? 'end' : 'start'))
    .attr('dominant-baseline', 'middle').attr('font-size', 12).attr('fill', 'var(--text-2)')
    .text((d) => prep.people[idx[d.index]].name);
}

function shareOfVoice(el: HTMLElement, ctx: Ctx): void {
  const { prep, an } = ctx;
  if (an.months.length < 2) {
    el.innerHTML = '<div class="note">Widen the range to more than one month to see the balance shift.</div>';
    return;
  }
  const s = seriesOf(prep);
  const data = an.months.map((m, k) => {
    const o: Record<string, number> = { month: m };
    for (const i of s.idx) o[i] = 0;
    an.monthlyByPerson[k].forEach((c, p) => (o[s.key(p)] += c));
    return o;
  });
  const series = stack<Record<string, number>>().keys(s.idx.map(String)).offset(stackOffsetExpand)(data);
  const W = el.clientWidth, H = 220, m = { t: 8, r: 8, b: 24, l: 40 };
  const x = scalePoint<number>().domain(an.months).range([m.l, W - m.r]);
  const y = scaleLinear().domain([0, 1]).range([H - m.b, m.t]);
  const svg = select(el).append('svg').attr('width', W).attr('height', H);
  const every = Math.ceil(an.months.length / (W / 70));
  svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`)
    .call(axisBottom(x).tickValues(an.months.filter((_, i) => i % every === 0)).tickFormat((k) => (+k % 12 === 0 || +k === an.months[0] ? monthLabel(+k) : monthShort(+k))).tickSizeOuter(0));
  svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(axisLeft(y).ticks(4, '%').tickSize(0)).call((g) => g.select('.domain').remove());
  const a = area<{ 0: number; 1: number; data: Record<string, number> }>().x((d) => x(d.data.month)!).y0((d) => y(d[0])).y1((d) => y(d[1])).curve(curveMonotoneX);
  svg.append('g').selectAll('path').data(series).join('path').attr('d', (d) => a(d as never)).attr('fill', (_, i) => s.color(s.idx[i])).attr('opacity', 0.88).attr('stroke', '#0f0d17').attr('stroke-width', 2);
  svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(0.5)).attr('y2', y(0.5)).attr('stroke', 'rgba(255,255,255,.45)').attr('stroke-dasharray', '3 4');
  const cross = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).attr('stroke', 'rgba(255,255,255,.6)').style('display', 'none');
  svg.append('rect').attr('x', m.l).attr('width', W - m.l - m.r).attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
    .on('mousemove', (e) => {
      const px = e.offsetX;
      const k = an.months.reduce((best, mm) => (Math.abs(x(mm)! - px) < Math.abs(x(best)! - px) ? mm : best), an.months[0]);
      const row = data[k - an.months[0]];
      const tot = s.idx.reduce((t, i) => t + row[i], 0) || 1;
      cross.style('display', null).attr('x1', x(k)!).attr('x2', x(k)!);
      showTip(e, `<div class="t">${monthLabel(k)} · ${fmt(tot)} msgs</div>` + s.idx.filter((i) => row[i]).map((i) => tipRow(s.color(i), esc(s.label(i)), pct(row[i] / tot))).join(''));
    })
    .on('mouseleave', () => { cross.style('display', 'none'); hideTip(); });
}
