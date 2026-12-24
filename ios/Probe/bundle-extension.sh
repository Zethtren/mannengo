#!/bin/sh
# Copies the built extension (extension/dist) to $1, with its background part as a page.
# Inside an iOS app the service worker the Mac version uses fails to start. The page also names its
# text encoding: a bare script is read as Latin-1 there, which breaks the Japanese in our patterns.
set -eu
dist="$(cd "$(dirname "$0")/../.." && pwd)/extension/dist"
[ -f "$dist/dict/meta.json" ] || { echo "error: extension/dist is missing or has no dictionary; run npm run build" >&2; exit 1; }
rsync -a --delete "$dist/" "$1/"
echo '<!doctype html><meta charset="utf-8"><script src="background.js"></script>' > "$1/background.html"
sed 's/"background": *{ *"service_worker": *"background.js" *}/"background": { "page": "background.html", "persistent": false }/; s/"permissions": *\[/"permissions": ["nativeMessaging", /' "$dist/manifest.json" > "$1/manifest.json"
# With the extra permission the extension sends its Anki messages to the app (AnkiMobile.swift).
grep -q background.html "$1/manifest.json" && grep -q nativeMessaging "$1/manifest.json" || { echo "error: the manifest's background or permissions entry has changed; update bundle-extension.sh" >&2; exit 1; }
