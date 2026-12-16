#!/bin/bash
# Publishes a version of Mónica on GitHub: checks it, builds every installer and creates the release.
# Needs a Mac (the .dmg), Node.js and gh signed in. Run it on an up-to-date main after merging the
# release/X.Y.Z pull request made with scripts/version.mjs.
#
#   scripts/release.sh             publish the version in Info.plist and windows/package.json
#   scripts/release.sh --dry-run   check and build everything, publish nothing
#   scripts/release.sh --pre       publish as a pre-release (not shown as the latest version)
set -euo pipefail
cd "$(dirname "$0")/.."

DRY=0
PRE=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY=1 ;;
    --pre) PRE=1 ;;
    *) echo "usage: scripts/release.sh [--dry-run] [--pre]" >&2; exit 1 ;;
  esac
done

fail() { echo "release: $*" >&2; exit 1; }
# Problems that block publishing; a dry run only warns about them.
must() { if [[ $DRY == 1 ]]; then echo "release: warning: $*" >&2; else fail "$*"; fi; }

MAC="$(/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" Resources/Info.plist)"
WIN="$(node -p "require('./windows/package.json').version")"
[[ "$MAC" == "$WIN" ]] || fail "Info.plist says $MAC and windows/package.json says $WIN: run node scripts/version.mjs X.Y.Z"
VERSION="$MAC"
TAG="v$VERSION"

# The changelog entry becomes the release notes.
NOTES="$(node -e '
  const text = require("fs").readFileSync("CHANGELOG.md", "utf8");
  const head = `## [${process.argv[1]}]`;
  const start = text.indexOf(head);
  if (start < 0) process.exit(1);
  const body = text.slice(text.indexOf("\n", start) + 1);
  const end = body.search(/^## \[|^\[Sin publicar\]: /m);
  process.stdout.write((end < 0 ? body : body.slice(0, end)).trim());
' "$VERSION")" || fail "CHANGELOG.md has no entry for $VERSION: run node scripts/version.mjs $VERSION"

[[ -z "$(git status --porcelain)" ]] || must "there are uncommitted changes"
[[ "$(git branch --show-current)" == "main" ]] || must "releases are made from main"
git fetch -q origin main --tags
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || must "main is not in sync with origin/main"
if git rev-parse -q --verify "refs/tags/$TAG" >/dev/null || gh release view "$TAG" >/dev/null 2>&1; then
  must "$TAG already exists"
fi
SHA="$(git rev-parse HEAD)"

echo "== $TAG ($SHA)"
echo "== checks"
swift test
(cd windows && npm ci && npm run models && npm run typecheck && npm test && npm run e2e)

echo "== installers"
./build.sh --dmg
(cd windows && rm -rf dist && npm run dist:win && npm run dist:linux)

OUT="build/release/$TAG"
rm -rf "$OUT"
mkdir -p "$OUT"
FILES=(
  "build/Monica-$VERSION.dmg"
  "windows/dist/Monica-$VERSION-setup.exe"
  "windows/dist/Monica-$VERSION-amd64.deb"
  "windows/dist/Monica-$VERSION-arm64.deb"
)
for file in "${FILES[@]}"; do
  [[ -f "$file" ]] || fail "missing $file"
  cp "$file" "$OUT/"
done
# Until 0.3.0 the app was «VOLM Voice», and a 0.2.0 only updates from files with that name. Once nobody is left
# on it, these copies can go.
for file in "$OUT"/Monica-*; do
  name="$(basename "$file")"
  cp -c "$file" "$OUT/VOLM-Voice-${name#Monica-}" 2>/dev/null || cp "$file" "$OUT/VOLM-Voice-${name#Monica-}"
done
(cd "$OUT" && shasum -a 256 Monica-* VOLM-Voice-* > SHA256SUMS.txt)

cat > "$OUT/notes.md" <<NOTES
$NOTES

## Descargas

| Sistema | Archivo |
| --- | --- |
| macOS 26, Apple Silicon e Intel | \`Monica-$VERSION.dmg\` |
| Windows 10 y 11, 64 bits | \`Monica-$VERSION-setup.exe\` |
| Linux x64 (Ubuntu, Debian…) | \`Monica-$VERSION-amd64.deb\` |
| Linux ARM64 | \`Monica-$VERSION-arm64.deb\` |

Mónica piensa con [OpenClaw](https://github.com/openclaw/openclaw): si no lo tienes, lo instala ella. Su cerebro se elige en la ventana Cerebro de Mónica, entrando con una cuenta gratuita de OpenRouter, sin pegar claves. Al arrancar instala en OpenClaw su protección contra borrados y reinicia el Gateway una vez. Los instaladores no están firmados: la primera vez, Windows SmartScreen avisa («Más información» › «Ejecutar de todas formas») y macOS bloquea la app (Ajustes del Sistema › Privacidad y seguridad › «Abrir igualmente»). En Linux: \`sudo apt install ./Monica-$VERSION-amd64.deb\`.

Cómo instalar y configurar: [README](https://github.com/danielcaceresinvest/monica-ia/blob/$TAG/README.md) y [Windows y Linux](https://github.com/danielcaceresinvest/monica-ia/blob/$TAG/windows/README.md). \`SHA256SUMS.txt\` tiene las sumas de comprobación. Los archivos \`VOLM-Voice-…\` son los mismos con el nombre antiguo: sirven para que la 0.2.0 se actualice sola.
NOTES

echo "== $OUT"
ls -l "$OUT"
if [[ $DRY == 1 ]]; then
  echo "dry run: nothing published. Release notes in $OUT/notes.md"
  exit 0
fi

FLAGS=(--latest)
if [[ $PRE == 1 ]]; then FLAGS=(--prerelease --latest=false); fi
gh release create "$TAG" --target "$SHA" --title "Mónica $VERSION" --notes-file "$OUT/notes.md" "${FLAGS[@]}" \
  "$OUT"/Monica-* "$OUT"/VOLM-Voice-* "$OUT/SHA256SUMS.txt"
git fetch -q origin --tags
echo "published $TAG"
