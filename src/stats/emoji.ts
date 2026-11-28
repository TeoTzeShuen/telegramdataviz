// Emoji extraction. Multi-codepoint emoji (ZWJ sequences, flags, skin tones) count once, via grapheme segmentation.

const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;
const EMOJI_PRESENTATION = /\p{Emoji_Presentation}/u;
const REGIONAL = /[\u{1F1E6}-\u{1F1FF}]/u;
const VS16 = '️'; // emoji-style variation selector
const NOISE = /[︎️\u{1F3FB}-\u{1F3FF}]/gu; // variation selectors + skin tones, stripped before normalising

// Segmenter is created lazily: Node and modern browsers have it, but keep a regex fallback just in case.
let segmenter: Intl.Segmenter | null | undefined;
function getSegmenter(): Intl.Segmenter | null {
  if (segmenter === undefined) {
    segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  }
  return segmenter;
}

/** Normalised key for one emoji grapheme, or null if it is not an emoji. */
function emojiKey(grapheme: string): string | null {
  if (!PICTOGRAPHIC.test(grapheme) && !REGIONAL.test(grapheme)) return null;
  const cp = grapheme.codePointAt(0)!;
  // (c), (r), TM and friends are "pictographic" but are plain text unless forced to emoji style.
  if (cp < 0x2190 && !grapheme.includes(VS16)) return null;
  // Rebuild with a canonical emoji-style selector, so "heart" and "heart + VS16" rank together and render as emoji.
  let key = '';
  for (const ch of grapheme.replace(NOISE, '')) key += PICTOGRAPHIC.test(ch) && !EMOJI_PRESENTATION.test(ch) ? ch + VS16 : ch;
  return key || null;
}

/** All emoji in a text, normalised. */
export function extractEmoji(text: string): string[] {
  if (!text || (!PICTOGRAPHIC.test(text) && !REGIONAL.test(text))) return []; // fast path: most messages have none
  const out: string[] = [];
  const seg = getSegmenter();
  if (seg) {
    for (const { segment } of seg.segment(text)) {
      const k = emojiKey(segment);
      if (k) out.push(k);
    }
  } else {
    for (const m of text.matchAll(/\p{Extended_Pictographic}(?:️|[\u{1F3FB}-\u{1F3FF}])?(?:‍\p{Extended_Pictographic}️?)*/gu)) {
      const k = emojiKey(m[0]);
      if (k) out.push(k);
    }
  }
  return out;
}

/** Normalise a single known emoji (e.g. a sticker emoji). */
export function normalizeEmoji(e: string): string | null {
  return extractEmoji(e)[0] ?? null;
}
