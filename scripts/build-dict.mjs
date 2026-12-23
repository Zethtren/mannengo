// Downloads JMdict and JMnedict (jmdict-simplified), Kanjium accents, ja.wiktionary (kaikki.org) and JPDB frequency, builds data/dict/.
// Downloaded files are untrusted data: only ever parsed, never executed.
import { existsSync, mkdirSync, readFileSync, writeFileSync, createReadStream, readdirSync, statSync, rmSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { convertJmdict } from './dict/jmdict.mjs';
import { parseAccents } from './dict/kanjium.mjs';
import { parseJaWiktionaryLine } from './dict/wiktionary-ja.mjs';
import { enrichEntries, writeShards } from './dict/write-shards.mjs';
import { convertNames, writeNames } from './dict/jmnedict.mjs';
import { parseJpdbFreq, applyFreq } from './dict/jpdb.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data/raw');
const OUT = join(ROOT, 'data/dict');

const JMDICT_RELEASES_API = 'https://api.github.com/repos/scriptin/jmdict-simplified/releases/latest';
const KANJIUM_URL = 'https://raw.githubusercontent.com/mifunetoshiro/kanjium/master/data/source_files/raw/accents.txt';
// Verified 2026-12-19: Japanese-edition Wiktionary extract (lang_code "ja" rows), ~65 MB gzipped.
// Listed at https://kaikki.org/dictionary/rawdata.html
const JAWIKT_URL = 'https://kaikki.org/dictionary/downloads/ja/ja-extract.jsonl.gz';
// JPDB word frequency as a Yomitan frequency dictionary (Kuuuube/yomitan-dictionaries, permalink release).
// No explicit license (scraped from jpdb.io); see README.
const JPDB_URL = 'https://github.com/Kuuuube/yomitan-dictionaries/releases/download/yomitan-permalink/JPDB_v2.2_Frequency_Kana.zip';

async function download(url, file) {
  if (existsSync(file)) { console.log(`have ${file}`); return; }
  console.log(`downloading ${url}`);
  const res = await fetch(url, { headers: { 'User-Agent': 'mannengo-build' } });
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

async function latestReleaseUrl(pattern) {
  const res = await fetch(JMDICT_RELEASES_API, { headers: { 'User-Agent': 'mannengo-build' } });
  if (!res.ok) throw new Error(`GitHub releases API failed (${res.status})`);
  const rel = await res.json();
  const asset = rel.assets.find((a) => pattern.test(a.name));
  if (!asset) throw new Error(`No ${pattern} asset in latest release`);
  return asset.browser_download_url;
}

function dirSize(dir) {
  let n = 0;
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, f.name);
    n += f.isDirectory() ? dirSize(p) : statSync(p).size;
  }
  return n;
}

mkdirSync(RAW, { recursive: true });
const jmZip = join(RAW, 'jmdict-eng.json.zip');
const namesZip = join(RAW, 'jmnedict-all.json.zip');
const accentsFile = join(RAW, 'accents.txt');
const jawiktFile = join(RAW, 'ja-extract.jsonl.gz');
const jpdbZip = join(RAW, 'JPDB_v2.2_Frequency_Kana.zip');
if (!existsSync(jmZip)) await download(await latestReleaseUrl(/^jmdict-eng-\d.*\.json\.zip$/), jmZip);
if (!existsSync(namesZip)) await download(await latestReleaseUrl(/^jmnedict-all-\d.*\.json\.zip$/), namesZip);
await download(KANJIUM_URL, accentsFile);
await download(JAWIKT_URL, jawiktFile);
await download(JPDB_URL, jpdbZip);

console.log('converting JMdict');
const files = unzipSync(new Uint8Array(readFileSync(jmZip)));
const name = Object.keys(files).find((n) => n.endsWith('.json'));
let entries = convertJmdict(JSON.parse(Buffer.from(files[name]).toString('utf8')));

console.log('parsing Kanjium');
const accents = parseAccents(readFileSync(accentsFile, 'utf8'));

console.log('parsing ja.wiktionary');
const ja = new Map();
const rl = createInterface({ input: createReadStream(jawiktFile).pipe(createGunzip()), crlfDelay: Infinity });
for await (const line of rl) parseJaWiktionaryLine(line, ja);

console.log('parsing JPDB frequency');
const jpdbFiles = unzipSync(new Uint8Array(readFileSync(jpdbZip)));
const jpdbRows = Object.keys(jpdbFiles)
  .filter((n) => /^term_meta_bank_\d+\.json$/.test(n))
  .flatMap((n) => JSON.parse(Buffer.from(jpdbFiles[n]).toString('utf8')));
const freq = parseJpdbFreq(jpdbRows);

console.log('converting JMnedict');
const nameFiles = unzipSync(new Uint8Array(readFileSync(namesZip)));
const names = convertNames(JSON.parse(Buffer.from(nameFiles[Object.keys(nameFiles).find((n) => n.endsWith('.json'))]).toString('utf8')));

enrichEntries(entries, accents, ja);
applyFreq(entries, freq);
rmSync(OUT, { recursive: true, force: true });
writeShards(entries, OUT);
writeNames(names, OUT);

const pct = (n) => ((100 * n) / entries.length).toFixed(1);
console.log(`entries: ${entries.length}`);
console.log(`names: ${names.size}`);
console.log(`with JA definitions: ${pct(entries.filter((e) => e.definitionsJa.length).length)}%`);
console.log(`with pitch: ${pct(entries.filter((e) => e.pitch.length).length)}%`);
console.log(`with JPDB freq: ${entries.filter((e) => e.freq !== undefined).length} (${pct(entries.filter((e) => e.freq !== undefined).length)}%)`);
console.log(`total size: ${(dirSize(OUT) / 1e6).toFixed(1)} MB`);
