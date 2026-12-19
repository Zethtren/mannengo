// kaikki.org Japanese-edition Wiktionary JSONL -> headword => up to 3 Japanese glosses.
const MAX_GLOSSES = 3;

export function stripWikiMarkup(s) {
  return s
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2')
    .replace(/<[^>]*>/g, '')
    .replace(/'{2,}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseJaWiktionaryLine(line, map) {
  if (!line.includes('"lang_code": "ja"') && !line.includes('"lang_code":"ja"')) return;
  let obj;
  try { obj = JSON.parse(line); } catch { return; }
  if (obj.lang_code !== 'ja' || !obj.word) return;
  const list = map.get(obj.word) ?? [];
  for (const sense of obj.senses ?? []) {
    for (const g of sense.glosses ?? []) {
      if (list.length >= MAX_GLOSSES) break;
      const clean = stripWikiMarkup(g);
      if (clean && !list.includes(clean)) list.push(clean);
    }
  }
  if (list.length) map.set(obj.word, list);
}

export function parseJaWiktionary(lines) {
  const map = new Map();
  for (const line of lines) if (line) parseJaWiktionaryLine(line, map);
  return map;
}
