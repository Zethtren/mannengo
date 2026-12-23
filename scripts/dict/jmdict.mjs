// Convert a parsed jmdict-simplified (eng) JSON document into DictEntry[].
// Extra non-contract field `forms` (all kanji + kana spellings) is attached for
// indexing by writeShards, which strips it before writing entries.

const HIDDEN_KANJI = new Set(['sK', 'rK', 'oK']);

function appliesTo(list, text) {
  return !list || list.length === 0 || list.includes('*') || list.includes(text);
}

const toHiragana = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

export function convertJmdict(json) {
  const tags = json.tags ?? {};
  const expand = (codes) => (codes ?? []).map((c) => tags[c] ?? c);
  const out = [];
  for (const w of json.words ?? []) {
    const kanji = w.kanji ?? [];
    const kana = w.kana ?? [];
    if (kana.length === 0) continue;
    // Search-only (sK), rarely used (rK) and outdated (oK) spellings stay searchable via `forms`
    // but never become the headword: の's 乃/之 or いけない's 行けない would otherwise be shown
    // and ranked as kanji words.
    const usable = kanji.find((k) => !(k.tags ?? []).some((t) => HIDDEN_KANJI.has(t)));
    const headword = usable ? usable.text : kana[0].text;
    const readingForm = usable
      ? (kana.find((k) => appliesTo(k.appliesToKanji, headword)) ?? kana[0])
      : kana[0];
    // The headword's other readings (魚: うお beside さかな), ignoring katakana twins.
    const seen = new Set([toHiragana(readingForm.text)]);
    const altReadings = [];
    for (const k of usable ? kana : []) {
      if (seen.has(toHiragana(k.text)) || !appliesTo(k.appliesToKanji, headword)) continue;
      seen.add(toHiragana(k.text));
      altReadings.push({ reading: k.text, pitch: [] });
    }
    const senses = [];
    for (const s of w.sense ?? []) {
      const glosses = (s.gloss ?? []).map((g) => g.text).filter(Boolean);
      if (glosses.length === 0) continue;
      senses.push({ pos: expand(s.partOfSpeech), glosses, misc: expand(s.misc) });
    }
    const forms = [...new Set([...kanji.map((k) => k.text), ...kana.map((k) => k.text)])];
    out.push({
      id: Number(w.id),
      headword,
      reading: readingForm.text,
      senses,
      definitionsJa: [],
      pitch: [],
      ...(altReadings.length ? { altReadings } : {}),
      common: kanji.some((k) => k.common) || kana.some((k) => k.common),
      forms,
      kanjiForms: kanji.map((k) => k.text),
    });
  }
  return out;
}
