import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('webextension-polyfill', () => ({ default: { runtime: { getURL: (p: string) => p, sendMessage: vi.fn() } } }));

import { dock, reserveCss } from '../../src/content/dock';
import { Popup } from '../../src/content/popup';
import type { DictEntry } from '../../src/shared/types';

const screen = { width: 1000, height: 500 }; // side panel: 34% = 340
const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });

describe('dock: where the lookup panel goes, relative to the video', () => {
  it('floating has no fixed place', () => expect(dock('floating', box(0, 0, 1000, 500), screen)).toBeNull());

  it('uses the free space beside the video, touching it', () => {
    expect(dock('right', box(0, 0, 660, 500), screen)).toEqual(box(660, 0, 340, 500));
    expect(dock('left', box(340, 0, 660, 500), screen)).toEqual(box(-340, 0, 340, 500));
  });

  it('lies over the edge of the video when there is no room beside it', () => {
    expect(dock('right', box(0, 0, 1000, 500), screen)).toEqual(box(660, 0, 340, 500));
    expect(dock('left', box(0, 0, 1000, 500), screen)).toEqual(box(0, 0, 340, 500));
  });

  it('goes below the video when there is room, and floats rather than cover the subtitles when not', () => {
    expect(dock('bottom', box(0, 0, 1000, 300), screen)).toEqual(box(0, 300, 1000, 200));
    expect(dock('bottom', box(0, 0, 1000, 500), screen)).toBeNull();
  });

  it('forgives a fraction of a pixel, as real layouts have', () => {
    expect(dock('right', box(0, 0, 660.4, 500), screen)!.left).toBeCloseTo(660.4);
  });

  it('keeps side panels between 240 and 380 pixels', () => {
    expect(dock('right', box(0, 0, 500, 300), { width: 500, height: 300 })!.width).toBe(240);
    expect(dock('right', box(0, 0, 3000, 300), { width: 3000, height: 300 })!.width).toBe(380);
  });

  it('tells a player that makes room how much to leave: the same size, as CSS', () => {
    expect(reserveCss('right')).toBe('clamp(240px, 34vw, 380px)');
    expect(reserveCss('bottom')).toBe('40vh');
    expect(reserveCss('floating')).toBe('0px');
  });
});

describe('Popup placement', () => {
  beforeEach(() => { document.body.innerHTML = ''; });
  const entry: DictEntry = { id: 1, headword: '食べる', reading: 'たべる', common: true, pitch: [], senses: [{ pos: [], glosses: ['to eat'], misc: [] }], definitionsJa: [] };
  const results = [{ matchedText: '食べた', dictionaryForm: '食べる', reasons: [], entries: [entry] }];
  const anchor = new DOMRect(10, 10, 40, 20);
  const handlers = { onAdd: async () => {}, existingCount: async () => 0 };
  const setup = () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    host.getBoundingClientRect = () => new DOMRect(0, 0, window.innerWidth, 400);
    const root = host.attachShadow({ mode: 'open' });
    return { host, root, popup: new Popup(root) };
  };

  it('a docked panel fills its place, whatever word was tapped', () => {
    const { root, popup } = setup();
    popup.setPlacement('right');
    popup.open(results, anchor, handlers);
    const el = root.querySelector<HTMLElement>('.km-popup')!;
    expect(el.classList.contains('km-docked')).toBe(true);
    expect(el.style.height).toBe('400px');
    expect(parseFloat(el.style.left) + parseFloat(el.style.width)).toBeCloseTo(window.innerWidth);
  });

  it('floats unless told otherwise', () => {
    const { root, popup } = setup();
    popup.open(results, anchor, handlers);
    expect(root.querySelector('.km-docked')).toBeNull();
  });

  it('marks the host while a lookup is open', () => {
    const { host, popup } = setup();
    popup.open(results, anchor, handlers);
    expect(host.hasAttribute('data-lookup')).toBe(true);
    popup.close();
    expect(host.hasAttribute('data-lookup')).toBe(false);
  });
});

