import type { AiAdapter } from '../connector';
import { joinUrl, postJson } from './http';

/** First top-level JSON object in the text (tolerates ```json fences and leading prose). */
export function extractJson(text: string): string {
  const start = text.indexOf('{');
  if (start < 0) return text.trim();
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return text.slice(start).trim();
}

export const anthropic: AiAdapter = {
  id: 'anthropic',
  label: 'Anthropic Claude',
  defaultBaseUrl: 'https://api.anthropic.com',
  defaultModel: 'claude-haiku-5-5',
  supportsAudio: () => false,
  async complete(cfg, prompt, signal) {
    const system = `${prompt.system}\n\nRespond with a single JSON object matching this JSON Schema, and nothing else:\n${JSON.stringify(prompt.jsonSchema)}`;
    const json = await postJson(joinUrl(cfg.baseUrl, '/v1/messages'), {
      'x-api-key': cfg.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    }, {
      model: cfg.model,
      max_tokens: 1024,
      system,
      messages: [
        { role: 'user', content: prompt.user }, // no assistant prefill: newer Claude models reject it
      ],
    }, signal);
    const text = json?.content?.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    if (typeof text !== 'string' || !text) throw new Error('Claude returned no content');
    return extractJson(text);
  },
};
