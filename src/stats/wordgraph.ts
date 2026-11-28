// Word co-occurrence network: words are linked when they show up in the same utterance
// (a burst of messages from one person). Edges are scored by NPMI and pruned to each word's
// strongest neighbours, then clustered with Louvain.
import Graph from 'graphology';
import louvain from 'graphology-communities-louvain';
import { sliceByMonth, type PMsg, type Prepared } from './prepare';

export interface WordNode {
  id: string;
  count: number;        // occurrences in range
  docs: number;         // utterances containing it
  byPerson: number[];   // occurrences per person
  community: number;
  degree: number;
}
export interface WordLink { source: string; target: string; count: number; npmi: number; weight: number }
export interface WordGraph { nodes: WordNode[]; links: WordLink[]; communities: number; utterances: number }

export interface GraphOptions {
  maxNodes: number;
  neighbours: number;
  person: number | null;
  /** Fixed word -> cluster ids (from the whole chat), so clusters stay put while the range changes. */
  fixed?: Map<string, number>;
}

export function buildWordGraph(prep: Prepared, a: number, b: number, opt: GraphOptions): WordGraph {
  const P = prep.people.length;
  const [lo, hi] = sliceByMonth(prep.utterances, a, b);
  const utts = prep.utterances.slice(lo, hi).filter((u) => opt.person === null || u.p === opt.person);

  // document frequency per word
  const df = new Map<string, number>();
  for (const u of utts) for (const t of u.tokens) df.set(t, (df.get(t) ?? 0) + 1);
  const minDf = Math.max(3, Math.round(utts.length / 20000));
  const vocab = [...df].filter(([, c]) => c >= minDf).sort((x, y) => y[1] - x[1]).slice(0, opt.maxNodes);
  const vIdx = new Map(vocab.map(([w], i) => [w, i]));
  const V = vocab.length;

  // pair counts in a flat upper-triangle Int32Array; `touched` preserves insertion order and skips zeros
  const pairs = new Int32Array(V * V);
  const touched: number[] = [];
  for (const u of utts) {
    const ids: number[] = [];
    for (const t of u.tokens) {
      const i = vIdx.get(t);
      if (i !== undefined) ids.push(i);
    }
    if (ids.length < 2 || ids.length > 60) continue; // very long rants link everything to everything
    ids.sort((x, y) => x - y);
    for (let x = 0; x < ids.length; x++) {
      const row = ids[x] * V;
      for (let y = x + 1; y < ids.length; y++) {
        const k = row + ids[y];
        if (pairs[k]++ === 0) touched.push(k);
      }
    }
  }

  // score edges, keep each node's top-k neighbours
  const N = utts.length || 1;
  const scored: WordLink[] = [];
  const perNode: number[][] = Array.from({ length: V }, () => []);
  for (let t = 0; t < touched.length; t++) {
    const k = touched[t];
    const c = pairs[k];
    if (c < 2) continue;
    const i = Math.floor(k / V), j = k % V;
    const pxy = c / N, px = vocab[i][1] / N, py = vocab[j][1] / N;
    const npmi = Math.log(pxy / (px * py)) / -Math.log(pxy);
    if (npmi <= 0.05) continue;
    const weight = npmi * Math.log2(1 + c);
    const idx = scored.push({ source: vocab[i][0], target: vocab[j][0], count: c, npmi, weight }) - 1;
    perNode[i].push(idx);
    perNode[j].push(idx);
  }
  const keep = new Set<number>();
  for (const list of perNode) {
    list.sort((x, y) => scored[y].weight - scored[x].weight);
    for (const e of list.slice(0, opt.neighbours)) keep.add(e);
  }
  const links = [...keep].map((e) => scored[e]);

  // per-person occurrence counts for vocab words
  const byPerson = new Map(vocab.map(([w]) => [w, new Array(P).fill(0)]));
  const [mlo, mhi] = sliceByMonth(prep.msgs, a, b);
  for (let i = mlo; i < mhi; i++) {
    const pm: PMsg = prep.msgs[i];
    if (opt.person !== null && pm.p !== opt.person) continue;
    for (const t of pm.tokens) {
      const arr = byPerson.get(t);
      if (arr) arr[pm.p]++;
    }
  }

  // communities
  const g = new Graph({ type: 'undirected' });
  for (const [w] of vocab) g.addNode(w);
  for (const l of links) g.addEdge(l.source, l.target, { weight: l.weight });
  let seed = 42; // seeded so the same range always gives the same clusters (and colours)
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const comm = V ? louvain(g, { getEdgeWeight: 'weight', resolution: 1.1, rng }) : {};
  // renumber communities by total size so the biggest get the first palette colours
  const commSize = new Map<number, number>();
  for (const [w, c] of vocab) commSize.set(comm[w], (commSize.get(comm[w]) ?? 0) + c);
  const order = [...commSize].sort((x, y) => y[1] - x[1]).map(([c]) => c);
  const remap = new Map(order.map((c, i) => [c, i]));

  let community = (w: string) => remap.get(comm[w]) ?? 0;
  if (opt.fixed) {
    // Known words keep their whole-chat cluster; a word new to this range joins the cluster its
    // strongest links point to, or gets a fresh id after the fixed ones if it has none.
    const fixed = opt.fixed;
    const fresh = Math.max(-1, ...fixed.values()) + 1;
    const assigned = new Map<string, number>();
    for (const [w] of vocab) {
      const f = fixed.get(w);
      if (f !== undefined) { assigned.set(w, f); continue; }
      const votes = new Map<number, number>();
      g.forEachEdge(w, (_e, attr, s, t) => {
        const c = fixed.get(s === w ? t : s);
        if (c !== undefined) votes.set(c, (votes.get(c) ?? 0) + (attr.weight as number));
      });
      const best = [...votes].sort((x, y) => y[1] - x[1])[0];
      assigned.set(w, best ? best[0] : fresh + (remap.get(comm[w]) ?? 0));
    }
    community = (w) => assigned.get(w)!;
  }

  const nodes: WordNode[] = vocab.map(([w, d]) => {
    const bp = byPerson.get(w)!;
    return { id: w, docs: d, byPerson: bp, count: bp.reduce((s, x) => s + x, 0), community: community(w), degree: g.degree(w) };
  });
  return { nodes, links, communities: new Set(nodes.map((n) => n.community)).size, utterances: utts.length };
}

