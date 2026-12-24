import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let answer: (r: unknown) => void = () => {};
vi.mock('webextension-polyfill', () => ({
  default: { runtime: { getURL: (p: string) => p }, storage: { onChanged: { addListener() {}, removeListener() {} } } },
}));
vi.mock('../../src/shared/messaging', () => ({
  send: (type: string) => (type === 'lookup' ? new Promise((r) => { answer = r; }) : Promise.resolve(type === 'segment' ? null : 0)),
}));
vi.mock('../../src/media/audioRecorder', () => ({ AudioRecorder: { create: async () => null } }));

import { startSite } from '../../src/content/app';
import type { SiteAdapter } from '../../src/sites/adapter';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';

const adapter: SiteAdapter = {
  id: 'youtube', matches: () => true, findVideo: (d) => d.querySelector('video'), mediaInfo: () => null,
  attach: () => ({ dispose() {}, contextComplete: true }), nativeCaptionCss: '', capturesMedia: true,
};
const entry = { id: 1, headword: '猫', reading: 'ねこ', common: true, pitch: [], senses: [{ pos: [], glosses: ['cat'], misc: [] }], definitionsJa: [] };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  document.body.innerHTML = '<div><video></video></div>';
  vi.stubGlobal('fetch', async () => new Response(''));
  Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10);
});
afterEach(() => vi.unstubAllGlobals());

/** Hover the first line, let the next one start before the dictionary answers. */
async function lookUpLate(pauseOnLookup: boolean) {
  const video = document.querySelector('video')!;
  let paused = false, time = 0.5;
  Object.defineProperties(video, { paused: { get: () => paused }, currentTime: { get: () => time } });
  video.pause = () => { paused = true; };
  video.play = async () => { paused = false; };
  const ctrl = startSite(adapter, { loadSettings: async () => ({ ...DEFAULT_SETTINGS, pauseOnLookup }) });
  await ctrl.ready;
  ctrl.store.set([{ start: 0, end: 1, text: '猫だ' }, { start: 1, end: 2, text: '次の行' }]);
  const line = () => ctrl.overlay()!.cue?.text;
  expect(line()).toBe('猫だ');
  ctrl.overlay()!.element.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1, bubbles: true }));
  await wait(150);
  const goTo = (t: number, type = 'timeupdate') => { time = t; video.dispatchEvent(new Event(type)); };
  goTo(1.1);
  expect(line()).toBe('次の行');
  answer([{ matchedText: '猫', dictionaryForm: '猫', reasons: [], entries: [entry] }]);
  await wait(10);
  return { ctrl, line, goTo };
}

it('shows the line that was tapped again when the next one had started, until the lookup closes', async () => {
  const { ctrl, line, goTo } = await lookUpLate(true);
  expect(line()).toBe('猫だ');
  goTo(1.1); // browsers still report the time once after pausing
  expect(line()).toBe('猫だ');
  ctrl.closePopup();
  expect(line()).toBe('次の行');
  ctrl.dispose();
});

it('follows a seek while the lookup is open', async () => {
  const { ctrl, line, goTo } = await lookUpLate(true);
  goTo(1.5, 'seeked');
  expect(line()).toBe('次の行');
  ctrl.dispose();
});

it('leaves the subtitles alone when lookups do not pause the video', async () => {
  const { ctrl, line } = await lookUpLate(false);
  expect(line()).toBe('次の行');
  ctrl.dispose();
});
