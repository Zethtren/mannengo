// Some subtitle files write furigana in brackets after the word: 撫子(なでしこ). Move it out of the
// text, so lookups and cards see the plain sentence and the overlay can draw it above the kanji.
import { distributeFurigana, toHira } from '../content/furigana';
import type { Cue, Ruby, Segment } from '../shared/types';

const KANJI = '々〆〇ヶ㐀-䶿一-鿿豈-﫿';
const KANA = 'ぁ-ゖァ-ヺー';
// A kana-only bracket directly after a word. Speaker names and sounds, （リン） or (笑い), follow
// punctuation or a line break, or aren't kana.
const BRACKETED = new RegExp(`([${KANJI}${KANA}]+)(?:\\(([${KANA}]+)\\)|（([${KANA}]+)）|《([${KANA}]+)》)`, 'g');
const RUNS = new RegExp(`[${KANJI}]+|[^${KANJI}]+`, 'g');
const IS_KANJI = new RegExp(`^[${KANJI}]`);
/** Longest reading of one kanji to believe (承 うけたまわ is 5). */
const MAX_KANA_PER_KANJI = 6;

/** Could `reading` be how `base` is read? Its kana must appear in order, with room for each kanji. */
function fits(base: string, reading: string): boolean {
  const pattern = (base.match(RUNS) ?? []).map((r) => (IS_KANJI.test(r) ? `.{${r.length},${r.length * MAX_KANA_PER_KANJI}}` : toHira(r))).join('');
  return new RegExp(`^${pattern}$`).test(toHira(reading));
}

/** Where the word that `reading` belongs to starts in `before`, or -1: 山の上(うえ) → 上, 食べ物(たべもの) → 食べ物. */
function wordStart(before: string, reading: string): number {
  for (const run of before.matchAll(RUNS)) { // longest candidate first
    if (!IS_KANJI.test(run[0])) continue;
    const honorific = run.index > 0 && /[おご]/.test(before[run.index - 1]) && before[run.index - 1] === toHira(reading[0]);
    if (honorific && fits(before.slice(run.index - 1), reading)) return run.index - 1;
    if (fits(before.slice(run.index), reading)) return run.index;
  }
  return -1;
}

/** The cue with bracketed furigana moved to `ruby`; the same object if it has none. */
export function extractFurigana(cue: Cue): Cue {
  let text = '';
  let from = 0;
  const ruby: Ruby[] = [];
  for (const m of cue.text.matchAll(BRACKETED)) {
    const [whole, before] = m;
    const reading = m[2] ?? m[3] ?? m[4];
    const start = wordStart(before, reading);
    if (start < 0) continue;
    text += cue.text.slice(from, m.index + start);
    for (const s of distributeFurigana(before.slice(start), reading)) {
      if (s.reading && [...s.text].some((c) => IS_KANJI.test(c))) ruby.push({ start: text.length, end: text.length + s.text.length, reading: s.reading });
      text += s.text;
    }
    from = m.index + whole.length;
  }
  return ruby.length ? { ...cue, text: text + cue.text.slice(from), ruby } : cue;
}

const WHOLE_WORD = new RegExp(`^[${KANJI}]{2,}$`);

/**
 * Readings a file gives for words of two or more kanji (names, mostly: 善逸=ぜんいつ). A file gives
 * one the first time and then stops. Single kanji are left out: 祓(はら) belongs to 祓う only.
 */
export function collectReadings(cues: Cue[]): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const c of cues) for (const r of c.ruby ?? []) {
    const word = c.text.slice(r.start, r.end);
    if (!WHOLE_WORD.test(word)) continue;
    const m = counts.get(word) ?? new Map<string, number>();
    counts.set(word, m.set(r.reading, (m.get(r.reading) ?? 0) + 1));
  }
  return new Map([...counts].map(([word, m]) => [word, [...m].sort((a, b) => b[1] - a[1])[0][0]]));
}

/**
 * Where to reuse those readings in a line. Ordinary dictionary words keep their own: 絶対(ぜってえ)
 * was one character's slang. Nor is a word ever cut: 本人 inside 日本人.
 */
export function reuseReadings(text: string, readings: Map<string, string>, segments: Segment[]): Ruby[] {
  const out: Ruby[] = [];
  for (const [word, reading] of [...readings].sort((a, b) => b[0].length - a[0].length)) {
    for (let start = text.indexOf(word); start >= 0; start = text.indexOf(word, start + 1)) {
      const end = start + word.length;
      const blocked = segments.some((s) => s.word && !s.name && s.start < end && start < s.end
        && ((s.start <= start && s.end >= end) || s.start < start || s.end > end));
      if (!blocked && !out.some((r) => r.start < end && start < r.end)) out.push({ start, end, reading });
    }
  }
  return out;
}
