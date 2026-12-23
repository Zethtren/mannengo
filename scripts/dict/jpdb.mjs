// JPDB frequency (Yomitan term_meta_bank rows, Kuuube's "JPDB v2.2 Frequency Kana" build).
// Row shapes:
//   [term, 'freq', { reading, frequency: { value, displayValue } }]   kanji term + reading
//   [term, 'freq', { value, displayValue }]                           kana term, no reading
// Values are ranks (lower = more frequent); a "㋕" displayValue is the rank of the word written in kana.

const toHiragana = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** rows → Map: `${term}\t${hiraganaReading}` for reading rows, `${term}` for reading-less rows; value = min rank. */
export function parseJpdbFreq(rows) {
  const m = new Map();
  const put = (k, v) => { if (Number.isFinite(v) && v > 0 && !(m.get(k) <= v)) m.set(k, v); };
  for (const row of rows) {
    if (!Array.isArray(row) || row[1] !== 'freq' || typeof row[0] !== 'string') continue;
    const d = row[2];
    if (d == null) continue;
    if (typeof d === 'number') { put(row[0], d); continue; }
    if (typeof d.reading === 'string') {
      const f = d.frequency;
      const v = typeof f === 'number' ? f : f?.value;
      put(`${row[0]}\t${toHiragana(d.reading)}`, v);
      // ㋕ rows: how often this (kanji) word is written in kana. Kept separately as `㋕term\treading`.
      if (typeof f === 'object' && String(f?.displayValue ?? '').endsWith('㋕')) put(`㋕${row[0]}\t${toHiragana(d.reading)}`, v);
    } else {
      put(row[0], d.value);
    }
  }
  return m;
}

/**
 * Attach `freq` (JPDB rank) and `kanaFreq` (rank of the word written in kana) to entries. Kanji-headword entries join only on their kanji spellings
 * plus matching reading; kana-headword entries only on reading-less rows for their kana forms, so a
 * bare kana row (いく) never ranks a kanji word that merely shares the reading.
 */
export function applyFreq(entries, freq) {
  const set = (target, best, kana) => {
    if (best !== Infinity) target.freq = best;
    if (kana !== Infinity) target.kanaFreq = kana;
  };
  for (const e of entries) {
    const kanji = e.kanjiForms ?? [];
    if (!kanji.includes(e.headword)) {
      // Headword only: an alternate kana spelling (ろ for ろう) is often a different, unrelated word.
      const f = freq.get(e.headword) ?? Infinity;
      set(e, f, f);
      continue;
    }
    // Every reading gets only its own ranks: さかな's say nothing about 魚 read うお.
    for (const r of [e, ...(e.altReadings ?? [])]) {
      const reading = toHiragana(r.reading);
      let best = Infinity;
      let kana = Infinity;
      for (const s of kanji) {
        best = Math.min(best, freq.get(`${s}\t${reading}`) ?? Infinity);
        kana = Math.min(kana, freq.get(`㋕${s}\t${reading}`) ?? Infinity);
      }
      set(r, best, kana);
    }
  }
  return entries;
}
