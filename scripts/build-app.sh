#!/usr/bin/env bash
# Build the extension, then the macOS container app (ad-hoc signed). Prints the .app path.
set -euo pipefail
cd "$(dirname "$0")/.."

export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
DERIVED="$PWD/app/build"

if [ ! -f data/dict/meta.json ]; then
  echo "error: data/dict/meta.json is missing - the dictionary has not been built." >&2
  echo "       run npm run build:dict first, then re-run scripts/build-app.sh" >&2
  exit 1
fi

npm run build

xcodebuild -project "app/Kotoba Mine/Kotoba Mine.xcodeproj" \
  -scheme "Kotoba Mine" -configuration Debug \
  -derivedDataPath "$DERIVED" \
  CODE_SIGN_IDENTITY="-" DEVELOPMENT_TEAM="" CODE_SIGN_STYLE=Manual \
  build

APP="$DERIVED/Build/Products/Debug/Kotoba Mine.app"
APPEX="$APP/Contents/PlugIns/Kotoba Mine Extension.appex"

# The extension's resources are synced by a script phase Xcode doesn't track, so on incremental
# builds (e.g. only the dictionary changed) Xcode skips re-signing and the signature no longer
# matches the files. Safari then silently drops the extension. Always re-sign, inside out,
# keeping the entitlements (sandbox) Xcode applied, and refuse to finish with a broken signature.
SIGN=(codesign --force --sign - --preserve-metadata=identifier,entitlements,flags)
"${SIGN[@]}" "$APPEX"
"${SIGN[@]}" "$APP"
codesign --verify --deep --strict "$APP" || { echo "error: code signature invalid" >&2; exit 1; }

echo "Built app: $APP"
