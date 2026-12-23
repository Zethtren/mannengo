# Mannengo

Safari Web Extension (macOS, MV3, TypeScript) for Japanese sentence mining: hover-lookup on subtitles from YouTube, Netflix, Disney+, Max, Crunchyroll and Rakuten Viki, and one-click Anki cards.

<img src="assets/icon.svg" width="128" alt="Mannengo icon: a fountain pen nib">

## Install

Mannengo is a third-party app that isn't signed or notarized by Apple, so there is no ready-made download: you build it on your own Mac, and Safari needs a setting turned on to accept it.

**You need**
- A Mac with Safari. Tested on macOS 27.2.
- [Xcode](https://apps.apple.com/app/xcode/id497799835), the full app in `/Applications`, opened once so it can finish setting up. Tested with 27.3; older versions may not open the project.
- [Node.js](https://nodejs.org/). Tested with 26.
- [Anki](https://apps.ankiweb.net/), if you want to make cards.

**Build it**

    git clone https://github.com/Zethtren/mannengo.git
    cd mannengo
    npm ci
    npm run build:dict       # once: downloads about 100 MB of dictionaries
    scripts/build-app.sh     # prints where the app is
    open app/build/Build/Products/Debug/Mannengo.app

**Turn it on in Safari**
1. Safari → Settings → Advanced → turn on **Show features for web developers**.
2. Develop menu → **Allow Unsigned Extensions** (in some versions: Safari → Settings → Developer). Safari turns this off every time it quits, so repeat this step after restarting Safari.
3. Safari → Settings → Extensions → turn on **Mannengo**.
4. In the same place, choose **Always Allow on Every Website**. Otherwise Safari asks for each site, and Mannengo doesn't run until you allow it.

That setting lets any unsigned extension run, not only this one, so only turn on extensions you trust.

**Connect Anki**
1. In Anki: Tools → Add-ons → Get Add-ons → `2055492159` (AnkiConnect), then restart Anki.
2. Tools → Add-ons → AnkiConnect → Config: add the address shown on Mannengo's Settings page (`safari-web-extension://…`) to `webCorsOriginList`, then restart Anki again.
3. In Mannengo's Settings (toolbar icon → Open settings), choose a deck.

For Crunchyroll, also add your [Jimaku](https://jimaku.cc/) API key in Settings → Subtitles.

**Update:** `git pull`, `npm ci`, `npm run build:dict`, `scripts/build-app.sh`, then open the app again.
**Remove:** turn it off in Safari's Extensions settings, then delete the `mannengo` folder.

Supported sites: YouTube, Netflix, Disney+, Max, Crunchyroll (subtitles from Jimaku; needs a Jimaku API key) and Rakuten Viki. DRM sites (Netflix, Disney+, Max, Crunchyroll, Viki) produce text-only cards (no screenshot or audio).

## Data sources

`npm run build:dict` downloads JMdict, Kanjium and Wiktionary data (licenses in NOTICE.md) and JPDB word-frequency ranks (`JPDB_v2.2_Frequency_Kana.zip` from github.com/Kuuuube/yomitan-dictionaries), used to rank lookups like Yomitan with a frequency dictionary and shown as "JPDB n" in the popup. The JPDB data has no explicit license: it is scraped from jpdb.io, so treat it as personal use only and do not redistribute builds that include it.

## Crunchyroll subtitles

The show, season and episode are read from the page and tab title, and the matching Jimaku files are loaded. The toolbar popup shows them as Show, Season, Episode and File dropdowns, so you can correct a wrong guess. Show, season and file choices are remembered for that season of the show; an episode choice applies to the current video only. If Jimaku lacks the season, nothing is loaded instead of another season's files.

Readings that a subtitle file writes in brackets, like `撫子(なでしこ)`, are taken out of the line and can be shown as furigana above the kanji. **Settings → Subtitles → Furigana** has three choices: Off, Provided (only those readings; the default) and All (every other word too: a reading the file gave for that word on another line, else the likeliest one from the JMdict and JMnedict dictionaries, which can be wrong for words with several readings and for unusual names). The bracketed readings are left out of lookups and cards. Speaker names such as `（リン）` stay as they are.

## How words are matched

- The text as written always wins. Only if it matches nothing are these spellings tried: extra `っ`/`ー` removed (すっっごーーい → すごい, as in Yomitan), all-hiragana text in katakana (てきすと → テキスト), and drawn-out vowels or `〜` as one long vowel (うおお〜 → うぉー). Drawn-out vowels match interjections only.
- Kana that matches a word's other reading shows that reading, with its own pitch and frequency: うお shows 魚【うお】. If JPDB has no rank for that reading, none is shown.
- After changing `scripts/dict/`, run `npm run build:dict`, then `scripts/build-app.sh`. Don't run the tests at the same time as a build: both write `extension/dist/`.

## Develop

    npm install
    npm test
    npm run build     # outputs extension/dist/
    node scripts/make-icons.mjs   # after changing assets/icon.svg

## Image search

Optional, off by default. Uses the Brave Search API images endpoint (needs your own API key). Pricing checked 2026-12-19: Brave has no unlimited free plan; the Search plan is $5 per 1,000 requests with $5 of free credits applied monthly (about 1,000 free requests/month; the page banner also says "up to $20"), and a card on file is likely required. Image search appears covered by the Search plan with no separate price. Failures (including HTTP 429) return no images and never block card creation.

## Licence

[GPL-3.0-or-later](LICENSE). Sources and credits are in [NOTICE.md](NOTICE.md).

Mannengo is made to be free. It includes code from Yomitan, whose licence doesn't allow adding a rule against commercial use, so there isn't one. What does apply: anyone who distributes a version, paid or not, must pass on the same freedoms and the source code, and may not use Mannengo's name or logo for it.

Please don't share the built app: it contains JPDB frequency data, which has no licence for redistribution. Share this repository instead.
