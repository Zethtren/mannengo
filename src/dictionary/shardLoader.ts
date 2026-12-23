import type { DictEntry } from '../shared/types';

/** Source of dictionary shards (see src/shared/dictFormat.ts for the on-disk layout). */
export interface ShardLoader {
  /** dict/terms/<shard>.json: term (headword or kana reading) → entry ids. */
  terms(shard: number): Promise<Record<string, number[]>>;
  /** dict/entries/<chunk>.json: entry id → entry. */
  entries(chunk: number): Promise<Record<number, DictEntry>>;
  /** dict/names/<shard>.json: name → usual reading, and how many known people read it so. */
  names?(shard: number): Promise<Names>;
}
export type Names = Record<string, [reading: string, people: number]>;

const CACHE_SIZE = 64;

/** Tiny promise LRU: Map iteration order is insertion order, so re-insert on hit. */
class Lru<V> {
  private map = new Map<number, Promise<V>>();
  constructor(private readonly max: number) {}

  get(key: number, load: () => Promise<V>): Promise<V> {
    const hit = this.map.get(key);
    if (hit) {
      this.map.delete(key);
      this.map.set(key, hit);
      return hit;
    }
    const p = load();
    this.map.set(key, p);
    p.catch(() => { if (this.map.get(key) === p) this.map.delete(key); }); // don't cache failures
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as number);
    return p;
  }
}

/**
 * Loads shards over fetch. `baseUrl` is the dict directory, normally
 * `browser.runtime.getURL('dict/')`. Keeps the `cacheSize` most recently used term shards,
 * entry chunks and name shards (each). A missing (404) file is treated as empty; a missing
 * terms shard (a full build writes all of them) logs one warning per loader.
 */
export function fetchShardLoader(baseUrl: string, cacheSize = CACHE_SIZE): ShardLoader {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  let warned = false;
  const getJson = async <T>(path: string): Promise<T> => {
    const res = await fetch(base + path);
    if (res.status === 404) {
      if (!warned && path.startsWith('terms/')) {
        warned = true;
        console.warn(`[mannengo] dictionary shard ${path} is missing: the dictionary is not built or incomplete (run npm run build:dict, then rebuild)`);
      }
      return {} as T;
    }
    if (!res.ok) throw new Error(`Dictionary file ${path} failed to load (HTTP ${res.status})`);
    return (await res.json()) as T;
  };
  const terms = new Lru<Record<string, number[]>>(cacheSize);
  const entries = new Lru<Record<number, DictEntry>>(cacheSize);
  const names = new Lru<Names>(cacheSize);
  return {
    names: (shard) => names.get(shard, () => getJson(`names/${shard}.json`)),
    terms: (shard) => terms.get(shard, () => getJson(`terms/${shard}.json`)),
    entries: (chunk) => entries.get(chunk, () => getJson(`entries/${chunk}.json`)),
  };
}
