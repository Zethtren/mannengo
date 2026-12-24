// Writes ios/Probe/Probe/Mannengo.apkg: the note type from src/anki/model.ts plus one example card, for people
// who only have AnkiMobile (it can't be asked to create a note type, but it can import a package).
// Only needed after changing the note type; tests/anki/package.test.ts fails when the file is out of date.
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { zipSync } from 'fflate';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bundled = await build({ entryPoints: [join(root, 'src/anki/model.ts')], bundle: true, write: false, format: 'esm' });
const { MODEL_DEF } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

// Fixed, so importing the package again updates the same note type and card instead of adding copies.
const ID = 1798070400000;
const secs = ID / 1000;
const example = {
  Word: '万年筆', Reading: 'まんねんひつ', DefinitionEN: '<ol><li>fountain pen</li></ol>',
  Sentence: '<b>万年筆</b>で書く。', Source: 'Example card from Mannengo. You can delete it.',
};

const model = {
  id: ID, name: MODEL_DEF.modelName, type: 0, mod: secs, usn: -1, sortf: 0, did: 1, tags: [], vers: [],
  css: MODEL_DEF.css, latexPre: '', latexPost: '', req: [[0, 'any', [0]]],
  flds: MODEL_DEF.inOrderFields.map((name, ord) => ({ name, ord, sticky: false, rtl: false, font: 'Arial', size: 20, media: [] })),
  tmpls: MODEL_DEF.cardTemplates.map((t, ord) => ({ name: t.Name, ord, qfmt: t.Front, afmt: t.Back, did: null, bqfmt: '', bafmt: '' })),
};
const deck = (id, name) => ({
  id, name, desc: '', mod: secs, usn: -1, dyn: 0, conf: 1, collapsed: false, browserCollapsed: false, extendNew: 0, extendRev: 0,
  newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0],
});
const options = {
  id: 1, name: 'Default', mod: 0, usn: 0, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false,
  new: { bury: false, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 0], order: 1, perDay: 20 },
  rev: { bury: false, ease4: 1.3, ivlFct: 1, maxIvl: 36500, perDay: 200, hardFactor: 1.2 },
  lapse: { delays: [10], leechAction: 1, leechFails: 8, minInt: 1, mult: 0 },
};
const conf = { curDeck: 1, activeDecks: [1], newSpread: 0, collapseTime: 1200, timeLim: 0, estTimes: true, dueCounts: true, curModel: ID, nextPos: 2, sortType: 'noteFld', sortBackwards: false, addToCur: true };

const dir = mkdtempSync(join(tmpdir(), 'mannengo-'));
try {
  const file = join(dir, 'collection.anki2');
  const db = new DatabaseSync(file);
  // Anki's package format, schema version 11: the one every Anki version can import.
  db.exec(`
    create table col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
    create table notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
    create table cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
    create table revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
    create table graves (usn integer not null, oid integer not null, type integer not null);
    create index ix_notes_usn on notes (usn); create index ix_cards_usn on cards (usn); create index ix_revlog_usn on revlog (usn);
    create index ix_cards_nid on cards (nid); create index ix_cards_sched on cards (did, queue, due);
    create index ix_revlog_cid on revlog (cid); create index ix_notes_csum on notes (csum);`);
  db.prepare('insert into col values (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, ?)').run(secs, ID, ID, JSON.stringify(conf),
    JSON.stringify({ [ID]: model }), JSON.stringify({ 1: deck(1, 'Default') }), JSON.stringify({ 1: options }), '{}');
  const checksum = parseInt(createHash('sha1').update(example.Word).digest('hex').slice(0, 8), 16);
  db.prepare("insert into notes values (?, 'mannengo-example', ?, ?, -1, ' mannengo ', ?, ?, ?, 0, '')").run(ID, ID, secs,
    MODEL_DEF.inOrderFields.map((f) => example[f] ?? '').join('\x1f'), example.Word, checksum);
  db.prepare("insert into cards values (?, ?, ?, 0, ?, -1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, '')").run(ID, ID, 1, secs); // in the Default deck, so importing doesn't add a deck
  db.close();
  writeFileSync(join(root, 'ios/Probe/Probe/Mannengo.apkg'),
    zipSync({ 'collection.anki2': readFileSync(file), media: new TextEncoder().encode('{}') }, { mtime: new Date(2026, 0, 1) }));
} finally { rmSync(dir, { recursive: true }); }
