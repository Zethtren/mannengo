// Shared by the YouTube main-world hook and the content-side adapter. No imports: this ends up
// in the page's own JS world.

export const MESSAGE_SOURCE = 'kotoba-mine';

export interface TimedTextMessage { source: typeof MESSAGE_SOURCE; kind: 'timedtext'; url: string; body: string }

const isJa = (v: string | null) => !!v && /^ja(\b|-|_|$)/i.test(v);

/** A /api/timedtext response carrying Japanese: the track is ja (untranslated), or translated to ja. */
export function isJapaneseTimedText(url: string): boolean {
  let u: URL;
  try { u = new URL(url, 'https://www.youtube.com'); } catch { return false; }
  if (!u.pathname.endsWith('/api/timedtext')) return false;
  const tlang = u.searchParams.get('tlang');
  return tlang ? isJa(tlang) : isJa(u.searchParams.get('lang'));
}

export function isTimedTextMessage(d: unknown): d is TimedTextMessage {
  const m = d as Partial<TimedTextMessage> | null;
  return !!m && m.source === MESSAGE_SOURCE && m.kind === 'timedtext' && typeof m.url === 'string' && typeof m.body === 'string';
}

/** The video id a timedtext request belongs to (`v=`), if present. */
export function timedTextVideoId(url: string): string | null {
  try { return new URL(url, 'https://www.youtube.com').searchParams.get('v'); } catch { return null; }
}
