/*
 * Copyright (C) 2024-2026  Yomitan Authors
 * Copyright (C) 2026  Mannengo contributors (modified from Yomitan, 2026)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
// Spellings that stretch a word for effect (すっっごーーい, うおお〜), reduced to dictionary spellings.

/** っ, ッ and ー: what Yomitan treats as emphatic. */
const EMPHATIC = /[っッー]/;

/**
 * Collapse runs of っ/ッ/ー inside the word to one, or remove them (`fullCollapse`); leading and
 * trailing ones are kept. すっっごーーい → すっごーい / すごい.
 * From Yomitan's collapseEmphaticSequences (ext/js/language/ja/japanese.js, GPL-3.0).
 */
export function collapseEmphaticSequences(text: string, fullCollapse: boolean): string {
  let left = 0;
  while (left < text.length && EMPHATIC.test(text[left])) left++;
  let right = text.length;
  while (right > left && EMPHATIC.test(text[right - 1])) right--;
  if (left === right) return text;
  const middle = text.slice(left, right).replace(/([っッー])\1*/g, fullCollapse ? '' : '$1');
  return text.slice(0, left) + middle + text.slice(right);
}

/** Wave dashes, used in subtitles as a long-vowel mark (うお〜). */
export const WAVE_DASH = /[〜～]/;

const VOWEL_ROWS: [vowel: string, kana: string][] = [
  ['あ', 'あぁかがさざただなはばぱまやゃらわゎ'],
  ['い', 'いぃきぎしじちぢにひびぴみりゐ'],
  ['う', 'うぅくぐすずつづぬふぶぷむゆゅるゔ'],
  ['え', 'えぇけげせぜてでねへべぺめれゑ'],
  ['お', 'おぉこごそぞとどのほぼぽもよょろを'],
];
const VOWEL_OF = new Map(VOWEL_ROWS.flatMap(([v, kana]) => [...kana].map((k) => [k, v] as const)));
const VOWEL_KANA = new Set('あいうえおぁぃぅぇぉ');

/**
 * Dictionary spellings to try for hiragana text with a drawn-out vowel: each run of repeated
 * vowels, ー and 〜 becomes one ー (うおお〜 → うおー), or one repeated vowel (きゃあああ → きゃあ).
 * [] if nothing is drawn out. Far too loose for ordinary words (おおきい): callers must only
 * accept interjections.
 */
export function elongationVariants(hiragana: string): string[] {
  let bar = '', doubled = '';
  let vowel: string | undefined;
  let inRun = false, any = false;
  for (const c of hiragana) {
    const v = VOWEL_OF.get(c);
    if (vowel && (c === 'ー' || WAVE_DASH.test(c) || (VOWEL_KANA.has(c) && v === vowel))) {
      if (!inRun) { bar += 'ー'; doubled += vowel; }
      inRun = any = true;
      continue;
    }
    bar += c; doubled += c;
    vowel = v;
    inRun = false;
  }
  return any ? [bar, doubled].filter((t) => t !== hiragana) : [];
}
