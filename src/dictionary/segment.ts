import type { LookupResult, Segment } from '../shared/types';

export type { Segment };

/**
 * Split a line into words the way Yomitan's sentence parser does: repeatedly take the top
 * lookup match from the current position (its ranking already prefers real words over e.g. a
 * particle swallowing the next word) and continue after it. Characters nothing matches become
 * one-character non-word segments. Hovering any character of a word then looks up the whole word.
 */
export async function segment(text: string, lookup: (text: string) => Promise<LookupResult[]>): Promise<Segment[]> {
  const out: Segment[] = [];
  let pos = 0;
  while (pos < text.length) {
    const nl = text.indexOf('\n', pos);
    const lineEnd = nl === -1 ? text.length : nl;
    const top = pos < lineEnd ? (await lookup(text.slice(pos, lineEnd)))[0] : undefined;
    const len = top?.matchedText.length ?? 0;
    if (len > 0) {
      out.push({ start: pos, end: pos + len, word: true });
      pos += len;
    } else {
      const step = text.codePointAt(pos)! > 0xffff ? 2 : 1;
      out.push({ start: pos, end: pos + step, word: false });
      pos += step;
    }
  }
  return out;
}
