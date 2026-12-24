import browser from 'webextension-polyfill';
import { anki } from '../anki/client';
import { MODEL_NAME } from '../anki/model';
import { ADAPTERS } from '../ai/adapters';
import { loadSettings, saveSettings, type Settings } from '../shared/settings';
import { clearSaved, savedSummary, type SavedSummary } from '../jimaku/cache';
import { iphoneApp } from '../shared/iphoneApp';
import { send } from '../shared/messaging';
import { exportBackup, importBackup } from '../shared/backup';
import type { AiConfig, AiProviderId } from '../shared/types';

type Attrs = Record<string, string>;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
const row = (label: string, control: HTMLElement, id?: string) => {
  const r = el('label', { class: 'row', ...(id ? { id } : {}) }, el('span', {}, label), control);
  return r;
};
const msg = (e: unknown) => (e instanceof Error ? e.message + ((e as { fix?: string }).fix ? ` ${(e as { fix?: string }).fix}` : '') : String(e));

/** Safari grants host access per site unless the user picks "Always Allow on Every Website". */
async function hasAllSitesAccess(): Promise<boolean> {
  const perms = (browser as unknown as { permissions?: { contains?: (p: { origins: string[] }) => Promise<boolean> } }).permissions;
  if (typeof perms?.contains !== 'function') return true; // can't tell: don't nag
  try { return await perms.contains({ origins: ['<all_urls>'] }); } catch { return true; }
}

