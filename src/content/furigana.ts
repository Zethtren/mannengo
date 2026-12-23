// Port of distributeFurigana and its helpers from Yomitan's ext/js/language/ja/japanese.js
// (GPL-3.0, github.com/yomidevs/yomitan @ 93f66dd291bf3ed82a8841ed3cc8bc12c7141f0b).

/** A piece of a word; `reading` is '' where the text is already its own reading. */
export interface FuriganaSegment { text: string; reading: string }
interface Group { isKana: boolean; text: string }

export const isKana = (c: string): boolean => /[぀-ヿ]/.test(c);
export const toHira = (s: string): string => s.replace(/[ァ-ヶ]/g, (k) => String.fromCharCode(k.charCodeAt(0) - 0x60));

function kanaSegments(text: string, reading: string): FuriganaSegment[] {
  const out: FuriganaSegment[] = [];
  let start = 0;
  for (let i = 1; i <= text.length; i++) {
    const same = reading[start] === text[start];
    if (i < text.length && (reading[i] === text[i]) === same) continue;
    out.push({ text: text.slice(start, i), reading: same ? '' : reading.slice(start, i) });
    start = i;
  }
  return out;
}

/** null = the reading doesn't fit, or fits in more than one way. */
function split(reading: string, groups: Group[]): FuriganaSegment[] | null {
  if (!groups.length) return reading ? null : [];
  const [{ isKana: kana, text }, ...rest] = groups;
  if (kana) {
    if (!toHira(reading).startsWith(toHira(text))) return null;
    const tail = split(reading.slice(text.length), rest);
    return tail && [...kanaSegments(text, reading.slice(0, text.length)), ...tail];
  }
  let result: FuriganaSegment[] | null = null;
  for (let i = reading.length; i >= text.length; i--) {
    const tail = split(reading.slice(i), rest);
    if (tail) {
      if (result) return null;
      result = [{ text, reading: reading.slice(0, i) }, ...tail];
    }
    if (!rest.length) break; // the last kanji group must take everything left
  }
  return result;
}

/**
 * Divide a word's reading over its kanji: 食べ物/たべもの → 食(た) べ 物(もの). When the kana don't
 * settle it (飼い犬/かいいぬ), the whole word gets the whole reading.
 */
export function distributeFurigana(term: string, reading: string): FuriganaSegment[] {
  if (term === reading) return [{ text: term, reading: '' }];
  const groups: Group[] = [];
  for (const c of term) {
    const last = groups[groups.length - 1];
    if (last && last.isKana === isKana(c)) last.text += c;
    else groups.push({ isKana: isKana(c), text: c });
  }
  return split(reading, groups) ?? [{ text: term, reading }];
}
