import browser from 'webextension-polyfill';
import { findThumbnail } from '../media/thumbnail';
import type { CueStore } from '../subtitles/cueStore';
import type { Cue, MediaInfo } from '../shared/types';
import type { SiteAdapter } from './adapter';
import { hostIs, largestVideo } from './dom';
import { isJapaneseTimedText, isTimedTextMessage, timedTextVideoId } from './youtubeTimedtext';

interface Json3 { events?: { tStartMs?: number; dDurationMs?: number; segs?: { utf8?: string }[] }[] }

/** YouTube json3 timedtext → cues (seconds). Window/style events without segs are skipped. */
export function parseJson3(body: string): Cue[] {
  let data: Json3;
  try { data = JSON.parse(body) as Json3; } catch { return []; }
  const cues: Cue[] = [];
  for (const ev of data.events ?? []) {
    if (!ev.segs || typeof ev.tStartMs !== 'number') continue;
    const text = ev.segs.map((s) => s.utf8 ?? '').join('').trim();
    if (!text) continue;
    const start = ev.tStartMs / 1000;
    cues.push({ start, end: start + (ev.dDurationMs ?? 0) / 1000, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

const currentVideoId = (): string | null => {
  const u = new URL(location.href);
  return u.searchParams.get('v') ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/)?.[1] ?? null;
};

// Timedtext can arrive before the content side (re-)attaches, e.g. right after an SPA navigation.
// Keep the latest Japanese track per video id and replay it on attach.
const latest = new Map<string, string>();
let listening = false;
const subscribers = new Set<(videoId: string | null, body: string) => void>();
function listen(): void {
  if (listening) return;
  listening = true;
  window.addEventListener('message', (e: MessageEvent) => {
    if (e.source !== window || !isTimedTextMessage(e.data) || !isJapaneseTimedText(e.data.url)) return;
    const id = timedTextVideoId(e.data.url);
    if (id) {
      latest.delete(id);
      latest.set(id, e.data.body);
      if (latest.size > 8) latest.delete(latest.keys().next().value!);
    }
    for (const s of subscribers) s(id, e.data.body);
  });
}

let injected = false;
/** Install the fetch/XHR hook in the page world. Call as early as possible (document_start). */
export function injectYoutubeMainWorld(doc: Document = document): void {
  if (injected) return;
  injected = true;
  listen();
  const s = doc.createElement('script');
  s.src = browser.runtime.getURL('youtube-main-world.js');
  s.async = false;
  (doc.head ?? doc.documentElement).appendChild(s);
  s.addEventListener('load', () => s.remove());
}

export const youtube: SiteAdapter = {
  id: 'youtube',
  matches: (l) => hostIs(l, /(^|\.)youtube\.com$/),
  findVideo: (doc) => largestVideo(doc, { prefer: '#movie_player video' }),
  mediaInfo(doc): MediaInfo | null {
    const title = doc.querySelector('meta[name="title"]')?.getAttribute('content')?.trim()
      || doc.title.replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube\s*$/, '').trim();
    if (!title) return null;
    return { site: 'youtube', url: doc.location?.href ?? doc.URL, showTitle: title, thumbnailUrl: findThumbnail(doc) };
  },
  attach(_video: HTMLVideoElement, store: CueStore) {
    listen();
    const accept = (id: string | null, body: string) => {
      const now = currentVideoId();
      if (id && now && id !== now) return; // previous video's track arriving late
      const cues = parseJson3(body);
      if (cues.length) store.set(cues);
    };
    const vid = currentVideoId();
    const cached = vid ? latest.get(vid) : undefined;
    if (cached) accept(vid, cached);
    subscribers.add(accept);
    return { dispose: () => { subscribers.delete(accept); }, contextComplete: true };
  },
  nativeCaptionCss: '.ytp-caption-window-container, .caption-window { display: none !important; }',
  capturesMedia: true,
};
