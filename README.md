# Kotoba Mine

Safari Web Extension (macOS, MV3, TypeScript) for Japanese sentence mining: hover-lookup on subtitles from YouTube, Netflix, Disney+, Max and Crunchyroll, and one-click Anki cards.

## Develop

    npm install
    npm test
    npm run build     # outputs extension/dist/

Licensed GPL-3.0-or-later. See NOTICE.md for credits.

## Image search

Optional, off by default. Uses the Brave Search API images endpoint (needs your own API key). Pricing checked 2026-12-19: Brave has no unlimited free plan; the Search plan is $5 per 1,000 requests with $5 of free credits applied monthly (about 1,000 free requests/month; the page banner also says "up to $20"), and a card on file is likely required. Image search appears covered by the Search plan with no separate price. Failures (including HTTP 429) return no images and never block card creation.
