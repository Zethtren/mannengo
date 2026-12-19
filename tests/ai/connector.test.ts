import { describe, it, expect, vi, afterEach } from 'vitest';
import { enrich, buildPrompt, testConnection } from '../../src/ai/connector';
import { req, ok } from './fixtures';
import type { AiConfig } from '../../src/shared/types';

afterEach(() => vi.unstubAllGlobals());
const cfg: AiConfig = { provider: 'openai', baseUrl: 'https://o.test', apiKey: 'k', model: 'gpt-audio' };
function seq(...texts: (string | Error)[]) {
  const f = vi.fn(async (_u: string, _i: RequestInit) => {
    const t = texts.shift()!;
    if (t instanceof Error) throw t;
    return new Response(JSON.stringify({ choices: [{ message: { content: t } }] }), { status: 200 });
  });
  vi.stubGlobal('fetch', f);
  return f;
}

describe('enrich', () => {
  it('retries once after invalid JSON', async () => {
    const f = seq('not json', JSON.stringify(ok));
    const r = await enrich(cfg, req);
    expect(r?.gloss).toBe('to eat');
    expect(f).toHaveBeenCalledTimes(2);
    expect(f.mock.calls[1][1].body as string).toContain('Return only valid JSON matching the schema');
  });
  it('null after two failures', async () => {
    seq('x', JSON.stringify({ nope: 1 }));
    expect(await enrich(cfg, req)).toBeNull();
  });
  it('null on fetch rejection, with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    seq(new Error('net'));
    expect(await enrich(cfg, req)).toBeNull();
    expect(warn).toHaveBeenCalledWith('[kotoba-mine] AI enrich failed', expect.any(Error));
    warn.mockRestore();
  });
  it('out-of-range senseIndex -> null', async () => {
    seq(JSON.stringify({ ...ok, senseIndex: 99 }));
    expect((await enrich(cfg, req))?.senseIndex).toBeNull();
  });
  it('index into flattened senses is kept', async () => {
    seq(JSON.stringify({ ...ok, senseIndex: 2 }));
    expect((await enrich(cfg, req))?.senseIndex).toBe(2);
  });
  it('omits audio for non-audio model', async () => {
    const f = seq(JSON.stringify(ok));
    await enrich({ ...cfg, model: 'gpt-mini' }, req);
    expect(f.mock.calls[0][1].body as string).not.toContain('input_audio');
  });
});
describe('buildPrompt', () => {
  it('no audio when excluded', () => expect(buildPrompt(req, false).audio).toBeUndefined());
  it('audio when included', () => expect(buildPrompt(req, true).audio).toEqual(req.audio));
  it('includes context and numbered senses', () => {
    const p = buildPrompt(req, false).user;
    expect(p).toContain('BEFORE-LINE-1');
    expect(p).toContain('AFTER-LINE-1');
    expect(p).toContain('0. to eat');
    expect(p).toContain('1. to live on');
    expect(p).toContain('2. to consume');
  });
});
describe('testConnection', () => {
  it('anthropic -> supportsAudio false', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ content: [{ type: 'text', text: '{"ok":true}' }] }), { status: 200 })));
    const r = await testConnection({ provider: 'anthropic', baseUrl: 'https://a.test', apiKey: 'k', model: 'claude-haiku-5-5' });
    expect(r).toEqual({ ok: true, supportsAudio: false });
  });
  it('reports error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad', { status: 401 })));
    const r = await testConnection(cfg);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/401/);
  });
});
