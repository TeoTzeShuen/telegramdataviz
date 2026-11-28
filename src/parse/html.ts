import type { Chat, MediaKind, Msg } from '../types';

export interface HtmlFile { name: string; text: () => Promise<string> }

const DATE_RE = /(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2}):(\d{2})/;
const DATE_SEPARATOR_RE = /^\d{1,2} \p{L}+ \d{4}$/u;
const REPLY_RE = /go_to_message(\d+)/;
const MEDIA_CLASSES: Record<string, MediaKind> = {
  media_photo: 'photo', media_video: 'video', media_voice_message: 'voice', media_audio_file: 'audio',
  media_file: 'file', media_poll: 'poll', media_location: 'location', media_contact: 'contact',
};
// Telegram labels some media kinds only through the title; the class is shared (e.g. stickers use media_photo).
const MEDIA_TITLES: Record<string, MediaKind> = {
  'sticker': 'sticker', 'video message': 'video_message', 'animation': 'gif', 'voice message': 'voice',
  'video file': 'video', 'photo': 'photo',
};

function titleTs(title: string | null): number | null {
  const m = title ? DATE_RE.exec(title) : null;
  return m ? new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +m[6]).getTime() : null;
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Text of an element's own text nodes only (skips nested <span class="date details"> etc.). */
function ownText(el: Element): string {
  let s = '';
  for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3) s += n.nodeValue ?? '';
  return squash(s);
}

/** Collect descendant text without mutating the parsed DOM for <br> elements. */
function walkText(node: Node): string {
  if (node.nodeType === 3) return node.nodeValue ?? '';
  if (node.nodeType === 1 && (node as Element).tagName === 'BR') return ' ';
  let s = '';
  for (let ch = node.firstChild; ch; ch = ch.nextSibling) s += walkText(ch);
  return s;
}

function textOf(el: Element): string {
  return squash(walkText(el));
}

function parseDuration(s: string): number | undefined {
  const clock = /(\d+):(\d{2})(?::(\d{2}))?/.exec(s);
  if (clock) return clock[3] ? +clock[1] * 3600 + +clock[2] * 60 + +clock[3] : +clock[1] * 60 + +clock[2];
  let sec = 0;
  let found = false;
  const unit: Record<string, number> = { hour: 3600, minute: 60, second: 1 };
  for (const m of s.matchAll(/(\d+)\s*(hour|minute|second)/gi)) {
    found = true;
    sec += +m[1] * unit[m[2].toLowerCase()];
  }
  return found ? sec : undefined;
}

function mediaFrom(el: Element, msg: Msg): void {
  const media = el.querySelector('.media');
  if (media) {
    const cls = Array.from(media.classList);
    const title = squash(media.querySelector('.title')?.textContent ?? '').toLowerCase();
    const status = squash(media.querySelector('.status')?.textContent ?? '');
    if (cls.includes('media_call')) {
      msg.service = { action: 'phone_call' };
      const d = parseDuration(status);
      if (d !== undefined) msg.service.durationSec = d;
      return;
    }
    const byClass = cls.map((c) => MEDIA_CLASSES[c]).find(Boolean);
    msg.media = MEDIA_TITLES[title] ?? byClass ?? 'file';
    // Sticker status looks like "😀, 12.5 KB"; no emoji means the first part contains digits.
    if (msg.media === 'sticker') {
      const first = status.split(',')[0].trim();
      if (first && !/\d/.test(first)) msg.stickerEmoji = first;
    }
    return;
  }
  // Media that was downloaded alongside the export uses different wrappers.
  if (el.querySelector('.sticker, .sticker_wrap')) msg.media = 'sticker';
  else if (el.querySelector('.animated')) msg.media = 'gif';
  else if (el.querySelector('.video_file_wrap')) msg.media = 'video';
  else if (el.querySelector('.photo_wrap')) msg.media = 'photo';
}

function reactionsFrom(el: Element): NonNullable<Msg['reactions']> {
  const out: NonNullable<Msg['reactions']> = [];
  for (const r of el.querySelectorAll('.reaction')) {
    const emoji = squash(r.querySelector('.emoji')?.textContent ?? '') || 'custom';
    const names: string[] = [];
    for (const i of r.querySelectorAll('.userpics .initials')) {
      const t = (i.getAttribute('title') ?? '').trim();
      if (t) names.push(t);
    }
    const countEl = r.querySelector('.count');
    const count = countEl ? parseInt(countEl.textContent ?? '', 10) || names.length : names.length || 1;
    out.push({ emoji, count, from: names });
  }
  return out;
}

