// One-time preprocessing of a parsed chat: per-message derived fields, tokens, people, "utterances".
// Everything range-dependent (analyze.ts, wordgraph.ts) works off this.
import type { Chat, Msg } from '../types';
import { extractEmoji, normalizeEmoji } from './emoji';
import { tokenizeMessage } from './words';

export const DAY_MS = 86_400_000;
const CALL_ACTIONS = new Set(['phone_call', 'conference_call', 'group_call']);
/** Consecutive messages by one sender closer than this are one utterance (for word co-occurrence). */
const UTTERANCE_GAP = 3 * 60_000;

// Shared with the UI so people/clusters look the same everywhere.
export const PALETTE = ['#c8f169', '#9d8cff', '#ff8a65', '#62d9e8', '#ffc15e', '#ff79c6', '#7ee0a1', '#6ea8ff', '#e9a6ff', '#f4f19c'];
export const OTHER_COLOR = '#6b6880';

export interface PMsg {
  m: Msg;
  /** person index into Prepared.people */
  p: number;
  day: number;    // days since epoch (local calendar day)
  month: number;  // year*12 + month0
  hour: number;
  wd: number;     // Mon=0
  words: number;
  tokens: string[];
  emoji: string[];
  utt: number;    // utterance index
}

export interface Person { name: string; color: string; total: number }

export interface Utterance { p: number; month: number; tokens: string[] /* unique */ }

export interface Call { ts: number; from: string; durationSec: number; month: number }

export interface Prepared {
  name: string;
  kind: Chat['kind'];
  people: Person[];
  msgs: PMsg[];
  byId: Map<number, number>; // message id -> index in msgs
  utterances: Utterance[];
  calls: Call[];
  monthStart: number;
  monthEnd: number;
}

export const dayOf = (ts: number) => {
  const d = new Date(ts);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
};

export function prepare(chat: Chat): Prepared {
  const real = chat.messages.filter((m) => !m.service && m.from);
  if (!real.length) throw new Error('This export has no messages.');

  const totals = new Map<string, number>();
  for (const m of real) totals.set(m.from, (totals.get(m.from) ?? 0) + 1);
  const people: Person[] = [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name, total], i) => ({ name, total, color: PALETTE[i] ?? OTHER_COLOR }));
  const pIdx = new Map(people.map((p, i) => [p.name, i]));

  const msgs: PMsg[] = [];
  const byId = new Map<number, number>();
  const utterances: Utterance[] = [];
  let uttTokens = new Set<string>();
  let prev: PMsg | null = null;

  const closeUtt = () => {
    if (prev) utterances[prev.utt].tokens = [...uttTokens];
  };

  for (const m of real) {
    const d = new Date(m.ts);
    const p = pIdx.get(m.from)!;
    const emoji = extractEmoji(m.text);
    if (m.stickerEmoji) {
      const e = normalizeEmoji(m.stickerEmoji);
      if (e) emoji.push(e);
    }
    const month = d.getFullYear() * 12 + d.getMonth();
    const newUtt = !prev || prev.p !== p || m.ts - prev.m.ts > UTTERANCE_GAP;
    if (newUtt) {
      closeUtt();
      uttTokens = new Set();
      utterances.push({ p, month, tokens: [] });
    }
    const { words, tokens } = tokenizeMessage(m.text, !m.forwarded); // forwarded text is not their own words
    const pm: PMsg = {
      m, p, month,
      day: Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS),
      hour: d.getHours(),
      wd: (d.getDay() + 6) % 7,
      words,
      tokens,
      emoji,
      utt: utterances.length - 1,
    };
    for (const t of pm.tokens) uttTokens.add(t);
    byId.set(m.id, msgs.length);
    msgs.push(pm);
    prev = pm;
  }
  closeUtt();

  const calls: Call[] = chat.messages
    .filter((m) => m.service && CALL_ACTIONS.has(m.service.action))
    .map((m) => {
      const d = new Date(m.ts);
      return { ts: m.ts, from: m.from, durationSec: m.service!.durationSec ?? 0, month: d.getFullYear() * 12 + d.getMonth() };
    });

  return {
    name: chat.name,
    kind: people.length === 2 ? 'dm' : chat.kind,
    people,
    msgs,
    byId,
    utterances,
    calls,
    monthStart: msgs[0].month,
    monthEnd: msgs[msgs.length - 1].month,
  };
}

/** [lo, hi) indices of msgs whose month lies in [a, b]. msgs are sorted by time so months are monotonic. */
export function sliceByMonth(msgs: { month: number }[], a: number, b: number): [number, number] {
  const lower = (x: number) => {
    let lo = 0, hi = msgs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (msgs[mid].month < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return [lower(a), lower(b + 1)];
}
