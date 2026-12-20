import { describe, it, expect, vi } from 'vitest';
import { registerYoutubeHook, YT_HOOK_ID } from '../../src/background/youtubeHook';

describe('registerYoutubeHook', () => {
  it('registers the hook in the MAIN world at document_start', async () => {
    const registerContentScripts = vi.fn(async () => {});
    expect(await registerYoutubeHook({ getRegisteredContentScripts: async () => [], registerContentScripts })).toBe(true);
    expect(registerContentScripts).toHaveBeenCalledWith([expect.objectContaining({ id: YT_HOOK_ID, world: 'MAIN', runAt: 'document_start', js: ['youtube-main-world.js'] })]);
  });
  it('does not register twice', async () => {
    const registerContentScripts = vi.fn(async () => {});
    await registerYoutubeHook({ getRegisteredContentScripts: async () => [{ id: YT_HOOK_ID }], registerContentScripts });
    expect(registerContentScripts).not.toHaveBeenCalled();
  });
  it('never throws when unsupported or rejected', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await registerYoutubeHook(undefined)).toBe(false);
    expect(await registerYoutubeHook({ registerContentScripts: async () => { throw new Error('world unsupported'); } })).toBe(false);
  });
});
