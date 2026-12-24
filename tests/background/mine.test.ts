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
    const err = await mine(req(), d).catch((e) => e);
    expect(err.message).toBe('Choose a deck in Settings');
    expect(err.action).toBe('open-settings');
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
  it('image search replaces the Image field', async () => {
    const d = mk({ imageSearch: { enabled: true, provider: 'brave', apiKey: 'b' } });
    await enrichNote(42, req(), d);
    const last = (d.updateFields as any).mock.calls.at(-1);
    expect(last[2]).toEqual({ Image: '' });
  });
  it('sends all entries of the clicked result to AI, chosen entry first', async () => {
    const d = mk();
    const alt: DictEntry = { ...entry(), id: 2, headword: '喰べる' };
    await enrichNote(42, req({ alternatives: [entry(), alt] }), d);
    expect((d.enrich as any).mock.calls[0][1].entries.map((e: DictEntry) => e.id)).toEqual([1, 2]);
  });
  it('does not enrich at add time when context or audio is still pending', async () => {
    for (const o of [{ contextComplete: false }, { audioPending: true }]) {
      const d = mk();
      expect(await mine(req(o), d)).toEqual({ noteId: 42 });
      await tick();
      expect(d.enrich).not.toHaveBeenCalled();
    }
  });
  it('late context is stateless: updates SentenceContext then enriches with the final request', async () => {
    const d = mk();
    const final = req({ contextComplete: false });
    await lateContext(42, [{ start: 10, end: 12, text: '食べた' }], final, d);
    const call = (d.updateFields as any).mock.calls[0];
    expect(call[2]).toEqual({ SentenceContext: 'ctx' });
    expect(call[3]).toBeUndefined();
    expect(d.enrich).toHaveBeenCalledTimes(1);
    expect((d.enrich as any).mock.calls[0][1].before).toEqual([]);
  });
  it('late completion attaches (replaces) Audio and enriches with the context audio', async () => {
    const audioMedia = [{ filename: 'km_1_a.wav', fields: ['Audio'], data: 'QQ' }];
    const d = mk({}, { buildMedia: () => ({ audio: audioMedia }) });
    const final = req({
      audioPending: true,
      audio: { base64: 'QQ', mime: 'audio/wav' }, contextAudio: { base64: 'CTX', mime: 'audio/wav' },
    });
    await lateContext(42, final.context, final, d);
    const call = (d.updateFields as any).mock.calls[0];
    expect(call[2]).toEqual({ SentenceContext: 'ctx', Audio: '' });
    expect(call[3]).toEqual({ audio: audioMedia });
    expect((d.enrich as any).mock.calls[0][1].audio.base64).toBe('CTX');
  });
  it('late context without a request is ignored', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const d = mk();
    await lateContext(42, [], undefined, d);
    expect(d.updateFields).not.toHaveBeenCalled();
    expect(d.enrich).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('reports a card as finished only once nothing more will be added to it', async () => {
    let answer!: (r: null) => void;
    const finished = vi.fn(async () => {});
    const d = mk({}, { finished, enrich: () => new Promise((r) => { answer = r; }) });
    await mine(req(), d); await tick();
    expect(finished).not.toHaveBeenCalled(); // the AI is still writing
    answer(null); await tick();
    expect(finished).toHaveBeenCalledTimes(1);
  });
  it('reports a card as finished after late context, and when the AI fails', async () => {
    const finished = vi.fn(async () => {});
    const d = mk({}, { finished, enrich: async () => { throw new Error('offline'); } });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mine(req({ contextComplete: false }), d); await tick();
    expect(finished).not.toHaveBeenCalled();
    await lateContext(42, [], req(), d);
    expect(finished).toHaveBeenCalledTimes(1);
  });
});
