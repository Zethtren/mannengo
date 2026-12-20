import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('webextension-polyfill', () => ({ default: { runtime: { getURL: (p: string) => p } } }));
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CueStore } from '../../src/subtitles/cueStore';
import { parseJson3, youtube } from '../../src/sites/youtube';
import { isJapaneseTimedText } from '../../src/sites/youtubeTimedtext';

const body = readFileSync(join(__dirname, '../fixtures/sites/yt-timedtext.json3.json'), 'utf8');
const post = (url: string, b = body) =>
  window.dispatchEvent(new MessageEvent('message', { data: { source: 'kotoba-mine', kind: 'timedtext', url, body: b }, source: window }));

describe('parseJson3', () => {
  it('turns events[].segs[].utf8 into cues in seconds, skipping empty/newline-only events', () => {
    expect(parseJson3(body)).toEqual([
      { start: 1.2, end: 3.5, text: 'こんにちは' },
      { start: 3.5, end: 5.5, text: '猫が好きです' },
      { start: 61, end: 62.5, text: 'また\n明日' },
    ]);
  });
  it('returns [] for garbage', () => {
    expect(parseJson3('<xml/>')).toEqual([]);
  });
});

describe('isJapaneseTimedText', () => {
  it('accepts lang=ja / tlang=ja, rejects others', () => {
    expect(isJapaneseTimedText('https://www.youtube.com/api/timedtext?v=a&lang=ja&fmt=json3')).toBe(true);
    expect(isJapaneseTimedText('https://www.youtube.com/api/timedtext?v=a&lang=en&tlang=ja')).toBe(true);
    expect(isJapaneseTimedText('https://www.youtube.com/api/timedtext?v=a&lang=ja&tlang=en')).toBe(false);
    expect(isJapaneseTimedText('https://www.youtube.com/api/timedtext?v=a&lang=en')).toBe(false);
    expect(isJapaneseTimedText('https://www.youtube.com/watch?v=a&lang=ja')).toBe(false);
  });
});

describe('youtube adapter', () => {
  let dispose: () => void = () => {};
  beforeEach(() => { history.replaceState({}, '', '/watch?v=abc'); });
  afterEach(() => dispose());

  it('feeds Japanese timedtext for the current video into the store and ignores non-ja', () => {
    const store = new CueStore();
    const a = youtube.attach(document.createElement('video'), store);
    dispose = a.dispose;
    expect(a.contextComplete).toBe(false); // nothing but (possible) DOM captions yet
    post('https://www.youtube.com/api/timedtext?v=abc&lang=en&fmt=json3');
    expect(store.at(2)).toBeNull();
    post('https://www.youtube.com/api/timedtext?v=other&lang=ja&fmt=json3');
    expect(store.at(2)).toBeNull();
    post('https://www.youtube.com/api/timedtext?v=abc&lang=ja&fmt=json3');
    expect(store.at(2)?.text).toBe('こんにちは');
    expect(a.contextComplete).toBe(true);
  });

  it('replays a timedtext that arrived before (re-)attach for the same video', () => {
    post('https://www.youtube.com/api/timedtext?v=abc&lang=ja&fmt=json3');
    const store = new CueStore();
    dispose = youtube.attach(document.createElement('video'), store).dispose;
    expect(store.at(4)?.text).toBe('猫が好きです');
  });

  describe('DOM caption fallback (when the timedtext hook delivers nothing)', () => {
    const caption = (text: string) => {
      document.body.innerHTML = `<div class="ytp-caption-window-container"><div class="caption-window"><span class="captions-text"><span class="ytp-caption-segment">${text}</span></span></div></div>`;
    };
    const tick = () => new Promise((r) => setTimeout(r, 0));
    beforeEach(() => { document.body.innerHTML = ''; });

    it('reads Japanese captions YouTube displays, with context incomplete', async () => {
      history.replaceState({}, '', '/watch?v=dom1');
      const store = new CueStore();
      const a = youtube.attach(document.createElement('video'), store);
      dispose = a.dispose;
      caption('猫が好きです'); await tick();
      expect(store.at(0)?.text).toBe('猫が好きです');
      expect(a.contextComplete).toBe(false);
    });

    it('ignores non-Japanese captions', async () => {
      history.replaceState({}, '', '/watch?v=dom2');
      const store = new CueStore();
      dispose = youtube.attach(document.createElement('video'), store).dispose;
      caption('I like cats'); await tick();
      expect(store.size).toBe(0);
    });

    it('switches to the timedtext track once it arrives and stops reading the DOM', async () => {
      history.replaceState({}, '', '/watch?v=dom3');
      const store = new CueStore();
      const a = youtube.attach(document.createElement('video'), store);
      dispose = a.dispose;
      caption('仮の字幕'); await tick();
      post('https://www.youtube.com/api/timedtext?v=dom3&lang=ja&fmt=json3');
      expect(store.at(2)?.text).toBe('こんにちは');
      expect(a.contextComplete).toBe(true);
      caption('後の字幕'); await tick();
      expect(store.at(2)?.text).toBe('こんにちは');
      expect(store.size).toBe(3); // just the timedtext cues
    });
  });

  it('mediaInfo reads head meta when og:url names the current video', () => {
    document.head.innerHTML = '<meta name="title" content="日本語の動画"><meta property="og:url" content="https://www.youtube.com/watch?v=abc">'
      + '<meta property="og:image" content="https://i.ytimg.com/vi/abc/maxresdefault.jpg">';
    expect(youtube.mediaInfo(document)).toMatchObject({ site: 'youtube', showTitle: '日本語の動画', thumbnailUrl: 'https://i.ytimg.com/vi/abc/maxresdefault.jpg' });
    expect(youtube.capturesMedia).toBe(true);
  });

  it('mediaInfo ignores stale head meta after SPA navigation', () => {
    document.head.innerHTML = '<meta name="title" content="前の動画"><meta property="og:url" content="https://www.youtube.com/watch?v=old">'
      + '<meta property="og:image" content="https://i.ytimg.com/vi/old/maxresdefault.jpg">';
    document.title = '次の動画 - YouTube';
    expect(youtube.mediaInfo(document)).toMatchObject({ showTitle: '次の動画', thumbnailUrl: 'https://i.ytimg.com/vi/abc/hqdefault.jpg' });
  });
});
