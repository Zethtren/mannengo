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
  });
});
