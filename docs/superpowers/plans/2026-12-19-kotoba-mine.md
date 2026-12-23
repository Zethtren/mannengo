# Kotoba Mine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a macOS Safari Web Extension that adds Japanese subtitles to Crunchyroll. On YouTube, Netflix, Disney+, Max and Crunchyroll it gives Yomitan-style hover lookups (EN + JA) and one-click Anki cards, with optional provider-agnostic AI enrichment.

**Architecture:** TypeScript MV3 web extension, bundled with esbuild into `extension/dist/`, wrapped by an Xcode-generated macOS container app in `app/`. **Content scripts** do the following: per-site adapters produce a stream of `Cue`s, a Catppuccin Mocha overlay draws them, the scanner and popup handle lookups, and media capture runs on YouTube. All network and dictionary work happens in the **background service worker**, which content scripts reach through one typed message router. The dictionary is pre-built at build time into hashed JSON shards that ship inside the extension and are loaded lazily.

**Tech Stack:** TypeScript 5, esbuild, Vitest + happy-dom, zod (AI output validation), fflate (Jimaku zips), @catppuccin/palette, Xcode / `safari-web-extension-converter`, AnkiConnect, Jimaku API, JMdict (jmdict-simplified), Kanjium pitch data, Japanese Wiktionary (kaikki.org extract).

**Spec:** `docs/superpowers/specs/2026-12-19-kotoba-mine-design.md`

## Global Constraints

- macOS Safari only, MV3 Safari Web Extension in a macOS container app. Local unsigned/ad-hoc signed build only (Safari → Develop → Allow Unsigned Extensions).
- Xcode at `/Applications/Xcode.app`. Every `xcodebuild`/`xcrun` call is prefixed with `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`. Don't change `xcode-select` globally.
- Supported sites: youtube.com, netflix.com, disneyplus.com, max.com + hbomax.com, crunchyroll.com (all frames).
- Dictionary lookup is **offline**. Network is used only for AnkiConnect, Jimaku, AI provider, and image search.
- Card creation **never waits on AI or image search**. The note is added first and then updated in place. If AI fails, nothing is lost.
- AI never overwrites `Word`, `Reading`, `PitchAccent`, `DefinitionEN`, `Sentence`, `SentenceContext`, or a non-empty `DefinitionJA`.
- Duplicates: `allowDuplicate: true`, `duplicateScope: "deck"`. The popup shows "Already in deck (N)" and still allows adding.
- Note type name `Kotoba Mine`. Field order is exact: `Word, Reading, PitchAccent, DefinitionEN, DefinitionJA, Sentence, SentenceContext, Image, Audio, AIDefinition, AINotes, Source`.
- Catppuccin **Mocha** everywhere (overlay, popup, options, toolbar popup, container app, Anki card CSS), from the single `src/shared/theme.css`.
- Context window = 3 cues before and 3 after (`contextLines: 3`).
- Project license **GPL-3.0-or-later**. That lets us copy Yomitan code (GPL-3.0) directly. Keep attribution comments on copied code. Data licenses (JMdict EDRDG, Kanjium CC BY-SA, Wiktionary CC BY-SA) are credited in `NOTICE.md`.
- Reuse open source over writing from scratch. If integrating a library is harder than writing the code, read it for reference and write our own instead. Primary references:
  - **asbplayer** (AGPL-3.0, corrected 2026-12-23; reference only, no code used; github.com/killergerbah/asbplayer): per-site subtitle detection, Anki export, audio recording.
  - **Yomitan** (GPL-3.0, github.com/yomidevs/yomitan): `ext/js/language/ja/japanese-transforms.js` deinflection, text scanner, popup.
  - **jmdict-simplified** (github.com/scriptin/jmdict-simplified) release JSON.
  - **Kanjium** (github.com/mifunetoshiro/kanjium) `data/source_files/raw/accents.txt`.
  - **kaikki.org** Japanese-edition Wiktionary JSONL.
  - **AnkiConnect** README (actions v6).
  - **Jimaku** API docs (jimaku.cc/api/docs).

## Review Focus

1. **AnkiConnect unreachable, or CORS not configured.** Clicking "Add" must show a Mocha-styled error in the popup with the exact `webCorsOriginList` fix. It must never fail silently. (Test in Task 7 + Task 11.)
2. **No deck chosen yet.** The first "Add" must say "Choose a deck in Settings" and link to the options page instead of adding to `Default`. (Test in Task 13.)
3. **Hovering punctuation, Latin text, or a word not in the dictionary.** No popup should open at all, not even an empty one. (Test in Task 11.)
4. **SPA navigation to the next episode** (YouTube autoplay, Netflix next-episode). Cues and `MediaInfo` must reset, and the previous episode's subtitles must never show. (Test in Task 12.)
5. **Fullscreen playback.** The overlay and popup must stay visible and usable. They mount inside `document.fullscreenElement` and move on `fullscreenchange`. (Test in Task 11.)

---

## Execution waves (for fan-out)

