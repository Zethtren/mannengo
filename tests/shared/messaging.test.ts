import { describe, it, expect, vi } from 'vitest';

let listener: ((m: unknown) => unknown) | undefined;
vi.mock('webextension-polyfill', () => ({
  default: { runtime: {
    onMessage: { addListener: (l: (m: unknown) => unknown) => { listener = l; } },
    sendMessage: async (m: unknown) => listener!(m),
  } },
}));

import { send, handle } from '../../src/shared/messaging';
import { UserFacingError } from '../../src/shared/types';

describe('messaging', () => {
  it('round-trips values and rethrows UserFacingError', async () => {
    handle({
      'anki.decks': async () => ['A'],
      'anki.countExisting': async () => { throw new UserFacingError('boom', 'do this'); },
    });
    expect(await send('anki.decks', {})).toEqual(['A']);
    const err = await send('anki.countExisting', { word: 'x' }).catch((e) => e);
    expect(err).toBeInstanceOf(UserFacingError);
    expect(err.message).toBe('boom');
    expect(err.fix).toBe('do this');
    expect(err.action).toBeUndefined();
  });

  it('carries the optional UserFacingError action', async () => {
    handle({ 'anki.decks': async () => { throw new UserFacingError('Choose a deck in Settings', undefined, 'open-settings'); } });
    const err = await send('anki.decks', {}).catch((e) => e);
    expect(err).toBeInstanceOf(UserFacingError);
    expect(err.action).toBe('open-settings');
  });

  it('passes the message sender to handlers (tab.id)', async () => {
    handle({ 'tab.id': async (_p, sender) => sender!.tab!.id! });
    const call = listener as unknown as (m: unknown, s: unknown) => Promise<unknown>;
    expect(await call({ type: 'tab.id', payload: {} }, { tab: { id: 7 } })).toEqual({ ok: true, value: 7 });
  });
});