export async function parseHtmlExport(files: HtmlFile[]): Promise<Chat> {
  const parser = new DOMParser();
  const texts = await Promise.all(files.map((f) => f.text()));
  const yieldBrowser = typeof window !== 'undefined' && files.length > 1;
  const msgs: Msg[] = [];
  let name = '';
  let lastSender = '';
  let lastTs = 0;

  for (let fi = 0; fi < texts.length; fi++) {
    if (yieldBrowser && fi > 0) await new Promise((r) => setTimeout(r, 0));
    const doc = parser.parseFromString(texts[fi], 'text/html');
    if (!name) name = squash(doc.querySelector('.page_header .content .text.bold')?.textContent ?? '');

    for (const el of doc.querySelectorAll('.message')) {
      const idMatch = /^message(-?\d+)$/.exec(el.id);
      const id = idMatch ? +idMatch[1] : 0;

      if (el.classList.contains('service')) {
        const details = el.querySelector('.body.details'); // the rest (e.g. a userpic with initials) is decoration
        const text = details ? textOf(details) : '';
        if (!text || id < 0 || DATE_SEPARATOR_RE.test(text)) continue; // date separators are not events
        msgs.push({ id, ts: lastTs, from: '', text: '', service: { action: text } });
        continue;
      }
      if (!el.classList.contains('default')) continue;

      let body: Element | null = null;
      for (const c of el.children) if (c.classList.contains('body')) { body = c; break; }
      if (!body) continue;

      const msg: Msg = { id, ts: 0, from: '', text: '' };
      const links: string[] = [];
      let sender = '';

      const scan = (container: Element, forwarded: boolean) => {
        for (const ch of container.children) {
          const cl = ch.classList;
          if (cl.contains('pull_right') && cl.contains('date')) {
            const ts = titleTs(ch.getAttribute('title'));
            if (ts !== null) msg.ts = ts;
          } else if (cl.contains('from_name')) {
            if (!forwarded) sender = ownText(ch); // inside a forwarded block it is the original author
          } else if (cl.contains('reply_to')) {
            const href = ch.querySelector('a')?.getAttribute('href') ?? '';
            const m = REPLY_RE.exec(href);
            if (m) msg.replyTo = +m[1];
          } else if (cl.contains('forwarded') && cl.contains('body')) {
            msg.forwarded = true;
            scan(ch, true);
          } else if (cl.contains('text')) {
            const t = textOf(ch);
            msg.text = msg.text ? `${msg.text} ${t}` : t;
            for (const a of ch.querySelectorAll('a[href]')) {
              const href = a.getAttribute('href') ?? '';
              if (/^https?:\/\//i.test(href)) links.push(href);
            }
          } else if (cl.contains('media_wrap')) {
            mediaFrom(ch, msg);
          } else if (cl.contains('reactions')) {
            const r = reactionsFrom(ch);
            if (r.length) msg.reactions = r;
          }
        }
      };
      scan(body, false);

      // "joined" messages omit the sender: inherit from the previous message, across files too.
      if (sender) lastSender = sender;
      msg.from = sender || lastSender || 'Unknown';
      if (!msg.ts) msg.ts = lastTs;
      else lastTs = msg.ts;
      if (links.length) msg.links = links;
      msgs.push(msg);
    }
  }

  if (!msgs.some((m) => !m.service)) throw new Error('No messages found in the HTML export files.');

  // Service messages carry no timestamp: borrow the previous message's (leading ones the first real one's).
  const firstTs = msgs.find((m) => !m.service)!.ts;
  for (const m of msgs) {
    if (m.service && !m.ts) m.ts = firstTs;
    else break;
  }

  // Attribute service events to an actor by matching known sender names at the start of the text.
  const senders = Array.from(new Set(msgs.filter((m) => !m.service).map((m) => m.from)))
    .sort((a, b) => b.length - a.length);
  const canonical = new Map(senders.map((s) => [s.toLowerCase(), s]));
  for (const m of msgs) {
    if (m.service) {
      const actor = senders.find((s) => m.service!.action.startsWith(s + ' '));
      if (actor) {
        m.from = actor;
        m.service.action = m.service.action.slice(actor.length + 1);
      }
      if (/^pinned /.test(m.service.action)) m.service.action = 'pin_message';
    } else if (m.reactions) {
      // Reactor names come from avatar titles, whose casing can differ from the sender names.
      for (const r of m.reactions) r.from = r.from.map((n) => canonical.get(n.toLowerCase()) ?? n);
    }
  }

  msgs.sort((a, b) => a.ts - b.ts); // stable: ties keep document order
  const kind = senders.filter(Boolean).length === 2 ? 'dm' : 'group';
  return { name: name || 'Chat', kind, source: 'html', messages: msgs };
}
