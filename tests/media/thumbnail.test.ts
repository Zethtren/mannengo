import { describe, it, expect } from 'vitest';
import { findThumbnail } from '../../src/media/thumbnail';
import { isBlackFrame } from '../../src/media/screenshot';

function mk(head: string): Document {
  const d = document.implementation.createHTMLDocument('t');
  d.head.innerHTML = head;
  return d;
}
describe('findThumbnail', () => {
  it('resolves relative og:image against baseURI', () => {
    const d = mk('<meta property="og:image" content="/img/a.jpg">');
    expect(findThumbnail(d)).toBe(new URL('/img/a.jpg', d.baseURI).href);
  });
  it('falls back to twitter then image_src', () => {
    expect(findThumbnail(mk('<meta name="twitter:image" content="https://x.com/t.jpg">'))).toBe('https://x.com/t.jpg');
    expect(findThumbnail(mk('<link rel="image_src" href="https://x.com/l.jpg">'))).toBe('https://x.com/l.jpg');
  });
  it('undefined with no tags', () => { expect(findThumbnail(mk(''))).toBeUndefined(); });
});
describe('isBlackFrame', () => {
  it('detects black', () => { expect(isBlackFrame(new Uint8ClampedArray(16 * 16 * 4))).toBe(true); });
  it('detects non-black', () => { expect(isBlackFrame(new Uint8ClampedArray(16 * 16 * 4).fill(128))).toBe(false); });
});
