// Everything the dashboard shows for a month range [a, b] (inclusive month indices).
import type { MediaKind } from '../types';
import { DAY_MS, sliceByMonth, type PMsg, type Prepared } from './prepare';

const SIX_HOURS = 6 * 3600_000;
const SESSION_GAP = 30 * 60_000;

export interface Ranked {
  key: string;
  value: number;
  /** signature words only: their uses, everyone's uses, and how many times their usual share that is */
  count?: number;
  of?: number;
  lift?: number;
}
export interface MsgRef { p: number; text: string; ts: number; extra?: string }

export interface PersonView {
  p: number;
  messages: number;
  words: number;
  avgWords: number;        // per text message
  medianReplySec: number | null;
  starts: number;          // first message after a 6h silence
  doubleTexts: number;     // runs of 3+ in a row
  lateNight: number;       // 00:00-04:59
  media: number;
  stickers: number;
  voice: number;
  links: number;
  emoji: number;
  questions: number;
  reactionsGiven: number;
  reactionsReceived: number;
  hours: number[];         // 24
  peakHour: number;
  distinctive: Ranked[];   // words they use unusually often vs everyone else (z-scores)
  topWords: Ranked[];
  topEmoji: Ranked[];
}

export interface Analysis {
  range: [number, number];
  months: number[];
  totals: { messages: number; words: number; media: number; links: number; reactions: number; activeDays: number; spanDays: number; calls: number; callSeconds: number };
  people: PersonView[];                       // index = person index, people with 0 messages included
  byDay: Map<number, number>;
  hourWeek: number[][];                       // [weekday][hour]
  monthlyByPerson: number[][];                // [monthOffset][person]
  replies: number[][];                        // [from][to]
  topWords: Ranked[];
  wordStreams: { words: string[]; values: number[][] }; // [monthOffset][wordIdx]
  topEmoji: { key: string; value: number; byPerson: number[] }[];
  reactionEmoji: Ranked[];
  domains: Ranked[];
  mediaByKind: { kind: MediaKind; byPerson: number[]; total: number }[];
  moments: {
    first: MsgRef | null;
    busiestDay: { day: number; count: number; samples: MsgRef[] } | null;
    streak: { days: number; start: number; end: number };
    silence: { days: number; start: number; end: number };
    mostReacted: (MsgRef & { reactions: number }) | null;
    longestMessage: (MsgRef & { words: number }) | null;
    marathon: { start: number; end: number; messages: number } | null;
    longestCall: { ts: number; from: string; durationSec: number } | null;
  };
}

const bumpArr = (m: Map<string, number[]>, k: string, p: number, n: number) => {
  let a = m.get(k);
  if (!a) m.set(k, (a = new Array(n).fill(0)));
  a[p]++;
};
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
const topOf = (m: Map<string, number>, n: number): Ranked[] =>
  [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n).map(([key, value]) => ({ key, value }));

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function domainOf(link: string): string | null {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(link) ? link : 'http://' + link);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.hostname.toLowerCase().replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

const ref = (pm: PMsg, max = 260): MsgRef => ({
  p: pm.p,
  ts: pm.m.ts,
  text: pm.m.text.length > max ? pm.m.text.slice(0, max - 1).trimEnd() + '…' : pm.m.text || (pm.m.media ? `[${pm.m.media.replace('_', ' ')}]` : ''),
});

/**
 * Words person p uses unusually often compared with everyone else, ranked by the share of the word's
 * uses that are theirs. Rare words are pulled toward the person's usual share (a Bayesian average with
 * PRIOR pseudo-uses), so 6 out of 6 can't beat 249 out of 251. Only words clearly above their usual
 * share are kept.
 */
const PRIOR = 10;
function distinctiveWords(words: Map<string, number[]>, p: number, limit: number): Ranked[] {
  let ni = 0, nAll = 0;
  for (const c of words.values()) {
    ni += c[p];
    nAll += sum(c);
  }
  if (!ni || ni === nAll) return [];
  const usual = ni / nAll;
  const out: Ranked[] = [];
  for (const [w, c] of words) {
    const yi = c[p];
    if (yi < 4) continue;
    const yall = sum(c);
    const share = (yi + PRIOR * usual) / (yall + PRIOR);
    const lift = yi / yall / usual;
    if (lift >= 1.25 && share > usual) out.push({ key: w, value: share, count: yi, of: yall, lift });
  }
  return out.sort((a, b) => b.value - a.value || b.count! - a.count!).slice(0, limit);
}