describe('automatic placement: follows how the phone is held', () => {
  const upright = { width: 400, height: 800 }, sideways = { width: 800, height: 400 };

  it('upright: everything below the video, as wide as the screen', () => {
    expect(dock('auto', box(0, 0, 400, 440), upright, 300)).toEqual(box(0, 440, 400, 360));
    expect(dock('auto', box(10, 200, 380, 200), upright, 380)).toEqual(box(-10, 200, 400, 400));
  });
  it('upright with the video too low on the page: floats', () => {
    expect(dock('auto', box(0, 500, 400, 225), upright, 700)).toBeNull();
  });
  it('sideways: the top right corner, ending above the subtitles', () => {
    expect(dock('auto', box(0, 0, 800, 400), sideways, 310)).toEqual(box(528, 0, 272, 304));
  });
  it('sideways with very tall subtitles: still tall enough to read', () => {
    expect(dock('auto', box(0, 0, 800, 400), sideways, 90)!.height).toBe(180);
  });
  it('needs no room kept free', () => expect(reserveCss('auto')).toBe('0px'));

  it('the popup finds the subtitles itself, and closes when the phone is turned', () => {
    document.body.innerHTML = '';
    const host = document.createElement('div');
    document.body.appendChild(host);
    host.getBoundingClientRect = () => new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    const root = host.attachShadow({ mode: 'open' });
    const line = document.createElement('div');
    line.className = 'km-overlay';
    line.getBoundingClientRect = () => new DOMRect(100, window.innerHeight - 100, 200, 50);
    root.appendChild(line);
    const popup = new Popup(root);
    popup.setPlacement('auto');
    const entry: DictEntry = { id: 1, headword: '食べる', reading: 'たべる', common: true, pitch: [], senses: [{ pos: [], glosses: ['to eat'], misc: [] }], definitionsJa: [] };
    popup.open([{ matchedText: '食べた', dictionaryForm: '食べる', reasons: [], entries: [entry] }], new DOMRect(100, 10, 40, 20), { onAdd: async () => {}, existingCount: async () => 0 });
    expect(root.querySelector<HTMLElement>('.km-popup')!.style.height).toBe(`${window.innerHeight - 106}px`);
    window.dispatchEvent(new Event('resize'));
    expect(popup.isOpen()).toBe(false);
  });

  describe('full screen upright in the iPhone app, which frees the space below the video', () => {
    const video = box(0, 60, 400, 225);
    it('fills what is left between the subtitles and the buttons', () => {
      expect(dock('auto', video, upright, 285, { subtitlesBottom: 380, bar: 94 })).toEqual(box(0, 320, 400, 326));
      expect(dock('right', video, upright, 285, { subtitlesBottom: 380, bar: 94 })).toEqual(box(0, 320, 400, 326));
    });
    it('starts below the video even without subtitles there, and leaves floating alone', () => {
      expect(dock('auto', video, upright, 285, { subtitlesBottom: 0, bar: 94 })!.top).toBe(225);
      expect(dock('floating', video, upright, 285, { subtitlesBottom: 380, bar: 94 })).toBeNull();
    });
    it('the popup takes the space from the host', () => {
      document.body.innerHTML = '';
      const host = document.createElement('div');
      host.dataset.roomBelow = '94';
      document.body.appendChild(host);
      host.getBoundingClientRect = () => new DOMRect(0, 0, window.innerWidth, 200);
      const root = host.attachShadow({ mode: 'open' });
      const line = document.createElement('div');
      line.className = 'km-overlay';
      line.getBoundingClientRect = () => new DOMRect(0, 200, 300, 90);
      root.appendChild(line);
      const popup = new Popup(root);
      popup.setPlacement('auto');
      const entry: DictEntry = { id: 1, headword: '食べる', reading: 'たべる', common: true, pitch: [], senses: [{ pos: [], glosses: ['to eat'], misc: [] }], definitionsJa: [] };
      popup.open([{ matchedText: '食べた', dictionaryForm: '食べる', reasons: [], entries: [entry] }], new DOMRect(100, 210, 40, 20), { onAdd: async () => {}, existingCount: async () => 0 });
      const el = root.querySelector<HTMLElement>('.km-popup')!;
      expect([el.style.top, el.style.height]).toEqual(['290px', `${window.innerHeight - 290 - 94}px`]);
    });
  });
});