export async function initOptions(root: HTMLElement): Promise<void> {
  const s: Settings = await loadSettings();
  root.replaceChildren();
  const section = (title: string, ...kids: HTMLElement[]) => {
    const sec = el('section', {}, el('h2', {}, title), ...kids);
    root.append(sec);
    return sec;
  };
  const input = (id: string, type: string, value: string, extra: Attrs = {}) => {
    const i = el('input', { id, type, ...extra });
    i.value = value;
    return i;
  };
  const onChange = (e: HTMLElement, fn: () => void) => e.addEventListener('change', fn);

  // 1. Anki
  const pill = el('span', { id: 'anki-status', class: 'pill' }, 'Checking…');
  const fixText = el('span', { class: 'fix' });
  pill.append(fixText);
  const deck = el('select', { id: 'anki-deck' });
  const onPhone = iphoneApp() !== null;
  const refresh = el('button', { id: 'anki-refresh', type: 'button' }, onPhone ? 'Get decks from AnkiMobile' : 'Refresh');
  const showDecks = (decks: string[]) => {
    deck.replaceChildren(el('option', { value: '' }, 'Choose a deck…'));
    for (const d of decks) deck.append(el('option', { value: d }, d));
    deck.value = savedDeck && decks.includes(savedDeck) ? savedDeck : '';
  };
  async function refreshAnki() {
    pill.className = 'pill'; pill.firstChild!.textContent = 'Checking…'; fixText.textContent = '';
    try {
      const st = await send('anki.status', {});
      if (st.ok) {
        pill.className = 'pill ok'; pill.firstChild!.textContent = 'Connected';
        const decks = await send('anki.decks', {});
        showDecks(decks);
        return;
      }
      pill.className = 'pill bad'; pill.firstChild!.textContent = st.error ?? 'Not connected';
      fixText.textContent = ' ' + (st.fix ?? '');
    } catch (e) {
      pill.className = 'pill bad'; pill.firstChild!.textContent = 'Not connected';
      fixText.textContent = ' ' + msg(e);
    }
  }
  let savedDeck = s.deck;
  onChange(deck, () => { if (deck.value) { savedDeck = deck.value; void saveSettings({ deck: deck.value }); } });

  // The iPhone app answers these itself: AnkiMobile only talks to other apps, not to web pages.
  const ask = <T>(action: string) => anki<T>('', action);
  const cardType = el('button', { id: 'anki-card-type', type: 'button' }, 'Add the card type to AnkiMobile');
  cardType.hidden = true;
  const showPhone = (ok: boolean, title: string, fix = '') => {
    pill.className = ok ? 'pill ok' : 'pill bad'; pill.firstChild!.textContent = title; fixText.textContent = fix && ` ${fix}`;
  };
  async function refreshPhone() {
    try {
      showDecks(await ask<string[]>('deckNames'));
      cardType.hidden = (await ask<string[]>('modelNames')).includes(MODEL_NAME);
      if (cardType.hidden) showPhone(true, 'Ready');
      else showPhone(false, 'Card type missing', 'Add it below and import it in AnkiMobile.');
    } catch (e) { showPhone(false, msg(e)); }
  }
  /** Both switch to another app; the answer comes once the user is back. */
  const viaAnkiMobile = (action: string) => ask(action).then(refreshPhone, (e) => showPhone(false, msg(e)));
  cardType.addEventListener('click', () => void ask<boolean>('installCardType').then(
    (handedOver) => { if (handedOver) return viaAnkiMobile('getDecks'); }, (e) => showPhone(false, msg(e))));
  refresh.addEventListener('click', () => void (onPhone ? viaAnkiMobile('getDecks') : refreshAnki()));
  const sendCards = el('select', { id: 'send-cards' },
    el('option', { value: 'stack' }, 'Stack up until I tap Send'), el('option', { value: 'now' }, 'Right after adding each one'));
  sendCards.value = s.sendCards;
  onChange(sendCards, () => void saveSettings({ sendCards: sendCards.value as Settings['sendCards'] }));
  // AnkiConnect must list this exact origin in webCorsOriginList. The iPhone app sends to AnkiMobile instead.
  const setup = iphoneApp()
    ? el('div', {}, cardType, row('Send cards', sendCards))
    : el('div', { class: 'row' }, el('span', {}, 'Extension origin (add to AnkiConnect webCorsOriginList)'),
      el('code', { id: 'ext-origin', class: 'origin' }, location.origin));
  section('Anki', el('div', { class: 'row' }, pill), row('Deck', deck), refresh, setup);

  // 2. Subtitles
  const jimaku = input('jimaku-key', 'password', s.jimakuKey);
  const fontSize = input('sub-font', 'number', String(s.subtitle.fontSizePx), { min: '10', max: '100' });
  const bottom = input('sub-bottom', 'number', String(s.subtitle.bottomPct), { min: '0', max: '50' });
  onChange(jimaku, () => void saveSettings({ jimakuKey: jimaku.value.trim() }));
  const saveSub = () => void saveSettings({ subtitle: { fontSizePx: Number(fontSize.value) || 32, bottomPct: Number(bottom.value) || 0 } });
  onChange(fontSize, saveSub); onChange(bottom, saveSub);
  const furigana = el('select', { id: 'furigana' },
    el('option', { value: 'off' }, 'Off'), el('option', { value: 'provided' }, 'Provided (from the subtitles)'), el('option', { value: 'all' }, 'All (from the dictionary too)'));
  furigana.value = s.furigana;
  onChange(furigana, () => void saveSettings({ furigana: furigana.value as Settings['furigana'] }));
  const savedText = el('span', { id: 'saved-summary' }, 'Checking…');
  const clear = el('button', { id: 'clear-saved', type: 'button' }, 'Clear saved subtitles');
  const showSaved = (n: SavedSummary) => {
    const plural = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;
    savedText.textContent = n.shows || n.files
      ? `${plural(n.shows, 'show')} remembered · ${plural(n.files, 'subtitle file')} saved (${(n.bytes / 1e6).toFixed(1)} MB)`
      : 'Nothing saved';
    clear.disabled = !(n.shows || n.files);
  };
  const refreshSaved = () => savedSummary().then(showSaved, (e) => { savedText.textContent = msg(e); });
  clear.addEventListener('click', () => void clearSaved().then(refreshSaved, (e) => { savedText.textContent = msg(e); }));
  section('Subtitles', row('Jimaku API key', jimaku), row('Font size (px)', fontSize), row('Bottom offset (%)', bottom), row('Furigana', furigana),
    el('div', { class: 'row' }, savedText, clear));
  void refreshSaved();

  // 3. Lookup
  const mod = el('select', { id: 'scan-modifier' });
  for (const m of ['None', 'Shift', 'Alt', 'Control', 'Meta']) mod.append(el('option', { value: m }, m === 'None' ? 'None (plain hover)' : `Hold ${m}`));
  mod.value = s.scanModifier;
  const pause = input('pause-lookup', 'checkbox', '');
  pause.checked = s.pauseOnLookup;
  onChange(mod, () => void saveSettings({ scanModifier: mod.value as Settings['scanModifier'] }));
  const leave = input('resume-leave', 'checkbox', '');
  leave.checked = s.resumeOnLeave;
  onChange(pause, () => void saveSettings({ pauseOnLookup: pause.checked }));
  onChange(leave, () => void saveSettings({ resumeOnLeave: leave.checked }));
  const placement = el('select', { id: 'popup-placement' },
    el('option', { value: 'auto' }, 'Automatic (fits the screen)'), el('option', { value: 'floating' }, 'Floating (next to the word)'), el('option', { value: 'left' }, 'Panel on the left'),
    el('option', { value: 'right' }, 'Panel on the right'), el('option', { value: 'bottom' }, 'Panel below the video'));
  placement.value = s.popupPlacement;
  onChange(placement, () => void saveSettings({ popupPlacement: placement.value as Settings['popupPlacement'] }));
  section('Lookup', row('Hover lookup', mod), row('Show definitions in', placement), row('Pause video on lookup', pause), row('Resume when the mouse leaves the subtitles', leave));

  // 4. AI
  let ai: AiConfig | null = s.ai;
  const provider = el('select', { id: 'ai-provider' }, el('option', { value: 'off' }, 'AI off'));
  for (const [id, a] of Object.entries(ADAPTERS)) provider.append(el('option', { value: id }, a.label));
  provider.value = ai?.provider ?? 'off';
  const baseUrl = input('ai-baseurl', 'text', ai?.baseUrl ?? '');
  const apiKey = input('ai-key', 'password', ai?.apiKey ?? '');
  const model = input('ai-model', 'text', ai?.model ?? '', { list: 'ai-models' });
  const models = el('datalist', { id: 'ai-models' });
  const audio = input('ai-audio', 'checkbox', '');
  audio.checked = ai?.audioOverride ?? false;
  const audioRow = row('Model accepts audio', audio, 'ai-audio-row');
  const test = el('button', { id: 'ai-test', type: 'button' }, 'Test connection');
  const result = el('span', { id: 'ai-result', class: 'result' });
  const fields = el('div', { id: 'ai-fields' }, row('Base URL', baseUrl), row('API key', apiKey), row('Model', model), models, audioRow, el('div', { class: 'row' }, test, result));
  function syncAi() {
    fields.hidden = !ai;
    audioRow.hidden = ai?.provider !== 'openai-compatible';
    models.replaceChildren();
    if (ai && ADAPTERS[ai.provider].defaultModel) models.append(el('option', { value: ADAPTERS[ai.provider].defaultModel }));
  }
  const readAi = (): AiConfig | null => ai && {
    provider: ai.provider, baseUrl: baseUrl.value.trim(), apiKey: apiKey.value.trim(), model: model.value.trim(),
    ...(ai.provider === 'openai-compatible' ? { audioOverride: audio.checked } : {}),
  };
  const commit = () => { ai = readAi(); void saveSettings({ ai }); };
  onChange(provider, () => {
    if (provider.value === 'off') { ai = null; } else {
      const id = provider.value as AiProviderId;
      const a = ADAPTERS[id];
      const keepKey = ai?.provider === id ? ai.apiKey : '';
      ai = { provider: id, baseUrl: a.defaultBaseUrl, apiKey: keepKey, model: a.defaultModel, ...(id === 'openai-compatible' ? { audioOverride: false } : {}) };
      baseUrl.value = ai.baseUrl; apiKey.value = ai.apiKey; model.value = ai.model; audio.checked = false;
    }
    syncAi();
    void saveSettings({ ai });
  });
  for (const i of [baseUrl, apiKey, model, audio]) onChange(i, commit);
  test.addEventListener('click', async () => {
    const config = readAi();
    if (!config) return;
    result.className = 'result'; result.textContent = 'Testing…';
    try {
      const r = await send('ai.test', { config });
      result.className = r.ok ? 'result ok' : 'result bad';
      result.textContent = r.ok ? `ok — audio: ${r.supportsAudio ? 'yes' : 'no'}` : (r.error ?? 'failed');
    } catch (e) { result.className = 'result bad'; result.textContent = msg(e); }
  });
  syncAi();
  section('AI', row('Provider', provider), fields);

  // 5. Image search
  const imgOn = input('img-enabled', 'checkbox', '');
  imgOn.checked = s.imageSearch.enabled;
  const brave = input('img-key', 'password', s.imageSearch.apiKey);
  const saveImg = () => void saveSettings({ imageSearch: { enabled: imgOn.checked, provider: 'brave', apiKey: brave.value.trim() } });
  onChange(imgOn, saveImg); onChange(brave, saveImg);
  section('Image search', row('Enable image search', imgOn), row('Brave API key', brave));

  // 6. Backup: settings can be lost when Safari sees a rebuilt (unsigned) extension as new.
  const exportBtn = el('button', { id: 'backup-export', type: 'button' }, 'Export settings…');
  const importFile = input('backup-import', 'file', '', { accept: 'application/json,.json' });
  const importBtn = el('button', { id: 'backup-import-btn', type: 'button' }, 'Import settings…');
  const backupResult = el('span', { id: 'backup-result', class: 'result' });
  importFile.hidden = true;
  exportBtn.addEventListener('click', async () => {
    try {
      const blob = new Blob([await exportBackup()], { type: 'application/json' });
      const a = el('a', { href: URL.createObjectURL(blob), download: 'mannengo-settings.json' });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      backupResult.className = 'result ok'; backupResult.textContent = 'Saved mannengo-settings.json to Downloads';
    } catch (e) { backupResult.className = 'result bad'; backupResult.textContent = msg(e); }
  });
  importBtn.addEventListener('click', () => importFile.click());
  importFile.addEventListener('change', async () => {
    const file = importFile.files?.[0];
    if (!file) return;
    try {
      const shows = await importBackup(await file.text(), saveSettings);
      await initOptions(root); // re-render with the restored values
      const r = root.querySelector('#backup-result');
      if (r) { r.className = 'result ok'; r.textContent = `Settings restored${shows ? ` (+ ${shows} remembered show${shows === 1 ? '' : 's'})` : ''}`; }
    } catch (e) { backupResult.className = 'result bad'; backupResult.textContent = msg(e); }
  });
  section('Backup',
    el('p', { class: 'hint' }, 'Rebuilding or reinstalling Mannengo can reset these settings. Export them to a file and import it after an update. The file contains your API keys: keep it private.'),
    el('div', { class: 'row' }, exportBtn, importBtn, importFile, backupResult));

  const link = (text: string, href: string) => el('a', { href, target: '_blank', rel: 'noreferrer' }, text);
  section('About',
    el('p', { class: 'hint' }, 'Mannengo is free software under the GNU GPL, version 3 or later, with no warranty. ', link('Source code', 'https://github.com/Zethtren/mannengo'), ' · ', link('Licence', '../LICENSE'), ' · ', link('All credits', '../NOTICE.md')),
    el('p', { id: 'credits', class: 'hint' }, 'Words and names: JMdict and JMnedict, property of the ', link('Electronic Dictionary Research and Development Group', 'https://www.edrdg.org/'),
      ', used in conformance with its ', link('licence', 'https://www.edrdg.org/edrdg/licence.html'), '. Pitch accents: Kanjium. Japanese definitions: Wiktionary. Word frequencies: JPDB. Parts of the lookup code: Yomitan.'));

  if (!(await hasAllSitesAccess())) {
    root.prepend(el('div', { id: 'host-permission-warning', class: 'banner', role: 'alert' },
      el('strong', {}, 'Mannengo cannot run on video sites yet. '),
      'Safari → Settings → Extensions → Mannengo → Edit Websites… → set "Other Websites" to Allow ',
      '(or choose "Always Allow on Every Website" when Safari asks), then reload the video page.'));
  }
  await (onPhone ? refreshPhone() : refreshAnki());
}

const app = typeof document !== 'undefined' ? document.getElementById('app') : null;
if (app) void initOptions(app);
