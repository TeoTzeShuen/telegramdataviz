// 04 — Language: distinctive words per person, word streams over time, top words, emoji, links, media.
import { area, axisBottom, curveBasis, scalePoint, scaleLinear, select, stack, stackOffsetWiggle, stackOrderInsideOut } from 'd3';
import { PALETTE } from '../../stats/prepare';
import type { Ctx } from '../dashboard';
import { esc, fmt, monthLabel, monthShort, pct } from '../format';
import { hideTip, showTip, tipRow } from '../tooltip';
import { head } from './charts';

const MEDIA_LABEL: Record<string, string> = {
  photo: 'Photos', video: 'Videos', video_message: 'Video notes', voice: 'Voice notes', audio: 'Audio', sticker: 'Stickers',
  gif: 'GIFs', file: 'Files', poll: 'Polls', location: 'Locations', contact: 'Contacts',
};

export function renderLanguage(el: HTMLElement, ctx: Ctx): void {
  const { prep, an } = ctx;
  const speakers = an.people.filter((p) => p.messages > 0 && p.distinctive.length).sort((a, b) => b.messages - a.messages).slice(0, 6);
  const cols = Math.min(3, Math.max(2, speakers.length));
  el.innerHTML = head('04', 'Language', `What you <em>actually say</em>`, 'Stopwords and filler are removed. Click any word to find it on the map.') + `
    <div class="grid">
      <div class="panel span-12"><div class="eyebrow">Signature words</div><h3>Words each person uses far more than everyone else</h3>
        <div class="note">Ranked by how much of a word's use is theirs (bar), with rare words pulled toward their usual share so a few lucky uses can't top the list. Right: their uses / everyone's. Hover for details.</div>
        <div class="wordcols" style="grid-template-columns:repeat(${speakers.length > 3 ? 3 : cols},1fr)">${speakers.map((pv) => {
          const p = prep.people[pv.p];
          const top = 1; // bar = share of the word's uses, on a 0–100% scale
          return `<div class="wordcol"><h4 style="color:${p.color}">${esc(p.name)}</h4><ul class="wlist">${pv.distinctive.slice(0, 10).map((w) =>
            `<li data-word="${esc(w.key)}"><i class="b" style="width:${(w.value / top) * 100}%;background:${p.color}"></i><span>${esc(w.key)}</span><span>${fmt(w.count ?? 0)} / ${fmt(w.of ?? 0)}</span></li>`).join('')}</ul></div>`;
        }).join('')}</div>
      </div>
    </div>
    <div class="grid">
      <div class="panel span-8"><div class="eyebrow">Word streams</div><h3>The top words, <em>rising and falling</em></h3><div class="chart" id="streams"></div></div>
      <div class="panel span-4"><div class="eyebrow">Most used</div><h3>Top words</h3><ol class="rank" id="topwords"></ol></div>
    </div>
    <div class="grid">
      <div class="panel span-8"><div class="eyebrow">Emoji</div><h3>${fmt(an.topEmoji.reduce((s, e) => s + e.value, 0))} emoji in the top ${an.topEmoji.length}, <em>and who sends them</em></h3><div class="emoji-grid" id="emoji"></div></div>
      <div class="panel span-4"><div class="eyebrow">Beyond words</div><h3>Media sent</h3><ol class="rank" id="media"></ol></div>
    </div>
    <div class="grid">
      <div class="panel span-6"><div class="eyebrow">Links</div><h3>Where your links go</h3><ol class="rank" id="domains"></ol></div>
      <div class="panel span-6"><div class="eyebrow">Reactions</div><h3>The reactions you leave</h3><ol class="rank" id="reacts"></ol></div>
    </div>`;

  el.querySelectorAll<HTMLElement>('[data-word]').forEach((li) => li.addEventListener('click', () => ctx.selectWord(li.dataset.word!)));
  el.querySelectorAll<HTMLElement>('.wordcol').forEach((col, ci) => {
    const pv = speakers[ci];
    const name = esc(prep.people[pv.p].name);
    col.querySelectorAll<HTMLElement>('li').forEach((li, wi) => {
      const w = pv.distinctive[wi];
      const usual = (w.count! / w.of!) / w.lift!;
      li.addEventListener('mousemove', (e) => showTip(e, `<div class="t">${esc(w.key)}</div>` +
        tipRow(prep.people[pv.p].color, `${name} says it`, `${fmt(w.count!)} of ${fmt(w.of!)} (${pct(w.count! / w.of!)})`) +
        tipRow(null, `${name}'s share of all words`, pct(usual)) +
        tipRow(null, 'Times their usual share', `${w.lift!.toFixed(1)}×`)));
      li.addEventListener('mouseleave', hideTip);
    });
  });
  streams(el.querySelector('#streams')!, ctx);

  const rank = (target: string, items: { label: string; value: number; color?: string; word?: string }[], empty: string) => {
    const box = el.querySelector<HTMLElement>(target)!;
    if (!items.length) return void (box.outerHTML = `<div class="note" style="margin-top:14px">${empty}</div>`);
    const top = items[0].value || 1;
    box.innerHTML = items.map((it) => `<li ${it.word ? `data-word="${esc(it.word)}" style="cursor:pointer"` : ''}><span>${esc(it.label)}</span><span class="num">${fmt(it.value)}</span><div class="track"><i style="width:${(it.value / top) * 100}%;${it.color ? `background:${it.color}` : ''}"></i></div></li>`).join('');
    box.querySelectorAll<HTMLElement>('[data-word]').forEach((li) => li.addEventListener('click', () => ctx.selectWord(li.dataset.word!)));
  };
  rank('#topwords', an.topWords.slice(0, 14).map((w) => ({ label: w.key, value: w.value, word: w.key })), 'No words in this range.');
  rank('#media', an.mediaByKind.map((m) => ({ label: MEDIA_LABEL[m.kind] ?? m.kind, value: m.total, color: '#62d9e8' })), 'No media in this range.');
  rank('#domains', an.domains.map((d) => ({ label: d.key, value: d.value, color: '#ff8a65' })), 'No links in this range.');
  rank('#reacts', an.reactionEmoji.map((r) => ({ label: r.key === 'custom' ? 'custom emoji' : r.key, value: r.value, color: '#ffc15e' })), 'No reactions in this range.');

  // emoji grid with per-person split
  const total = (a: number[]) => a.reduce((s, x) => s + x, 0) || 1;
  el.querySelector('#emoji')!.innerHTML = an.topEmoji.slice(0, 18).map((e) => `
    <div class="emoji-cell" data-e="${esc(e.key)}"><div class="e">${e.key}</div><div class="n">${fmt(e.value)}</div>
      <div class="split">${e.byPerson.map((c, p) => (c ? `<div style="flex:${c};background:${prep.people[p].color}"></div>` : '')).join('')}</div></div>`).join('') || '<div class="note">No emoji in this range.</div>';
  el.querySelectorAll<HTMLElement>('.emoji-cell').forEach((c) => {
    const e = an.topEmoji.find((x) => x.key === c.dataset.e)!;
    c.addEventListener('mousemove', (ev) => showTip(ev, `<div class="t">${e.key} · ${fmt(e.value)}</div>` +
      e.byPerson.map((n, p) => ({ n, p })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 6)
        .map((x) => tipRow(prep.people[x.p].color, esc(prep.people[x.p].name), `${fmt(x.n)} · ${pct(x.n / total(e.byPerson))}`)).join('')));
    c.addEventListener('mouseleave', hideTip);
  });
}

