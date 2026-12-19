// Convert a parsed jmdict-simplified (eng) JSON document into DictEntry[].
// Extra non-contract field `forms` (all kanji + kana spellings) is attached for
// indexing by writeShards, which strips it before writing entries.

function appliesTo(list, text) {
  return !list || list.length === 0 || list.includes('*') || list.includes(text);
}

export function convertJmdict(json) {
  const tags = json.tags ?? {};
  const expand = (codes) => (codes ?? []).map((c) => tags[c] ?? c);
  const out = [];
  for (const w of json.words ?? []) {
    const kanji = w.kanji ?? [];
    const kana = w.kana ?? [];
    if (kana.length === 0) continue;
    const headword = kanji.length ? kanji[0].text : kana[0].text;
    const readingForm = kanji.length
      ? (kana.find((k) => appliesTo(k.appliesToKanji, headword)) ?? kana[0])
      : kana[0];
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
      common: kanji.some((k) => k.common) || kana.some((k) => k.common),
      forms,
      kanjiForms: kanji.map((k) => k.text),
    });
  }
  return out;
}
