// JMnedict names → the usual reading of each all-kanji name, for furigana.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const KEEP = new Set(['surname', 'given', 'fem', 'masc', 'place', 'station', 'person', 'char']); // not 'unclass': too unreliable
const NAME = /^[㐀-䶿一-鿿豈-﫿々][㐀-䶿一-鿿豈-﫿々ヶケノ]+$/;
// Mirrors nameShardOf in src/shared/dictFormat.ts (.mjs cannot import .ts).
const nameShardOf = (name) => name.charCodeAt(0) % 256;

/**
 * Map of name → [reading, people]. JMnedict lists every reading (斉藤: さいと, さいとう, まえだ …)
 * without saying which is usual, so take the one most of its real people have; `people` is that count.
 * Ties: the reading with more kinds of use (place and surname), then the first listed.
 */
export function convertNames(jmnedict) {
  const names = new Map(); // name → Map<reading, { people, kinds }>
  const people = [];
  for (const e of jmnedict.words) {
    const kinds = new Set(e.translation.flatMap((t) => t.type).filter((t) => KEEP.has(t)));
    if (!kinds.size) continue;
    for (const k of e.kanji) {
      if (!NAME.test(k.text)) continue;
      const readings = e.kana.filter((r) => r.appliesToKanji.includes('*') || r.appliesToKanji.includes(k.text)).map((r) => r.text);
      if (!names.has(k.text)) names.set(k.text, new Map());
      for (const r of readings) {
        const had = names.get(k.text).get(r);
        names.get(k.text).set(r, { people: 0, kinds: (had?.kinds ?? 0) + kinds.size });
        if (kinds.has('person')) people.push([k.text, r]);
      }
    }
  }
  // Credit only the longest reading that fits: さいとうゆき is evidence for さいとう, not さいと.
  const credit = (part, fits) => {
    let best;
    for (const [r, n] of names.get(part) ?? []) if (fits(r) && (!best || r.length > best[0].length)) best = [r, n];
    if (best) best[1].people++;
  };
  for (const [name, reading] of people) {
    for (let i = 2; i < name.length; i++) credit(name.slice(0, i), (r) => reading.startsWith(r));
    for (let i = 1; i <= name.length - 2; i++) credit(name.slice(i), (r) => reading.endsWith(r));
  }
  const out = new Map();
  for (const [name, readings] of names) {
    let best;
    for (const [r, n] of readings) if (!best || n.people > best[1].people || (n.people === best[1].people && n.kinds > best[1].kinds)) best = [r, n];
    if (best) out.set(name, [best[0], best[1].people]);
  }
  return out;
}

/** dict/names/<shard>.json, sharded by first character so one file covers every name starting at a position. */
export function writeNames(names, outDir) {
  const shards = new Map();
  for (const [name, v] of names) {
    const s = nameShardOf(name);
    if (!shards.has(s)) shards.set(s, {});
    shards.get(s)[name] = v;
  }
  mkdirSync(join(outDir, 'names'), { recursive: true });
  for (const [s, obj] of shards) writeFileSync(join(outDir, 'names', `${s}.json`), JSON.stringify(obj));
}
