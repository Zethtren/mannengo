import { describe, it, expect, vi, afterEach } from 'vitest';
import { ADAPTERS } from '../../src/ai/adapters';
import type { BuiltPrompt } from '../../src/ai/connector';
import type { AiConfig } from '../../src/shared/types';

const prompt: BuiltPrompt = { system: 'SYS', user: 'USR', audio: { base64: 'QUJD', mime: 'audio/wav' }, jsonSchema: { type: 'object' } };
const sig = new AbortController().signal;
function mockFetch(body: unknown) {
  const f = vi.fn(async (_u: string, _i: RequestInit) => new Response(JSON.stringify(body), { status: 200 }));
  vi.stubGlobal('fetch', f);
  return f;
}
afterEach(() => vi.unstubAllGlobals());
const cfg = (provider: AiConfig['provider'], baseUrl: string, model = 'm'): AiConfig => ({ provider, baseUrl, apiKey: 'KEY', model });

describe('gemini', () => {
  it('request shape', async () => {
    const f = mockFetch({ candidates: [{ content: { parts: [{ text: '{"a":1}' }] } }] });
    const out = await ADAPTERS.gemini.complete(cfg('gemini', 'https://g.test', 'gm'), prompt, sig);
    expect(out).toBe('{"a":1}');
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://g.test/v1beta/models/gm:generateContent');
    expect(url).not.toContain('KEY');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('KEY');
    expect(init.signal).toBe(sig);
    const body = JSON.parse(init.body as string);
    expect(JSON.stringify(body)).toContain('inline_data');
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.responseSchema).toBeDefined();
    expect(ADAPTERS.gemini.supportsAudio('x')).toBe(true);
  });
});
describe('openai', () => {
  it('request shape with audio only on audio model', async () => {
    const f = mockFetch({ choices: [{ message: { content: '{"a":1}' } }] });
    await ADAPTERS.openai.complete(cfg('openai', 'https://o.test', 'gpt-audio-x'), prompt, sig);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://o.test/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer KEY');
    const body = JSON.parse(init.body as string);
    expect(body.response_format.type).toBe('json_schema');
    expect(JSON.stringify(body)).toContain('"input_audio"');
    await ADAPTERS.openai.complete(cfg('openai', 'https://o.test', 'gpt-mini'), prompt, sig);
    expect(f.mock.calls[1][1].body as string).not.toContain('input_audio');
    expect(ADAPTERS.openai.supportsAudio('gpt-4o-audio')).toBe(true);
    expect(ADAPTERS.openai.supportsAudio('gpt-mini')).toBe(false);
  });
});
describe('anthropic', () => {
  it('request shape, no audio, prefill', async () => {
    const f = mockFetch({ content: [{ type: 'text', text: '{"a":1}' }] });
    const out = await ADAPTERS.anthropic.complete(cfg('anthropic', 'https://a.test'), prompt, sig);
    expect(out).toBe('{"a":1}');
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://a.test/v1/messages');
    const h = init.headers as Record<string, string>;
    expect(h['x-api-key']).toBe('KEY');
    expect(h['anthropic-version']).toBe('2023-06-01');
    expect(h['anthropic-dangerous-direct-browser-access']).toBe('true');
    const body = JSON.parse(init.body as string);
    expect(JSON.stringify(body)).not.toContain('QUJD');
    expect(body.messages.at(-1).role).toBe('user');
    expect(body.messages.some((m: any) => m.role === 'assistant')).toBe(false);
    expect(ADAPTERS.anthropic.supportsAudio('x')).toBe(false);
    expect(ADAPTERS.anthropic.defaultModel).toBe('claude-haiku-5-5');
  });
});
describe('anthropic JSON extraction', () => {
  it.each([
    ['```json\n{"a":{"b":"}"}}\n```'],
    ['Sure! Here you go: {"a":{"b":"}"}} hope it helps'],
  ])('extracts bare JSON from %s', async (text) => {
    mockFetch({ content: [{ type: 'text', text }] });
    expect(await ADAPTERS.anthropic.complete(cfg('anthropic', 'https://a.test'), prompt, sig)).toBe('{"a":{"b":"}"}}');
  });
});
describe('openai-compatible', () => {
  it('uses user base url and audioOverride', async () => {
    const f = mockFetch({ choices: [{ message: { content: '{}' } }] });
    const c = { ...cfg('openai-compatible', 'http://localhost:1234', 'local'), audioOverride: true };
    await ADAPTERS['openai-compatible'].complete(c, prompt, sig);
    expect(f.mock.calls[0][0]).toBe('http://localhost:1234/v1/chat/completions');
    expect(f.mock.calls[0][1].body as string).toContain('input_audio');
    expect(ADAPTERS['openai-compatible'].supportsAudio('x')).toBe(false);
  });
  it.each([
    ['https://openrouter.ai/api/v1', 'https://openrouter.ai/api/v1/chat/completions'],
    ['https://openrouter.ai/api/v1/', 'https://openrouter.ai/api/v1/chat/completions'],
    ['http://localhost:1234/', 'http://localhost:1234/v1/chat/completions'],
  ])('normalises base url %s', async (base, want) => {
    const f = mockFetch({ choices: [{ message: { content: '{}' } }] });
    await ADAPTERS['openai-compatible'].complete(cfg('openai-compatible', base), prompt, sig);
    await ADAPTERS.openai.complete(cfg('openai', base), prompt, sig);
    expect(f.mock.calls[0][0]).toBe(want);
    expect(f.mock.calls[1][0]).toBe(want);
  });
  it('extracts JSON from fenced/prose replies', async () => {
    mockFetch({ choices: [{ message: { content: 'Here:\n```json\n{"a":1}\n```' } }] });
    expect(await ADAPTERS['openai-compatible'].complete(cfg('openai-compatible', 'http://l'), prompt, sig)).toBe('{"a":1}');
  });
  it('http errors throw', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 401 })));
    await expect(ADAPTERS.openai.complete(cfg('openai', 'https://o.test'), prompt, sig)).rejects.toThrow(/401/);
  });
});
