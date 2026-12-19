import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Mirrors src/shared/dictFormat.ts (.mjs cannot import .ts); a test pins the layout via the TS helpers.
const SHARD_COUNT = 1024;
function fnv1a(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
export const shardOf = (term) => fnv1a(term) % SHARD_COUNT;
export const entryChunkOf = (id) => id >> 8;

// Join Japanese glosses (by headword) and pitch (by headword+reading) onto entries.
export function enrichEntries(entries, accents, jaGlosses) {
  for (const e of entries) {
    for (const s of [e.headword, ...(e.forms ?? [])]) {
      if (e.definitionsJa.length === 0 && jaGlosses.has(s)) e.definitionsJa = jaGlosses.get(s);
      if (e.pitch.length === 0 && accents.has(`${s}\t${e.reading}`)) e.pitch = accents.get(`${s}\t${e.reading}`);
    }
  }
  return entries;
}

export function writeShards(entries, outDir) {
  const terms = new Map(); // shard -> Map<term, Set<id>>
  const chunks = new Map(); // chunk -> Record<id, DictEntry>
  for (const e of entries) {
    const { forms, ...entry } = e;
    const chunk = entryChunkOf(e.id);
    if (!chunks.has(chunk)) chunks.set(chunk, {});
    chunks.get(chunk)[e.id] = entry;
    for (const t of new Set([e.headword, e.reading, ...(forms ?? [])])) {
      const shard = shardOf(t);
      if (!terms.has(shard)) terms.set(shard, new Map());
      const m = terms.get(shard);
      if (!m.has(t)) m.set(t, new Set());
      m.get(t).add(e.id);
    }
  }
  mkdirSync(join(outDir, 'terms'), { recursive: true });
  mkdirSync(join(outDir, 'entries'), { recursive: true });
  for (const [shard, m] of terms) {
    const obj = {};
    for (const [t, ids] of m) obj[t] = [...ids].sort((a, b) => a - b);
    writeFileSync(join(outDir, 'terms', `${shard}.json`), JSON.stringify(obj));
  }
  for (const [chunk, obj] of chunks) writeFileSync(join(outDir, 'entries', `${chunk}.json`), JSON.stringify(obj));
  writeFileSync(
    join(outDir, 'meta.json'),
    JSON.stringify({ version: 1, entryCount: entries.length, builtAt: new Date().toISOString() }),
  );
}
