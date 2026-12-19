import type { AiAdapter } from '../connector';
import { extractJson, joinUrl, postJson } from './http';

export { extractJson };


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
