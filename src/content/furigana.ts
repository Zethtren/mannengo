/*
 * Copyright (C) 2024-2026  Yomitan Authors
 * Copyright (C) 2026  Mannengo contributors (modified from Yomitan, 2026)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
// Port of distributeFurigana, distributeFuriganaInflected and their helpers from Yomitan's ext/js/language/ja/japanese.js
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

const commonPrefix = (a: string, b: string): number => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i;
};

/** Same, for a word as it appears in text (`source`): 食べる/たべる/食べた → 食(た) べた. */
export function distributeFuriganaInflected(term: string, reading: string, source: string): FuriganaSegment[] {
  const src = toHira(source);
  let main = term;
  let stem = commonPrefix(toHira(term), src);
  const readingStem = commonPrefix(toHira(reading), src);
  if (readingStem > 0 && readingStem >= stem) { // written in kana
    main = reading;
    stem = readingStem;
    reading = source.slice(0, stem) + reading.slice(stem);
  }
  const out: FuriganaSegment[] = [];
  if (stem > 0) {
    main = source.slice(0, stem) + main.slice(stem);
    let end = 0;
    for (const s of distributeFurigana(main, reading)) {
      const start = end;
      end += s.text.length;
      if (end <= stem) out.push(s);
      else if (start < stem) out.push({ text: main.slice(start, stem), reading: '' });
      if (end >= stem) break;
    }
  }
  if (stem < source.length) {
    const rest = source.slice(stem);
    const last = out[out.length - 1];
    if (last && !last.reading) last.text += rest;
    else out.push({ text: rest, reading: '' });
  }
  return out;
}
