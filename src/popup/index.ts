import browser from 'webextension-polyfill';
import { forgetShow, loadShowMemory, rememberShow, type ShowMemory } from '../jimaku/memory';
import { pickFileIndex, releaseSignature } from '../jimaku/release';
import { send } from '../shared/messaging';
import type { JimakuFile, MediaInfo } from '../shared/types';
import { crunchyrollKey, STATE_AREA, readCrunchyrollState, writeCrunchyrollState, type CrunchyrollState } from './crunchyrollState';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
const msg = (e: unknown) => (e instanceof Error ? e.message + ((e as { fix?: string }).fix ? ` ${(e as { fix?: string }).fix}` : '') : String(e));

async function ankiBlock(): Promise<HTMLElement> {
  const pill = el('div', { class: 'pill' }, 'Anki: checking…');
  try {
    const st = await send('anki.status', {});
    pill.className = st.ok ? 'pill ok' : 'pill bad';
    pill.textContent = st.ok ? 'Anki: connected' : `Anki: ${st.error ?? 'not connected'} ${st.fix ?? ''}`.trim();
  } catch (e) { pill.className = 'pill bad'; pill.textContent = `Anki: ${msg(e)}`; }
  return pill;
}

function settingsLink(): HTMLElement {
  const a = el('a', { href: '#', id: 'open-settings' }, 'Open settings');
  a.addEventListener('click', (ev) => { ev.preventDefault(); void browser.runtime.openOptionsPage(); window.close(); });
  return a;
}

/** Files worth offering for this episode: its own number, no number (batch zips etc.), or zips. */
const forEpisode = (f: JimakuFile, ep: number | undefined) =>
  ep === undefined || f.episode === null || f.episode === ep || f.name.toLowerCase().endsWith('.zip');

function crunchyrollView(tabId: number, initial: CrunchyrollState | undefined): HTMLElement {
  let state: CrunchyrollState = initial ?? { files: [], selectedIndex: 0, offset: 0, status: 'loading' };
  let showAll = false;
  let mem: ShowMemory | undefined;
  let memFor: string | undefined; // url of the media `mem` was loaded for
  const box = el('div', { class: 'cr' });
  // Re-read the stored state before merging so we never clobber what the content script wrote meanwhile.
  const save = async (patch: Partial<CrunchyrollState>) => {
    state = { ...((await readCrunchyrollState(tabId)) ?? state), ...patch };
    await writeCrunchyrollState(tabId, state);
    render();
  };
  // Only explicit choices made here are remembered for the show.
  const remember = async (patch: Parameters<typeof rememberShow>[1]) => {
    if (!state.media) return;
    try { mem = await rememberShow(state.media, patch); render(); } catch (e) { console.warn('[kotoba-mine] remember show', e); }
  };
  const refreshMemory = async (media: MediaInfo | undefined) => {
    memFor = media?.url;
    const got = media ? await loadShowMemory(media).catch(() => undefined) : undefined;
    if (memFor === media?.url) { mem = got; render(); }
  };
  const query = el('input', { id: 'search-query', type: 'search', placeholder: 'Search Jimaku…' });
  const go = el('button', { id: 'search-go', type: 'button' }, 'Search');
  const run = async () => {
    if (!state.media) { await save({ status: 'error', error: 'Media not detected yet; reload the page.' }); return; }
    const q = query.value.trim() || undefined;
    try {
      const files = await send('jimaku.search', { media: state.media, query: q });
      const selectedIndex = pickFileIndex(files, state.media.episodeNumber, mem?.release);
      await save({ files, selectedIndex, status: files.length ? 'ready' : 'none', error: undefined });
      if (files.length) await remember({ entryId: files[0].entryId, query: q });
    } catch (e) { await save({ status: 'error', error: msg(e) }); }
  };
  go.addEventListener('click', () => void run());
  query.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') void run(); });
  const key = crunchyrollKey(tabId);
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === STATE_AREA && changes[key]) {
      state = changes[key].newValue as CrunchyrollState;
      render();
      if (state?.media?.url !== memFor) void refreshMemory(state?.media);
    }
  });
  function render() {
    const current = state.files[state.selectedIndex];
    const ep = state.media?.episodeNumber;
    const sel = el('select', { id: 'file-select' });
    let hidden = 0;
    state.files.forEach((f, i) => {
      if (showAll || i === state.selectedIndex || forEpisode(f, ep)) sel.append(el('option', { value: String(i) }, f.name));
      else hidden++;
    });
    sel.value = String(state.selectedIndex);
    sel.addEventListener('change', () => {
      const i = Number(sel.value);
      const f = state.files[i];
      void save({ selectedIndex: i }).then(() => f && remember({ entryId: f.entryId, release: releaseSignature(f.name) }));
    });
    const toggle = el('button', { id: 'show-all-files', type: 'button', class: 'link' },
      showAll ? 'This episode only' : `Show all files (${state.files.length})`);
    toggle.addEventListener('click', () => { showAll = !showAll; render(); });
    const status = state.status === 'ready' ? current?.name ?? ''
      : state.status === 'loading' ? 'Loading subtitles…'
      : state.status === 'none' ? 'No Jimaku subtitles found'
      : `Error: ${state.error ?? 'unknown'}`;
    const step = (d: number) => {
      const offset = Math.round((state.offset + d) * 10) / 10;
      void save({ offset }).then(() => remember({ offset }));
    };
    const minus = el('button', { id: 'offset-minus', type: 'button' }, '−0.5 s');
    const plus = el('button', { id: 'offset-plus', type: 'button' }, '+0.5 s');
    minus.addEventListener('click', () => step(-0.5));
    plus.addEventListener('click', () => step(0.5));
    const remembered: HTMLElement[] = [];
    if (mem && state.media) {
      const media = state.media;
      const forget = el('button', { id: 'forget-show', type: 'button', class: 'link' }, 'Forget');
      forget.addEventListener('click', () => void forgetShow(media).then(() => { mem = undefined; render(); }));
      remembered.push(el('div', { id: 'remembered', class: 'remembered' }, el('span', {}, `Remembered for ${mem.title}`), forget));
    }
    box.replaceChildren(
      el('div', { class: 'label' }, 'Jimaku subtitle'),
      el('div', { id: 'current-file', class: state.status === 'error' ? 'bad' : '' }, status),
      ...(state.files.length > 1 ? [sel] : []),
      ...(hidden || showAll ? [toggle] : []),
      el('div', { class: 'row' }, query, go),
      el('div', { class: 'row' }, minus, el('span', { id: 'offset', class: 'offset' }, `${state.offset >= 0 ? '+' : ''}${state.offset.toFixed(1)} s`), plus),
      ...remembered,
    );
  }
  render();
  void refreshMemory(state.media);
  return box;
}

export async function initPopup(root: HTMLElement): Promise<void> {
  root.replaceChildren(el('h1', {}, 'Kotoba Mine'));
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const onCrunchyroll = !!tab?.id && /(^|\.)crunchyroll\.com$/.test(new URL(tab.url ?? 'about:blank').hostname);
  if (onCrunchyroll) {
    root.append(crunchyrollView(tab.id!, await readCrunchyrollState(tab.id!)));
  } else {
    root.append(el('div', { class: 'label' }, 'Subtitles: from site'));
  }
  root.append(await ankiBlock(), settingsLink());
}

const app = typeof document !== 'undefined' ? document.getElementById('app') : null;
if (app) void initPopup(app);
