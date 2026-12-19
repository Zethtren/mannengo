import browser from 'webextension-polyfill';
import { findThumbnail } from '../media/thumbnail';
import {
  crunchyrollKey, STATE_AREA, stateArea, type CrunchyrollState,
} from '../popup/crunchyrollState';
import { loadShowMemory } from '../jimaku/memory';
import { pickFileIndex } from '../jimaku/release';
import { send } from '../shared/messaging';
import type { CueStore } from '../subtitles/cueStore';
import type { JimakuFile, MediaInfo } from '../shared/types';
import type { SiteAdapter } from './adapter';
import { hostIs, largestVideo } from './dom';
import { requestTopMediaInfo } from './frames';

// Watch-page metadata, most structured source first: JSON-LD TVEpisode, then og:title, then
// <title>. Formats modelled on asbplayer's "<series> SxxEyy - <title>" basename
// (github.com/killergerbah/asbplayer @ d096688, extension/src/entrypoints/crunchyroll-page.ts).
// Not yet verified live 2026-12-19.

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(v) ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const nameOf = (v: unknown): string | undefined => str((v as { name?: unknown } | null)?.name);

const seriesIdOf = (s: { url?: unknown; '@id'?: unknown } | undefined): string | undefined => {
  for (const v of [s?.url, s?.['@id']]) {
    if (typeof v !== 'string') continue;
    try { const id = new URL(v, 'https://www.crunchyroll.com').pathname.match(/\/series\/([^/?#]+)/)?.[1]; if (id) return id; } catch { /* ignore */ }
  }
  return undefined;
};

function fromJsonLd(doc: Document): Omit<MediaInfo, 'site' | 'url'> | null {
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    let data: unknown;
    try { data = JSON.parse(s.textContent ?? ''); } catch { continue; }
    const items = (Array.isArray(data) ? data : [data, ...((data as { '@graph'?: unknown[] })?.['@graph'] ?? [])]) as Record<string, unknown>[];
    for (const it of items) {
      if (!it || typeof it !== 'object' || it['@type'] !== 'TVEpisode') continue;
      const show = nameOf(it.partOfSeries) ?? nameOf(it.partOfSeason);
      if (!show) continue;
      return {
        showTitle: show,
        episodeTitle: str(it.name),
        episodeNumber: num(it.episodeNumber),
        seasonNumber: num((it.partOfSeason as { seasonNumber?: unknown } | undefined)?.seasonNumber),
        seriesId: seriesIdOf((it.partOfSeries as { url?: unknown; '@id'?: unknown } | undefined)),
      };
    }
  }
  return null;
}

/** "[Watch] <show> [Season N] Episode M[ - <title>][ - Watch on Crunchyroll| | Crunchyroll]" and "<show> S01E05 - <title>". */
function fromTitle(raw: string | undefined | null): Omit<MediaInfo, 'site' | 'url'> | null {
  if (!raw) return null;
  const t = raw
    .replace(/\s*[-–|]\s*(Watch on\s+)?Crunchyroll\s*$/i, '')
    .replace(/^Watch\s+/i, '')
    .trim();
  const m = t.match(/^(.+?)\s+(?:Season\s+(\d+)\s+)?(?:Episode|Ep\.?|E)\s*(\d+)(?:\s*[-–:|]\s*(.+))?$/i)
    ?? t.match(/^(.+?)\s+S(\d+)E(\d+)(?:\s*[-–:|]\s*(.+))?$/i)
    ?? t.match(/^(.+?)\s+()第\s*(\d+)\s*話(?:\s*[-–:|「]?\s*(.+?)」?)?$/);
  if (!m) return null;
  return {
    showTitle: m[1].trim(),
    seasonNumber: m[2] ? Number(m[2]) : undefined,
    episodeNumber: Number(m[3]),
    episodeTitle: m[4]?.trim() || undefined,
  };
}

const watchId = (href: string): string | null => {
  try { return new URL(href, 'https://www.crunchyroll.com').pathname.match(/\/watch\/([^/?#]+)/)?.[1] ?? null; } catch { return null; }
};

/** The episode URL the page metadata describes: JSON-LD TVEpisode url, og:url, or canonical. */
function metadataUrl(doc: Document): string | null {
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const d = JSON.parse(s.textContent ?? '') as { '@type'?: string; url?: unknown };
      if (d?.['@type'] === 'TVEpisode' && typeof d.url === 'string') return d.url;
    } catch { /* ignore */ }
  }
  return doc.querySelector('meta[property="og:url"]')?.getAttribute('content')
    ?? doc.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null;
}

/**
 * Returns null when the metadata belongs to another episode: after an SPA navigation the head
 * can still describe the previous one until the app re-renders it.
 */
export function parseCrunchyrollMedia(doc: Document, url: string): MediaInfo | null {
  const here = watchId(url);
  const meta = metadataUrl(doc);
  if (here && meta && watchId(meta) !== here) return null;
  const og = doc.querySelector('meta[property="og:title"]')?.getAttribute('content');
  const found = fromJsonLd(doc) ?? fromTitle(og) ?? fromTitle(doc.title);
  if (!found) return null;
  // Fill season from <title> when only og:title/JSON-LD lacked it.
  const extra = found.seasonNumber === undefined ? fromTitle(doc.title) : null;
  const strip = (o: object) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  return {
    site: 'crunchyroll', url,
    ...strip({ ...found, seasonNumber: found.seasonNumber ?? extra?.seasonNumber, thumbnailUrl: findThumbnail(doc) }),
  } as MediaInfo;
}

async function resolveMedia(isLive: () => boolean): Promise<MediaInfo | null> {
  // Metadata for this episode can render after the player (or still be the previous episode's
  // after an SPA navigation); poll for ~5 s.
  for (let i = 0; i < 10 && isLive(); i++) {
    const m = crunchyroll.mediaInfo(document) ?? (await requestTopMediaInfo());
    if (m) return m;
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

// --- adapter ---------------------------------------------------------------------------------

export const crunchyroll: SiteAdapter = {
  id: 'crunchyroll',
  matches: (l) => hostIs(l, /(^|\.)crunchyroll\.com$/),
  findVideo: (doc) => largestVideo(doc),
  mediaInfo: (doc) => parseCrunchyrollMedia(doc, doc.location?.href ?? doc.URL),

  /**
   * Subtitles come from Jimaku. State is shared with the toolbar popup under
   * `km:crunchyroll:<tabId>` (see popup/crunchyrollState.ts): we write files/media/status, the
   * popup writes selectedIndex/offset (and files after a manual search).
   */
  attach(_video: HTMLVideoElement, store: CueStore) {
    let live = true;
    let key: string | null = null;
    let state: CrunchyrollState = { files: [], selectedIndex: 0, offset: 0, status: 'loading' };
    let loadSeq = 0;

    const write = async (patch: Partial<CrunchyrollState>) => {
      state = { ...state, ...patch };
      if (live && key) await stateArea().set({ [key]: state });
    };
    const fail = (e: unknown) => {
      if (!live) return;
      const error = e instanceof Error ? e.message : String(e);
      console.warn('[kotoba-mine] crunchyroll subtitles', e);
      void write({ status: 'error', error });
    };
    const load = async (file: JimakuFile | undefined) => {
      if (!file) return;
      const seq = ++loadSeq;
      // Episode fallback for files whose name carries no episode number.
      const cues = await send('jimaku.fetch', { file, episode: state.media?.episodeNumber ?? null });
      if (live && seq === loadSeq) store.set(cues);
    };

    const onChanged = (changes: Record<string, browser.Storage.StorageChange>, area: string) => {
      if (!live || !key || area !== STATE_AREA || !changes[key]) return;
      const next = changes[key].newValue as CrunchyrollState | undefined;
      if (!next) return;
      const prev = state;
      state = next;
      store.offset = next.offset ?? 0;
      // Only a changed selection loads: our own writes (e.g. status 'error') must not refetch.
      const selected = (st: CrunchyrollState) => st.files?.[st.selectedIndex]?.url;
      if (next.selectedIndex !== prev.selectedIndex || selected(next) !== selected(prev)) {
        load(next.files?.[next.selectedIndex]).catch(fail);
      }
    };

    void (async () => {
      key = crunchyrollKey(await send('tab.id', {}));
      if (!live) return;
      browser.storage.onChanged.addListener(onChanged);
      store.offset = 0;
      await write({ status: 'loading', files: [], selectedIndex: 0, offset: 0, error: undefined });
      const media = await resolveMedia(() => live);
      if (!live) return;
      if (!media) { await write({ status: 'error', error: 'Could not read the show and episode from this page.' }); return; }
      await write({ media });
      // Restore what the user chose for this show (popup writes it; we only read).
      const mem = await loadShowMemory(media).catch(() => undefined);
      if (!live) return;
      const offset = mem?.offset ?? 0;
      store.offset = offset;
      const files = await send('jimaku.search', {
        media,
        ...(mem?.query ? { query: mem.query } : {}),
        ...(mem?.entryId !== undefined ? { entryId: mem.entryId } : {}),
      });
      if (!live) return;
      const selectedIndex = pickFileIndex(files, media.episodeNumber, mem?.release);
      await write({ files, selectedIndex, offset, status: files.length ? 'ready' : 'none' });
      await load(files[selectedIndex]);
    })().catch(fail);

    return {
      dispose() {
        live = false;
        loadSeq++;
        browser.storage.onChanged.removeListener(onChanged);
      },
      contextComplete: true,
    };
  },
  // Crunchyroll's own subtitles are usually English and canvas-rendered; leave them to the user.
  nativeCaptionCss: '',
  capturesMedia: false,
};

