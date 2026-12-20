import browser from 'webextension-polyfill';
import { findThumbnail } from '../media/thumbnail';
import type { CueStore } from '../subtitles/cueStore';
import type { Cue, MediaInfo } from '../shared/types';
import type { SiteAdapter } from './adapter';
import { hostIs, largestVideo } from './dom';
import { domCaptionSource } from './domCaptions';

/** YouTube's own rendered caption lines (the DOM fallback reads these). */
export const YOUTUBE_CAPTION_SELECTORS = ['.ytp-caption-window-container .caption-window', '.ytp-caption-segment'];
const HAS_JAPANESE = /[ぁ-ゖァ-ヺ一-鿿々]/;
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

const currentVideoId = (href: string = location.href): string | null => {
  let u: URL;
  try { u = new URL(href, 'https://www.youtube.com'); } catch { return null; }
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
  s.addEventListener('error', () => console.warn('[kotoba-mine] youtube: caption hook script failed to load (blocked by the page?)'));
}

export const youtube: SiteAdapter = {
  id: 'youtube',
  matches: (l) => hostIs(l, /(^|\.)youtube\.com$/),
  findVideo: (doc) => largestVideo(doc, { prefer: '#movie_player video' }),
  mediaInfo(doc): MediaInfo | null {
    const url = doc.location?.href ?? doc.URL;
    const id = currentVideoId(url);
    // YouTube's SPA does not update <head> meta/og tags on navigation; trust them only when
    // og:url/canonical names the current video. document.title is kept current.
    const headUrl = doc.querySelector('meta[property="og:url"]')?.getAttribute('content')
      ?? doc.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '';
    const headFresh = !!id && !!headUrl && currentVideoId(headUrl) === id;
    const fromTitle = doc.title.replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube\s*$/, '').trim();
    const title = (headFresh ? doc.querySelector('meta[name="title"]')?.getAttribute('content')?.trim() : '') || fromTitle;
    if (!title || title === 'YouTube') return null;
    const thumbnailUrl = headFresh ? findThumbnail(doc) : id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : undefined;
    return { site: 'youtube', url, showTitle: title, thumbnailUrl };
  },
  attach(video: HTMLVideoElement, store: CueStore) {
    listen();
    // Fallback: until the player's caption file reaches us (the page hook can be blocked), read
    // the Japanese captions YouTube displays, like the Netflix adapter does. The full track,
    // once it arrives, replaces those cues and the DOM reader stops.
    let dom: { dispose(): void } | null = domCaptionSource(YOUTUBE_CAPTION_SELECTORS, video, store, { accept: (t) => HAS_JAPANESE.test(t) });
    let fromTrack = false;
    const accept = (id: string | null, body: string) => {
      const now = currentVideoId();
      if (id && now && id !== now) return; // previous video's track arriving late
      const cues = parseJson3(body);
      console.info(`[kotoba-mine] youtube: parsed ${cues.length} subtitle lines`);
      if (!cues.length) return;
      dom?.dispose(); dom = null;
      fromTrack = true;
      store.set(cues);
    };
    const vid = currentVideoId();
    const cached = vid ? latest.get(vid) : undefined;
    if (cached) accept(vid, cached);
    subscribers.add(accept);
    return {
      dispose: () => { subscribers.delete(accept); dom?.dispose(); dom = null; },
      // Read live by the miner: DOM-read cues only know the lines seen so far.
      get contextComplete() { return fromTrack; },
    };
  },
  // opacity (not display:none) keeps YouTube rendering caption text for the DOM fallback.
  nativeCaptionCss: '.ytp-caption-window-container, .caption-window { opacity: 0 !important; }',
  capturesMedia: true,
};
