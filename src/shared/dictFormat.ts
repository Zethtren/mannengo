export const SHARD_COUNT = 1024;

export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
export function shardOf(term: string): number { return fnv1a(term) % SHARD_COUNT; }
// dist layout: dict/meta.json {version, entryCount, builtAt}
//              dict/terms/<shard>.json  : Record<term, number[]>   (term = headword or kana reading -> entry ids)
//              dict/entries/<id >> 8>.json : Record<id, DictEntry>
//              dict/names/<shard>.json : Record<name, [reading, people]> (people = how many real people in JMnedict read it so)
export function nameShardOf(name: string): number { return name.charCodeAt(0) % 256; }
export function entryChunkOf(id: number): number { return id >> 8; }
