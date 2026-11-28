// Generate fake Telegram exports for demos and tests: everything here is invented, nothing comes from a real chat.
// Usage: npm run sample   ->  sampleset-demo-dm/result.json (2-person DM, JSON) and
//                             sampleset-demo-group/messages*.html (6-person group, HTML)
// Deterministic (seeded), so `npm run check` output is stable across machines.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

// ---------- seeded randomness ----------
let seed = 20250301;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T>(a: readonly T[]): T => a[Math.floor(rand() * a.length)];
const chance = (p: number) => rand() < p;
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
const zipf = <T>(a: readonly T[]): T => a[Math.floor(Math.pow(rand(), 2.2) * a.length)]; // first items far more common
const weighted = <T>(items: readonly T[], w: readonly number[]): T => {
  let r = rand() * w.reduce((s, x) => s + x, 0);
  for (let i = 0; i < items.length; i++) if ((r -= w[i]) <= 0) return items[i];
  return items[items.length - 1];
};

// ---------- vocabulary ----------
// Words in a topic are said together, so each topic becomes a cluster on the map.
const TOPICS: Record<string, string[]> = {
  food: ['ramen', 'dumplings', 'brunch', 'noodles', 'curry', 'dessert', 'bakery', 'coffee', 'matcha', 'pizza', 'sushi', 'recipe', 'spicy', 'hungry'],
  travel: ['flight', 'hostel', 'passport', 'beach', 'itinerary', 'train', 'luggage', 'island', 'booking', 'airport', 'sunset', 'visa', 'museum', 'trip'],
  work: ['deadline', 'meeting', 'manager', 'slides', 'client', 'report', 'promotion', 'project', 'email', 'interview', 'salary', 'overtime', 'office', 'boss'],
  study: ['exam', 'lecture', 'essay', 'library', 'professor', 'assignment', 'quiz', 'notes', 'thesis', 'grades', 'revision', 'tutorial', 'campus', 'semester'],
  games: ['raid', 'ranked', 'controller', 'patch', 'quest', 'server', 'loot', 'stream', 'level', 'squad', 'console', 'lobby', 'respawn', 'match'],
  fitness: ['gym', 'run', 'marathon', 'stretch', 'protein', 'squat', 'yoga', 'cardio', 'sore', 'trainer', 'swim', 'steps', 'legs', 'workout'],
  music: ['concert', 'playlist', 'album', 'tickets', 'guitar', 'festival', 'vinyl', 'lyrics', 'band', 'chorus', 'gig', 'setlist', 'song', 'speakers'],
  home: ['rent', 'laundry', 'landlord', 'plants', 'couch', 'groceries', 'dishes', 'aircon', 'cat', 'vacuum', 'furniture', 'neighbour', 'kitchen', 'room'],
  movies: ['trailer', 'episode', 'season', 'cinema', 'spoilers', 'plot', 'finale', 'popcorn', 'sequel', 'director', 'anime', 'binge', 'series', 'ending'],
  pets: ['puppy', 'vet', 'leash', 'kitten', 'treats', 'walkies', 'fur', 'adopt', 'shelter', 'paws', 'collar', 'grooming', 'hamster', 'zoomies'],
  tech: ['laptop', 'charger', 'update', 'wifi', 'keyboard', 'battery', 'screen', 'backup', 'password', 'router', 'bluetooth', 'headphones', 'monitor', 'app'],
  weather: ['rain', 'umbrella', 'humid', 'thunderstorm', 'sunny', 'forecast', 'heatwave', 'drizzle', 'windy', 'jacket', 'sweaty', 'monsoon', 'breeze', 'flood'],
  shopping: ['sale', 'discount', 'cart', 'delivery', 'refund', 'sneakers', 'mall', 'voucher', 'parcel', 'checkout', 'hoodie', 'thrift', 'receipt', 'coupon'],
};
const TOPIC_NAMES = Object.keys(TOPICS);
const GLUE = ['i', 'the', 'so', 'we', 'it', 'to', 'and', 'that', 'is', 'just', 'you', 'a', 'for', 'was', 'this', 'my', 'like', 'but'];
const WHEN = ['tmr', 'later', 'today', 'tonight', 'weekend', 'soon'];
const VERBS = ['want', 'need', 'think', 'saw', 'got', 'love', 'hate', 'try', 'check', 'bring', 'finish', 'book', 'watch', 'cancel', 'plan'];
const FILLER = ['haha', 'hahaha', 'lol', 'okay', 'ahh', 'hmm', 'yeah', 'noo'];
const REACTIONS = ['❤', '😂', '👍', '🔥', '😭', '👀'];
const DOMAINS = ['https://www.youtube.com/watch?v=', 'https://open.spotify.com/track/', 'https://www.instagram.com/p/', 'https://maps.google.com/?q=', 'https://www.reddit.com/r/'];

