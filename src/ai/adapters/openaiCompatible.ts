import type { AiAdapter, BuiltPrompt } from '../connector';
import type { AiConfig } from '../../shared/types';
import { extractJson, joinV1Url, postJson } from './http';

/** Shared OpenAI chat-completions wire format. */
export async function chatComplete(cfg: AiConfig, prompt: BuiltPrompt, signal: AbortSignal, withAudio: boolean): Promise<string> {
  const userContent: unknown[] = [{ type: 'text', text: prompt.user }];
  if (withAudio && prompt.audio) userContent.push({ type: 'input_audio', input_audio: { data: prompt.audio.base64, format: 'wav' } });
  const json = await postJson(joinV1Url(cfg.baseUrl, '/v1/chat/completions'), { Authorization: `Bearer ${cfg.apiKey}` }, {
    model: cfg.model,
    messages: [
      { role: 'system', content: prompt.system },
      { role: 'user', content: userContent },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'enrichment', strict: true, schema: prompt.jsonSchema } },
  }, signal);
  const text = json?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text) throw new Error('Provider returned no content');
  return extractJson(text); // local models often wrap JSON in fences or prose
}

export const openaiCompatible: AiAdapter = {
  id: 'openai-compatible',
  label: 'OpenAI-compatible (custom URL)',
  defaultBaseUrl: 'http://localhost:1234',
  defaultModel: '',
  supportsAudio: () => false, // real answer is cfg.audioOverride ?? false, applied in complete() and enrich()
  complete: (cfg, prompt, signal) => chatComplete(cfg, prompt, signal, cfg.audioOverride ?? false),
};
