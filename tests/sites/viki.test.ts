import { describe, it, expect, vi } from 'vitest';
vi.mock('webextension-polyfill', () => ({ default: {} }));
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CueStore } from '../../src/subtitles/cueStore';
import { parseVikiMedia, parseVikiTitle, viki } from '../../src/sites/viki';
import { pickAdapter } from '../../src/sites/adapter';

const html = readFileSync(join(__dirname, '../fixtures/sites/viki-watch.html'), 'utf8');
const parse = (s: string) => new DOMParser().parseFromString(s, 'text/html');
const flush = () => new Promise((r) => setTimeout(r, 0));
const URL_ = 'https://www.viki.com/videos/1234567v-crash-landing-on-you-episode-3';
const loc = (u: string) => new URL(u) as unknown as Location;

describe('viki mediaInfo', () => {
  it('reads show + episode from JSON-LD, thumbnail from og:image', () => {
    expect(parseVikiMedia(parse(html), URL_)).toEqual({
      site: 'viki', url: URL_, showTitle: 'Crash Landing on You', episodeNumber: 3,
      thumbnailUrl: 'https://6.vikiplatform.com/image/abc.jpg',
    });
  });

  it('falls back to og:title, then document.title', () => {
    const d = parse(html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, ''));
    expect(parseVikiMedia(d, URL_)).toMatchObject({ showTitle: 'Crash Landing on You', episodeNumber: 3 });
    d.querySelector('meta[property="og:title"]')!.remove();
    expect(parseVikiMedia(d, URL_)).toMatchObject({ showTitle: 'Crash Landing on You', episodeNumber: 3 });
  });

  it('parses title variants', () => {
    expect(parseVikiTitle('Watch Crash Landing on You Episode 12 online with English subtitles | Rakuten Viki'))
      .toEqual({ showTitle: 'Crash Landing on You', episodeNumber: 12 });
    expect(parseVikiTitle('Hotel del Luna - Episode 5 - The Moon | Viki'))
      .toEqual({ showTitle: 'Hotel del Luna', episodeNumber: 5, episodeTitle: 'The Moon' });
    expect(parseVikiTitle('Some Movie | Rakuten Viki')).toEqual({ showTitle: 'Some Movie' });
    expect(parseVikiTitle('Rakuten Viki')).toBeNull();
    expect(parseVikiTitle('Prime 2 | Rakuten Viki')).toEqual({ showTitle: 'Prime 2' });
    expect(parseVikiTitle('Prime E2 | Rakuten Viki')).toEqual({ showTitle: 'Prime', episodeNumber: 2 });
    expect(parseVikiTitle('Prime:Ep.4')).toEqual({ showTitle: 'Prime', episodeNumber: 4 });
    expect(parseVikiMedia(parse('<title>Rakuten Viki</title>'), URL_)).toBeNull();
  });

  it('matches viki.com hosts and is picked by pickAdapter', () => {
    expect(viki.matches(loc('https://www.viki.com/videos/1v'))).toBe(true);
    expect(viki.matches(loc('https://viki.com/'))).toBe(true);
    expect(viki.matches(loc('https://notviki.com/'))).toBe(false);
    expect(pickAdapter(loc('https://www.viki.com/videos/1v'))?.id).toBe('viki');
    expect(viki.capturesMedia).toBe(false);
    expect(viki.nativeCaptionCss).toContain('opacity: 0');
  });
});

describe('viki captions', () => {
  it('reads video.js text-track cues into the store (context completes later)', async () => {
    document.body.innerHTML = parse(html).body.innerHTML;
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'currentTime', { value: 20, configurable: true, writable: true });
    const store = new CueStore();
    const att = viki.attach(video, store);
    expect(att.contextComplete).toBe(false);
    const display = document.querySelector('.vjs-text-track-display')!;
    display.innerHTML = '<div style="position:absolute"><div class="vjs-text-track-cue"><div>사랑해<br>好きだ</div></div></div>';
    await flush();
    expect(store.at(20)?.text).toBe('사랑해\n好きだ');
    (video as { currentTime: number }).currentTime = 22;
    display.innerHTML = '';
    await flush();
    expect(store.at(21)?.end).toBe(22);
    expect(store.at(22.5)).toBeNull();
    att.dispose();
  });
});