interface Person { name: string; quirks: string[]; emoji: string[]; weight: number; topics: string[] }

// ---------- message model ----------
interface GenMsg {
  id: number; ts: number; from: string; text: string;
  replyTo?: number; media?: 'photo' | 'sticker' | 'voice' | 'video' | 'gif'; sticker?: string;
  link?: string; edited?: boolean; forwarded?: boolean;
  reactions?: { emoji: string; from: string[] }[];
  call?: number; // phone call duration in seconds (service message)
  service?: string; // other service action, e.g. join
}

function sentence(topic: string, p: Person): string {
  const words: string[] = [];
  const n = int(2, 9);
  // now and then a message drifts into a second topic, which links clusters the way real chats do
  const other = chance(0.18) ? pick(TOPIC_NAMES) : topic;
  for (let i = 0; i < n; i++) {
    const r = rand();
    if (r < 0.46) words.push(zipf(TOPICS[i > 0 && chance(0.35) ? other : topic]));
    else if (r < 0.5) words.push(pick(VERBS));
    else if (r < 0.52) words.push(pick(WHEN));
    else if (r < 0.56) words.push(pick(p.quirks));
    else words.push(pick(GLUE));
  }
  if (chance(0.12)) words.unshift(pick(FILLER));
  if (chance(0.08)) words.push(`at ${int(1, 11)}`);
  let s = words.join(' ');
  if (chance(0.15)) s = s[0].toUpperCase() + s.slice(1);
  if (chance(0.18)) s += chance(0.5) ? '?' : '!';
  if (chance(0.14)) s += ' ' + pick(p.emoji);
  return s;
}

/** Month-level popularity of each topic, so the word streams and the scrubber show real change. */
function topicWeights(monthIdx: number, p: Person): number[] {
  return TOPIC_NAMES.map((t, i) => {
    const wave = 1 + 0.9 * Math.sin(monthIdx / 2.3 + i * 1.7);
    return Math.max(0.05, wave) * (p.topics.includes(t) ? 3 : 1);
  });
}

