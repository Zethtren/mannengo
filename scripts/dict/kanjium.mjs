// Kanjium accents.txt: "headword<TAB>reading(hiragana)<TAB>pos[,pos...]"
export function parseAccents(text) {
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const [headword, reading, accents] = line.split('\t');
    if (!headword || !reading || !accents) continue;
    const nums = [...new Set(accents.split(',').map((s) => parseInt(s.trim(), 10)).filter(Number.isFinite))];
    if (nums.length) map.set(`${headword}\t${reading}`, nums);
  }
  return map;
}
