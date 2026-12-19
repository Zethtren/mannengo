import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { anki, addMinedNote, ensureModel, countExisting, updateFields } from '../../src/anki/client';
import { CARD_CSS } from '../../src/anki/cardCss';
import { FIELD_NAMES } from '../../src/anki/model';
import { UserFacingError } from '../../src/shared/types';

const ok = (result: unknown, error: string | null = null) =>
  ({ json: async () => ({ result, error }) }) as Response;
afterEach(() => vi.unstubAllGlobals());

const bodyOf = (f: ReturnType<typeof vi.fn>, i = 0) => JSON.parse(f.mock.calls[i][1].body);

describe('anki', () => {
  it('maps network failure to CORS fix', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const e = (await anki<void>('http://x', 'deckNames').catch((x) => x)) as UserFacingError;
    expect(e).toBeInstanceOf(UserFacingError);
    expect(e.fix).toContain('webCorsOriginList');
  });
  it('throws AnkiConnect errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok(null, 'deck was not found')));
    const e = (await anki<void>('http://x', 'addNote').catch((x) => x)) as UserFacingError;
    expect(e).toBeInstanceOf(UserFacingError);
    expect(e.message).toBe('deck was not found');
  });
  it('posts version 6', async () => {
    const f = vi.fn().mockResolvedValue(ok([]));
    vi.stubGlobal('fetch', f);
    await anki<void>('http://x', 'deckNames');
    expect(bodyOf(f)).toMatchObject({ action: 'deckNames', version: 6 });
  });
});

describe('notes', () => {
  it('addMinedNote allows duplicates in deck scope', async () => {
    const f = vi.fn().mockResolvedValue(ok(42));
    vi.stubGlobal('fetch', f);
    expect(await addMinedNote('http://x', 'D', { Word: 'a' }, {}, 'youtube')).toBe(42);
    const n = bodyOf(f).params.note;
    expect(n.options).toEqual({ allowDuplicate: true, duplicateScope: 'deck' });
    expect(n.tags).toEqual(['kotoba-mine', 'youtube']);
    expect(n.modelName).toBe('Kotoba Mine');
  });
  it('updateFields calls updateNoteFields', async () => {
    const f = vi.fn().mockResolvedValue(ok(null));
    vi.stubGlobal('fetch', f);
    await updateFields('http://x', 5, { AINotes: 'x' });
    expect(bodyOf(f)).toMatchObject({ action: 'updateNoteFields', params: { note: { id: 5, fields: { AINotes: 'x' } } } });
  });
  it('countExisting escapes the query', async () => {
    const f = vi.fn().mockResolvedValue(ok([1, 2]));
    vi.stubGlobal('fetch', f);
    expect(await countExisting('http://x', 'My "Deck"', 'a*b_c')).toBe(2);
    expect(bodyOf(f).params.query).toBe('deck:"My \\"Deck\\"" "note:Kotoba Mine" "Word:a\\*b\\_c"');
  });
});

describe('ensureModel', () => {
  it('skips createModel when present', async () => {
    const f = vi.fn().mockResolvedValue(ok(['Kotoba Mine']));
    vi.stubGlobal('fetch', f);
    await ensureModel('http://x');
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('creates the model when absent', async () => {
    const f = vi.fn().mockResolvedValueOnce(ok(['Basic'])).mockResolvedValueOnce(ok({}));
    vi.stubGlobal('fetch', f);
    await ensureModel('http://x');
    const b = bodyOf(f, 1);
    expect(b.action).toBe('createModel');
    expect(b.params.inOrderFields).toEqual([...FIELD_NAMES]);
    expect(b.params.cardTemplates).toHaveLength(1);
    expect(b.params.cardTemplates[0].Name).toBe('Recognition');
  });
});

describe('card css', () => {
  it('contains every theme.css --ctp value', () => {
    const css = readFileSync('src/shared/theme.css', 'utf8');
    const vals = [...css.matchAll(/--ctp-[\w-]+:\s*(#[0-9a-fA-F]{6})/g)].map((m) => m[1]);
    expect(vals.length).toBeGreaterThan(10);
    for (const v of vals) expect(CARD_CSS).toContain(v);
  });
});