function generate(people: Person[], start: Date, months: number, perDay: number, dm: boolean): GenMsg[] {
  const out: GenMsg[] = [];
  let id = 1;
  const DAY = 86_400_000;
  const t0 = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1);
  const end = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, 1);
  const silence = t0 + Math.floor((end - t0) * 0.55 / DAY) * DAY; // one long quiet spell
  const marathon = t0 + Math.floor((end - t0) * 0.3 / DAY) * DAY + 2 * DAY; // one very long day
  if (!dm) people.slice(2).forEach((p, i) => out.push({ id: id++, ts: t0 + 9 * 3600_000 + i * 600_000, from: p.name, text: '', service: 'join_group_by_link' }));

  for (let day = t0; day < end; day += DAY) {
    if (day >= silence && day < silence + 9 * DAY) continue;
    const dow = new Date(day).getUTCDay();
    const monthIdx = Math.floor((day - t0) / (30.4 * DAY));
    const trend = 0.6 + 0.8 * Math.abs(Math.sin(monthIdx / 3.1));
    if (chance(0.07)) continue; // off days
    let budget = Math.round(perDay * trend * (dow === 0 || dow === 6 ? 1.3 : 1) * (0.4 + rand() * 1.2));
    if (day === marathon) budget = perDay * 9;
    const hours = [8, 9, 12, 13, 17, 19, 20, 21, 22, 22, 23, 23, 0, 1];
    while (budget > 0) {
      let ts = day + pick(hours) * 3600_000 + int(0, 3599) * 1000;
      const len = Math.min(budget, day === marathon ? budget : int(4, 60));
      budget -= len;
      let sender = pick(people);
      let topic = weighted(TOPIC_NAMES, topicWeights(monthIdx, sender));
      for (let k = 0; k < len; k++) {
        if (chance(dm ? 0.45 : 0.55)) sender = weighted(people.filter((p) => p !== sender), people.filter((p) => p !== sender).map((p) => p.weight));
        if (chance(0.12)) topic = weighted(TOPIC_NAMES, topicWeights(monthIdx, sender));
        ts += chance(0.7) ? int(4, 60) * 1000 : int(60, 400) * 1000;
        if (ts >= day + DAY + 6 * 3600_000) break;
        const m: GenMsg = { id: id++, ts, from: sender.name, text: sentence(topic, sender) };
        const r = rand();
        if (r < 0.04) { m.media = 'photo'; m.text = chance(0.5) ? '' : m.text; }
        else if (r < 0.07) { m.media = 'sticker'; m.sticker = pick(sender.emoji); m.text = ''; }
        else if (r < 0.085) { m.media = 'voice'; m.text = ''; }
        else if (r < 0.09) { m.media = 'video'; }
        else if (r < 0.1) { m.media = 'gif'; m.text = ''; }
        else if (r < 0.115) m.link = pick(DOMAINS) + Math.floor(rand() * 1e9).toString(36);
        if (chance(0.1) && out.length > 3) m.replyTo = out[out.length - int(1, 3)].id;
        if (chance(0.02)) m.edited = true;
        if (chance(0.01)) m.forwarded = true;
        if (chance(0.08)) {
          const others = people.filter((p) => p !== sender);
          const n = dm ? 1 : int(1, Math.min(3, others.length));
          m.reactions = [{ emoji: pick(REACTIONS), from: others.slice(0, n).map((p) => p.name) }];
        }
        out.push(m);
      }
    }
    if (dm && chance(0.14)) out.push({ id: id++, ts: day + int(20, 23) * 3600_000, from: people[int(0, 1)].name, text: '', call: int(1, 90) * 60 });
  }
  out.sort((a, b) => a.ts - b.ts || a.id - b.id);
  return out;
}

// ---------- writers ----------
const pad = (n: number) => String(n).padStart(2, '0');
const d = (ts: number) => new Date(ts);
const iso = (ts: number) => `${d(ts).getUTCFullYear()}-${pad(d(ts).getUTCMonth() + 1)}-${pad(d(ts).getUTCDate())}T${pad(d(ts).getUTCHours())}:${pad(d(ts).getUTCMinutes())}:${pad(d(ts).getUTCSeconds())}`;
const unix = (ts: number) => String(Math.floor(ts / 1000) - 8 * 3600); // wall clock is UTC+8
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function writeJson(dir: string, name: string, msgs: GenMsg[], people: Person[]): void {
  const uid = (n: string) => `user${1000 + people.findIndex((p) => p.name === n)}`;
  const MEDIA_TYPE = { sticker: 'sticker', voice: 'voice_message', video: 'video_file', gif: 'animation' } as const;
  const messages = msgs.map((m) => {
    if (m.call !== undefined) return { id: m.id, type: 'service', date: iso(m.ts), date_unixtime: unix(m.ts), actor: m.from, actor_id: uid(m.from), action: 'phone_call', duration_seconds: m.call, discard_reason: 'hangup' };
    if (m.service) return { id: m.id, type: 'service', date: iso(m.ts), date_unixtime: unix(m.ts), actor: m.from, actor_id: uid(m.from), action: m.service, inviter: 'group' };
    const o: Record<string, unknown> = { id: m.id, type: 'message', date: iso(m.ts), date_unixtime: unix(m.ts), from: m.from, from_id: uid(m.from) };
    if (m.edited) o.edited = iso(m.ts + 60_000);
    if (m.forwarded) o.forwarded_from = 'A Channel';
    if (m.replyTo) o.reply_to_message_id = m.replyTo;
    if (m.media === 'photo') { o.photo = '(File not included. Change data exporting settings to download.)'; o.width = 1280; o.height = 960; }
    else if (m.media) { o.file = '(File not included. Change data exporting settings to download.)'; o.media_type = MEDIA_TYPE[m.media]; if (m.sticker) o.sticker_emoji = m.sticker; }
    const ents: { type: string; text: string }[] = [];
    if (m.text) ents.push({ type: 'plain', text: m.text });
    if (m.link) { if (m.text) ents.push({ type: 'plain', text: ' ' }); ents.push({ type: 'link', text: m.link }); }
    o.text = ents.length === 1 && ents[0].type === 'plain' ? ents[0].text : ents;
    o.text_entities = ents;
    if (m.reactions) o.reactions = m.reactions.map((r) => ({ type: 'emoji', count: r.from.length, emoji: r.emoji, recent: r.from.map((f) => ({ from: f, from_id: uid(f), date: iso(m.ts + 120_000) })) }));
    return o;
  });
  const isDm = people.length === 2;
  writeFileSync(join(dir, 'result.json'), JSON.stringify({ name, type: isDm ? 'personal_chat' : 'private_group', id: 4242, messages }, null, 1));
}

