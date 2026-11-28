// Dashboard shell: global state (month range, colour mode, selected word), the hero map and section rendering.
import { analyze, dayToDate, type Analysis } from '../stats/analyze';
import { sliceByMonth, type Prepared } from '../stats/prepare';
import { buildInitialWordGraph, buildWordGraph, wordDetail, type WordDetail, type WordGraph } from '../stats/wordgraph';
import { compact, dateLabel, duration, esc, fmt, monthLabel, pct } from './format';
import { renderLanguage } from './sections/language';
import { renderMoments } from './sections/moments';
import { renderPeople } from './sections/people';
import { renderRhythm } from './sections/rhythm';
import { sparkBars } from './sections/charts';
import { Scrubber } from './scrubber';
import { WordMap, type ColorMode } from './wordmap';

export interface Ctx {
  prep: Prepared;
  an: Analysis;
  range: [number, number];
  setRange: (r: [number, number]) => void;
  selectWord: (w: string | null) => void;
}

const SECTIONS = [['map', 'Map'], ['rhythm', 'Rhythm'], ['people', 'People'], ['language', 'Language'], ['moments', 'Moments']];

export interface InitialDashboard {
  an: Analysis;
  graph: WordGraph;
  clusters: Map<string, number>;
}

export function renderDashboard(root: HTMLElement, prep: Prepared, onReset: () => void, initial?: InitialDashboard): () => void {
  const state = {
    range: [prep.monthStart, prep.monthEnd] as [number, number],
    mode: 'cluster' as ColorMode,
    person: null as number | null,
    maxNodes: 220,
    selected: null as string | null,
  };
  let an = initial?.an ?? analyze(prep, ...state.range);
  let anRange: [number, number] = state.range;
  let graph: WordGraph | null = initial?.graph ?? null;
  let clusters: Map<string, number> | null = initial?.clusters ?? null;
  let useInitialGraph = !!initial;

  const isDm = prep.kind === 'dm' && prep.people.length === 2;
  const title = isDm
    ? `${esc(prep.people[0].name)} &amp; ${esc(prep.people[1].name)},`
    : `${esc(prep.name)},`;
  const subtitle = isDm ? 'in their own words.' : 'in its own words.';

  root.innerHTML = `
    <header class="topbar">
      <div class="logo">atlas</div>
      <nav class="nav">${SECTIONS.map(([id, l], i) => `<a href="#${id}" class="${i ? '' : 'active'}">${l}</a>`).join('')}</nav>
      <div class="spacer"></div>
      <span class="pill" id="range-pill"></span>
      <button class="btn-ghost" id="reset">Open another chat</button>
    </header>
    <section class="hero" id="map">
      <canvas class="stars"></canvas>
      <div class="nebula"></div>
      <div class="graph"></div>
      <div class="hero-copy">
        <div class="eyebrow">01 — Word map &nbsp;·&nbsp; <b>${esc(prep.name)}</b></div>
        <h1>${title}<em>${subtitle}</em></h1>
        <p id="hero-sub"></p>
      </div>
      <aside class="card side-card" id="side"></aside>
      <div class="map-controls">
        <div class="ctl-row"><label>Colour</label>
          <div class="seg" id="mode"><button data-m="cluster" class="on">Clusters</button><button data-m="speaker">Who says it</button></div>
        </div>
        <div class="ctl-row"><label>Voice</label>
          <select class="search" id="person"><option value="">Everyone</option>${prep.people.slice(0, 12).map((p, i) => `<option value="${i}">${esc(p.name)} only</option>`).join('')}</select>
        </div>
        <div class="ctl-row"><label>Words</label><input type="range" id="nodes" min="60" max="420" step="20" value="${state.maxNodes}"><span id="nodes-v">${state.maxNodes}</span></div>
        <div class="ctl-row"><label>Find</label><input class="search" id="find" placeholder="Search a word…" list="vocab" autocomplete="off"><datalist id="vocab"></datalist></div>
      </div>
      <div class="zoom-hint">Ctrl / ⌘ + scroll to zoom · drag to pan</div>
      <div class="zoom-btns"><button data-z="in" title="Zoom in">+</button><button data-z="out" title="Zoom out">−</button><button data-z="fit" title="Fit">⤢</button></div>
      <div class="scrubber" id="scrubber"></div>
      <div class="legend-clusters" id="clusters"></div>
    </section>
    <section class="kpis" id="kpis"></section>
    <div class="wrap">
      <section class="section" id="rhythm"></section>
      <section class="section" id="people"></section>
      <section class="section" id="language"></section>
      <section class="section" id="moments" style="border-bottom:0"></section>
    </div>
    <footer class="footer"><span>atlas · processed entirely in this tab</span><span class="spacer"></span><span>${fmt(prep.msgs.length)} messages · ${prep.people.length} people · ${monthLabel(prep.monthStart)} – ${monthLabel(prep.monthEnd)}</span></footer>`;

  const $ = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  $('#reset').addEventListener('click', onReset);

  // ---------- word map ----------
  const map = new WordMap($('.graph'), prep, (w) => selectWord(w));
  const rebuildGraph = () => {
    if (useInitialGraph && graph) {
      useInitialGraph = false;
    } else if (!clusters && state.range[0] === prep.monthStart && state.range[1] === prep.monthEnd) {
      // One pass for both the wider cluster vocabulary and the initial display graph
      const res = buildInitialWordGraph(prep, { maxNodes: state.maxNodes, clusterNodes: Math.max(400, state.maxNodes * 2), neighbours: 4, person: state.person });
      clusters = res.clusters;
      graph = res.graph;
    } else {
      if (!clusters) {
        // clusters come from the whole chat (with a wider vocabulary) so they stay put while scrubbing
        const whole = buildWordGraph(prep, prep.monthStart, prep.monthEnd, { maxNodes: Math.max(400, state.maxNodes * 2), neighbours: 4, person: state.person });
        clusters = new Map(whole.nodes.map((n) => [n.id, n.community]));
      }
      graph = buildWordGraph(prep, ...state.range, { maxNodes: state.maxNodes, neighbours: 4, person: state.person, fixed: clusters });
    }
    map.setData(graph);
    $('#vocab').innerHTML = graph.nodes.map((n) => `<option value="${esc(n.id)}">`).join('');
    renderClusters();
    const [lo, hi] = sliceByMonth(prep.msgs, ...state.range);
    $('#hero-sub').innerHTML = `${fmt(graph.nodes.length)} words and ${fmt(graph.links.length)} links from ${fmt(hi - lo)} messages, grouped into ${graph.communities} clusters. Words are linked when they're said in the same breath. Drag the months to watch it move.`;
  };

  const renderClusters = () => {
    $('#clusters').innerHTML = (state.mode === 'cluster'
      ? map.clusterInfo().map((c) => `<button class="chip" data-c="${c.c}"><i class="dot" style="background:${c.color};margin:0"></i>${esc(c.label)}</button>`)
      : isDm
        ? [`<span class="chip">${esc(prep.people[0].name)} <i style="display:inline-block;width:90px;height:6px;border-radius:6px;background:linear-gradient(90deg,${prep.people[0].color},#cfcbe0,${prep.people[1].color})"></i> ${esc(prep.people[1].name)}</span>`,
           `<span class="chip" style="cursor:default">grey = said equally by both</span>`]
        : prep.people.slice(0, 8).map((p) => `<span class="chip"><i class="dot" style="background:${p.color};margin:0"></i>${esc(p.name)}</span>`)
    ).join('');
    $('#clusters').querySelectorAll<HTMLButtonElement>('button[data-c]').forEach((b) => {
      b.addEventListener('mouseenter', () => map.highlightCommunity(+b.dataset.c!));
      b.addEventListener('mouseleave', () => map.highlightCommunity(null));
    });
  };

  $('#mode').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    state.mode = b.dataset.m as ColorMode;
    $('#mode').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    map.setMode(state.mode);
    renderClusters();
  });
  $<HTMLSelectElement>('#person').addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    state.person = v === '' ? null : +v;
    clusters = null;
    rebuildGraph();
  });
  const nodesInput = $<HTMLInputElement>('#nodes');
  nodesInput.addEventListener('input', () => ($('#nodes-v').textContent = nodesInput.value));
  nodesInput.addEventListener('change', () => {
    state.maxNodes = +nodesInput.value;
    clusters = null;
    rebuildGraph();
  });
  $<HTMLInputElement>('#find').addEventListener('change', (e) => {
    const v = (e.target as HTMLInputElement).value.trim().toLowerCase();
    if (v) selectWord(v);
  });
  root.querySelectorAll<HTMLButtonElement>('.zoom-btns button').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.z === 'fit') map.fit();
    else map.zoomBy(b.dataset.z === 'in' ? 1.4 : 1 / 1.4);
  }));

  // ---------- side card: analyst read / word detail ----------
  function selectWord(w: string | null) {
    state.selected = w;
    map.select(w && map.has(w) ? w : null);
    renderSide();
  }

  function renderSide() {
    const side = $('#side');
    if (!state.selected) {
      side.innerHTML = readCard(prep, an, map, state.range);
    } else {
      const d = wordDetail(prep, state.selected, ...state.range);
      side.innerHTML = wordCard(prep, d, state.range, map);
      const spark = side.querySelector<HTMLElement>('.spark');
      if (spark) sparkBars(spark, prep, d.monthly, state.range);
    }
    side.querySelectorAll<HTMLElement>('[data-word]').forEach((c) => c.addEventListener('click', () => selectWord(c.dataset.word!)));
    side.querySelector('.close-x')?.addEventListener('click', () => selectWord(null));
  }

  // ---------- range ----------
  let pending = 0;
  let pendingFull = false;
  const applyRange = (r: [number, number], full: boolean) => {
    state.range = r;
    pendingFull = pendingFull || full;
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      const doFull = pendingFull;
      pendingFull = false;
      rebuildGraph();
      if (doFull) {
        if (anRange[0] !== state.range[0] || anRange[1] !== state.range[1]) {
          an = analyze(prep, ...state.range);
          anRange = state.range;
        }
        renderSide();
        renderSections();
      }
    });
    $('#range-pill').innerHTML = `${monthLabel(r[0])} — ${monthLabel(r[1])}`;
  };
  const scrubber = new Scrubber($('#scrubber'), prep.monthStart, prep.monthEnd, (r) => applyRange(r, false), (r) => applyRange(r, true));
  const setRange = (r: [number, number]) => {
    scrubber.set(r);
    applyRange(r, true);
  };

  function renderSections() {
    const ctx: Ctx = { prep, an, range: state.range, setRange, selectWord: (w) => { selectWord(w); $('#map').scrollIntoView({ behavior: 'smooth' }); } };
    $('#kpis').innerHTML = kpis(prep, an);
    renderRhythm($('#rhythm'), ctx);
    renderPeople($('#people'), ctx);
    renderLanguage($('#language'), ctx);
    renderMoments($('#moments'), ctx);
  }

  // nav highlighting
  const links = [...root.querySelectorAll<HTMLAnchorElement>('.nav a')];
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) links.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#${e.target.id}`));
  }, { rootMargin: '-40% 0px -55% 0px' });
  SECTIONS.forEach(([id]) => io.observe($(`#${id}`)));

  applyRange(state.range, true);
  return () => {
    cancelAnimationFrame(pending);
    scrubber.destroy();
    map.destroy();
    io.disconnect();
    // Detach D3 section trees so an external ref to any single node cannot pin the whole dashboard closure
    for (const id of ['#rhythm', '#people', '#language', '#moments', '#side', '#clusters']) $(id).innerHTML = '';
  };
}

