import type { AiAdapter } from '../connector';
import { joinUrl, postJson } from './http';

// Gemini responseSchema is an OpenAPI subset: convert `type: [x, 'null']` to `type: x, nullable: true`
// and drop additionalProperties.
function toGeminiSchema(s: any): any {
  if (Array.isArray(s)) return s.map(toGeminiSchema);
  if (!s || typeof s !== 'object') return s;
  const out: any = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === 'additionalProperties') continue;
    if (k === 'type' && Array.isArray(v)) {
      const nonNull = v.filter((t) => t !== 'null');
      out.type = nonNull[0];
      if (nonNull.length !== v.length) out.nullable = true;
    } else out[k] = toGeminiSchema(v);
  }
  return out;
}

export const gemini: AiAdapter = {
  id: 'gemini',
  label: 'Google Gemini',
  defaultBaseUrl: 'https://generativelanguage.googleapis.com',
  // verified 2026-12-19 from https://aistudio.google.com/docs/models/gemini-3.8-flash (stable, text+image+video+audio input)
  defaultModel: 'gemini-3.8-flash',
  supportsAudio: () => true,
  async complete(cfg, prompt, signal) {
    const parts: unknown[] = [{ text: prompt.user }];
    if (prompt.audio) parts.push({ inline_data: { mime_type: prompt.audio.mime, data: prompt.audio.base64 } });
    const url = `${joinUrl(cfg.baseUrl, `/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`)}?key=${encodeURIComponent(cfg.apiKey)}`;
    const json = await postJson(url, {}, {
      system_instruction: { parts: [{ text: prompt.system }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: toGeminiSchema(prompt.jsonSchema) },
    }, signal);
    const text = json?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? '').join('');
    if (!text) throw new Error('Gemini returned no content');
    return text;
  },
};
