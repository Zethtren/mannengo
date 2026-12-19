import type { AiConfig, AiProviderId, Cue, DictEntry, MediaBlob, MediaInfo } from '../shared/types';
import { ADAPTERS } from './adapters';
import { buildPrompt } from './prompt';
import { enrichSchema } from './schema';

export interface EnrichRequest { word: string; reading: string; entries: DictEntry[]; sentence: string; before: Cue[]; after: Cue[]; media: MediaInfo; audio?: MediaBlob; needJaDefinition: boolean }
export interface EnrichResult { senseIndex: number | null; gloss: string; correctedSentence: string | null; nuance: string; jaDefinition: string | null; imageQuery: string }
export interface BuiltPrompt { system: string; user: string; audio?: MediaBlob; jsonSchema: object }
export interface AiAdapter {
  id: AiProviderId; label: string; defaultBaseUrl: string; defaultModel: string;
  supportsAudio(model: string): boolean;
  complete(cfg: AiConfig, prompt: BuiltPrompt, signal: AbortSignal): Promise<string>; // raw JSON text
}
export { ADAPTERS, buildPrompt };

const TIMEOUT_MS = 45_000;
const RETRY_HINT = 'Return only valid JSON matching the schema';

function audioOk(cfg: AiConfig): boolean {
  const a = ADAPTERS[cfg.provider];
  return cfg.provider === 'openai-compatible' ? (cfg.audioOverride ?? false) : a.supportsAudio(cfg.model);
}

function parse(text: string): EnrichResult | null {
  try {
    const r = enrichSchema.safeParse(JSON.parse(text));
    return r.success ? r.data : null;
  } catch { return null; }
}

export async function enrich(cfg: AiConfig, req: EnrichRequest): Promise<EnrichResult | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const adapter = ADAPTERS[cfg.provider];
    const prompt = buildPrompt(req, !!req.audio && audioOk(cfg));
    let result = parse(await adapter.complete(cfg, prompt, ctrl.signal));
    if (!result) {
      const retry = { ...prompt, user: `${prompt.user}\n\n${RETRY_HINT}.` };
      result = parse(await adapter.complete(cfg, retry, ctrl.signal));
    }
    if (!result) return null;
    const total = req.entries.reduce((n, e) => n + e.senses.length, 0);
    const i = result.senseIndex;
    if (i !== null && (i < 0 || i >= total)) result.senseIndex = null;
    return result;
  } catch (err) {
    console.warn('[kotoba-mine] AI enrich failed', err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function testConnection(cfg: AiConfig): Promise<{ ok: boolean; supportsAudio: boolean; error?: string }> {
  const supportsAudio = audioOk(cfg);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const text = await ADAPTERS[cfg.provider].complete(
      cfg,
      { system: 'Reply with JSON only.', user: 'reply with {"ok":true}', jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false } },
      ctrl.signal,
    );
    JSON.parse(text);
    return { ok: true, supportsAudio };
  } catch (e) {
    return { ok: false, supportsAudio, error: e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timer);
  }
}