// ---------- cards ----------

function readCard(prep: Prepared, an: Analysis, map: WordMap, range: [number, number]): string {
  const ppl = prep.people;
  const active = an.people.filter((p) => p.messages > 0).sort((a, b) => b.messages - a.messages);
  const total = an.totals.messages || 1;
  const facts: string[] = [];
  if (active.length >= 2) {
    const [a, b] = active;
    const share = a.messages / total;
    if (prep.people.length === 2) {
      facts.push(share < 0.53
        ? `Almost dead even: <b>${esc(ppl[a.p].name)}</b> sends ${pct(share)} of messages.`
        : `<b>${esc(ppl[a.p].name)}</b> carries the chat with ${pct(share)} of messages.`);
      const longer = a.avgWords >= b.avgWords ? a : b, shorter = longer === a ? b : a;
      if (longer.avgWords > shorter.avgWords * 1.08) facts.push(`${esc(ppl[longer.p].name)} writes longer ones, ${longer.avgWords.toFixed(1)} words vs ${shorter.avgWords.toFixed(1)}.`);
      const opener = a.starts >= b.starts ? a : b;
      facts.push(`${esc(ppl[opener.p].name)} opens more conversations (${fmt(opener.starts)} vs ${fmt((opener === a ? b : a).starts)}).`);
    } else {
      const top3 = active.slice(0, 3).reduce((s, p) => s + p.messages, 0) / total;
      facts.push(`<b>${esc(ppl[a.p].name)}</b> leads with ${pct(share)} of messages; the top three send ${pct(top3)}.`);
      let best = { from: 0, to: 0, n: 0 };
      an.replies.forEach((row, i) => row.forEach((n, j) => { if (n > best.n) best = { from: i, to: j, n }; }));
      if (best.n) facts.push(`${esc(ppl[best.from].name)} replies to ${esc(ppl[best.to].name)} more than anyone (${fmt(best.n)} times).`);
    }
  }
  // trend vs the previous window of the same length
  const w = range[1] - range[0] + 1;
  if (range[0] - w >= prep.monthStart) {
    const [lo, hi] = sliceByMonth(prep.msgs, range[0] - w, range[0] - 1);
    const prev = hi - lo;
    if (prev > 0) {
      const ch = an.totals.messages / prev - 1;
      if (Math.abs(ch) > 0.05) facts.push(`Activity is ${ch > 0 ? 'up' : 'down'} <b>${pct(Math.abs(ch))}</b> on the ${w} month${w > 1 ? 's' : ''} before.`);
    }
  }
  const clusters = map.clusterInfo();
  if (clusters[0]) facts.push(`The loudest cluster is “${esc(clusters[0].label)}”.`);

  return `
    <div class="head"><span class="ico">✦</span>Analyst read<span class="muted">· ${monthLabel(range[0])} – ${monthLabel(range[1])}</span></div>
    <div class="lede">${facts.slice(0, 3).join(' ')}</div>
    <div class="chips">${an.topWords.slice(0, 6).map((w) => `<button class="chip" data-word="${esc(w.key)}">${esc(w.key)}</button>`).join('')}</div>
    <div class="hint">${facts.slice(3).join(' ') || 'Click any word on the map to trace it through the chat.'}</div>`;
}

