import { describe, it, expect, vi } from 'vitest';
vi.mock('webextension-polyfill', () => ({ default: {} }));
import { mine, lateContext, enrichNote, type MineDeps } from '../../src/background/mine';
import { DEFAULT_SETTINGS, type Settings } from '../../src/shared/settings';
import type { DictEntry, MineRequest } from '../../src/shared/types';

const entry = (ja: string[] = []): DictEntry => ({
  id: 1, headword: '食べる', reading: 'たべる', senses: [{ pos: ['v1'], glosses: ['to eat'], misc: [] }],
  definitionsJa: ja, pitch: [2], common: true,
});
const req = (o: Partial<MineRequest> = {}): MineRequest => ({
  entry: entry(), matchedText: '食べた', cue: { start: 10, end: 12, text: '食べた' },
  context: [{ start: 8, end: 9, text: 'a' }, { start: 10, end: 12, text: '食べた' }], contextComplete: true,
  media: { site: 'netflix', url: 'http://x', showTitle: 'S' }, timestamp: 1, ...o,
});
const AI = { provider: 'gemini', baseUrl: '', apiKey: 'k', model: 'm' } as const;
const result = { senseIndex: 0, gloss: 'eat', correctedSentence: null, nuance: 'n', jaDefinition: '食物を食う', imageQuery: 'food' };

function mk(s: Partial<Settings> = {}, o: Partial<MineDeps> = {}) {
  const deps: MineDeps = {
    settings: async () => ({ ...DEFAULT_SETTINGS, deck: 'D', ai: { ...AI }, ...s }),
    ensureModel: vi.fn(async () => {}),
    addMinedNote: vi.fn(async () => 42),
    updateFields: vi.fn(async () => {}),
    buildFields: () => ({ SentenceContext: 'ctx' }),
    buildMedia: () => ({}),
    enrich: vi.fn(async () => ({ ...result })),
    searchImages: vi.fn(async () => ['http://img/1', 'http://img/2']),
    ...o,
  };
  return deps;
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('mine', () => {
  it('requires a deck', async () => {
    const d = mk({ deck: null });
    await expect(mine(req(), d)).rejects.toThrow('Choose a deck first');
    expect(d.addMinedNote).not.toHaveBeenCalled();
  });
  it('does not wait on AI', async () => {
    const d = mk({}, { enrich: vi.fn(() => new Promise<never>(() => {})) });
    expect(await mine(req(), d)).toEqual({ noteId: 42 });
  });
  it('skips AI fields when enrich returns null', async () => {
    const d = mk({}, { enrich: vi.fn(async () => null) });
    await mine(req(), d); await tick();
    expect(d.updateFields).not.toHaveBeenCalled();
  });
  it('writes AI fields and protects non-empty DefinitionJA', async () => {
    const d = mk();
    await enrichNote(42, req({ entry: entry(['既存']) }), d);
    const f = (d.updateFields as any).mock.calls[0][2];
    expect(f.AIDefinition).toBe('1. eat');
    expect(f.AINotes).toBe('n');
    expect(f).not.toHaveProperty('DefinitionJA');
    const d2 = mk();
    await enrichNote(42, req(), d2);
    expect((d2.updateFields as any).mock.calls[0][2].DefinitionJA).toBe('<ol><li>食物を食う</li></ol>');
  });
  it('splits before/after context', async () => {
    const d = mk();
    await enrichNote(42, req({ context: [{ start: 8, end: 9, text: 'a' }, { start: 10, end: 12, text: '食べた' }, { start: 13, end: 14, text: 'c' }] }), d);
    const r = (d.enrich as any).mock.calls[0][1];
    expect(r.before.map((c: any) => c.text)).toEqual(['a']);
    expect(r.after.map((c: any) => c.text)).toEqual(['c']);
  });
  it('skips brave when a screenshot exists, uses it otherwise', async () => {
    const on = { imageSearch: { enabled: true, provider: 'brave', apiKey: 'b' } } as const;
    const d = mk(on);
    await enrichNote(42, req({ screenshot: { base64: 'x', mime: 'image/jpeg' } }), d);
    expect(d.searchImages).not.toHaveBeenCalled();
    const d2 = mk(on);
    await enrichNote(42, req(), d2);
    expect(d2.searchImages).toHaveBeenCalledWith('b', 'food');
    const last = (d2.updateFields as any).mock.calls.at(-1);
    expect(last[3].picture[0].url).toBe('http://img/1');
  });
  it('late context updates SentenceContext then enriches once', async () => {
    const d = mk();
    await mine(req({ contextComplete: false }), d); await tick();
    expect(d.enrich).not.toHaveBeenCalled();
    await lateContext(42, [{ start: 10, end: 12, text: '食べた' }], d);
    expect((d.updateFields as any).mock.calls[0][2]).toEqual({ SentenceContext: 'ctx' });
    expect(d.enrich).toHaveBeenCalledTimes(1);
  });
});