export function analyze(prep: Prepared, a: number, b: number): Analysis {
  const P = prep.people.length;
  const [lo, hi] = sliceByMonth(prep.msgs, a, b);
  const slice = prep.msgs.slice(lo, hi);
  const months: number[] = [];
  for (let k = a; k <= b; k++) months.push(k);

  const acc = prep.people.map((_, p) => ({
    p, messages: 0, words: 0, textMsgs: 0, gaps: [] as number[], starts: 0, doubleTexts: 0, lateNight: 0,
    media: 0, stickers: 0, voice: 0, links: 0, emoji: 0, questions: 0, reactionsGiven: 0, reactionsReceived: 0,
    hours: new Array(24).fill(0),
  }));
  const nameIdx = new Map(prep.people.map((x, i) => [x.name.toLowerCase(), i]));
  const byDay = new Map<number, number>();
  const hourWeek = Array.from({ length: 7 }, () => new Array(24).fill(0));
  const monthlyByPerson = months.map(() => new Array(P).fill(0));
  const replies = Array.from({ length: P }, () => new Array(P).fill(0));
  const words = new Map<string, number[]>();
  const emoji = new Map<string, number[]>();
  const reactionEmoji = new Map<string, number>();
  const domains = new Map<string, number>();
  const media = new Map<string, number[]>();
  const totals = { messages: slice.length, words: 0, media: 0, links: 0, reactions: 0 };

  let mostReacted: Analysis['moments']['mostReacted'] = null;
  let longest: Analysis['moments']['longestMessage'] = null;
  let marathon: Analysis['moments']['marathon'] = null;
  let sessStart = 0, sessCount = 0;
  let prev: PMsg | null = null;
  let run = 0;

  for (const pm of slice) {
    const x = acc[pm.p];
    const m = pm.m;
    x.messages++;
    x.words += pm.words;
    totals.words += pm.words;
    if (pm.words) x.textMsgs++;
    x.hours[pm.hour]++;
    if (pm.hour < 5) x.lateNight++;
    if (m.text.includes('?')) x.questions++;
    byDay.set(pm.day, (byDay.get(pm.day) ?? 0) + 1);
    hourWeek[pm.wd][pm.hour]++;
    monthlyByPerson[pm.month - a][pm.p]++;
    for (const t of pm.tokens) bumpArr(words, t, pm.p, P);
    for (const e of pm.emoji) bumpArr(emoji, e, pm.p, P);
    x.emoji += pm.emoji.length;

    if (m.media) {
      x.media++;
      totals.media++;
      bumpArr(media, m.media, pm.p, P);
      if (m.media === 'sticker') x.stickers++;
      if (m.media === 'voice' || m.media === 'video_message') x.voice++;
    }
    if (m.links) {
      x.links += m.links.length;
      totals.links += m.links.length;
      for (const l of m.links) {
        const d = domainOf(l);
        if (d) domains.set(d, (domains.get(d) ?? 0) + 1);
      }
    }
    if (m.reactions) {
      let n = 0;
      for (const r of m.reactions) {
        n += r.count;
        reactionEmoji.set(r.emoji, (reactionEmoji.get(r.emoji) ?? 0) + r.count);
        for (const who of r.from) {
          const gi = nameIdx.get(who.toLowerCase());
          if (gi !== undefined) acc[gi].reactionsGiven++;
        }
      }
      x.reactionsReceived += n;
      totals.reactions += n;
      if (n > 0 && (!mostReacted || n > mostReacted.reactions)) mostReacted = { ...ref(pm), reactions: n };
    }
    if (m.replyTo != null) {
      const ti = prep.byId.get(m.replyTo);
      if (ti !== undefined && prep.msgs[ti].p !== pm.p) replies[pm.p][prep.msgs[ti].p]++;
    }
    if (!m.forwarded && pm.words > (longest?.words ?? 0)) longest = { ...ref(pm, 600), words: pm.words };

    // sequence stats
    if (!prev || m.ts - prev.m.ts >= SIX_HOURS) x.starts++;
    if (prev && prev.p === pm.p) {
      if (++run === 3) x.doubleTexts++;
    } else {
      run = 1;
      if (prev && m.ts - prev.m.ts <= SIX_HOURS) x.gaps.push((m.ts - prev.m.ts) / 1000);
    }
    if (!prev || m.ts - prev.m.ts > SESSION_GAP) {
      sessStart = m.ts;
      sessCount = 0;
    }
    sessCount++;
    if (!marathon || sessCount > marathon.messages) marathon = { start: sessStart, end: m.ts, messages: sessCount };
    prev = pm;
  }

  // calendar stats
  const days = [...byDay.keys()].sort((p, q) => p - q);
  let streak = { days: 0, start: 0, end: 0 };
  let silence = { days: 0, start: 0, end: 0 };
  let runStart = days[0] ?? 0;
  let busiest: { day: number; count: number } | null = null;
  for (let i = 0; i < days.length; i++) {
    const c = byDay.get(days[i])!;
    if (!busiest || c > busiest.count) busiest = { day: days[i], count: c };
    if (i > 0 && days[i] !== days[i - 1] + 1) {
      const gap = days[i] - days[i - 1] - 1;
      if (gap > silence.days) silence = { days: gap, start: days[i - 1] + 1, end: days[i] - 1 };
      runStart = days[i];
    }
    if (days[i] - runStart + 1 > streak.days) streak = { days: days[i] - runStart + 1, start: runStart, end: days[i] };
  }
  let busiestDay: Analysis['moments']['busiestDay'] = null;
  if (busiest) {
    const samples = slice.filter((pm) => pm.day === busiest!.day && pm.words >= 4 && !pm.m.forwarded)
      .sort((p, q) => q.words - p.words).slice(0, 3).sort((p, q) => p.m.ts - q.m.ts).map((pm) => ref(pm, 160));
    busiestDay = { ...busiest, samples };
  }

  const people: PersonView[] = acc.map((x) => {
    let peak = 0;
    for (let h = 1; h < 24; h++) if (x.hours[h] > x.hours[peak]) peak = h;
    const pw = new Map<string, number>();
    const pe = new Map<string, number>();
    for (const [w, c] of words) if (c[x.p]) pw.set(w, c[x.p]);
    for (const [e, c] of emoji) if (c[x.p]) pe.set(e, c[x.p]);
    return {
      p: x.p, messages: x.messages, words: x.words, avgWords: x.textMsgs ? x.words / x.textMsgs : 0,
      medianReplySec: median(x.gaps), starts: x.starts, doubleTexts: x.doubleTexts, lateNight: x.lateNight,
      media: x.media, stickers: x.stickers, voice: x.voice, links: x.links, emoji: x.emoji, questions: x.questions,
      reactionsGiven: x.reactionsGiven, reactionsReceived: x.reactionsReceived, hours: x.hours, peakHour: peak,
      distinctive: P > 1 ? distinctiveWords(words, x.p, 14) : [],
      topWords: topOf(pw, 12), topEmoji: topOf(pe, 6),
    };
  });

  const wordTotals = new Map([...words].map(([w, c]) => [w, sum(c)]));
  const topWords = topOf(wordTotals, 60);

  // monthly series for the top words
  const streamWords = topWords.slice(0, 8).map((r) => r.key);
  const streamIdx = new Map(streamWords.map((w, i) => [w, i]));
  const streamVals = months.map(() => new Array(streamWords.length).fill(0));
  for (const pm of slice) for (const t of pm.tokens) {
    const i = streamIdx.get(t);
    if (i !== undefined) streamVals[pm.month - a][i]++;
  }

  const calls = prep.calls.filter((c) => c.month >= a && c.month <= b);
  const longestCall = calls.reduce<Analysis['moments']['longestCall']>((best, c) => (c.durationSec > (best?.durationSec ?? 0) ? c : best), null);

  return {
    range: [a, b],
    months,
    totals: {
      ...totals,
      activeDays: days.length,
      spanDays: days.length ? days[days.length - 1] - days[0] + 1 : 0,
      calls: calls.length,
      callSeconds: sum(calls.map((c) => c.durationSec)),
    },
    people,
    byDay,
    hourWeek,
    monthlyByPerson,
    replies,
    topWords,
    wordStreams: { words: streamWords, values: streamVals },
    topEmoji: [...emoji].map(([key, byPerson]) => ({ key, byPerson, value: sum(byPerson) }))
      .sort((p, q) => q.value - p.value).slice(0, 24),
    reactionEmoji: topOf(reactionEmoji, 10),
    domains: topOf(domains, 10),
    mediaByKind: [...media].map(([kind, byPerson]) => ({ kind: kind as MediaKind, byPerson, total: sum(byPerson) }))
      .sort((p, q) => q.total - p.total),
    moments: {
      first: slice[0] ? ref(slice[0]) : null,
      busiestDay,
      streak,
      silence,
      mostReacted,
      longestMessage: longest,
      marathon,
      longestCall: longestCall && longestCall.durationSec > 0 ? longestCall : null,
    },
  };
}

export const dayToDate = (day: number) => {
  const d = new Date(day * DAY_MS);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};