function streams(el: HTMLElement, ctx: Ctx): void {
  const { an } = ctx;
  const { words, values } = an.wordStreams;
  if (an.months.length < 3 || !words.length) {
    el.innerHTML = '<div class="note">Widen the range to three months or more to see words change over time.</div>';
    return;
  }
  const data = values.map((row, k) => {
    const o: Record<string, number> = { month: an.months[k] };
    words.forEach((w, i) => (o[w] = row[i]));
    return o;
  });
  const series = stack<Record<string, number>>().keys(words).offset(stackOffsetWiggle).order(stackOrderInsideOut)(data);
  const W = el.clientWidth, H = 440, m = { t: 10, r: 10, b: 24, l: 10 };
  const x = scalePoint<number>().domain(an.months).range([m.l, W - m.r]);
  const lo = Math.min(...series.flatMap((s) => s.map((d) => d[0]))), hi = Math.max(...series.flatMap((s) => s.map((d) => d[1])));
  const y = scaleLinear().domain([lo, hi]).range([H - m.b, m.t]);
  const svg = select(el).append('svg').attr('width', W).attr('height', H);
  const every = Math.ceil(an.months.length / (W / 70));
  svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`)
    .call(axisBottom(x).tickValues(an.months.filter((_, i) => i % every === 0)).tickFormat((k) => (+k % 12 === 0 || +k === an.months[0] ? monthLabel(+k) : monthShort(+k))).tickSize(0))
    .call((g) => g.select('.domain').remove());
  const a = area<{ 0: number; 1: number; data: Record<string, number> }>().x((d) => x(d.data.month)!).y0((d) => y(d[0])).y1((d) => y(d[1])).curve(curveBasis);
  const color = (i: number) => PALETTE[i % PALETTE.length];
  svg.append('g').selectAll('path').data(series).join('path')
    .attr('d', (d) => a(d as never)).attr('fill', (d) => color(words.indexOf(d.key))).attr('opacity', 0.82).attr('stroke', '#0f0d17').attr('stroke-width', 1.5)
    .style('cursor', 'pointer')
    .on('mousemove', function (e, d) {
      select(this).attr('opacity', 1);
      const px = e.offsetX;
      const k = an.months.reduce((best, mm) => (Math.abs(x(mm)! - px) < Math.abs(x(best)! - px) ? mm : best), an.months[0]);
      showTip(e, `<div class="t">${esc(d.key)}</div>${tipRow(color(words.indexOf(d.key)), monthLabel(k), fmt(data[k - an.months[0]][d.key]))}`);
    })
    .on('mouseleave', function () { select(this).attr('opacity', 0.82); hideTip(); })
    .on('click', (_, d) => ctx.selectWord(d.key));
  // direct labels at each stream's thickest point
  for (const s of series) {
    let best = 0;
    s.forEach((d, i) => { if (d[1] - d[0] > s[best][1] - s[best][0]) best = i; });
    const d = s[best];
    if (y(d[0]) - y(d[1]) < 13) continue;
    const xi = Math.min(Math.max(x(d.data.month)!, m.l + 30), W - m.r - 30);
    svg.append('text').attr('x', xi).attr('y', (y(d[0]) + y(d[1])) / 2).attr('text-anchor', 'middle').attr('dominant-baseline', 'middle')
      .attr('font-family', 'var(--mono)').attr('font-size', 11).attr('font-weight', 600).attr('fill', '#0c0b12').style('pointer-events', 'none').text(s.key);
  }
  el.insertAdjacentHTML('beforeend', `<div class="legend">${words.map((w, i) => `<span><i class="dot" style="background:${color(i)}"></i>${esc(w)}</span>`).join('')}</div>`);
}
