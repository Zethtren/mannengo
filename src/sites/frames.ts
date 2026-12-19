// Top frame / player iframe. Some players (Crunchyroll's) live in an iframe whose document has no
// show/episode metadata; the frame that owns the <video> asks the top frame for it.
import type { MediaInfo } from '../shared/types';
import type { SiteAdapter } from './adapter';

const MSG = 'kotoba-mine';
type MediaMsg = { source: typeof MSG; kind: 'mediaInfo?'; id: string } | { source: typeof MSG; kind: 'mediaInfo'; id: string; media: MediaInfo | null };

/** Top frame: answer child frames' metadata requests. Returns dispose. */
export function serveMediaInfo(adapter: SiteAdapter, win: Window = window): () => void {
  const onMsg = (e: MessageEvent) => {
    const d = e.data as MediaMsg | null;
    if (!d || d.source !== MSG || d.kind !== 'mediaInfo?' || !e.source || e.source === win) return;
    const reply: MediaMsg = { source: MSG, kind: 'mediaInfo', id: d.id, media: adapter.mediaInfo(win.document) };
    (e.source as Window).postMessage(reply, e.origin && e.origin !== 'null' ? e.origin : '*');
  };
  win.addEventListener('message', onMsg);
  return () => win.removeEventListener('message', onMsg);
}

/** Child frame: ask the top frame for its MediaInfo (null in the top frame or on timeout). */
export function requestTopMediaInfo(timeoutMs = 1500): Promise<MediaInfo | null> {
  if (window.top === window || !window.top) return Promise.resolve(null);
  const top = window.top;
  const id = Math.random().toString(36).slice(2);
  return new Promise((resolve) => {
    const done = (m: MediaInfo | null) => { window.removeEventListener('message', onMsg); clearTimeout(timer); resolve(m); };
    const onMsg = (e: MessageEvent) => {
      const d = e.data as MediaMsg | null;
      if (e.source === top && d?.source === MSG && d.kind === 'mediaInfo' && d.id === id) done(d.media);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    window.addEventListener('message', onMsg);
    top.postMessage({ source: MSG, kind: 'mediaInfo?', id } satisfies MediaMsg, '*');
  });
}

type NavMsg = { source: typeof MSG; kind: 'navigated'; media: MediaInfo | null };

/**
 * Top frame: tell child frames the page navigated. A player iframe can survive an SPA episode
 * change with its own URL unchanged, so it can't detect the navigation by itself.
 */
export function broadcastNavigation(media: MediaInfo | null, win: Window = window): void {
  const msg: NavMsg = { source: MSG, kind: 'navigated', media };
  for (let i = 0; i < win.frames.length; i++) {
    try { win.frames[i].postMessage(msg, '*'); } catch { /* detached frame */ }
  }
}

/** Child frame: called when the top frame reports a navigation. Returns dispose. */
export function onTopNavigation(cb: (media: MediaInfo | null) => void, win: Window = window): () => void {
  const onMsg = (e: MessageEvent) => {
    const d = e.data as NavMsg | null;
    if (win.top && e.source === win.top && d?.source === MSG && d.kind === 'navigated') cb(d.media ?? null);
  };
  win.addEventListener('message', onMsg);
  return () => win.removeEventListener('message', onMsg);
}
