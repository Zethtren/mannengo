import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('webextension-polyfill', () => ({
  default: { runtime: { getURL: (p: string) => `safari-web-extension://x/${p}`, sendMessage: vi.fn() } },
}));
vi.stubGlobal('fetch', vi.fn(async () => new Response(':host{}')));

import { mountRoot } from '../../src/content/mount';

function setFullscreen(el: Element | null) {
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => el });
  document.dispatchEvent(new Event('fullscreenchange'));
}

describe('mountRoot', () => {
  afterEach(() => { setFullscreen(null); document.body.innerHTML = ''; });

  it('creates a closed-shadow host in body', () => {
    const video = document.createElement('video');
    document.body.appendChild(video);
    const m = mountRoot(video);
    expect(m.host.parentElement).toBe(document.body);
    expect(m.host.shadowRoot).toBeNull(); // closed
    expect(m.root).toBeTruthy();
    m.dispose();
    expect(m.host.isConnected).toBe(false);
  });

  it('moves into the fullscreen element and back to body on exit', () => {
    const video = document.createElement('video');
    const div = document.createElement('div');
    div.appendChild(video);
    document.body.appendChild(div);
    const m = mountRoot(video);
    setFullscreen(div);
    expect(m.host.parentElement).toBe(div);
    setFullscreen(null);
    expect(m.host.parentElement).toBe(document.body);
    m.dispose();
  });
});
