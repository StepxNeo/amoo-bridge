#!/bin/bash
# Native AppKit/WKWebView app. Requires macOS + Xcode Command Line Tools.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
fail() { echo "error: $*" >&2; exit 1; }
[[ "$(uname -s)" == Darwin ]] || fail "macOS is required (Swift/AppKit, lipo and codesign)."
for tool in xcrun lipo codesign ditto plutil file; do
  command -v "$tool" >/dev/null || fail "Missing tool: $tool"
done
VERSION="${AMOO_VERSION:-${VERSION:-}}"
if [[ -z "$VERSION" ]]; then
  command -v node >/dev/null || fail "Install Node.js to read package.json, or set AMOO_VERSION."
  VERSION="$(node -p 'require(process.argv[1]).version' "$ROOT/package.json")"
fi
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Version must be numeric MAJOR.MINOR.PATCH: $VERSION"
BUILD_NUMBER="${AMOO_BUILD_NUMBER:-$VERSION}"
[[ "$BUILD_NUMBER" =~ ^[0-9]+(\.[0-9]+){0,2}$ ]] || fail "Invalid AMOO_BUILD_NUMBER: $BUILD_NUMBER"
APP="$ROOT/dist/Amoo Bridge Mac.app"
TOOLS="${AMOO_PLATFORM_TOOLS_DIR:-$ROOT/vendor/platform-tools}"
[[ -x "$TOOLS/adb" ]] || fail "Missing executable macOS adb: $TOOLS/adb (download official platform-tools-darwin first)."
# Do not relabel an Intel-only or Windows adb as a universal macOS release.
file -b "$TOOLS/adb" | /usr/bin/grep -q 'Mach-O' || fail "adb must be a macOS Mach-O executable."
lipo -verify_arch arm64 x86_64 "$TOOLS/adb"
lipo -archs "$TOOLS/adb"
"$TOOLS/adb" version
SDK="$(xcrun --sdk macosx --show-sdk-path)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/amoo-native.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
# Compile into a fresh staging bundle; never retain stale resources from an old build.
STAGED="$WORK/Amoo Bridge Mac.app"
mkdir -p "$STAGED/Contents/MacOS" "$STAGED/Contents/Resources"
echo "[1/5] Compile Swift 5 language mode, macOS 12.0, arm64 + x86_64"
for arch in arm64 x86_64; do
  xcrun --sdk macosx swiftc -O -swift-version 5 -sdk "$SDK" \
    -target "$arch-apple-macosx12.0" \
    -o "$WORK/AmooBridgeMac-$arch" \
    "$ROOT/Sources/main.swift" "$ROOT/Sources/AmooDriver.swift"
done
lipo -create "$WORK/AmooBridgeMac-arm64" "$WORK/AmooBridgeMac-x86_64" \
  -output "$STAGED/Contents/MacOS/AmooBridgeMac"
lipo -verify_arch arm64 x86_64 "$STAGED/Contents/MacOS/AmooBridgeMac"
lipo -archs "$STAGED/Contents/MacOS/AmooBridgeMac"
echo "[2/5] Bundle resources and official platform-tools"
cp "$ROOT/Resources/index.html" "$STAGED/Contents/Resources/index.html"
cp "$ROOT/Resources/Info.plist" "$STAGED/Contents/Info.plist"
cp "$ROOT/Resources/AppIcon.icns" "$STAGED/Contents/Resources/AppIcon.icns"
mkdir -p "$STAGED/Contents/Resources/vendor"
ditto "$TOOLS" "$STAGED/Contents/Resources/vendor/platform-tools"
cp "$ROOT/THIRD_PARTY_NOTICES.md" "$STAGED/Contents/Resources/THIRD_PARTY_NOTICES.md"
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $VERSION" "$STAGED/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion $BUILD_NUMBER" "$STAGED/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :LSMinimumSystemVersion 12.0" "$STAGED/Contents/Info.plist"
plutil -lint "$STAGED/Contents/Info.plist"
echo "[3/5] Mandatory inside-out ad-hoc signing"
# platform-tools can include other Mach-O tools/libraries. Sign each, not only adb.
sign_tools() {
  local entry
  for entry in "$1"/* "$1"/.[!.]* "$1"/..?*; do
    [[ -e "$entry" ]] || continue
    [[ ! -L "$entry" ]] || fail "Unexpected symlink in platform-tools: $entry"
    if [[ -d "$entry" ]]; then
      sign_tools "$entry"
    elif file -b "$entry" | /usr/bin/grep -q 'Mach-O'; then
      codesign --force --sign - --timestamp=none "$entry"
      codesign --verify --strict --verbose=2 "$entry"
    fi
  done
}
sign_tools "$STAGED/Contents/Resources/vendor/platform-tools"
codesign --force --sign - --timestamp=none "$STAGED"
codesign --verify --deep --strict --verbose=2 "$STAGED"
echo "[4/5] Smoke: bundled adb and app --version (no GUI/server startup)"
"$STAGED/Contents/Resources/vendor/platform-tools/adb" version
ACTUAL="$("$STAGED/Contents/MacOS/AmooBridgeMac" --version)"
[[ "$ACTUAL" == "Amoo Bridge $VERSION" ]] || fail "Version smoke failed: $ACTUAL"
echo "$ACTUAL"
echo "[5/5] Publish verified app"
mkdir -p "$ROOT/dist"
rm -rf "$APP"
ditto "$STAGED" "$APP"
codesign --verify --deep --strict --verbose=2 "$APP"
echo "Built: $APP"