function writeHtml(dir: string, name: string, msgs: GenMsg[]): void {
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const title = (ts: number) => `${pad(d(ts).getUTCDate())}.${pad(d(ts).getUTCMonth() + 1)}.${d(ts).getUTCFullYear()} ${pad(d(ts).getUTCHours())}:${pad(d(ts).getUTCMinutes())}:${pad(d(ts).getUTCSeconds())} UTC+08:00`;
  const MEDIA = { photo: ['media_photo', 'Photo'], sticker: ['media_photo', 'Sticker'], voice: ['media_voice_message', 'Voice message'], video: ['media_video', 'Video file'], gif: ['media_video', 'Animation'] } as const;
  const PAGE = 1000;
  const pages = Math.ceil(msgs.length / PAGE);
  for (let pg = 0; pg < pages; pg++) {
    const body: string[] = [];
    let lastFrom = '', lastTs = 0, lastDay = '', sep = -1;
    for (const m of msgs.slice(pg * PAGE, (pg + 1) * PAGE)) {
      const dayKey = `${d(m.ts).getUTCDate()} ${MONTHS[d(m.ts).getUTCMonth()]} ${d(m.ts).getUTCFullYear()}`;
      if (dayKey !== lastDay) {
        body.push(`<div class="message service" id="message${sep--}"><div class="body details">${dayKey}</div></div>`);
        lastDay = dayKey;
        lastFrom = '';
      }
      if (m.service) {
        body.push(`<div class="message service" id="message${m.id}"><div class="body details">${esc(m.from)} joined group by link</div></div>`);
        lastFrom = '';
        continue;
      }
      const joined = m.from === lastFrom && m.ts - lastTs < 15 * 60_000 && !m.forwarded;
      const parts: string[] = [`<div class="pull_right date details" title="${title(m.ts)}">${pad(d(m.ts).getUTCHours())}:${pad(d(m.ts).getUTCMinutes())}</div>`];
      if (!joined) parts.push(`<div class="from_name">${esc(m.from)}</div>`);
      if (m.replyTo) parts.push(`<div class="reply_to details">In reply to <a href="#go_to_message${m.replyTo}" onclick="return GoToMessage(${m.replyTo})">this message</a></div>`);
      let content = '';
      if (m.media) {
        const [cls, t] = MEDIA[m.media];
        const status = m.sticker ? `${m.sticker}, 24.1 KB` : 'Not included, change data exporting settings to download.';
        content += `<div class="media_wrap clearfix"><div class="media clearfix pull_left ${cls}"><div class="fill pull_left"></div><div class="body"><div class="title bold">${t}</div><div class="status details">${esc(status)}</div></div></div></div>`;
      }
      if (m.text || m.link) content += `<div class="text">${esc(m.text)}${m.link ? `${m.text ? ' ' : ''}<a href="${esc(m.link)}">${esc(m.link)}</a>` : ''}</div>`;
      if (m.forwarded) parts.push(`<div class="forwarded body"><div class="from_name">A Channel <span class="date details" title="${title(m.ts - 86_400_000)}"> ${title(m.ts - 86_400_000).slice(0, 10)}</span></div>${content}</div>`);
      else parts.push(content);
      if (m.reactions) parts.push(`<div class="reactions">${m.reactions.map((r) => `<span class="reaction"><span class="emoji">${r.emoji}</span><span class="userpics">${r.from.map((f) => `<div class="userpic userpic1" style="width: 20px; height: 20px"><div class="initials" style="line-height: 20px" title="${esc(f)}">${esc(f[0])}</div></div>`).join('')}</span></span>`).join('')}</div>`);
      body.push(`<div class="message default clearfix${joined ? ' joined' : ''}" id="message${m.id}">${joined ? '' : `<div class="pull_left userpic_wrap"><div class="userpic userpic2" style="width: 42px; height: 42px"><div class="initials" style="line-height: 42px">${esc(m.from[0])}</div></div></div>`}<div class="body">${parts.join('')}</div></div>`);
      lastFrom = m.from;
      lastTs = m.ts;
    }
    const file = pg === 0 ? 'messages.html' : `messages${pg + 1}.html`;
    writeFileSync(join(dir, file), `<!DOCTYPE html>
<html><head><meta charset="utf-8"/><title>Exported Data</title><link href="css/style.css" rel="stylesheet"/></head>
<body><div class="page_wrap"><div class="page_header"><div class="content"><div class="text bold">${esc(name)}</div></div></div>
<div class="page_body chat_page"><div class="history">
${body.join('\n')}
</div></div></div></body></html>
`);
  }
}

