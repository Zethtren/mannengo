# Kotoba Mine

Safari Web Extension (macOS, MV3, TypeScript) for Japanese sentence mining: hover-lookup on subtitles from YouTube, Netflix, Disney+, Max, Crunchyroll and Rakuten Viki, and one-click Anki cards.

## Setup (local, unsigned build)

1. `npm install`
2. `npm run build:dict` — downloads JMdict / Kanjium / Wiktionary / JPDB frequency data and writes `data/dict/` (needed once; `scripts/build-app.sh` refuses to run without it).
3. `scripts/build-app.sh` — builds the extension and the macOS container app (ad-hoc signed) and prints the `.app` path.
4. Open the built `Kotoba Mine.app` once (this registers the extension with Safari).
5. Safari → Settings → Advanced → enable "Show features for web developers", then Develop → **Allow Unsigned Extensions** (needed again after every Safari restart).
6. Safari → Settings → Extensions → enable **Kotoba Mine**.
7. Same pane → Kotoba Mine → **Always Allow on Every Website** (or Edit Websites… → Other Websites: Allow). Without this Safari asks per site and the content script does not run; the Settings page shows a warning while access is missing.
8. Anki: install AnkiConnect (add-on code `2055492159`), then Tools → Add-ons → AnkiConnect → Config and add the extension origin shown on the Kotoba Mine Settings page (`safari-web-extension://…`) to `webCorsOriginList`. Restart Anki.
9. Open Kotoba Mine Settings (toolbar icon → Open settings) and choose a deck.

Supported sites: YouTube, Netflix, Disney+, Max, Crunchyroll (subtitles from Jimaku; needs a Jimaku API key) and Rakuten Viki. DRM sites (Netflix, Disney+, Max, Crunchyroll, Viki) produce text-only cards (no screenshot or audio).

## Data sources

`npm run build:dict` downloads JMdict, Kanjium and Wiktionary data (licenses in NOTICE.md) and JPDB word-frequency ranks (`JPDB_v2.2_Frequency_Kana.zip` from github.com/Kuuuube/yomitan-dictionaries), used to rank lookups like Yomitan with a frequency dictionary and shown as "JPDB n" in the popup. The JPDB data has no explicit license: it is scraped from jpdb.io, so treat it as personal use only and do not redistribute builds that include it.

## Develop

    npm install
    npm test
    npm run build     # outputs extension/dist/

Licensed GPL-3.0-or-later. See NOTICE.md for credits.

## Image search

Optional, off by default. Uses the Brave Search API images endpoint (needs your own API key). Pricing checked 2026-12-19: Brave has no unlimited free plan; the Search plan is $5 per 1,000 requests with $5 of free credits applied monthly (about 1,000 free requests/month; the page banner also says "up to $20"), and a card on file is likely required. Image search appears covered by the Search plan with no separate price. Failures (including HTTP 429) return no images and never block card creation.
