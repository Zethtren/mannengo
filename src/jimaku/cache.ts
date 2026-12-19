import browser from 'webextension-polyfill';
import type { Cue, JimakuFile } from '../shared/types';
import { SHOW_PREFIX } from './memory';

/**
 * Parsed cues of downloaded Jimaku files, in storage.local under `km:subs:<url>[#<episode>]`
 * (zips are keyed per episode since we pick one file out of them). `km:subs-index` lists the
 * keys least-recently-used first, with their size, for eviction.
 */
export const CACHE_PREFIX = 'km:subs:';
const INDEX_KEY = 'km:subs-index';
interface IndexEntry { k: string; bytes: number }
export interface CacheLimits { maxFiles: number; maxBytes: number }
export const DEFAULT_LIMITS: CacheLimits = { maxFiles: 300, maxBytes: 50 * 1024 * 1024 };

const local = () => browser.storage.local;
const isZip = (f: JimakuFile) => f.name.toLowerCase().endsWith('.zip');

export function cacheKey(file: JimakuFile, episode: number | null): string {
  return `${CACHE_PREFIX}${file.url}${isZip(file) ? `#${episode ?? ''}` : ''}`;
}

// Index read-modify-writes are serialised so concurrent fetches can't drop each other's entries.
let queue: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}
async function readIndex(): Promise<IndexEntry[]> {
  const v = (await local().get(INDEX_KEY))[INDEX_KEY];
  return Array.isArray(v) ? (v as IndexEntry[]) : [];
}

export async function cachedCues(
  file: JimakuFile, episode: number | null, fetcher: () => Promise<Cue[]>, limits: CacheLimits = DEFAULT_LIMITS,
): Promise<Cue[]> {
  const k = cacheKey(file, episode);
  const hit = await locked(async () => {
    const cues = (await local().get(k))[k] as Cue[] | undefined;
    if (!cues) return undefined;
    const index = await readIndex();
    const i = index.findIndex((e) => e.k === k);
    if (i >= 0) { index.push(...index.splice(i, 1)); await local().set({ [INDEX_KEY]: index }); }
    return cues;
  });
  if (hit) return hit;
  const cues = await fetcher();
  if (!cues.length) return cues;
  await locked(async () => {
    const bytes = JSON.stringify(cues).length;
    const index = (await readIndex()).filter((e) => e.k !== k);
    index.push({ k, bytes });
    const evict: string[] = [];
    let total = index.reduce((n, e) => n + e.bytes, 0);
    while (index.length > 1 && (index.length > limits.maxFiles || total > limits.maxBytes)) {
      const old = index.shift()!;
      total -= old.bytes;
      evict.push(old.k);
    }
    if (evict.length) await local().remove(evict);
    await local().set({ [k]: cues, [INDEX_KEY]: index });
  }).catch((e) => console.warn('[kotoba-mine] subtitle cache write failed', e));
  return cues;
}

export interface SavedSummary { shows: number; files: number; bytes: number }

export async function savedSummary(): Promise<SavedSummary> {
  const all = await local().get(null);
  const index = Array.isArray(all[INDEX_KEY]) ? (all[INDEX_KEY] as IndexEntry[]) : [];
  return {
    shows: Object.keys(all).filter((k) => k.startsWith(SHOW_PREFIX)).length,
    files: index.length,
    bytes: index.reduce((n, e) => n + e.bytes, 0),
  };
}

/** Removes every remembered show and cached subtitle file. */
export async function clearSaved(): Promise<void> {
  await locked(async () => {
    const all = await local().get(null);
    const keys = Object.keys(all).filter((k) => k === INDEX_KEY || k.startsWith(CACHE_PREFIX) || k.startsWith(SHOW_PREFIX));
    if (keys.length) await local().remove(keys);
  });
}
