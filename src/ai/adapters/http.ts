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
