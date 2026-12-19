import browser from 'webextension-polyfill';
import { send } from '../shared/messaging';
import { crunchyrollKey, stateChangeAreaName, readCrunchyrollState, writeCrunchyrollState, type CrunchyrollState } from './crunchyrollState';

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

function crunchyrollView(tabId: number, initial: CrunchyrollState | undefined): HTMLElement {
  let state: CrunchyrollState = initial ?? { files: [], selectedIndex: 0, offset: 0, status: 'loading' };
  const box = el('div', { class: 'cr' });
  // Re-read the stored state before merging so we never clobber what the content script wrote meanwhile.
  const save = async (patch: Partial<CrunchyrollState>) => {
    state = { ...((await readCrunchyrollState(tabId)) ?? state), ...patch };
    await writeCrunchyrollState(tabId, state);
    render();
  };
  const query = el('input', { id: 'search-query', type: 'search', placeholder: 'Search Jimaku…' });
  const go = el('button', { id: 'search-go', type: 'button' }, 'Search');
  const run = async () => {
    if (!state.media) { await save({ status: 'error', error: 'Media not detected yet; reload the page.' }); return; }
    try {
      const files = await send('jimaku.search', { media: state.media, query: query.value.trim() || undefined });
      await save({ files, selectedIndex: 0, status: files.length ? 'ready' : 'none', error: undefined });
    } catch (e) { await save({ status: 'error', error: msg(e) }); }
  };
  go.addEventListener('click', () => void run());
  query.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') void run(); });
  const key = crunchyrollKey(tabId);
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === stateChangeAreaName() && changes[key]) { state = changes[key].newValue as CrunchyrollState; render(); }
  });
  function render() {
    const current = state.files[state.selectedIndex];
    const sel = el('select', { id: 'file-select' });
    state.files.forEach((f, i) => sel.append(el('option', { value: String(i) }, f.name)));
    sel.value = String(state.selectedIndex);
    sel.addEventListener('change', () => void save({ selectedIndex: Number(sel.value) }));
    const status = state.status === 'ready' ? current?.name ?? ''
      : state.status === 'loading' ? 'Loading subtitles…'
      : state.status === 'none' ? 'No Jimaku subtitles found'
      : `Error: ${state.error ?? 'unknown'}`;
    const step = (d: number) => void save({ offset: Math.round((state.offset + d) * 10) / 10 });
    const minus = el('button', { id: 'offset-minus', type: 'button' }, '−0.5 s');
    const plus = el('button', { id: 'offset-plus', type: 'button' }, '+0.5 s');
    minus.addEventListener('click', () => step(-0.5));
    plus.addEventListener('click', () => step(0.5));
    box.replaceChildren(
      el('div', { class: 'label' }, 'Jimaku subtitle'),
      el('div', { id: 'current-file', class: state.status === 'error' ? 'bad' : '' }, status),
      ...(state.files.length > 1 ? [sel] : []),
      el('div', { class: 'row' }, query, go),
      el('div', { class: 'row' }, minus, el('span', { id: 'offset', class: 'offset' }, `${state.offset >= 0 ? '+' : ''}${state.offset.toFixed(1)} s`), plus),
    );
  }
  render();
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
