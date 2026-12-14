// Sets one version number for every app and turns the changelog's unreleased entry into that version.
//
//   node scripts/version.mjs 0.2.0
//
// Changes Resources/Info.plist (Mac), windows/package.json and its lock file (Windows and Linux) and
// CHANGELOG.md. Commit the result in a release/X.Y.Z branch; scripts/release.sh publishes it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'https://github.com/danielcaceresinvest/monica-ia';
const UNRELEASED = '## [Sin publicar]';

function fail(message) {
  console.error(`version: ${message}`);
  process.exit(1);
}

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) fail('usage: node scripts/version.mjs X.Y.Z');

const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const write = (file, text) => fs.writeFileSync(path.join(root, file), text);

// CHANGELOG first: it is the one that can refuse.
let changelog = read('CHANGELOG.md');
if (changelog.includes(`## [${version}]`)) fail(`CHANGELOG.md already has ${version}`);
const start = changelog.indexOf(UNRELEASED);
if (start < 0) fail(`CHANGELOG.md has no "${UNRELEASED}" section`);
const next = changelog.indexOf('\n## [', start + UNRELEASED.length);
const body = changelog.slice(start + UNRELEASED.length, next < 0 ? undefined : next).trim();
if (!body) fail(`nothing under "${UNRELEASED}" in CHANGELOG.md: add what changed first`);
const previous = changelog.slice(next + 1).match(/^## \[(\d+\.\d+\.\d+)\]/m)?.[1];

const today = new Date().toISOString().slice(0, 10);
changelog = changelog.replace(UNRELEASED, `${UNRELEASED}\n\n## [${version}] - ${today}`);
const unreleasedLink = /^\[Sin publicar\]: .*$/m;
const links = `[Sin publicar]: ${REPO}/compare/v${version}...HEAD\n[${version}]: ${
  previous ? `${REPO}/compare/v${previous}...v${version}` : `${REPO}/releases/tag/v${version}`
}`;
changelog = unreleasedLink.test(changelog) ? changelog.replace(unreleasedLink, links) : `${changelog.trimEnd()}\n\n${links}\n`;

// Mac: the version people see, and the build number, which only ever goes up.
let plist = read('Resources/Info.plist');
plist = plist.replace(/(<key>CFBundleShortVersionString<\/key>\s*<string>)[^<]*(<\/string>)/, `$1${version}$2`);
plist = plist.replace(/(<key>CFBundleVersion<\/key>\s*<string>)(\d+)(<\/string>)/, (_m, a, n, b) => `${a}${Number(n) + 1}${b}`);

// Windows and Linux.
const pkg = JSON.parse(read('windows/package.json'));
pkg.version = version;
const lock = JSON.parse(read('windows/package-lock.json'));
lock.version = version;
if (lock.packages?.['']) lock.packages[''].version = version;

write('CHANGELOG.md', changelog);
write('Resources/Info.plist', plist);
write('windows/package.json', `${JSON.stringify(pkg, null, 2)}\n`);
write('windows/package-lock.json', `${JSON.stringify(lock, null, 2)}\n`);
console.log(`version ${version}${previous ? ` (was ${previous})` : ''}: Info.plist, windows/package.json, CHANGELOG.md`);
