// Register the YouTube caption hook as a MAIN-world content script. Unlike the <script src> tag
// the content script inserts, a registered main-world script isn't subject to YouTube's CSP.
// Best effort: an engine without scripting/world support just keeps the other two paths
// (the <script> tag and the DOM caption fallback).

export const YT_HOOK_ID = 'km-youtube-main-world';

interface Scripting {
  getRegisteredContentScripts?(f?: { ids?: string[] }): Promise<{ id: string }[]>;
  registerContentScripts?(s: object[]): Promise<void>;
}

export async function registerYoutubeHook(scripting: Scripting | undefined): Promise<boolean> {
  if (!scripting?.registerContentScripts) {
    console.warn('[kotoba-mine] scripting.registerContentScripts unavailable; YouTube uses the fallback hook');
    return false;
  }
  try {
    const existing = (await scripting.getRegisteredContentScripts?.({ ids: [YT_HOOK_ID] })) ?? [];
    if (existing.some((s) => s.id === YT_HOOK_ID)) return true;
    await scripting.registerContentScripts([{
      id: YT_HOOK_ID,
      matches: ['*://*.youtube.com/*'],
      js: ['youtube-main-world.js'],
      runAt: 'document_start',
      allFrames: true,
      world: 'MAIN',
    }]);
    return true;
  } catch (e) {
    console.warn('[kotoba-mine] could not register the YouTube main-world hook', e);
    return false;
  }
}
