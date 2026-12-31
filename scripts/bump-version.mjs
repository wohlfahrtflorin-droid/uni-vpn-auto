import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const firefoxManifestPath = resolve(repoRoot, 'extension', 'manifest.json');
const chromiumManifestPath = resolve(repoRoot, 'extension', 'manifest.chromium.json');
const packageJsonPath = resolve(repoRoot, 'package.json');

const args = process.argv.slice(2);
const bumpMajor = args.includes('--major');
const skipPackage = args.includes('--no-package');
const explicitVersion = args.find((arg) => !arg.startsWith('-'));

function parseTwoPartVersion(versionStr) {
  const match = String(versionStr).trim().match(/^(\d+)\.(\d+)(?:\.\d+)?$/);
  if (!match) {
    throw new Error(`Unsupported version format: "${versionStr}"`);
  }
  return { major: Number(match[1]), minor: Number(match[2]) };
}

function updateJsonVersion(filePath, newVersion) {
  const raw = readFileSync(filePath, 'utf8');
  const updated = raw.replace(
    /("version"\s*:\s*")([^"]+)(")/,
    `$1${newVersion}$3`
  );
  if (updated === raw) {
    throw new Error(`Could not find "version" field in ${filePath}`);
  }
  writeFileSync(filePath, updated, 'utf8');
}

const manifest = JSON.parse(readFileSync(firefoxManifestPath, 'utf8'));
const oldVersion = manifest.version;
let nextMajor;
let nextMinor;

if (explicitVersion) {
  const parsed = parseTwoPartVersion(explicitVersion);
  nextMajor = parsed.major;
  nextMinor = parsed.minor;
} else {
  const current = parseTwoPartVersion(oldVersion);
  if (bumpMajor) {
    nextMajor = current.major + 1;
    nextMinor = 0;
  } else {
    nextMajor = current.major;
    nextMinor = current.minor + 1;
  }
}

const extVersion = `${nextMajor}.${nextMinor}`;
const npmVersion = `${nextMajor}.${nextMinor}.0`;

updateJsonVersion(firefoxManifestPath, extVersion);
if (existsSync(chromiumManifestPath)) {
  updateJsonVersion(chromiumManifestPath, extVersion);
}
updateJsonVersion(packageJsonPath, npmVersion);

console.log(`Version updated: ${oldVersion} -> ${extVersion} (package.json: ${npmVersion})`);

if (!skipPackage) {
  execFileSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', resolve(__dirname, 'package-extensions.ps1')],
    { stdio: 'inherit' }
  );
}
