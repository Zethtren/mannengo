import { describe, it, expect, vi, afterEach } from 'vitest';
import { anki } from '../../src/anki/client';
import { UserFacingError } from '../../src/shared/types';

const extension = (permissions: string[], reply?: unknown) => {
  const sendNativeMessage = vi.fn(async () => reply);
  vi.stubGlobal('browser', { runtime: { getManifest: () => ({ permissions }), sendNativeMessage } });
  return sendNativeMessage;
};
afterEach(() => vi.unstubAllGlobals());

describe('anki inside the iPhone app (which has the nativeMessaging permission)', () => {
  it('asks the app instead of AnkiConnect, with the same message', async () => {
    const native = extension(['storage', 'nativeMessaging'], { result: 7, error: null });
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await anki<number>('http://127.0.0.1:8765', 'addNote', { note: 1 })).toBe(7);
    expect(native).toHaveBeenCalledWith('com.zeth.mannengo', { action: 'addNote', version: 6, params: { note: 1 } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows the app's own errors", async () => {
    extension(['nativeMessaging'], { result: null, error: 'No decks yet' });
    const e = await anki<string[]>('x', 'deckNames').catch((x: UserFacingError) => x) as UserFacingError;
    expect(e).toBeInstanceOf(UserFacingError);
    expect(e.message).toBe('No decks yet');
  });

  it('keeps using AnkiConnect on the Mac', async () => {
    const native = extension(['storage'], {});
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ result: 6, error: null }) })));
    expect(await anki<number>('http://x', 'version')).toBe(6);
    expect(native).not.toHaveBeenCalled();
  });
});
