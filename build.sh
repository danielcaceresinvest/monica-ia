#!/bin/bash
# Builds Mónica.app and installs it in ~/Applications.
# Signs with the local "VOLM Dev" certificate when present (see make-cert.sh) so macOS keeps the
# mic and speech permissions across rebuilds; falls back to ad-hoc signing.
#
#   ./build.sh         build and install in ~/Applications
#   ./build.sh --dmg   build build/Monica-<version>.dmg to share, without installing
set -euo pipefail
cd "$(dirname "$0")"

DMG=0
if [[ "${1:-}" == "--dmg" ]]; then DMG=1; fi

# A .dmg runs on Apple silicon and Intel Macs alike.
ARCHS=()
if [[ $DMG == 1 ]]; then ARCHS=(--arch arm64 --arch x86_64); fi
swift build -c release --product VOLMVoice ${ARCHS[@]+"${ARCHS[@]}"}
BIN="$(swift build -c release ${ARCHS[@]+"${ARCHS[@]}"} --show-bin-path)/VOLMVoice"

APP="build/Mónica.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/Fonts"
cp "$BIN" "$APP/Contents/MacOS/Monica"
cp Resources/Info.plist "$APP/Contents/Info.plist"
cp Resources/monica-voice.swift "$APP/Contents/Resources/"
cp -R Resources/sherpa "$APP/Contents/Resources/"
cp -R guard "$APP/Contents/Resources/"
cp Resources/AppIcon.icns "$APP/Contents/Resources/"
# Fonts are optional and not in the repo (licensed). Drop your own .otf/.ttf in Resources/Fonts.
# A .dmg is for other people, so it never carries them: the app falls back to the system font.
if [[ $DMG == 0 ]]; then
  find Resources/Fonts -maxdepth 1 \( -name "*.otf" -o -name "*.ttf" \) -exec cp {} "$APP/Contents/Resources/Fonts/" \; 2>/dev/null || true
fi

# Only the .dmg's app swaps itself for newer releases; a local build stays the developer's.
if [[ $DMG == 1 ]]; then
  /usr/libexec/PlistBuddy -c "Add :VOLMReleaseBuild bool true" "$APP/Contents/Info.plist"
fi

IDENTITY="VOLM Dev"
if security find-certificate -c "$IDENTITY" >/dev/null 2>&1; then
  codesign --force --sign "$IDENTITY" --identifier studio.volm.voice "$APP"
else
  echo "warning: no \"$IDENTITY\" certificate, signing ad-hoc (permissions will be asked again after each build)"
  codesign --force --sign - --identifier studio.volm.voice "$APP"
fi

if [[ $DMG == 1 ]]; then
  VERSION="$(/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" Resources/Info.plist)"
  STAGE="build/dmg"
  OUT="build/Monica-$VERSION.dmg"
  rm -rf "$STAGE" "$OUT"
  mkdir -p "$STAGE"
  cp -R "$APP" "$STAGE/"
  ln -s /Applications "$STAGE/Applications"
  hdiutil create -quiet -volname "Mónica" -srcfolder "$STAGE" -format UDZO "$OUT"
  rm -rf "$STAGE"
  echo "Built $OUT"
  exit 0
fi

DEST="$HOME/Applications/Mónica.app"
mkdir -p "$HOME/Applications"
# Until 0.3.0 it was called «VOLM Voice».
pkill -x "Monica|VOLM Voice" 2>/dev/null && sleep 1 || true
rm -rf "$HOME/Applications/VOLM Voice.app"
rm -rf "$DEST"
cp -R "$APP" "$DEST"
echo "Installed $DEST"