function wordCard(prep: Prepared, d: WordDetail, range: [number, number], map: WordMap): string {
  const word = d.word;
  const total = d.byPerson.reduce((s, x) => s + x, 0);
  const ppl = prep.people;
  if (!d.firstUse) {
    return `<div class="head"><span class="ico">✦</span>Word<button class="close-x" title="Close">✕</button></div>
      <div class="word-title">${esc(word)}</div><div class="word-sub">Never said in this chat.</div>`;
  }
  const order = d.byPerson.map((c, i) => ({ c, i })).filter((x) => x.c > 0).sort((a, b) => b.c - a.c);
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?=$|[^\\p{L}\\p{N}])`, 'giu');
  const hl = (t: string) => esc(t).replace(re, '$1<mark>$2</mark>');
  const nb = map.has(word) ? map.neighbours(word).slice(0, 10) : [];
  return `
    <div class="head"><span class="ico">✦</span>Word<span class="muted">· ${monthLabel(range[0])} – ${monthLabel(range[1])}</span><button class="close-x" title="Close">✕</button></div>
    <div class="word-title">${esc(word)}</div>
    <div class="word-sub">${fmt(total)} times in range · first said by ${esc(ppl[d.firstUse.p].name)} on ${dateLabel(d.firstUse.ts)}</div>
    <div class="split">${order.map((x) => `<div style="flex:${x.c};background:${ppl[x.i].color}"></div>`).join('')}</div>
    <div class="split-legend">${order.slice(0, 6).map((x) => `<span><i class="dot" style="background:${ppl[x.i].color}"></i>${esc(ppl[x.i].name)} ${pct(x.c / (total || 1))}</span>`).join('')}</div>
    <div class="eyebrow sub-label">Over time</div>
    <div class="spark"></div>
    ${nb.length ? `<div class="eyebrow sub-label">Said in the same breath as</div><div class="chips">${nb.map((w) => `<button class="chip" data-word="${esc(w)}">${esc(w)}</button>`).join('')}</div>` : ''}
    <div class="eyebrow sub-label">In context</div>
    <ul class="examples">${d.examples.map((x) => `<li style="--c:${ppl[x.p].color}">${hl(x.text)}<span class="meta">${esc(ppl[x.p].name)} · ${dateLabel(x.ts)}</span></li>`).join('')}</ul>`;
}

function kpis(prep: Prepared, an: Analysis): string {
  const t = an.totals;
  const active = an.people.filter((p) => p.messages > 0);
  const replies = active.filter((p) => p.medianReplySec !== null).sort((a, b) => a.medianReplySec! - b.medianReplySec!);
  const avgWords = t.messages ? t.words / t.messages : 0;
  const tiles: [string, string, string][] = [
    ['Messages', fmt(t.messages), `<b>${fmt(t.activeDays ? t.messages / t.activeDays : 0)}</b> a day when you talk`],
    ['Words', compact(t.words), `${avgWords.toFixed(1)} per message`],
    ['Active days', `${fmt(t.activeDays)}<small>/${fmt(t.spanDays)}</small>`, `<b>${pct(t.spanDays ? t.activeDays / t.spanDays : 0)}</b> of days had a message`],
    ['Longest streak', `${fmt(an.moments.streak.days)}<small>days</small>`, an.moments.streak.days ? `${dateLabel(dayToDate(an.moments.streak.start), false)} – ${dateLabel(dayToDate(an.moments.streak.end))}` : '—'],
    ['Median reply', duration(replies[0]?.medianReplySec ?? null),
      replies.slice(0, 2).map((p) => `${esc(prep.people[p.p].name)} ${duration(p.medianReplySec)}`).join(' · ') || '—'],
    t.calls
      ? ['Calls', fmt(t.calls), `<b>${duration(t.callSeconds)}</b> on the phone`]
      : ['Media', fmt(t.media), an.mediaByKind[0] ? `mostly ${an.mediaByKind[0].kind.replace('_', ' ')}s` : '—'],
  ];
  return tiles.map(([l, v, s]) => `<div class="kpi"><div class="eyebrow">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`).join('');
}

