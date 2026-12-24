import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { unzipSync } from 'fflate';
import { MODEL_DEF } from '../../src/anki/model';

describe('Mannengo.apkg (gives AnkiMobile the note type without a computer)', () => {
  it('holds the current note type; if not, run node scripts/make-apkg.mjs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mannengo-'));
    try {
      const files = unzipSync(new Uint8Array(readFileSync('ios/Probe/Probe/Mannengo.apkg')));
      expect(new TextDecoder().decode(files.media)).toBe('{}');
      writeFileSync(join(dir, 'c'), files['collection.anki2']);
      const db = new DatabaseSync(join(dir, 'c'), { readOnly: true });
      const models = Object.values(JSON.parse(String(db.prepare('select models from col').get()!.models))) as any[];
      const notes = db.prepare('select flds from notes').all();
      const decks = db.prepare('select did from cards').all().map((c) => c.did);
      db.close();
      expect(models).toHaveLength(1);
      expect(decks).toEqual([1]); // Anki's Default deck, so importing doesn't add a deck
      const [m] = models;
      expect(m.name).toBe(MODEL_DEF.modelName);
      expect(m.css).toBe(MODEL_DEF.css);
      expect(m.flds.map((f: any) => f.name)).toEqual(MODEL_DEF.inOrderFields);
      expect(m.tmpls.map((t: any) => ({ Name: t.name, Front: t.qfmt, Back: t.afmt }))).toEqual(MODEL_DEF.cardTemplates);
      // Anki only imports a note type that a note uses.
      expect(notes).toHaveLength(1);
      expect(String(notes[0].flds).split('\x1f')).toHaveLength(MODEL_DEF.inOrderFields.length);
    } finally { rmSync(dir, { recursive: true }); }
  });
});
