import browser from 'webextension-polyfill';

const STYLESHEETS = ['theme.css', 'popup.css'];

export interface Mounted { root: ShadowRoot; host: HTMLElement; dispose(): void }

/** Load our CSS into the shadow root. Constructable sheets avoid page CSP `style-src` limits. */
async function injectStyles(root: ShadowRoot): Promise<void> {
  const texts = await Promise.all(STYLESHEETS.map(async (f) => {
    try {
      const url = browser.runtime.getURL(f);
      const res = await fetch(url);
      if (!res.ok) {
        console.warn(`[mannengo] stylesheet ${url} failed: HTTP ${res.status}`);
        return '';
      }
      return await res.text();
    } catch (e) {
      console.warn(`[mannengo] could not load ${f}`, e);
      return '';
    }
  }));
  const css = texts.join('\n');
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  } catch {
    const style = document.createElement('style');
    style.textContent = css;
    root.prepend(style);
  }
}

function fullscreenElement(): Element | null {
  const d = document as Document & { webkitFullscreenElement?: Element | null };
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}

/**
 * One closed-shadow host laid over the video. It lives in <body>, or inside the fullscreen
 * element while one exists so the overlay and popup stay visible in fullscreen.
 */
export function mountRoot(video: HTMLVideoElement): Mounted {
  const host = document.createElement('mannengo-root');
  Object.assign(host.style, {
    position: 'fixed', left: '0px', top: '0px', width: '0px', height: '0px',
    margin: '0', padding: '0', border: '0', zIndex: '2147483647', pointerEvents: 'none',
    display: 'block', contain: 'layout style',
  } satisfies Partial<CSSStyleDeclaration>);
  const root = host.attachShadow({ mode: 'closed' });
  void injectStyles(root);

  const place = () => {
    const r = video.getBoundingClientRect();
    host.style.left = `${r.left}px`;
    host.style.top = `${r.top}px`;
    host.style.width = `${r.width}px`;
    host.style.height = `${r.height}px`;
  };

  let warnedReplaced = false;
  const reparent = () => {
    const fs = fullscreenElement();
    // A fullscreened replaced element (<video>, <iframe>, <canvas>) can't hold children; fall back to body.
    const replaced = !!fs && /^(VIDEO|IFRAME|CANVAS)$/.test(fs.tagName);
    if (replaced && !warnedReplaced) {
      warnedReplaced = true;
      console.warn(`[mannengo] fullscreen element is a <${fs!.tagName.toLowerCase()}>; the overlay can't render inside it.`);
    }
    const parent = fs && !replaced ? fs : document.body;
    if (host.parentNode !== parent) parent.appendChild(host);
    place();
  };

  const onFullscreen = () => reparent();
  const onViewport = () => place();
  document.addEventListener('fullscreenchange', onFullscreen);
  document.addEventListener('webkitfullscreenchange', onFullscreen);
  window.addEventListener('scroll', onViewport, { capture: true, passive: true });
  window.addEventListener('resize', onViewport, { passive: true });
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(onViewport) : null;
  ro?.observe(video);
  video.addEventListener('timeupdate', onViewport); // pages also move the player without any resize

  reparent();

  return {
    root,
    host,
    dispose() {
      document.removeEventListener('fullscreenchange', onFullscreen);
      document.removeEventListener('webkitfullscreenchange', onFullscreen);
      window.removeEventListener('scroll', onViewport, { capture: true });
      window.removeEventListener('resize', onViewport);
      ro?.disconnect();
      video.removeEventListener('timeupdate', onViewport);
      host.remove();
    },
  };
}
