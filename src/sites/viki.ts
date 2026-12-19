import { findThumbnail } from '../media/thumbnail';
import type { MediaInfo } from '../shared/types';
import type { SiteAdapter } from './adapter';
import { hostIs, largestVideo } from './dom';
import { domCaptionSource } from './domCaptions';

// Rakuten Viki plays through a video.js-based player that renders text tracks into the DOM.
// Selectors: video.js text-track cues first, then a generic subtitle container for non-vjs
// builds. Not yet verified live 2026-12-19.
export const VIKI_CAPTION_SELECTORS = [
  '.vjs-text-track-cue',
  '.vjs-text-track-display',
  '[class*="subtitle"]:not(button):not([role="menuitem"]):not([class*="menu"]):not([class*="button"])',
];

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const nameOf = (v: unknown): string | undefined => str((v as { name?: unknown } | null)?.name);

type Found = Omit<MediaInfo, 'site' | 'url'>;

/** JSON-LD TVEpisode / Episode (schema.org). Not yet verified live 2026-12-19. */
function fromJsonLd(doc: Document): Found | null {
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    let data: unknown;
    try { data = JSON.parse(s.textContent ?? ''); } catch { continue; }
    const items = (Array.isArray(data) ? data : [data, ...((data as { '@graph'?: unknown[] })?.['@graph'] ?? [])]) as Record<string, unknown>[];
    for (const it of items) {
      if (!it || typeof it !== 'object' || !/^(TV)?Episode$/.test(String(it['@type']))) continue;
      const show = nameOf(it.partOfSeries) ?? nameOf(it.partOfTVSeries) ?? nameOf(it.partOfSeason);
      if (!show) continue;
      const out: Found = { showTitle: show };
      const ep = num(it.episodeNumber);
      if (ep !== undefined) out.episodeNumber = ep;
      const title = str(it.name);
      if (title && title !== show && !/^(Episode|Ep\.?)\s*\d+$/i.test(title)) out.episodeTitle = title;
      return out;
    }
  }
  return null;
}

/** "Watch <show> Episode 3 [online …] | Rakuten Viki", "<show> - Episode 3 - Viki", "<show> | Rakuten Viki". */
export function parseVikiTitle(raw: string | null | undefined): Found | null {
  if (!raw) return null;
  const t = raw
    .replace(/\s*[-–|]\s*(Rakuten\s+)?Viki\s*$/i, '')
    .replace(/^Watch\s+/i, '')
    .replace(/\s+(online\s+)?with\s+.+\s+subtitles.*$/i, '')
    .replace(/\s+online.*$/i, '')
    .trim();
  if (!t || /^(Rakuten\s+)?Viki$/i.test(t)) return null;
  // The episode token must follow whitespace or a separator: "Prime 2" is a title, not "Prim" E2.
  const m = t.match(/^(.+?)(?:\s*[-–|:]\s*|\s+)(?:Episode|Ep\.?|E)\s*(\d+)(?:\s*[-–:|]\s*(.+))?$/i);
  if (!m) return { showTitle: t };
  const out: Found = { showTitle: m[1].trim(), episodeNumber: Number(m[2]) };
  if (m[3]?.trim()) out.episodeTitle = m[3].trim();
  return out;
}

export function parseVikiMedia(doc: Document, url: string): MediaInfo | null {
  const og = doc.querySelector('meta[property="og:title"]')?.getAttribute('content');
  const found = fromJsonLd(doc) ?? parseVikiTitle(og) ?? parseVikiTitle(doc.title);
  if (!found) return null;
  // Episode number from <title> when the richer source lacked it.
  if (found.episodeNumber === undefined) {
    const ep = parseVikiTitle(doc.title)?.episodeNumber ?? parseVikiTitle(og)?.episodeNumber;
    if (ep !== undefined) found.episodeNumber = ep;
  }
  const thumbnailUrl = findThumbnail(doc);
  return { site: 'viki', url, ...found, ...(thumbnailUrl ? { thumbnailUrl } : {}) };
}

export const viki: SiteAdapter = {
  id: 'viki',
  matches: (l) => hostIs(l, /(^|\.)viki\.com$/),
  findVideo: (doc) => largestVideo(doc),
  mediaInfo: (doc) => parseVikiMedia(doc, doc.location?.href ?? doc.URL),
  attach: (video, store) => ({ ...domCaptionSource(VIKI_CAPTION_SELECTORS, video, store), contextComplete: false }),
  // opacity (not display:none) so the player keeps rendering cue text into the DOM for us.
  nativeCaptionCss: '.vjs-text-track-display { opacity: 0 !important; }',
  // DRM-protected streams: text-only cards like the other DRM sites.
  capturesMedia: false,
};
