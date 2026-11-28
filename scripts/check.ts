// Dev helper: run the sample exports through parse -> prepare -> analyze -> word graph and print a summary.
// Usage: npm run check [-- <folder> ...]   (defaults to every sampleset* folder; `npm run sample` makes fake ones)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DOMParser } from 'linkedom';
import { parseExport } from '../src/parse';
import { analyze } from '../src/stats/analyze';
import { prepare } from '../src/stats/prepare';
import { buildWordGraph } from '../src/stats/wordgraph';

(globalThis as unknown as { DOMParser: unknown }).DOMParser = DOMParser;

const root = resolve(import.meta.dirname, '..');
const dirs = process.argv.slice(2).length
  ? process.argv.slice(2).map((d) => resolve(d))
  : readdirSync(root).filter((d) => d.startsWith('sampleset') && statSync(join(root, d)).isDirectory()).sort().map((d) => join(root, d));
if (!dirs.length) {
  console.log('No sampleset* folders found. Run `npm run sample` to generate fake ones.');
  process.exit(1);
}

for (const dir of dirs) {
  const files = readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile() && /\.(html|json)$/i.test(f))
    .map((f) => ({ name: f, text: async () => readFileSync(join(dir, f), 'utf8') }));
  let t = performance.now();
  const chat = await parseExport(files);
  const tParse = performance.now() - t;
  t = performance.now();
  const prep = prepare(chat);
  const tPrep = performance.now() - t;
  t = performance.now();
  const an = analyze(prep, prep.monthStart, prep.monthEnd);
  const tAn = performance.now() - t;
  t = performance.now();
  const g = buildWordGraph(prep, prep.monthStart, prep.monthEnd, { maxNodes: 220, neighbours: 4, person: null });
  const tG = performance.now() - t;
  console.log(`\n== ${chat.name} (${prep.kind}, ${chat.source}) ==`);
  console.log(`timing ms: parse ${tParse | 0}, prepare ${tPrep | 0}, analyze ${tAn | 0}, graph ${tG | 0}`);
  console.log(`messages ${an.totals.messages}, words ${an.totals.words}, utterances ${prep.utterances.length}, people ${prep.people.length}, months ${an.months.length}, calls ${an.totals.calls}`);
  console.log('people:', prep.people.slice(0, 6).map((p) => `${p.name}:${p.total}`).join(', '));
  for (const pv of an.people.slice(0, 3)) console.log(`  ${prep.people[pv.p].name}: reply ${pv.medianReplySec}s, starts ${pv.starts}, distinctive ${pv.distinctive.slice(0, 8).map((r) => r.key).join(' ')}`);
  console.log('top words:', an.topWords.slice(0, 15).map((r) => r.key).join(' '));
  console.log('top emoji:', an.topEmoji.slice(0, 10).map((r) => r.key).join(' '));
  console.log(`graph: ${g.nodes.length} nodes, ${g.links.length} links, ${g.communities} communities`);
  const byComm = new Map<number, string[]>();
  for (const n of [...g.nodes].sort((x, y) => y.count - x.count)) byComm.set(n.community, [...(byComm.get(n.community) ?? []), n.id]);
  for (const [c, ws] of [...byComm].slice(0, 8)) console.log(`  c${c} (${ws.length}): ${ws.slice(0, 10).join(' ')}`);
  console.log('moments:', JSON.stringify({ streak: an.moments.streak.days, silence: an.moments.silence.days, marathon: an.moments.marathon?.messages, busiest: an.moments.busiestDay?.count }));
}
