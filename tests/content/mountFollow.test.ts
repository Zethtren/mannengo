import { it, expect, vi } from 'vitest';

vi.mock('webextension-polyfill', () => ({ default: { runtime: { getURL: (p: string) => p, sendMessage: vi.fn() } } }));
vi.stubGlobal('fetch', vi.fn(async () => new Response('')));

import { mountRoot } from '../../src/content/mount';

it('follows a video the page moves without resizing it or the window', () => {
  const video = document.createElement('video');
  document.body.appendChild(video);
  let box = new DOMRect(0, 0, 100, 50);
  video.getBoundingClientRect = () => box;
  const m = mountRoot(video);
  box = new DOMRect(10, 200, 100, 50);
  video.dispatchEvent(new Event('timeupdate'));
  expect([m.host.style.left, m.host.style.top]).toEqual(['10px', '200px']);
  m.dispose();
  box = new DOMRect(0, 0, 1, 1);
  video.dispatchEvent(new Event('timeupdate'));
  expect(m.host.style.top).toBe('200px');
});
