import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CueStore } from '../../src/subtitles/cueStore';
import { domCaptionSource, captionText } from '../../src/sites/domCaptions';
import { NETFLIX_CAPTION_SELECTORS, netflix } from '../../src/sites/netflix';
import { disney } from '../../src/sites/disney';
import { max } from '../../src/sites/max';

const fixture = readFileSync(join(__dirname, '../fixtures/sites/netflix-caption.html'), 'utf8');
const flush = () => new Promise((r) => setTimeout(r, 0));

function setTime(v: HTMLVideoElement, t: number) {
  Object.defineProperty(v, 'currentTime', { value: t, configurable: true, writable: true });
}

describe('domCaptionSource', () => {
  beforeEach(() => { document.body.innerHTML = fixture; });

  it('records caption changes as cues, closing the previous cue at the change time', async () => {
    const video = document.querySelector('video')!;
    const box = document.querySelector('.player-timedtext')!;
    const store = new CueStore();
    const src = domCaptionSource(NETFLIX_CAPTION_SELECTORS, video, store);

    setTime(video, 10);
    box.innerHTML = '<div class="player-timedtext-text-container"><span>猫が<br>好き</span></div>';
    await flush();
    setTime(video, 12);
    box.innerHTML = '<div class="player-timedtext-text-container"><span>犬だ</span></div>';
    await flush();

    expect(store.at(11)).toEqual({ start: 10, end: 12, text: '猫が\n好き' });
    const second = store.at(12)!;
    expect(second.text).toBe('犬だ');
    expect(second.start).toBe(12);

    setTime(video, 13.5);
    box.innerHTML = '';
    await flush();
    expect(store.at(12)!.end).toBe(13.5);
    expect(store.at(14)).toBeNull();

    src.dispose();
    setTime(video, 20);
    box.innerHTML = '<div class="player-timedtext-text-container"><span>後</span></div>';
    await flush();
    expect(store.at(20)).toBeNull();
  });

  it('captionText joins lines and ignores whitespace-only', () => {
    const d = document.createElement('div');
    d.innerHTML = '<span> 一行目 </span><br><span>二行目</span>';
    expect(captionText([d])).toBe('一行目\n二行目');
    d.innerHTML = '<span> </span>';
    expect(captionText([d])).toBe('');
  });

  it('DOM adapters report contextComplete=false and do not capture media', () => {
    for (const a of [netflix, disney, max]) {
      expect(a.capturesMedia).toBe(false);
      expect(a.nativeCaptionCss).not.toBe('');
    }
    const video = document.querySelector('video')!;
    const att = netflix.attach(video, new CueStore());
    expect(att.contextComplete).toBe(false);
    att.dispose();
  });

  it('matches hosts', () => {
    const loc = (href: string) => new URL(href) as unknown as Location;
    expect(netflix.matches(loc('https://www.netflix.com/watch/1'))).toBe(true);
    expect(disney.matches(loc('https://www.disneyplus.com/video/x'))).toBe(true);
    expect(max.matches(loc('https://play.max.com/video/watch/a/b'))).toBe(true);
    expect(max.matches(loc('https://play.hbomax.com/video/watch/a/b'))).toBe(true);
    expect(max.matches(loc('https://www.netflix.com/'))).toBe(false);
  });
});
