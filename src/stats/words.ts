// Word tokenizing for "top words": strips punctuation, drops stopwords / chat filler / URLs / numbers.

const STOPWORDS = new Set(`
a about above after again against all also am an and any are aren't as at be because been before being below
between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each few
for from further get got gonna had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers
herself him himself his how how's i i'd i'll i'm i've if in into is isn't it it's its itself just let's like me
more most mustn't my myself no nor not now of off on once only or other ought our ours ourselves out over own
same shan't she she'd she'll she's should shouldn't so some such than that that's the their theirs them
themselves then there there's these they they'd they'll they're they've this those through to too under until
up very was wasn't we we'd we'll we're we've were weren't what what's when when's where where's which while who
who's whom why why's will with won't would wouldn't you you'd you'll you're you've your yours yourself yourselves
yes yeah yea yep yup nope nah okay ok oki okie kk lol lmao lmfao rofl haha hahaha hehe hihi omg wtf bruh bro
dont didnt doesnt cant wont isnt wasnt arent im ive ill id thats whats theres youre theyre dun wanna gotta
u ur urs ure r k y n pls plz thx thanks thank tmr tmrw tml tho though abit also already still even really
actually literally basically maybe probably much many want need going gonna think know see say said says go goes
went yet ever never always sure right well one mean
gna rly wld shld cld cuz cus cos coz bcos bc jst nvr alr idk wat abt thru rn tbh imo ngl smth sth isit
la lah lor leh meh sia hor hor lei liao loh mah wor ah ahh ahhh eh ehh hmm hmmm um umm uh uhh oh ohh ooh
wah wahh walao wa alamak aiya aiyo aiyoh shiok syok sian yaa yaaa ya yaya haiz
can't cant wont
`.split(/\s+/).filter(Boolean));

// Laughter, keyboard-mash and stretched interjections ("hahaha", "ahhhh", "okayyy", "yessss").
const FILLER_RE = /^(?:(?:h+[ae]+){2,}h*|l+o+l+s*|l+m+a+o+|a+h+|o+h+|u+m+|h+m+|e+h+|o+k+(?:a+y+)?|y+e+s+|y+e+a+h*|n+o+|w+a+h+|s+i+a+n*|(.)\1{2,})$/;

const URL_RE = /^(?:https?:|www\.|[a-z0-9.-]+\.(?:com|net|org|sg|io|co|me|gle|ly)\b)/i;
const LETTER_OR_NUMBER = /[\p{L}\p{N}]/u;
const HAS_LETTER = /\p{L}/u;
const EDGE_PUNCT = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

const fillerCache = new Map<string, boolean>();
function isFiller(w: string): boolean {
  let hit = fillerCache.get(w);
  if (hit === undefined) {
    if (fillerCache.size > 20_000) fillerCache.clear();
    hit = FILLER_RE.test(w);
    fillerCache.set(w, hit);
  }
  return hit;
}

function isLowerAscii(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 97 || c > 122) return false;
  }
  return s.length > 0;
}

/** Single-pass word count and rankable token extraction (faster than calling countWords + rankableWords). */
export function tokenizeMessage(text: string, collectTokens = true): { words: number; tokens: string[] } {
  const tokens: string[] = [];
  if (!text) return { words: 0, tokens };
  let words = 0;
  for (const raw of text.split(/\s+/)) {
    if (!raw) continue;
    // Fast path: plain lowercase ASCII words skip URL, case-folding, punctuation and Unicode regexes.
    if (isLowerAscii(raw)) {
      words++;
      if (collectTokens && raw.length >= 3 && !STOPWORDS.has(raw) && !isFiller(raw)) tokens.push(raw);
      continue;
    }
    if (LETTER_OR_NUMBER.test(raw)) words++;
    if (!collectTokens || raw.startsWith('@') || URL_RE.test(raw)) continue;
    const w = raw.toLowerCase().replace(/[‘’]/g, "'").replace(EDGE_PUNCT, '');
    if (w.length < 3 || !HAS_LETTER.test(w) || STOPWORDS.has(w)) continue;
    if (isFiller(w)) continue;
    tokens.push(w);
  }
  return { words, tokens };
}

/** Number of whitespace-separated tokens that contain a letter or number. */
export function countWords(text: string): number {
  return tokenizeMessage(text, false).words;
}

/** Meaningful lowercase words from a message (for ranking). */
export function rankableWords(text: string): string[] {
  return tokenizeMessage(text, true).tokens;
}
