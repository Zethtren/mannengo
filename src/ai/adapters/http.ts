/**
 * Join for OpenAI-style APIs whose paths already start with `/v1`: strips a trailing `/` and a
 * trailing `/v1` from the base, so pasted bases like `https://openrouter.ai/api/v1` work.
 */
export function joinV1Url(base: string, path: string): string {
  return base.replace(/\/+$/, '').replace(/\/v1$/i, '') + path;
}

export function joinUrl(base: string, path: string): string {
  return base.replace(/\/+$/, '') + path;
}

export async function postJson(url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal): Promise<any> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300);
    throw new Error(`AI request failed: HTTP ${res.status} ${detail}`.trim());
  }
  return res.json();
}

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
