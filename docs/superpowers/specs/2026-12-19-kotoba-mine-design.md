# Kotoba Mine — Design

Date: 2026-12-19
Status: Draft for approval (builder-check answers folded in)

## Intent

A Safari extension for Japanese sentence mining while watching shows. It should feel like Lexirise and Yomitan combined, and it must run natively in Safari on macOS rather than as a userscript. The user watches Japanese content and wants to look up a word in the subtitles by hovering over it, then turn it into an Anki card with one click and no copy-pasting.

## Goals

1. **Japanese subtitles on Crunchyroll.** Fetch Japanese subtitles for the current episode automatically (Lexirise-style) and draw them over the video as selectable text.
2. **Yomitan-style lookup** on subtitle text on YouTube, Netflix, Disney+, Max (HBO), and Crunchyroll. Shift+hover over a word, or highlight it with the mouse, to open a popup dictionary with the reading, definitions, and pitch accent when the data has it. Inflected forms must deinflect (食べた → 食べる).
3. **One-click Anki card** from the popup. The card goes straight into a deck the user chose earlier, with no dialog.
4. **Optional AI enrichment** through a **provider-agnostic AI connector**: the user configures the provider, model, and key. The model gets context: the nearby subtitle lines and, where available, the surrounding audio. It uses that to pick the definition that fits this context, check the sentence against what was actually said, and add a short explanation.
5. **Image on every card.** The default is the episode thumbnail. As an option, an AI-picked image search result replaces it.

## Non-goals

- Extracting screenshots or audio from DRM-protected services (Netflix, Disney+, Max, Crunchyroll). The user confirmed macOS won't allow it. Cards from those sources are **text-only** apart from the thumbnail or searched image.
- iOS/iPadOS Safari, and other browsers. macOS Safari only.
- A built-in SRS. Anki does reviewing.
- Hosting a backend. Everything runs locally or calls the user's own API keys.

## Anti-goals (would count as failure even if it technically works)

- Card creation that needs Anki to be fiddled with every time, such as dialogs or picking a deck per card.
- Lookups that need the network. Dictionary lookup must be offline and instant.
- Card creation failing or blocking when the AI step fails or no key is set. AI is an enhancement. Without it, the card is still made right away.
- Breaking normal playback controls on any of the supported sites.

## Constraints and environment

- macOS 27.2, Xcode installed at `/Applications/Xcode.app`. The active developer dir is currently Command Line Tools, so the build needs `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` or `xcode-select -s`. Anki desktop is installed.
- It must be a **Safari Web Extension** (Manifest V3) inside a macOS container app, created with Xcode's Safari Extension App template or `xcrun safari-web-extension-converter`. It's for personal use, so running unsigned/locally with "Allow Unsigned Extensions" in Safari's Develop menu is acceptable. App Store distribution is not a goal.
- All external services are free or have free tiers:
  - **AnkiConnect** (Anki add-on, code `2055492159`), on `http://127.0.0.1:8765`. The user must add the extension's origin (or `"*"`) to `webCorsOriginList` in AnkiConnect's config. The setup screen must give exact instructions for this.
  - **Jimaku** (jimaku.cc) subtitle API. Free account, and the user pastes in an API key.
  - **JMdict** (and JMnedict optionally) bundled in the extension for offline lookup. Pitch accent comes from a freely licensed source such as Kanjium's accent data, if one is available.
  - **AI provider: user's choice** (see AI enrichment). Gemini's free tier is the suggested default.
  - **Brave Search API** (optional) for image search, free tier, with a second pasted-in key.

## Decided behavior

### Subtitles

