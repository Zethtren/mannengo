// Runs in YouTube's own JS world (injected as <script src> at document_start, before the player
// loads). Watches the player's /api/timedtext responses and forwards Japanese ones to the content
// script. YouTube's timedtext URLs carry per-session tokens, so reading the player's own response
// is the reliable way to get the track. Never alters the response or throws into page code.
import { isJapaneseTimedText, MESSAGE_SOURCE, type TimedTextMessage } from '../sites/youtubeTimedtext';

declare global { interface Window { __kotobaMineHooked?: boolean } }

function forward(url: string, body: string): void {
  if (!body || !isJapaneseTimedText(url)) return;
  const msg: TimedTextMessage = { source: MESSAGE_SOURCE, kind: 'timedtext', url, body };
  window.postMessage(msg, window.location.origin);
}

function urlOf(input: RequestInfo | URL): string {
  try {
    if (typeof input === 'string') return new URL(input, location.href).href;
    if (input instanceof URL) return input.href;
    return input.url;
  } catch {
    return '';
  }
}

if (!window.__kotobaMineHooked) {
  window.__kotobaMineHooked = true;

  const origFetch = window.fetch;
  window.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
    const p = origFetch.apply(this, args);
    const url = urlOf(args[0]);
    if (url.includes('/api/timedtext')) {
      p.then(async (res) => forward(res.url || url, await res.clone().text()))
        .catch(() => { /* never interfere with playback */ });
    }
    return p;
  } as typeof fetch;

  const XHR = XMLHttpRequest.prototype;
  const origOpen = XHR.open;
  const origSend = XHR.send;
  const URLS = new WeakMap<XMLHttpRequest, string>();
  XHR.open = function (this: XMLHttpRequest, ...args: unknown[]) {
    try { URLS.set(this, new URL(String(args[1]), location.href).href); } catch { /* ignore */ }
    return (origOpen as (...a: unknown[]) => void).apply(this, args);
  } as typeof XHR.open;
  XHR.send = function (this: XMLHttpRequest, ...args: unknown[]) {
    const url = URLS.get(this) ?? '';
    if (url.includes('/api/timedtext')) {
      this.addEventListener('load', () => {
        try {
          const t = this.responseType;
          const body = t === '' || t === 'text' ? this.responseText
            : t === 'json' ? JSON.stringify(this.response)
            : '';
          forward(this.responseURL || url, body);
        } catch { /* ignore */ }
      });
    }
    return (origSend as (...a: unknown[]) => void).apply(this, args);
  } as typeof XHR.send;
}

export {};