// ---------- the two demo chats ----------
const DM: Person[] = [
  { name: 'Mira', quirks: ['literally', 'obsessed', 'vibes', 'honestly'], emoji: ['😭', '✨', '🥲', '❤️'], weight: 1, topics: ['food', 'music', 'movies'] },
  { name: 'Jonah', quirks: ['mate', 'reckon', 'proper', 'cheers'], emoji: ['😂', '👀', '🔥', '💀'], weight: 1, topics: ['games', 'fitness', 'work'] },
];
const GROUP: Person[] = [
  { name: 'Priya', quirks: ['lowkey', 'iconic', 'slay'], emoji: ['😭', '✨', '💀'], weight: 1.6, topics: ['study', 'food'] },
  { name: 'Tomás', quirks: ['dude', 'stoked', 'gnarly'], emoji: ['🔥', '😂', '🤙'], weight: 1.2, topics: ['travel', 'fitness'] },
  { name: 'Ade', quirks: ['certified', 'goated', 'unreal'], emoji: ['😂', '👀', '🎉'], weight: 1.1, topics: ['games', 'music'] },
  { name: 'Lin', quirks: ['noted', 'indeed', 'precisely'], emoji: ['🙏', '🤔', '👍'], weight: 0.7, topics: ['study', 'work'] },
  { name: 'Sam', quirks: ['bruh', 'yikes', 'mood'], emoji: ['😩', '😴', '💀'], weight: 0.9, topics: ['movies', 'home'] },
  { name: 'Noor', quirks: ['adorable', 'bestie', 'cute'], emoji: ['❤️', '🥲', '✨'], weight: 0.6, topics: ['food', 'home'] },
];

for (const [dir, name, people, start, months, perDay, fmt] of [
  ['sampleset-demo-dm', 'Mira', DM, new Date(Date.UTC(2025, 2, 1)), 20, 34, 'json'],
  ['sampleset-demo-group', 'Weekend plans', GROUP, new Date(Date.UTC(2026, 3, 1)), 8, 30, 'html'],
] as const) {
  const out = join(root, dir);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const msgs = generate([...people], start, months, perDay, people.length === 2);
  if (fmt === 'json') writeJson(out, name, msgs, [...people]);
  else writeHtml(out, name, msgs);
  console.log(`${dir}: ${msgs.length.toLocaleString()} messages (${fmt})`);
}