- **Crunchyroll:** identify the series and episode from the page (title/metadata), search Jimaku, pick the best-matching Japanese subtitle file (SRT/ASS/VTT), parse it, and draw it over the player, synced to `video.currentTime`. The user needs a way to pick a different file when the guess is wrong, and a timing offset nudge (± seconds).
- **YouTube / Netflix / Disney+ / Max:** the user watches with **Japanese subtitles only** on screen (user decision) and relies on the popup for English. So the extension only needs to handle the *selected, visible* Japanese track. It reads the cue text (from the site's subtitle data or the rendered caption DOM) and either makes the native captions hoverable or replaces them with its own selectable overlay. There's no need for dual-track display or for pulling hidden tracks. Fetching Jimaku subs for these sites is not required for v1.
- The extension keeps a rolling window of nearby cues, at least ±3 lines around the current one, for card context and AI input.

### Lookup popup

- Trigger: **Shift + hover** over subtitle text (Yomitan default), or **mouse highlight** of a word or phrase.
- Scan: longest-match from the cursor position, with deinflection rules (Yomitan's rule set is a fine reference).
- Popup shows: headword, reading (furigana), pitch accent if known, and definitions in **both English and Japanese** (user requirement):
  - English: JMdict, numbered, grouped by part of speech.
  - Japanese (monolingual): **Japanese Wiktionary** (via the kaikki.org/wiktextract extract, CC BY-SA), bundled offline. Coverage is partial. When an entry has no Japanese definition and an AI provider is configured, the *card* gets a short AI-written Japanese definition (see AI). The popup just shows nothing for that section. *(My call: this is the only free, redistributable JA–JA source. Commercial dictionaries like 大辞林 are out.)*
  - An **"Add to Anki"** button per entry.
- **Duplicates: inform but allow** (user decision). If the word already exists as a note in the chosen deck, the popup shows "Already in deck (N)" and the add button stays active. The user often mines the same word again on purpose because a new context shows a different nuance. Implementation: `allowDuplicate: true`, `duplicateScope: "deck"`, with the existing count found by `findNotes` on `Word`.
- Opening the popup pauses the video, and closing it resumes playback if it was playing before. *(Builder's call: this follows Yomitan/Lexirise convention. Make it a setting.)*

### Anki cards

- On first run the extension creates a note type named **"Kotoba Mine"** in Anki through AnkiConnect, with these fields, in this order (`Word` first, since it's the duplicate key):
  `Word`, `Reading`, `PitchAccent`, `DefinitionEN` (JMdict), `DefinitionJA` (Wiktionary, or AI fallback), `Sentence` (the subtitle exactly as written, target word bolded), `SentenceContext` (±3 surrounding lines), `Image`, `Audio`, `AIDefinition` (the sense that fits this context), `AINotes` (nuance explanation + corrected sentence if the audio disagreed), `Source` (site + show + episode + timestamp, with a link back where possible).
- **AI never overwrites** dictionary or subtitle fields. It only fills `AIDefinition`, `AINotes`, and (when empty) `DefinitionJA`. *(My call.)*
- Settings let the user pick the **deck from a dropdown** populated from AnkiConnect (`deckNames`). v1 uses only the Kotoba Mine note type. Mapping to some other existing note type (Lapis, JPMN, …) is **deferred to v2**. *(My call: the user is new to Anki and has no existing note type to preserve.)*
- "Add to Anki" creates the note right away with the dictionary data. If AI is enabled, the note is then **updated in place** once the AI answers. A slow or failed AI call never blocks or loses the card.
- **Image** (one field, priority order; *my call*): (1) on YouTube, a screenshot of the current frame. (2) Otherwise, if image search is enabled, the top suitable result for an AI-written query. (3) The episode thumbnail from the page's `og:image` (or the site's equivalent). Each step falls back to the next on failure. Images are stored via AnkiConnect's `picture` option.
- Image search sits behind a small provider interface, with Brave as the default. Check at build time that Brave's free tier still exists. If it's gone, pick another free image-search provider, or ship it as an optional paid add-on and say so. *(My call.)*
- **Audio (YouTube only):** a clip of the current cue (with small padding). Safari lacks reliable `HTMLMediaElement.captureStream()`. The intended approach: YouTube plays via MSE `blob:` URLs (same-origin), so route the `<video>` through Web Audio (`createMediaElementSource` → destination, plus a tap) and keep a **rolling ~30s PCM ring buffer** in an AudioWorklet. On "Add to Anki", slice the cue range plus padding and encode it to MP3/WAV/Opus. **The first build task is a spike to prove this in Safari without hurting playback.** If it can't be done cleanly, drop audio on YouTube too (screenshot stays), and the AI gets text only everywhere. *(My call: this risk is technical, not a preference.)* On DRM sites the Audio field stays empty.

### AI enrichment (provider-agnostic)

- **The connector is separate and configurable** (user requirement). All AI calls go through one interface, something like `enrich(request) → EnrichmentResult`. Card logic never knows which provider is behind it. Each provider is its own adapter module.
- v1 adapters: **Google Gemini**, **OpenAI**, **Anthropic Claude**, and a generic **OpenAI-compatible** adapter with a custom base URL. The generic one covers OpenRouter, Groq, and local servers like Ollama or LM Studio. Adding a provider means adding one adapter file and nothing else.
- Settings per connector: provider, base URL (prefilled, editable), API key, and model name (free text, with suggestions where the provider can list models).
- **Capabilities, not assumptions:** each adapter/model reports whether it accepts **audio input**. If it doesn't, or no audio exists (DRM sites), the request is sent text-only. Audio is never required.
- **Structured output:** use each provider's native JSON/schema mode where it has one, otherwise prompt for JSON and validate it. If the result is invalid, retry once, then give up quietly (the card is already saved).
- A **"Test connection"** button in settings sends a tiny request and shows success/failure plus whether audio is supported.
- Suggested default: Gemini (free tier, takes audio). The specific model is the builder's call and stays a setting.
- Input: the target word, all dictionary entries for it (EN and JA), the current line, ±3 surrounding lines, show/episode title, and on YouTube the audio for the cue plus a few seconds either side (from the ring buffer).
- Output (structured JSON): the best-fitting sense (index into the dictionary entries plus a short gloss) → `AIDefinition`; a corrected sentence if the audio disagrees with the subtitle and a 1–2 sentence English explanation of nuance and usage in this context → `AINotes`; a short Japanese definition, used only if `DefinitionJA` is empty; and an image search query.
- When there's no key, the AI step is skipped silently.

### Theming

- **Catppuccin Mocha throughout** (user decision): the lookup popup, subtitle overlay, settings page, toolbar popup, the container app's window, and the HTML/CSS of the Kotoba Mine Anki card template. Use the official Mocha palette (base `#1e1e2e`, mantle `#181825`, surface0 `#313244`, text `#cdd6f4`, subtext `#a6adc8`, accents such as mauve `#cba6f7`, blue `#89b4fa`, green `#a6e3a1`, red `#f38ba8`, peach `#fab387`) as CSS variables in one shared theme file. Pitch-accent patterns and parts of speech get colors from the accent set.

### Settings page

Has: AnkiConnect status and setup instructions, deck dropdown, note type mapping, Jimaku key, AI connector (provider, base URL, key, model, test button), Brave key + toggle, a pause-on-lookup toggle, the scan modifier key, and subtitle font size/position.

## Left to the builder

- Code structure, language (TypeScript recommended), bundler, test approach.
- Dictionary storage format and build pipeline (e.g. preprocessing JMdict into an IndexedDB-loaded or bundled indexed format). It has to stay fast and offline.
- How each site's subtitle cues get extracted (interception vs DOM reading), per site.
- Jimaku matching heuristics.
- Popup layout. It should feel close to Yomitan, clean and readable over video.
- Whether the native container app does anything beyond hosting the extension.
