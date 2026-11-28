import type { Chat, ChatKind, MediaKind, Msg } from '../types';

const MEDIA_TYPES: Record<string, MediaKind> = {
  sticker: 'sticker',
  video_message: 'video_message',
  voice_message: 'voice',
  video_file: 'video',
  animation: 'gif',
  audio_file: 'audio',
};

const DM_TYPES = new Set(['personal_chat', 'bot_chat', 'saved_messages']);

// "2025-01-01T16:37:28" -> local wall-clock ms. Manual slicing is much faster than Date.parse for 75k rows.
function localTs(iso: string): number {
  return new Date(
    +iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10),
    +iso.slice(11, 13), +iso.slice(14, 16), +iso.slice(17, 19),
  ).getTime();
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function parseJsonExport(raw: string): Chat {
  let data: any;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('result.json could not be read. Is it a complete Telegram JSON export?');
  }
  if (!data || !Array.isArray(data.messages)) {
    if (data && data.chats) {
      throw new Error(
        'This looks like a full-account export. Export a single chat instead (Telegram Desktop: open the chat, ⋮ menu, Export chat history).',
      );
    }
    throw new Error('This JSON file has no messages. Use the result.json from a Telegram chat export.');
  }

  const out: Msg[] = [];
  for (const m of data.messages) {
    const isService = m.type === 'service';
    if (m.type !== 'message' && !isService) continue;
    if (typeof m.date !== 'string') continue;

    const msg: Msg = {
      id: m.id,
      ts: localTs(m.date),
      from: (isService ? m.actor : m.from) ?? '',
      text: '',
    };

    if (isService) {
      msg.service = { action: String(m.action ?? 'service') };
      if (typeof m.duration_seconds === 'number') msg.service.durationSec = m.duration_seconds;
      out.push(msg);
      continue;
    }

    // Text: plain string is the common case; otherwise flatten the parts.
    const t = m.text;
    if (typeof t === 'string') msg.text = t;
    else if (Array.isArray(t)) msg.text = t.map((p: any) => (typeof p === 'string' ? p : p.text ?? '')).join('');

    // Links come from entities only.
    const ents = m.text_entities;
    if (Array.isArray(ents)) {
      for (const e of ents) {
        if (e.type === 'link') (msg.links ??= []).push(e.text);
        else if (e.type === 'text_link' && e.href) (msg.links ??= []).push(e.href);
      }
    }

    // Media
    if (m.media_type) msg.media = MEDIA_TYPES[m.media_type] ?? 'file';
    else if (m.photo) msg.media = 'photo';
    else if (m.poll) msg.media = 'poll';
    else if (m.location_information) msg.media = 'location';
    else if (m.contact_information) msg.media = 'contact';
    else if (m.file) msg.media = 'file';
    if (m.sticker_emoji) msg.stickerEmoji = m.sticker_emoji;

    if (m.reply_to_message_id != null) msg.replyTo = m.reply_to_message_id;
    if (m.forwarded_from != null || m.saved_from != null) msg.forwarded = true;
    if (m.edited) msg.edited = true;

    if (Array.isArray(m.reactions) && m.reactions.length) {
      msg.reactions = m.reactions.map((r: any) => ({
        emoji: r.type === 'emoji' && r.emoji ? r.emoji : 'custom',
        count: r.count ?? 0,
        from: Array.isArray(r.recent) ? r.recent.map((x: any) => x.from).filter(Boolean) : [],
      }));
    }
    out.push(msg);
  }

  out.sort((a, b) => a.ts - b.ts); // stable; export is already ordered

  const kind: ChatKind = DM_TYPES.has(data.type) ? 'dm' : 'group';
  return { name: String(data.name ?? '').trim() || 'Chat', kind, source: 'json', messages: out };
}
