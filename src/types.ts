// Normalized chat model. Parsers (src/parse, copied from telegramwrapped) produce these.

export type ChatKind = 'group' | 'dm';

export type MediaKind =
  | 'photo' | 'video' | 'video_message' | 'voice' | 'audio'
  | 'sticker' | 'gif' | 'file' | 'poll' | 'location' | 'contact';

/** One normalized message, whatever export format it came from. */
export interface Msg {
  id: number;
  /** Local wall-clock time as shown in the export (ms epoch, treat as local). */
  ts: number;
  /** Display name of the sender. Service messages use the actor. */
  from: string;
  /** Plain text, entities flattened. '' if none. */
  text: string;
  media?: MediaKind;
  stickerEmoji?: string;
  replyTo?: number;
  forwarded?: boolean;
  edited?: boolean;
  reactions?: { emoji: string; count: number; from: string[] }[];
  links?: string[];
  /** Service events (calls, pins, joins, renames...). Not counted as messages. */
  service?: { action: string; durationSec?: number };
}

export interface Chat {
  name: string;
  kind: ChatKind;
  source: 'html' | 'json';
  messages: Msg[]; // sorted by ts ascending
}
