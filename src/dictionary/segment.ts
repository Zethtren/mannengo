import type { DictEntry, LookupResult, Segment } from '../shared/types';
import { WAVE_DASH } from './emphasis';

export type { Segment };

// Word segmentation for subtitle lines.
//
// Yomitan's own sentence parser is greedy (longest dictionary match from the left), which goes
// wrong in kana: の|こと becomes のこ (鋸, a reading), に|なった becomes 担った. Like MeCab-style
// tokenizers, we instead pick the split of the whole line with the lowest total cost, where a
// word's cost comes from its JPDB frequency rank. For kana text matching a kanji word we use how
// often that word is *written in kana* (どろぼう for 泥棒 is plausible; のこ for 鋸 is not).

const UNKNOWN_RANK = 1_000_000;
/** Per-word cost: prefers fewer, longer words when frequencies are comparable. */
const WORD_COST = 1.5;
/** Per deinflection step: an inflected reading is slightly less likely than a plain word. */
const REASON_COST = 0.3;
/** A match that needed respelling (サッカーや as サカヤ) must clearly beat the text as written. */
const RESPELLED_COST = { 'drawn-out': 3, other: 5 };
/**
 * 〜, or ー after hiragana, that is left over just draws out the word before it (そうですね〜, だめー), so
 * it's cheap and never pulls the end off that word. With more kana after it, it is as likely to be
 * part of a word (やーい) as not (ありがとーございます), so it costs more there.
 */
const LEFTOVER_MARK_COST = { wave: 0, bar: 2, midLine: 8 };
/** JPDB ranks mostly main readings; assume an unranked other reading is this many times rarer. */
const UNRANKED_READING_FACTOR = 10;
/** A character no dictionary word covers. */
const UNKNOWN_CHAR_COST = Math.log(UNKNOWN_RANK) + WORD_COST + 3;

const KANA_ONLY = /^[ぁ-ゖゝゞァ-ヺー-ヾ]+$/;
const HAS_NON_KANA = /[^ぁ-ゖゝゞァ-ヺー-ヾ]/;
const USUALLY_KANA = 'word usually written using kana alone';

function rank(e: DictEntry, kanaText: boolean): number {
  if (kanaText && HAS_NON_KANA.test(e.headword)) {
    const ukFirst = e.senses?.[0]?.misc?.includes(USUALLY_KANA) ?? false;
    const estimate = e.mainKanaFreq === undefined ? undefined : e.mainKanaFreq * UNRANKED_READING_FACTOR;
    return e.kanaFreq ?? (ukFirst ? e.freq : undefined) ?? estimate ?? UNKNOWN_RANK;
  }
  return e.freq ?? UNKNOWN_RANK;
}

/** Cost of reading `g.matchedText` as one word: its most plausible entry. */
export function wordCost(g: LookupResult): number {
  const kanaText = KANA_ONLY.test(g.matchedText);
  let best = Infinity;
  for (const e of g.entries) best = Math.min(best, Math.log(Math.max(1, rank(e, kanaText))));
  return best + WORD_COST + REASON_COST * g.reasons.length + (g.respelled ? RESPELLED_COST[g.respelled] : 0);
}

async function segmentLine(line: string, offset: number, lookup: (text: string) => Promise<LookupResult[]>): Promise<Segment[]> {
  const n = line.length;
  const best = new Array<number>(n + 1).fill(Infinity);
  const back = new Array<{ from: number; word: boolean }>(n + 1);
  best[0] = 0;
  for (let i = 0; i < n; i++) {
    if (best[i] === Infinity) continue;
    const relax = (len: number, cost: number, word: boolean) => {
      const j = i + len;
      if (j <= n && best[i] + cost < best[j]) { best[j] = best[i] + cost; back[j] = { from: i, word }; }
    };
    const wave = WAVE_DASH.test(line[i]);
    const leftover = !wave && !/[ぁ-ゖ]ー+$/.test(line.slice(0, i + 1)) ? UNKNOWN_CHAR_COST
      : /^[ー〜～]*[ぁ-ヺ]/.test(line.slice(i)) ? LEFTOVER_MARK_COST.midLine : LEFTOVER_MARK_COST[wave ? 'wave' : 'bar'];
    relax(line.codePointAt(i)! > 0xffff ? 2 : 1, leftover, false);
    const byLen = new Map<number, number>();
    for (const g of await lookup(line.slice(i))) {
      const len = g.matchedText.length;
      byLen.set(len, Math.min(byLen.get(len) ?? Infinity, wordCost(g)));
    }
    for (const [len, cost] of byLen) relax(len, cost, true);
  }
  const out: Segment[] = [];
  for (let j = n; j > 0; j = back[j].from) out.push({ start: offset + back[j].from, end: offset + j, word: back[j].word });
  return out.reverse();
}

/**
 * Split text into words (UTF-16 offsets). Newlines and characters no word covers become
 * non-word segments. Hovering any character of a word then looks up the whole word.
 */
export async function segment(text: string, lookup: (text: string) => Promise<LookupResult[]>): Promise<Segment[]> {
  const out: Segment[] = [];
  let pos = 0;
  for (const line of text.split('\n')) {
    out.push(...(await segmentLine(line, pos, lookup)));
    pos += line.length;
    if (pos < text.length) { out.push({ start: pos, end: pos + 1, word: false }); pos++; }
  }
  return out;
}