| Wave | Tasks (parallel within a wave) |
|---|---|
| A | 1 |
| B | 2 (user-assisted spike), 3, 4, 5, 6, 7, 8, 9, 15 |
| C | 10 (needs 2's result), 11, 12, 14 |
| D | 13 |
| E | 16 (user-assisted) |

Every task after Task 1 relies only on the contracts Task 1 fixes in `src/shared/`. A task must not change those files except to append. If a contract change is unavoidable, stop and report.

---

### Task 1: Toolchain, scaffold, shared contracts

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `LICENSE` (GPL-3.0), `NOTICE.md`, `README.md`
- Create: `scripts/build.mjs`, `extension/manifest.json`
- Create: `src/shared/types.ts`, `src/shared/messages.ts`, `src/shared/messaging.ts`, `src/shared/settings.ts`, `src/shared/dictFormat.ts`, `src/shared/theme.css`
- Create: stub entries `src/background/index.ts`, `src/content/main.ts`, `src/content/youtube-main-world.ts`, `src/options/index.html|ts`, `src/popup/index.html|ts`
- Test: `tests/shared/settings.test.ts`, `tests/shared/dictFormat.test.ts`, `tests/build.test.ts`

**Interfaces — Produces (verbatim; all later tasks code against these):**

```ts
// src/shared/types.ts
export type SiteId = 'youtube' | 'netflix' | 'disney' | 'max' | 'crunchyroll';
export interface Cue { start: number; end: number; text: string }           // seconds
export interface MediaInfo {
  site: SiteId; url: string; showTitle: string;
  episodeTitle?: string; seasonNumber?: number; episodeNumber?: number;
  thumbnailUrl?: string;
}
export interface Sense { pos: string[]; glosses: string[]; misc: string[] }
export interface DictEntry {
  id: number; headword: string; reading: string;
  senses: Sense[];               // English (JMdict)
  definitionsJa: string[];       // Japanese Wiktionary, may be []
  pitch: number[];               // downstep positions (Kanjium), may be []
  common: boolean;
}
export interface LookupResult {
  matchedText: string;           // surface text consumed from the scan string
  dictionaryForm: string;        // deinflected form that hit
  reasons: string[];             // e.g. ['past', 'negative']
  entries: DictEntry[];
}
export interface MediaBlob { base64: string; mime: 'audio/wav' | 'image/jpeg' }
export interface MineRequest {
  entry: DictEntry; matchedText: string;
  cue: Cue; context: Cue[]; contextComplete: boolean;   // false on DOM sites until following cues seen
  media: MediaInfo; timestamp: number;
  screenshot?: MediaBlob; audio?: MediaBlob; contextAudio?: MediaBlob;
}
export interface MineResult { noteId: number }
export type AiProviderId = 'gemini' | 'openai' | 'anthropic' | 'openai-compatible';
export interface AiConfig { provider: AiProviderId; baseUrl: string; apiKey: string; model: string; audioOverride?: boolean }
export interface JimakuFile { entryId: number; name: string; url: string; size: number; episode: number | null }
export class UserFacingError extends Error { constructor(message: string, public fix?: string) { super(message) } }
```

```ts
// src/shared/messages.ts — request → response map
export interface MessageMap {
  'lookup':            { req: { text: string };                    res: LookupResult[] };
  'anki.status':       { req: {};                                  res: { ok: boolean; version?: number; error?: string; fix?: string } };
  'anki.decks':        { req: {};                                  res: string[] };
  'anki.countExisting':{ req: { word: string };                    res: number };
  'mine':              { req: MineRequest;                         res: MineResult };
  'mine.context':      { req: { noteId: number; context: Cue[] };  res: void };
  'jimaku.search':     { req: { media: MediaInfo; query?: string };res: JimakuFile[] };
  'jimaku.fetch':      { req: { file: JimakuFile };                res: Cue[] };
  'ai.test':           { req: { config: AiConfig };                res: { ok: boolean; supportsAudio: boolean; error?: string } };
  'settings.open':     { req: {};                                  res: void };
}
export type MessageType = keyof MessageMap;
export type Envelope<T extends MessageType = MessageType> = { type: T; payload: MessageMap[T]['req'] };
export type Reply<T extends MessageType> = { ok: true; value: MessageMap[T]['res'] } | { ok: false; error: string; fix?: string };
```

```ts
// src/shared/messaging.ts
export function send<T extends MessageType>(type: T, payload: MessageMap[T]['req']): Promise<MessageMap[T]['res']>; // throws UserFacingError on {ok:false}
export function handle(handlers: { [K in MessageType]?: (p: MessageMap[K]['req']) => Promise<MessageMap[K]['res']> }): void; // background only; serialises UserFacingError → {ok:false,error,fix}
```

```ts
// src/shared/settings.ts
export interface Settings {
  ankiUrl: string;                 // 'http://127.0.0.1:8765'
  deck: string | null;             // null until chosen
  noteType: 'Kotoba Mine';
  jimakuKey: string;               // ''
  ai: AiConfig | null;             // null = AI off
  imageSearch: { enabled: boolean; provider: 'brave'; apiKey: string };
  pauseOnLookup: boolean;          // true
  scanModifier: 'Shift' | 'Alt' | 'Control' | 'Meta';  // 'Shift'
  subtitle: { fontSizePx: number; bottomPct: number }; // 32, 10
  contextLines: number;            // 3
}
export const DEFAULT_SETTINGS: Settings;
export function loadSettings(): Promise<Settings>;            // deep-merges stored over defaults
export function saveSettings(patch: Partial<Settings>): Promise<Settings>;
export function onSettingsChanged(cb: (s: Settings) => void): () => void;
```

```ts
// src/shared/dictFormat.ts — shared by build script (Task 3) and runtime (Task 4)
export const SHARD_COUNT = 1024;
export function fnv1a(s: string): number;                     // 32-bit unsigned
export function shardOf(term: string): number;                // fnv1a(term) % SHARD_COUNT
// dist layout: dict/meta.json {version, entryCount, builtAt}
//              dict/terms/<shard>.json  : Record<term, number[]>   (term = headword or kana reading → entry ids)
//              dict/entries/<id >> 8>.json : Record<id, DictEntry>
export function entryChunkOf(id: number): number;             // id >> 8
```

`theme.css` defines Mocha tokens as CSS custom properties on `:root, :host`: `--ctp-base #1e1e2e, --ctp-mantle #181825, --ctp-crust #11111b, --ctp-surface0 #313244, --ctp-surface1 #45475a, --ctp-overlay0 #6c7086, --ctp-text #cdd6f4, --ctp-subtext0 #a6adc8, --ctp-mauve #cba6f7, --ctp-blue #89b4fa, --ctp-green #a6e3a1, --ctp-red #f38ba8, --ctp-peach #fab387, --ctp-yellow #f9e2af, --ctp-teal #94e2d5`. Pitch colors: heiban `--ctp-blue`, atamadaka `--ctp-red`, nakadaka `--ctp-peach`, odaka `--ctp-green`.

- [ ] **Step 1: Repair Node.** `node -v` currently fails (`libllhttp.9.3.dylib` missing, a Homebrew link mismatch). Run `brew reinstall node` (or `brew upgrade node llhttp`), then confirm `node -v` prints `v25.x` and `npm -v` works.
- [ ] **Step 2: Init the npm project.** Use `"type": "module"`. Install dev deps `typescript esbuild vitest happy-dom @types/webextension-polyfill webextension-polyfill` and deps `zod fflate @catppuccin/palette`. Scripts: `build` → `node scripts/build.mjs`, `test` → `vitest run`, `build:dict` → `node scripts/build-dict.mjs`. Put `extension/dist/`, `data/raw/`, `node_modules/` in `.gitignore`.
- [ ] **Step 3: Write the failing tests.**
  - `settings.test.ts`: `loadSettings()` with empty storage equals `DEFAULT_SETTINGS`. Stored `{subtitle:{fontSizePx:40}}` merges to `{fontSizePx:40, bottomPct:10}`. `saveSettings({deck:'Mining'})` then `loadSettings()` gives `.deck === 'Mining'`. Mock `browser.storage.local` with an in-memory map.
  - `dictFormat.test.ts`: `fnv1a('')===2166136261`, `fnv1a('a')===3826002220`, `shardOf('食べる')` is in `[0,1024)` and is stable across calls, `entryChunkOf(513)===2`.
  - `build.test.ts`: after `npm run build`, `extension/dist/` contains `manifest.json, background.js, content.js, youtube-main-world.js, options/index.html, popup/index.html, theme.css`.
- [ ] **Step 4: Run `npm test`.** Expected: FAIL (modules missing).
- [ ] **Step 5: Implement the shared modules and the build.**
  - `scripts/build.mjs` uses esbuild. `src/content/main.ts` → `content.js` (iife). `src/content/youtube-main-world.ts` → `youtube-main-world.js` (iife). `src/background/index.ts` → `background.js` (esm). Options/popup ts → esm. It copies `extension/manifest.json`, html, `theme.css`, `icons/`, and `data/dict/` (if present) into `dist/`.
  - `manifest.json`: MV3, `background.service_worker: "background.js"`, `"type": "module"`. `permissions: ["storage"]`. `host_permissions: ["<all_urls>"]` (needed for user-configured AI base URLs and localhost AnkiConnect). Content script `content.js` + `theme.css` on the five sites, `all_frames: true`, `run_at: "document_start"`. `web_accessible_resources`: `youtube-main-world.js`, `audio-worklet.js` for those sites. `options_ui.page: options/index.html`, `action.default_popup: popup/index.html`. Use `webextension-polyfill` as `browser`.
- [ ] **Step 6: Run `npm test && npm run build`.** Expected: PASS, and `dist/` is populated.
- [ ] **Step 7: Commit.** `git commit -m "feat: scaffold extension, shared contracts, Mocha theme"`

---

### Task 2: YouTube audio capture spike (throwaway, user-assisted)

**Files:** Create `docs/spikes/youtube-audio.md`, plus the snippet in `docs/spikes/youtube-audio-snippet.js`.

**Interfaces — Produces:** a written verdict that Task 10 reads: `VERDICT: worklet | scriptprocessor | none`, plus notes.

The question to answer: in Safari on a YouTube watch page, can we run `const ctx = new AudioContext(); const src = ctx.createMediaElementSource(video); src.connect(ctx.destination); src.connect(tap)` such that **playback audio continues normally**, the tap gets non-silent PCM, and seeking/ads/quality changes don't break playback?

- [ ] **Step 1: Write the snippet.** It routes the `<video>` through Web Audio, keeps a 30 s mono ring buffer (AudioWorklet loaded from a Blob URL; if that throws, fall back to `ScriptProcessorNode`), and exposes `window.__km.dump(seconds)`. That function returns RMS and a downloadable WAV of the last N seconds.
- [ ] **Step 2: Ask the user to run it.** Open any Japanese YouTube video in Safari → Develop → Show Web Inspector → Console → paste the snippet → play 20 s → run `__km.dump(5)`. Have them report: audio still audible? RMS > 0.01? Does the WAV sound right? Does it survive seeking, an ad, and a quality change?
- [ ] **Step 3: Record the verdict.** Write the results and `VERDICT:` line into `docs/spikes/youtube-audio.md` and commit. `git commit -m "spike: youtube audio capture in Safari"`

---

### Task 3: Dictionary build pipeline

**Files:**
- Create: `scripts/build-dict.mjs` (download + orchestrate), `scripts/dict/jmdict.mjs`, `scripts/dict/kanjium.mjs`, `scripts/dict/wiktionary-ja.mjs`, `scripts/dict/write-shards.mjs`
- Test: `tests/dict-build/*.test.ts`, fixtures `tests/fixtures/dict/{jmdict-mini.json, accents-mini.txt, jawikt-mini.jsonl}`

**Interfaces:**
- Consumes: `dictFormat.ts` (Task 1), `DictEntry`.
- Produces: `data/dict/**` in the layout from `dictFormat.ts`, plus exported pure functions:
  - `convertJmdict(json): DictEntry[]` (ids = JMdict `id` parsed to number; `headword` = first kanji form or the first kana if there are no kanji; `reading` = first kana applicable to the headword; `common` = any form marked common; `pos`/`misc` as JMdict tag codes expanded through the file's `tags` map)
  - `parseAccents(text): Map<string /*headword\treading*/, number[]>`
  - `parseJaWiktionary(jsonlLines): Map<string /*headword*/, string[] /*glosses*/>` (only `lang_code === 'ja'`, max 3 glosses, strip wiki markup)
  - `writeShards(entries: DictEntry[], outDir: string): void`. Each entry is indexed under its headword, *every* kanji form, and every kana form.

- [ ] **Step 1: Write the failing tests.** Use the fixtures, each with ~5 entries including 食べる (id 1358280), 行く, 見る, and 静か.
  - `convertJmdict` → the 食べる entry has `reading:'たべる'`, `senses[0].glosses` contains `'to eat'`, and `senses[0].pos` contains `'Ichidan verb'`.
  - `parseAccents` → `get('食べる\tたべる')` deep-equals `[2]`.
  - `parseJaWiktionary` → `get('食べる')[0]` is a non-empty string with no `[[`.
  - `writeShards` → into a tmp dir, `terms/${shardOf('たべる')}.json` maps `'たべる'` to an array that includes 1358280, and `entries/${entryChunkOf(1358280)}.json` has that id with `definitionsJa.length>0` and `pitch` `[2]`.
- [ ] **Step 2: Run `npx vitest run tests/dict-build`.** Expected: FAIL.
- [ ] **Step 3: Implement the converters and writer.** Stream the large inputs line-by-line or with a JSON stream so peak memory stays under 2 GB. Join pitch and JA on `headword` (+`reading` for pitch).
- [ ] **Step 4: Implement `build-dict.mjs`.**
  - Download into `data/raw/`, skipping files that are already present: the latest `jmdict-eng-*.json.zip` from the jmdict-simplified GitHub releases API, Kanjium `accents.txt`, and the kaikki.org Japanese-edition Wiktionary JSONL. Verify the current kaikki URL by hand and write it as a constant with a comment.
  - Unzip with fflate, convert, then write `data/dict/` and `meta.json`.
  - Print entry count, % of entries with JA definitions, % with pitch, and total size.
- [ ] **Step 5: Run the tests and the full build.** Run `npx vitest run tests/dict-build` (expected: PASS), then `npm run build:dict`. Expected: >180k entries, and `data/dict` < 150 MB. Record the printed stats in the commit message.
- [ ] **Step 6: Commit.** Commit the scripts and tests only, not the data. `git commit -m "feat: dictionary build pipeline (JMdict + Kanjium + ja.wiktionary)"`

---

### Task 4: Deinflection + lookup runtime

**Files:**
- Create: `src/dictionary/deinflect.ts` (port of Yomitan's `japanese-transforms.js`, GPL attribution header), `src/dictionary/lookup.ts`, `src/dictionary/shardLoader.ts`
- Test: `tests/dictionary/deinflect.test.ts`, `tests/dictionary/lookup.test.ts` (uses an in-memory fake loader)

**Interfaces:**
- Consumes: `dictFormat.ts`, `DictEntry`, `LookupResult`.
- Produces:
  - `deinflect(text: string): { term: string; reasons: string[] }[]`. This includes `{term: text, reasons: []}`. Candidates are validated later by POS: a candidate whose rule requires e.g. `v1` only matches entries with an Ichidan POS.
  - `interface ShardLoader { terms(shard: number): Promise<Record<string, number[]>>; entries(chunk: number): Promise<Record<number, DictEntry>> }`
  - `fetchShardLoader(baseUrl: string): ShardLoader`. Uses `fetch(browser.runtime.getURL('dict/...'))` with an LRU of 64 shards.
  - `lookup(scanText: string, loader: ShardLoader, maxLen = 20): Promise<LookupResult[]>`. It tries prefixes from longest to shortest, deinflects each, and groups results by `matchedText`. The longest match comes first. Within a match, entries are sorted `common` first, then by fewer `reasons`. It also normalises katakana→hiragana for the reading lookup and halfwidth→fullwidth.

- [ ] **Step 1: Write the failing deinflection tests.** Each case asserts that `deinflect(x).map(c=>c.term)` contains the expected term.
  - 食べた→食べる, 食べなかった→食べる, 行って→行く, 行かなかった→行く, 見られる→見る, 来ない→来る, した→する, 静かな→静か, 高くて→高い, 読ませられた→読む.
- [ ] **Step 2: Write the failing lookup tests.**
  - `lookup('食べたいけど', fake)[0].matchedText === '食べたい'` and `.dictionaryForm === '食べる'`.
  - `lookup('タベル', fake)` finds 食べる.
  - `lookup('。、！', fake)` deep-equals `[]`.
  - `lookup('hello', fake)` deep-equals `[]`.
  - A deinflection that fails the POS check is rejected (e.g. `'見た'` must not return an entry whose POS is only noun).
- [ ] **Step 3: Run `npx vitest run tests/dictionary`.** Expected: FAIL.
- [ ] **Step 4: Implement.** Port the Yomitan transform tables rather than hand-writing rules.
- [ ] **Step 5: Run the tests.** Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat: deinflection and offline dictionary lookup"`

---

### Task 5: Subtitle parsing + cue store

**Files:**
- Create: `src/subtitles/parse.ts`, `src/subtitles/cueStore.ts`
- Test: `tests/subtitles/parse.test.ts`, `tests/subtitles/cueStore.test.ts`, fixtures `tests/fixtures/subs/{ep.srt, ep.ass, ep.vtt}`

**Interfaces:**
- Produces:
  - `parseSubtitles(text: string, filename: string): Cue[]`. Detects the format by extension, then by sniffing. Strips ASS override tags `{\...}`, converts `\N` to a newline, drops ASS lines whose style name matches `/sign|song|op|ed|kara/i` when other dialogue styles exist, and drops HTML tags. Output is sorted by `start`.
  - `class CueStore { constructor(cues?: Cue[]); set(cues: Cue[]): void; push(cue: Cue): void /*DOM sites*/; clear(): void; offset: number /*seconds, applied on read*/; at(t: number): Cue | null; context(cue: Cue, n: number): { before: Cue[]; after: Cue[] }; onChange(cb: () => void): () => void }`

- [ ] **Step 1: Write the failing parser tests.**
  - SRT with `00:01:02,500 --> 00:01:04,000` gives `{start:62.5,end:64}`.
  - ASS `Dialogue: 0,0:00:05.00,0:00:07.50,Default,,0,0,0,,{\an8}こんにちは\N世界` gives text `'こんにちは\n世界'`.
  - An ASS "Sign" style line is dropped.
  - VTT with a cue settings suffix parses.
  - A BOM-prefixed file parses.
- [ ] **Step 2: Write the failing CueStore tests.**
  - `at(63)` returns the 62.5–64 cue.
  - `at(64.5)` returns null in a gap.
  - With `offset = 1`, `at(63.6)` returns it (because 63.6 − 1 = 62.6).
  - `context(c, 3)` returns ≤3 before and ≤3 after, in order.
  - `push` of an overlapping DOM cue with identical text extends `end` rather than duplicating.
- [ ] **Step 3: Run `npx vitest run tests/subtitles`.** Expected: FAIL.
- [ ] **Step 4: Implement.** Write our own small parsers; no library is needed.
- [ ] **Step 5: Run the tests.** Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat: subtitle parsers and cue store"`

---

### Task 6: Jimaku client + episode matcher

**Files:**
- Create: `src/jimaku/client.ts`, `src/jimaku/match.ts`
- Test: `tests/jimaku/match.test.ts`, `tests/jimaku/client.test.ts` (mocked `fetch`)

**Interfaces:**
- Consumes: `JimakuFile`, `MediaInfo`, `Cue`, `parseSubtitles` (Task 5), `UserFacingError`.
- Produces:
  - `episodeFromFilename(name: string): number | null`. Handles `S01E05`, `E05`, `第5話`, `第05話`, ` - 05 `, `[05]`, `_05.` and ignores resolutions like `1080`.
  - `titleScore(media: MediaInfo, entry: {name: string; english_name?: string; japanese_name?: string}): number`. Range 0..1, normalised token overlap; it strips "Season N" and punctuation.
  - `searchJimaku(key: string, media: MediaInfo, query?: string): Promise<JimakuFile[]>`. Calls `GET https://jimaku.cc/api/entries/search?anime=true&query=…` with header `Authorization: <key>`. It takes the best entry with score ≥ 0.5, then calls `GET /api/entries/{id}/files`. Files are sorted with exact episode matches first, then `.srt` > `.ass` > `.vtt` > `.zip`.
  - `fetchJimakuCues(key: string, file: JimakuFile, episode: number | null): Promise<Cue[]>`. Unzips `.zip` with fflate, picks the inner file by `episodeFromFilename === episode`, and decodes UTF-8 (falling back to Shift_JIS via `TextDecoder('shift_jis')`).
  - An empty key throws `UserFacingError('Jimaku API key missing', 'Add your key in Settings → Subtitles')`.

- [ ] **Step 1: Write the failing tests.**
  - `episodeFromFilename` returns 5 for each of `'Frieren - 05 [1080p].srt'`, `'[Sub] 葬送のフリーレン 第05話.ass'`, and `'Show.S01E05.WEB.vtt'`.
  - `episodeFromFilename('Show 1080p.srt')===null`.
  - `searchJimaku` with mocked search + files responses: the first result is the episode-5 `.srt`.
  - A mocked 401 → `UserFacingError`.
  - A zip fixture containing ep 4 and ep 5 → `fetchJimakuCues(..., 5)` returns ep 5's cues.
- [ ] **Step 2: Run `npx vitest run tests/jimaku`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Check the endpoint paths and auth header against jimaku.cc/api/docs.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: Jimaku search, episode matching, zip handling"`

---

### Task 7: AnkiConnect client, note model, field builder

**Files:**
- Create: `src/anki/client.ts`, `src/anki/model.ts` (note type definition + Mocha card templates), `src/anki/fields.ts`
- Test: `tests/anki/client.test.ts`, `tests/anki/fields.test.ts`

**Interfaces:**
- Consumes: `MineRequest`, `Settings`, `UserFacingError`.
- Produces:
  - `FIELD_NAMES` (the exact order in Global Constraints).
  - `anki<T>(url: string, action: string, params?: object): Promise<T>`. Posts `{action, version: 6, params}`. It throws `UserFacingError` with a fix when the server is unreachable or there's a CORS failure. The fix text:
    > Open Anki → Tools → Add-ons → AnkiConnect → Config, add `"*"` (or this extension's origin) to `webCorsOriginList`, restart Anki. Install AnkiConnect with code 2055492159 if missing.
    
    It also throws `UserFacingError(result.error)` on an AnkiConnect error.
  - `ensureModel(url): Promise<void>`. Runs `modelNames`; if `Kotoba Mine` is absent, calls `createModel` with `FIELD_NAMES`, CSS from `theme.css` tokens, and one card "Recognition". Front: Word + Sentence. Back: Reading, PitchAccent, DefinitionEN, DefinitionJA, AIDefinition, AINotes, Image, Audio, SentenceContext, Source.
  - `deckNames(url): Promise<string[]>`
  - `countExisting(url, deck, word): Promise<number>`. Calls `findNotes` with `deck:"<deck>" "note:Kotoba Mine" "Word:<word>"`. Escape `"` and `*`/`_`.
  - `addMinedNote(url, deck, fields: Record<string,string>, media: {picture?: AnkiMedia[]; audio?: AnkiMedia[]}): Promise<number>`. Calls `addNote` with `options: {allowDuplicate: true, duplicateScope: 'deck'}` and `tags: ['kotoba-mine', site]`.
  - `updateFields(url, noteId, fields: Partial<Record<string,string>>, media?: {picture?: AnkiMedia[]}): Promise<void>`. Calls `updateNoteFields`.
  - `type AnkiMedia = { filename: string; fields: string[]; data?: string; url?: string }`
  - `buildFields(req: MineRequest): Record<string,string>`. Fills the dictionary/subtitle fields only; AI fields are `''`.
    - `Sentence`: the cue text with the first occurrence of `matchedText` wrapped in `<b>`, and newlines → `<br>`.
    - `SentenceContext`: before-lines, then the current line in `<b>`, then after-lines, joined by `<br>`.
    - `PitchAccent`: an HTML string with a pattern class (`heiban`/`atamadaka`/`nakadaka`/`odaka`) computed from mora count.
    - `DefinitionEN`: an `<ol>` of senses with a POS label.
    - `DefinitionJA`: an `<ol>`, or `''`.
    - `Source`: `"<site> · <show> · S<season>E<ep> · mm:ss"`, linked to `url`. YouTube adds `&t=<sec>s`.
  - `buildMedia(req): {picture?: AnkiMedia[]; audio?: AnkiMedia[]}`. The picture is the screenshot (data) if present, else `thumbnailUrl` (url). The audio comes from `req.audio`. Filenames are `km_<timestamp>_<hash>.jpg|wav`.

- [ ] **Step 1: Write the failing tests.**
  - `buildFields` with matchedText 食べた in 「もう食べた？」 → `Sentence === 'もう<b>食べた</b>？'`.
  - Context with 2 before / 1 after gives 4 `<br>`-joined parts.
  - Pitch `[0]` for 4 mora → class `heiban`; `[1]` → `atamadaka`; `[4]` for 4 mora → `odaka`; `[2]` → `nakadaka`.
  - DRM-site request (no screenshot, with thumbnailUrl) → `buildMedia().picture[0].url === thumbnailUrl` and `audio` undefined.
  - `client`: a mocked `fetch` rejection (TypeError) → `UserFacingError` whose `fix` contains `webCorsOriginList`.
  - `{result:null,error:'deck was not found'}` → `UserFacingError('deck was not found')`.
  - `addMinedNote` posts `options.allowDuplicate===true` and `duplicateScope==='deck'`.
  - `ensureModel` does not call `createModel` when the model already exists.
- [ ] **Step 2: Run `npx vitest run tests/anki`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Use asbplayer's Anki export for reference on media handling.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: AnkiConnect client, Kotoba Mine note type, field builder"`

---

### Task 8: Provider-agnostic AI connector

**Files:**
- Create: `src/ai/connector.ts`, `src/ai/prompt.ts`, `src/ai/schema.ts`, `src/ai/adapters/{gemini,openai,anthropic,openaiCompatible}.ts`, `src/ai/adapters/index.ts`
- Test: `tests/ai/connector.test.ts`, `tests/ai/adapters.test.ts` (mocked `fetch`, asserts request shape)

**Interfaces:**
- Consumes: `AiConfig`, `DictEntry`, `Cue`, `MediaInfo`, `MediaBlob`.
- Produces:
  ```ts
  export interface EnrichRequest { word: string; reading: string; entries: DictEntry[]; sentence: string; before: Cue[]; after: Cue[]; media: MediaInfo; audio?: MediaBlob; needJaDefinition: boolean }
  export interface EnrichResult { senseIndex: number | null; gloss: string; correctedSentence: string | null; nuance: string; jaDefinition: string | null; imageQuery: string }
  export interface BuiltPrompt { system: string; user: string; audio?: MediaBlob; jsonSchema: object }
  export interface AiAdapter {
    id: AiProviderId; label: string; defaultBaseUrl: string; defaultModel: string;
    supportsAudio(model: string): boolean;
    complete(cfg: AiConfig, prompt: BuiltPrompt, signal: AbortSignal): Promise<string>;   // raw JSON text
  }
  export const ADAPTERS: Record<AiProviderId, AiAdapter>;
  export function buildPrompt(req: EnrichRequest, includeAudio: boolean): BuiltPrompt;
  export function enrich(cfg: AiConfig, req: EnrichRequest): Promise<EnrichResult | null>;  // never throws
  export function testConnection(cfg: AiConfig): Promise<{ ok: boolean; supportsAudio: boolean; error?: string }>;
  ```
- Adapter specifics:
  - **gemini:**
    - `POST {base}/v1beta/models/{model}:generateContent?key=…`
    - Audio goes in as `inline_data {mime_type, data}`.
    - Uses `generationConfig.responseMimeType: 'application/json'` + `responseSchema`.
    - `supportsAudio` → true.
    - Default model: confirm a current fast audio-capable Flash model via `GET /v1beta/models` while implementing, then hard-code it with a dated comment.
  - **openai:**
    - `POST {base}/v1/chat/completions` with `response_format: {type:'json_schema', …}`.
    - Audio goes in as content part `{type:'input_audio', input_audio:{data, format:'wav'}}`, only when `supportsAudio(model)` (model name contains `audio`).
  - **anthropic:**
    - `POST {base}/v1/messages` with headers `x-api-key`, `anthropic-version: 2023-06-01`, `anthropic-dangerous-direct-browser-access: true`.
    - JSON comes from instructing it in the system prompt and prefilling the assistant turn with `{`.
    - `supportsAudio` → false.
    - Default model `claude-haiku-5-5`.
  - **openai-compatible:** same wire format as openai, with a user base URL. `supportsAudio` → `cfg.audioOverride ?? false`.
- `enrich`:
  - It sends audio only when the adapter supports it, and it times out after 45 s.
  - It validates with zod. On invalid JSON or a schema failure it retries once with "Return only valid JSON matching the schema"; if that also fails, it returns `null`.
  - It clamps `senseIndex` to range, or sets it to null.
  - It never throws.

- [ ] **Step 1: Write the failing tests.**
  - For each adapter, `complete` is called with a mocked `fetch` and the URL, headers and body shape are asserted. Gemini's body contains `inline_data` when audio is given. Anthropic's has no audio part and does have the `anthropic-dangerous-direct-browser-access` header.
  - `enrich` with an adapter returning invalid JSON then valid JSON → returns a result after 2 calls.
  - Invalid twice → `null`.
  - A fetch rejection → `null`.
  - `senseIndex: 99` with 2 entries' senses → `null`.
  - `buildPrompt(req,false).audio === undefined`.
  - `buildPrompt` includes all `before`/`after` lines and every sense gloss, numbered.
  - `testConnection` with anthropic → `supportsAudio:false`.
- [ ] **Step 2: Run `npx vitest run tests/ai`.** Expected: FAIL.
- [ ] **Step 3: Implement.** The prompt asks for:
  - the sense that fits this context, as an index into the numbered senses plus a ≤12-word English gloss;
  - a corrected sentence only if the audio clearly differs from the subtitle;
  - 1–2 English sentences on nuance/usage here;
  - a ≤40-character plain Japanese definition when `needJaDefinition`;
  - a short English image-search query depicting the word's meaning in this scene.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: provider-agnostic AI connector (Gemini, OpenAI, Claude, OpenAI-compatible)"`

---

### Task 9: Thumbnail, screenshot, image search

**Files:**
- Create: `src/media/thumbnail.ts`, `src/media/screenshot.ts`, `src/imagesearch/provider.ts`, `src/imagesearch/brave.ts`
- Test: `tests/media/thumbnail.test.ts`, `tests/imagesearch/brave.test.ts`

**Interfaces:**
- Produces:
  - `findThumbnail(doc: Document): string | undefined`. Checks `meta[property="og:image"]`, then `meta[name="twitter:image"]`, then `link[rel="image_src"]`, and resolves to an absolute URL.
  - `captureFrame(video: HTMLVideoElement, maxWidth = 640): MediaBlob | undefined`. Draws to a canvas and returns JPEG at quality 0.8. It returns `undefined` on a SecurityError or when the frame is all black (sample a 16×16 downscale; mean luminance < 2).
  - `interface ImageSearchProvider { id: 'brave'; search(apiKey: string, query: string): Promise<string[] /*image URLs*/> }`
  - `braveProvider`: `GET https://api.search.brave.com/res/v1/images/search?q=…&safesearch=strict&count=5` with header `X-Subscription-Token`. Returns `results[].properties.url`, skipping SVG/GIF.

- [ ] **Step 1: Write the failing tests.**
  - `findThumbnail` on HTML with a relative og:image resolves it against `document.baseURI`.
  - With no tags → `undefined`.
  - `braveProvider.search` with a mocked response → 2 URLs, with the `.svg` result skipped. The token header is set.
  - A mocked 429 → `[]`.
- [ ] **Step 2: Run `npx vitest run tests/media tests/imagesearch`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Also check Brave's current pricing page. If no free tier exists, add a line to `README.md` saying so; the toggle stays off by default.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: thumbnail, frame capture, Brave image search"`

---

### Task 10: YouTube audio ring buffer + WAV encoder

Depends on Task 2's verdict. If `VERDICT: none`, implement only `encodeWav` + tests, make `AudioRecorder.create` return `null`, note this in `README.md`, and skip Step 3's recorder.

**Files:**
- Create: `src/media/ringBuffer.ts`, `src/media/wav.ts`, `src/media/audioRecorder.ts`, `src/media/audio-worklet.ts` (built to `audio-worklet.js` if the verdict is `worklet`)
- Test: `tests/media/ringBuffer.test.ts`, `tests/media/wav.test.ts`

**Interfaces:**
- Produces:
  - `class RingBuffer { constructor(sampleRate: number, seconds: number); write(samples: Float32Array, endTime: number /*media time of last sample*/): void; slice(from: number, to: number): Float32Array | null /*null if not fully covered*/; clear(): void }`. It clears when a write's `endTime` jumps backwards or forwards by more than 1 s (a seek).
  - `encodeWav(samples: Float32Array, sampleRate: number): MediaBlob`. Mono 16-bit PCM, resampled to 22050 Hz.
  - `class AudioRecorder { static create(video: HTMLVideoElement): Promise<AudioRecorder | null>; clip(from: number, to: number): MediaBlob | undefined; dispose(): void }`. It is created lazily on the first user gesture (scan modifier keydown or popup click), and it always keeps `source → destination` connected.

- [ ] **Step 1: Write the failing tests.**
  - Ring buffer: write 10 s at 8 kHz, then `slice(7,9)` returns 16000 samples.
  - `slice(0,1)` after 30 s overflow → `null`.
  - A backwards jump of 5 s clears the buffer.
  - `encodeWav(1 s @ 44100)` → base64 decodes to a `RIFF…WAVE` header with sampleRate 22050 and byte length 44 + 44100.
- [ ] **Step 2: Run `npx vitest run tests/media`.** Expected: FAIL.
- [ ] **Step 3: Implement** per the spike's verdict.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: YouTube audio ring buffer and WAV clips"`

---

### Task 11: Overlay, scanner, popup

**Files:**
- Create: `src/content/overlay.ts`, `src/content/scanner.ts`, `src/content/popup.ts`, `src/content/popup.css`, `src/content/mount.ts`
- Test: `tests/content/scanner.test.ts`, `tests/content/popup.test.ts`, `tests/content/mount.test.ts` (happy-dom)

**Interfaces:**
- Consumes: `Cue`, `LookupResult`, `Settings`, `send` (Task 1).
- Produces:
  - `mountRoot(video: HTMLVideoElement): { root: ShadowRoot; host: HTMLElement; dispose(): void }`. It creates one closed-shadow host containing `theme.css` + `popup.css`, positioned over the video's rect (`ResizeObserver` + `scroll`/`resize`). On `fullscreenchange` it re-parents the host into `document.fullscreenElement` (or back to `document.body`).
  - `class Overlay { constructor(root: ShadowRoot, settings: Settings); show(cue: Cue | null): void; element: HTMLElement }`. Selectable text in Mocha (`--ctp-text` on a `--ctp-crust` 80% backdrop), font size and bottom offset from settings.
  - `scanTextAt(root: ShadowRoot | Document, x: number, y: number, maxLen = 20): { text: string; node: Text; offset: number } | null`. Uses `caretRangeFromPoint` (Safari) and is restricted to the overlay's text nodes.
  - `class Scanner { constructor(overlay: Overlay, opts: { modifier: Settings['scanModifier']; onHit(hit: { results: LookupResult[]; rect: DOMRect; cue: Cue }): void }) }`. Hover with the modifier held → throttled scan (50 ms) → `send('lookup', {text})`. A `mouseup` selection inside the overlay → lookup of the selected text. Empty results do nothing.
  - `class Popup { constructor(root: ShadowRoot); open(results: LookupResult[], anchor: DOMRect, handlers: { onAdd(entry: DictEntry, matchedText: string): Promise<void>; existingCount(word: string): Promise<number> }): void; close(): void; isOpen(): boolean }`.
    - Renders per entry: headword with furigana, pitch graph (colors from theme), "EN" section (numbered senses with a POS chip), "日本語" section (only if `definitionsJa.length`), and an **Add to Anki** button.
    - The "Already in deck (N)" badge (`--ctp-yellow`) is filled asynchronously.
    - Button states: idle → adding → ✓ added (`--ctp-green`) / error (`--ctp-red`, showing `fix` text when it's a `UserFacingError`).
    - Closes on Escape or a click outside.

- [ ] **Step 1: Write the failing tests.**
  - **Scanner:** with lookup mocked to `[]` (punctuation, Latin, unknown word) → `onHit` never called and no popup element exists.
  - **Popup:**
    - An entry with `definitionsJa: []` renders no "日本語" section; with JA it renders both.
    - `existingCount` resolving 2 shows the text `Already in deck (2)`, and the add button is still enabled.
    - `onAdd` rejecting `new UserFacingError('Cannot reach Anki', 'webCorsOriginList …')` shows both strings.
  - **Mount:** firing `fullscreenchange` with `document.fullscreenElement = div` moves the host into `div`. Exiting moves it back to `body`.
- [ ] **Step 2: Run `npx vitest run tests/content`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Borrow the popup structure and scan approach from Yomitan.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: subtitle overlay, scanner, Mocha lookup popup"`

---

### Task 12: Site adapters + content wiring

**Files:**
- Create: `src/sites/adapter.ts`, `src/sites/youtube.ts`, `src/content/youtube-main-world.ts` (replace the stub), `src/sites/domCaptions.ts`, `src/sites/netflix.ts`, `src/sites/disney.ts`, `src/sites/max.ts`, `src/sites/crunchyroll.ts`, `src/content/main.ts` (replace the stub)
- Test: `tests/sites/*.test.ts`, fixtures `tests/fixtures/sites/{yt-timedtext.json3.json, netflix-caption.html, crunchyroll-watch.html}`

**Interfaces:**
- Consumes: `CueStore` (Task 5), `Overlay/Scanner/Popup/mountRoot` (Task 11), `findThumbnail/captureFrame` (Task 9), `AudioRecorder` (Task 10), `send`, `loadSettings`.
- Produces:
  ```ts
  export interface SiteAdapter {
    id: SiteId;
    matches(location: Location): boolean;
    findVideo(doc: Document): HTMLVideoElement | null;
    mediaInfo(doc: Document): MediaInfo | null;
    /** feeds cues into store; returns dispose. contextComplete=false for DOM sites */
    attach(video: HTMLVideoElement, store: CueStore): { dispose(): void; contextComplete: boolean };
    nativeCaptionCss: string;        // hides native captions while overlay is active
    capturesMedia: boolean;          // true only for youtube
  }
  export const SITE_ADAPTERS: SiteAdapter[];
  export function watchNavigation(adapter: SiteAdapter, onChange: (media: MediaInfo | null) => void): () => void; // polls url+mediaInfo every 1s and on yt-navigate-finish / popstate
  ```
- Per site:
  - **YouTube:** `youtube-main-world.js` is injected via a `<script src=runtime.getURL(...)>`. It wraps `fetch` and `XMLHttpRequest`, and when a response URL contains `/api/timedtext` with `lang=ja` (or `tlang=ja`), it posts `{source:'kotoba-mine', kind:'timedtext', body}` to the window. The content side parses json3 `events[].segs[].utf8` into cues and calls `store.set`. `mediaInfo` reads the title from `meta[name=title]`/`document.title`, and the thumbnail from `findThumbnail`.
  - **Netflix / Disney+ / Max:** `domCaptions.ts` exports `domCaptionSource(selectors: string[], video)`. It runs a MutationObserver on the player subtree, and each change in visible caption text calls `store.push({start: video.currentTime, end: video.currentTime + 10, text})`, closing the previous cue's `end` at the change time. Selector lists live in each site file, starting from asbplayer's selectors, verified live (e.g. Netflix `.player-timedtext-text-container`).
  - **Crunchyroll:** on attach, call `send('jimaku.search', {media})`, then `send('jimaku.fetch', {file: files[0]})`, then `store.set`. The chosen file and list are kept in `browser.storage.session` keyed by URL so the toolbar popup (Task 14) can switch the file or set `offset`. `mediaInfo` parses the series title and episode number from the watch page (JSON-LD or `og:title`; verify live). The player may be in an iframe: the adapter runs in the frame that owns the `<video>`, and `mediaInfo` is requested from the top frame through `window.top.postMessage` when missing.
- `main.ts` wiring:
  - Pick the adapter, wait for the video, mount, attach, and on `timeupdate` call `overlay.show(store.at(t))`.
  - On a scanner hit:
    - If `pauseOnLookup`, pause and remember that we did.
    - Open the popup.
    - `onAdd` builds a `MineRequest`: context from `store.context(cue, settings.contextLines)`, plus screenshot/audio when `capturesMedia` (audio = `recorder.clip(cue.start-0.25, cue.end+0.25)`, contextAudio = `clip(before[0]?.start ?? cue.start-3, after.at(-1)?.end ?? cue.end+3)`). Then `send('mine', req)`.
    - If `!contextComplete`, a watcher sends `mine.context` once 3 later cues have arrived or 20 s of playback have passed.
  - On popup close, resume if we paused.
  - On navigation change: `store.clear()`, `overlay.show(null)`, close the popup, re-attach.

- [ ] **Step 1: Write the failing tests.**
  - YouTube json3 fixture → cues with the right seconds. Non-`ja` timedtext messages are ignored.
  - `domCaptionSource` on a fixture with two caption changes at currentTime 10 and 12 → store has cue1 `{start:10,end:12}` and cue2 starting at 12.
  - Crunchyroll fixture → `mediaInfo().episodeNumber === 5` and a non-empty `showTitle`.
  - **Navigation:** `watchNavigation` with a URL change → the callback fires. A `main.ts`-level test with a fake adapter asserts `store.at(t)` returns null after navigation, even though old cues covered `t`.
- [ ] **Step 2: Run `npx vitest run tests/sites`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Verify each selector on the live site in Safari Web Inspector, and ask the user to open a page if login is needed. Record any selector verified live in a comment with the date.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: site adapters and content-script wiring"`

---

### Task 13: Background router + mining pipeline

**Files:**
- Create: `src/background/index.ts` (replace the stub), `src/background/mine.ts`
- Test: `tests/background/mine.test.ts` (fakes for the anki, ai, and image modules)

**Interfaces:**
- Consumes: everything from Tasks 4, 6, 7, 8, and 9 (`lookup`, `fetchShardLoader`, `searchJimaku`, `fetchJimakuCues`, `ensureModel`, `addMinedNote`, `updateFields`, `countExisting`, `deckNames`, `buildFields`, `buildMedia`, `enrich`, `testConnection`, `braveProvider`), plus `handle`, `loadSettings`.
- Produces: `handle({...})` for every `MessageMap` key, and:
  - `mine(req: MineRequest, deps: MineDeps): Promise<MineResult>`. Order:
    1. If there's no deck → throw `UserFacingError('Choose a deck first', 'Open Settings → Anki')`.
    2. `ensureModel` (cached per session).
    3. `addMinedNote(buildFields, buildMedia)`, returning `noteId` right away.
    4. **Fire and forget:** if `contextComplete`, run `enrichNote(noteId, req)`; otherwise stash `req` keyed by noteId until `mine.context`, with a 60 s fallback.
  - `enrichNote(noteId, req, deps): Promise<void>`. If AI is configured: `enrich(...)` → `updateFields({AIDefinition, AINotes, DefinitionJA if empty and jaDefinition})`. Then, if `imageSearch.enabled` && no screenshot && `imageQuery`: `braveProvider.search`, then `updateFields({}, {picture:[{url}]})` with the first URL. Any error is logged and swallowed.
  - `mine.context` handler: updates `SentenceContext` from the new context, then runs `enrichNote` with the completed context.

- [ ] **Step 1: Write the failing tests.**
  - **No deck:** with `deck: null` → rejects with message `Choose a deck first`, and `addMinedNote` is never called.
  - **AI hangs:** `addMinedNote` resolves 42 and `enrich` never resolves → `mine()` still resolves `{noteId:42}`.
  - **AI fails:** `enrich` returns `null` → `updateFields` is never called with AI fields.
  - **Protected fields:** `enrich` returns jaDefinition while the entry already has `definitionsJa` → `updateFields` is not given `DefinitionJA`.
  - **Image search:** enabled with a YouTube screenshot present → Brave is not called. Enabled on Netflix → Brave is called, and the picture is updated with the first URL.
  - **Late context:** `contextComplete:false` → enrich is not called until a `mine.context` message, after which `SentenceContext` is updated and enrich is called once.
- [ ] **Step 2: Run `npx vitest run tests/background`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Dependency-inject the modules through `MineDeps` for the tests.
- [ ] **Step 4: Run the full suite.** Run `npm test`. Expected: PASS (all).
- [ ] **Step 5: Commit.** `git commit -m "feat: background router and mining pipeline"`

---

### Task 14: Options page + toolbar popup

**Files:**
- Modify: `src/options/index.html`, `src/options/index.ts`, `src/popup/index.html`, `src/popup/index.ts`
- Create: `src/options/options.css`
- Test: `tests/options/options.test.ts` (happy-dom; `send` mocked)

**Interfaces:**
- Consumes: `loadSettings/saveSettings`, `send('anki.status' | 'anki.decks' | 'ai.test' | 'jimaku.search' | 'jimaku.fetch')`, `ADAPTERS` from `src/ai/adapters/index.ts` (for provider defaults).
- Produces: UI only.
- **Options sections, in order:**
  1. **Anki:** status pill (green connected / red with fix text), deck `<select>` from `anki.decks`, and a Refresh button.
  2. **Subtitles:** Jimaku key, font size, bottom offset.
  3. **Lookup:** scan modifier, pause-on-lookup.
  4. **AI:** provider select. Changing it fills `baseUrl`/`model` from that adapter's defaults. Also base URL, key (password field), model, an audio-override checkbox (only shown for openai-compatible), a **Test connection** button showing `ok` + "audio: yes/no", and an "AI off" option.
  5. **Image search:** toggle + Brave key.
  
  Saves on change. All Mocha.
- **Toolbar popup:** on Crunchyroll it shows the current Jimaku file, a `<select>` of the alternatives, a manual search box, and offset −/+ 0.5 s buttons, writing to `browser.storage.session`. On other sites it shows "Subtitles: from site", Anki status, and an "Open settings" link.

- [ ] **Step 1: Write the failing tests.**
  - Switching the provider to `anthropic` sets the model input to `ADAPTERS.anthropic.defaultModel` and hides the audio override.
  - `anki.decks` resolving `['Default','Mining']` populates 2 options, and selecting `Mining` calls `saveSettings({deck:'Mining'})`.
  - `anki.status` `{ok:false, fix:'…webCorsOriginList…'}` renders the fix text.
- [ ] **Step 2: Run `npx vitest run tests/options`.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: options page and toolbar popup"`

---

### Task 15: Xcode container app + build script

**Files:**
- Create: `app/` (generated), `scripts/build-app.sh`, `app/Kotoba Mine/ContentView.swift` (edit the generated view)
- Test: a successful `scripts/build-app.sh` run

**Interfaces:**
- Consumes: `extension/dist/` (Task 1 build output; contents can be stubs).
- Produces: `scripts/build-app.sh`. It runs `npm run build`, then `DEVELOPER_DIR=… xcodebuild -project "app/Kotoba Mine/Kotoba Mine.xcodeproj" -scheme "Kotoba Mine" -configuration Debug CODE_SIGN_IDENTITY="-" build`, and prints the path of the built `.app`.

- [ ] **Step 1: Generate the project.**

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun safari-web-extension-converter extension/dist \
  --project-location app --app-name "Kotoba Mine" --bundle-identifier com.zeth.kotobamine \
  --macos-only --swift --no-open --force
```

  Then make sure the Xcode extension target *references* `extension/dist` (not a copy), so rebuilding dist is enough. If the converter copied it, replace the group with a folder reference to `../../extension/dist`.
- [ ] **Step 2: Restyle the container app** in Mocha (base background, text, mauve button). It shows three setup steps:
  1. Safari → Settings → Advanced → Show features for web developers; then Develop → Allow Unsigned Extensions.
  2. Enable Kotoba Mine in Safari → Settings → Extensions.
  3. Install AnkiConnect (2055492159) and set `webCorsOriginList`.
  
  Include an "Open Safari Extension Settings" button (`SFSafariApplication.showPreferencesForExtension`).
- [ ] **Step 3: Run `scripts/build-app.sh`.** Expected: `** BUILD SUCCEEDED **` and a printed `.app` path.
- [ ] **Step 4: Commit.** `git commit -m "feat: macOS container app and build script"`

---

### Task 16: End-to-end verification in Safari (user-assisted)

**Files:** Create `docs/verification/2026-12-19-e2e.md` (checklist with results).

- [ ] **Step 1: Build and launch.** Run `npm run build:dict && scripts/build-app.sh`, open the built app, and have the user enable the extension and allow unsigned extensions.
- [ ] **Step 2: Check AnkiConnect.** With Anki open, the options page shows Anki connected and the deck dropdown populated. Choose a deck.
- [ ] **Step 3: Walk the matrix with the user**, recording pass/fail for each:
  - YouTube with JA captions: overlay, Shift-hover popup (EN+JA, pitch), add → card has screenshot + audio (if the spike passed) + AI fields after ≤45 s.
  - Netflix, Disney+, Max with JA subs: overlay replaces the native captions, add → text-only card plus thumbnail, and `SentenceContext` gets the after-lines later.
  - Crunchyroll: Jimaku subs load automatically, the offset buttons work, and switching the file works.
  - Fullscreen on each site.
  - Next-episode navigation on YouTube and Netflix.
  - Anki closed → error with fix text.
  - Mining the same word twice → "Already in deck (1)" and a second card is created.
  - AI off → cards still created. Switching the AI provider to Claude → text-only enrichment works.
- [ ] **Step 4: Report failures.** Fix each one through superpowers:systematic-debugging, adding a regression test where it can be unit-tested. Re-run the affected rows.
- [ ] **Step 5: Commit.** `git commit -m "docs: end-to-end verification results"`
