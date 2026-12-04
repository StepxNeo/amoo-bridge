#!/bin/bash
# Real native macOS packaging; deliberately separate from Electron/Windows output.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
fail() { echo "error: $*" >&2; exit 1; }
[[ "$(uname -s)" == Darwin ]] || fail "macOS is required to create and verify the native DMG."
for tool in hdiutil ditto codesign lipo shasum; do
  command -v "$tool" >/dev/null || fail "Missing tool: $tool"
done
VERSION="${AMOO_VERSION:-${VERSION:-}}"
if [[ -z "$VERSION" ]]; then
  command -v node >/dev/null || fail "Install Node.js to read package.json, or set AMOO_VERSION."
  VERSION="$(node -p 'require(process.argv[1]).version' "$ROOT/package.json")"
fi
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Version must be numeric MAJOR.MINOR.PATCH: $VERSION"
export AMOO_VERSION="$VERSION"
# Always rebuild. Never package a stale or host-architecture-only app.
bash "$ROOT/build.sh"
APP="$ROOT/dist/Amoo Bridge Mac.app"
BIN="$APP/Contents/MacOS/AmooBridgeMac"
ADB="$APP/Contents/Resources/vendor/platform-tools/adb"
NAME="Amoo-Bridge-$VERSION-macos-universal"
OUT="$ROOT/release"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/amoo-package.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/volume" "$OUT"
codesign --verify --deep --strict --verbose=2 "$APP"
for executable in "$BIN" "$ADB"; do
  lipo "$executable" -verify_arch arm64 x86_64
  lipo -archs "$executable"
done
"$ADB" version
[[ "$("$BIN" --version)" == "Amoo Bridge $VERSION" ]] || fail "App --version smoke failed."
# Both formats preserve the signed .app. DMG also provides drag-to-Applications.
ditto "$APP" "$WORK/volume/Amoo Bridge Mac.app"
ln -s /Applications "$WORK/volume/Applications"
codesign --verify --deep --strict --verbose=2 "$WORK/volume/Amoo Bridge Mac.app"
hdiutil create -volname "Amoo Bridge $VERSION" -srcfolder "$WORK/volume" \
  -fs HFS+ -format UDZO -imagekey zlib-level=9 "$WORK/$NAME.dmg"
hdiutil verify "$WORK/$NAME.dmg"
ditto -c -k --sequesterRsrc --keepParent "$APP" "$WORK/$NAME.zip"
# Verify the ZIP round-trip before publishing either artifact.
mkdir "$WORK/unzip"
ditto -x -k "$WORK/$NAME.zip" "$WORK/unzip"
codesign --verify --deep --strict --verbose=2 "$WORK/unzip/Amoo Bridge Mac.app"
[[ "$("$WORK/unzip/Amoo Bridge Mac.app/Contents/MacOS/AmooBridgeMac" --version)" == "Amoo Bridge $VERSION" ]] \
  || fail "ZIP app --version smoke failed."
(
  cd "$WORK"
  shasum -a 256 "$NAME.dmg" "$NAME.zip" > SHA256SUMS-macos.txt
  shasum -a 256 -c SHA256SUMS-macos.txt
)
# Publish only this platform/version's files, leaving Windows artifacts untouched.
for suffix in dmg zip; do
  mv -f "$WORK/$NAME.$suffix" "$OUT/$NAME.$suffix"
done
mv -f "$WORK/SHA256SUMS-macos.txt" "$OUT/SHA256SUMS-macos.txt"
echo "Packaged (ad-hoc signed, not notarized):"
printf '  %s\n' "$OUT/$NAME.dmg" "$OUT/$NAME.zip" "$OUT/SHA256SUMS-macos.txt"