export interface WordDetail {
  word: string;
  monthly: { month: number; byPerson: number[] }[]; // full chat span
  byPerson: number[];                              // in range
  examples: { p: number; ts: number; text: string }[];
  firstUse: { p: number; ts: number; text: string } | null;
}

/** Usage over time, who says it, and a handful of example messages for one word. */
export function wordDetail(prep: Prepared, word: string, a: number, b: number): WordDetail {
  const P = prep.people.length;
  const monthly = new Map<number, number[]>();
  const byPerson = new Array(P).fill(0);
  const hits: PMsg[] = [];
  let firstUse: PMsg | null = null;
  for (const pm of prep.msgs) {
    if (!pm.tokens.includes(word)) continue;
    firstUse ??= pm;
    let row = monthly.get(pm.month);
    if (!row) monthly.set(pm.month, (row = new Array(P).fill(0)));
    row[pm.p]++;
    if (pm.month >= a && pm.month <= b) {
      byPerson[pm.p]++;
      hits.push(pm);
    }
  }
  // examples: prefer readable lengths, spread across the range
  const good = hits.filter((pm) => pm.m.text.length >= 12 && pm.m.text.length <= 240);
  const pool = good.length >= 4 ? good : hits;
  const examples: WordDetail['examples'] = [];
  const n = Math.min(6, pool.length);
  for (let i = 0; i < n; i++) {
    const pm = pool[Math.floor(((i + 0.5) / n) * pool.length)];
    examples.push({ p: pm.p, ts: pm.m.ts, text: pm.m.text.slice(0, 280) });
  }
  const months: WordDetail['monthly'] = [];
  for (let k = prep.monthStart; k <= prep.monthEnd; k++) months.push({ month: k, byPerson: monthly.get(k) ?? new Array(P).fill(0) });
  return {
    word, monthly: months, byPerson, examples,
    firstUse: firstUse ? { p: firstUse.p, ts: firstUse.m.ts, text: firstUse.m.text.slice(0, 200) } : null,
  };
}
