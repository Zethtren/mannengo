# Kotoba Mine — Design

Date: 2026-12-19
Status: Draft for approval

## Intent

A Safari extension for Japanese sentence mining while watching shows. It should feel like Lexirise and Yomitan combined, and it must run natively in Safari on macOS rather than as a userscript. The user watches Japanese content and wants to look up a word in the subtitles by hovering over it, then turn it into an Anki card with one click and no copy-pasting.

## Goals

1. **Japanese subtitles on Crunchyroll.** Fetch Japanese subtitles for the current episode automatically (Lexirise-style) and draw them over the video as selectable text.
2. **Yomitan-style lookup** on subtitle text on YouTube, Netflix, Disney+, Max (HBO), and Crunchyroll. Shift+hover over a word, or highlight it with the mouse, to open a popup dictionary with the reading, definitions, and pitch accent when the data has it. Inflected forms must deinflect (食べた → 食べる).
3. **One-click Anki card** from the popup. The card goes straight into a deck the user chose earlier, with no dialog.
4. **Optional AI enrichment** with a single user-supplied Gemini API key. Gemini gets context: the nearby subtitle lines and, where available, the surrounding audio. It uses that to pick the definition that fits this context, check the sentence against what was actually said, and add a short explanation.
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
  - **Google Gemini API**, free tier, one key pasted in by the user.
  - **Brave Search API** (optional) for image search, free tier, with a second pasted-in key.

## Decided behavior

### Subtitles

- **Crunchyroll:** identify the series and episode from the page (title/metadata), search Jimaku, pick the best-matching Japanese subtitle file (SRT/ASS/VTT), parse it, and draw it over the player, synced to `video.currentTime`. The user needs a way to pick a different file when the guess is wrong, and a timing offset nudge (± seconds).
- **YouTube / Netflix / Disney+ / Max:** use the site's own Japanese subtitle track when one exists. The extension reads the cue text (from the site's subtitle data or the rendered caption DOM) and either makes the native captions hoverable or replaces them with its own selectable overlay. Fetching Jimaku subs for these sites is not required for v1.
- The extension keeps a rolling window of nearby cues, at least ±3 lines around the current one, for card context and AI input.

### Lookup popup

- Trigger: **Shift + hover** over subtitle text (Yomitan default), or **mouse highlight** of a word or phrase.
- Scan: longest-match from the cursor position, with deinflection rules (Yomitan's rule set is a fine reference).
- Popup shows: headword, reading (furigana), pitch accent if known, numbered definitions grouped by part of speech, and an **"Add to Anki"** button per entry. It also shows a "✓ already in deck" state when AnkiConnect reports a duplicate.
- Opening the popup pauses the video, and closing it resumes playback if it was playing before. *(Builder's call: this follows Yomitan/Lexirise convention. Make it a setting.)*

### Anki cards

- On first run the extension creates a note type named **"Kotoba Mine"** in Anki through AnkiConnect, with these fields: `Word`, `Reading`, `Definition`, `Sentence` (with the target word bolded), `SentenceContext` (surrounding lines), `Image`, `Audio`, `PitchAccent`, `AIExplanation`, `Source` (site + show + episode + timestamp, with a link back where possible).
- Settings let the user pick the **deck from a dropdown** populated from AnkiConnect (`deckNames`), and optionally map to a different existing note type.
- "Add to Anki" creates the note right away with the dictionary data. If AI is enabled, the note is then **updated in place** once Gemini answers. A slow or failed AI call never blocks or loses the card.
- **Image:** the episode thumbnail from the page's `og:image` (or the site's equivalent), stored via AnkiConnect's `picture` field option. If Brave image search is enabled, Gemini writes the search query and the top suitable result replaces the thumbnail. If the search fails, the card keeps the thumbnail.
- **Audio (YouTube only):** a clip of the current cue (with small padding), taken from the unprotected `<video>` element with `captureStream()` + `MediaRecorder` or an equivalent method. YouTube cards may also get a screenshot frame, since it isn't DRM-protected. On DRM sites the Audio field stays empty.

### AI enrichment (Gemini)

- One key, pasted in on the settings page. The model choice is the builder's, defaulting to a current fast and cheap Gemini model that accepts audio. It should be a setting.
- Input: the target word, all dictionary entries for it, the current line, ±3 surrounding lines, show/episode title, and on YouTube the audio clip plus a few seconds of surrounding audio.
- Output (structured JSON): the best-fitting definition (index into the dictionary entries, or a short gloss), a corrected sentence if the audio disagrees with the subtitle, a 1–2 sentence English explanation of nuance and usage in this context, and an image search query.
- When there's no key, the AI step is skipped silently.

### Settings page

Has: AnkiConnect status and setup instructions, deck dropdown, note type mapping, Jimaku key, Gemini key + model, Brave key + toggle, a pause-on-lookup toggle, the scan modifier key, and subtitle font size/position.

## Left to the builder

- Code structure, language (TypeScript recommended), bundler, test approach.
- Dictionary storage format and build pipeline (e.g. preprocessing JMdict into an IndexedDB-loaded or bundled indexed format). It has to stay fast and offline.
- How each site's subtitle cues get extracted (interception vs DOM reading), per site.
- Jimaku matching heuristics.
- Popup visual design. It should feel close to Yomitan, clean and readable over video.
- Whether the native container app does anything beyond hosting the extension.
