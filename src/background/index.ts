import browser from 'webextension-polyfill';
import { enrich, testConnection } from '../ai/connector';
import { addMinedNote, anki, countExisting, deckNames, ensureModel, updateFields } from '../anki/client';
import { buildFields, buildMedia } from '../anki/fields';
import { lookup } from '../dictionary/lookup';
import { segment } from '../dictionary/segment';
import { fetchShardLoader } from '../dictionary/shardLoader';
import { braveProvider } from '../imagesearch/brave';
import { cachedCues } from '../jimaku/cache';
import { fetchJimakuCues, listEntries, searchJimaku } from '../jimaku/client';
import { iphoneApp } from '../shared/iphoneApp';
import { handle } from '../shared/messaging';
import { loadSettings } from '../shared/settings';
import { crunchyrollKey } from '../popup/crunchyrollState';
import { UserFacingError } from '../shared/types';
import { cachedOnce, lateContext, mine, type MineDeps } from './mine';
import { registerYoutubeHook } from './youtubeHook';

// Speed over memory: a line touches hundreds of dictionary files, so keep them all once read. Splitting a
// line takes about 0.5 ms this way and 13 ms with the default, for some 120 MB more after 300 lines.
const loader = fetchShardLoader(browser.runtime.getURL('dict/'), 2048);

const deps: MineDeps = {
  settings: loadSettings,
  ensureModel: cachedOnce(ensureModel),
  addMinedNote,
  updateFields,
  buildFields,
  buildMedia,
  enrich,
  searchImages: (key, q) => braveProvider.search(key, q),
  finished: async () => { if (iphoneApp() && (await loadSettings()).sendCards === 'now') await anki('', 'sendCards'); },
};

void registerYoutubeHook((browser as unknown as { scripting?: Parameters<typeof registerYoutubeHook>[0] }).scripting);

// Per-tab Crunchyroll subtitle state lives in storage.local; drop it when the tab goes away.
// (tabs.onRemoved needs no "tabs" permission.)
browser.tabs.onRemoved.addListener((tabId) => {
  browser.storage.local.remove(crunchyrollKey(tabId)).catch((e) => console.warn('[mannengo] clear tab state', e));
});

// Registered synchronously at top level so Safari can wake the worker for messages.
handle({
  'lookup': ({ text }) => lookup(text, loader),
  'segment': ({ text }) => segment(text, (t) => lookup(t, loader), loader.names),
  'anki.status': async () => {
    const { ankiUrl } = await loadSettings();
    try {
      return { ok: true, version: await anki<number>(ankiUrl, 'version') };
    } catch (e) {
      if (e instanceof UserFacingError) return { ok: false, error: e.message, fix: e.fix };
      throw e;
    }
  },
  'anki.decks': async () => deckNames((await loadSettings()).ankiUrl),
  'anki.countExisting': async ({ word }) => {
    const s = await loadSettings();
    if (!s.deck) return 0;
    return countExisting(s.ankiUrl, s.deck, word);
  },
  'mine': (req) => mine(req, deps),
  'mine.context': ({ noteId, context, req }) => lateContext(noteId, context, req, deps),
  'jimaku.search': async ({ media, query, entryId }) => searchJimaku((await loadSettings()).jimakuKey, media, query, entryId),
  'jimaku.entries': async ({ query }) => listEntries((await loadSettings()).jimakuKey, query),
  'jimaku.fetch': async ({ file, episode }) => {
    const ep = file.episode ?? episode ?? null;
    return cachedCues(file, ep, async () => fetchJimakuCues((await loadSettings()).jimakuKey, file, ep));
  },
  'ai.test': ({ config }) => testConnection(config),
  'settings.open': async () => { await browser.runtime.openOptionsPage(); },
  'tab.id': async (_p, sender) => {
    const id = sender?.tab?.id;
    if (id === undefined) throw new Error('tab.id: message did not come from a tab');
    return id;
  },
});
