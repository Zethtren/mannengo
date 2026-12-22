import { describe, it, expect } from 'vitest';
import { vi } from 'vitest';
vi.mock('webextension-polyfill', () => ({ default: { storage: { local: {} } } }));
import { makeBackup, parseBackup } from '../../src/shared/backup';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';

const settings = { ...DEFAULT_SETTINGS, jimakuKey: 'jk-123', deck: 'Mining' };
const store = {
  settings,
  'km:show:crunchyroll:id:GG5:s1': { title: 'Foo', entryId: 7, offset: 1.5, updatedAt: 1 },
  'km:subs:https://jimaku.cc/x.srt': [{ start: 0, end: 1, text: '猫' }], // cache: not exported
  'km:crunchyroll:12': { files: [] },                                  // per-tab state: not exported
};

describe('settings backup', () => {
  it('exports settings and per-show subtitle memory only', () => {
    const b = makeBackup(store, 1000);
    expect(b.format).toBe('mannengo-backup');
    expect(b.settings).toEqual(settings);
    expect(Object.keys(b.shows)).toEqual(['km:show:crunchyroll:id:GG5:s1']);
  });

  it('round-trips through JSON', () => {
    const parsed = parseBackup(JSON.stringify(makeBackup(store)));
    expect(parsed.settings.jimakuKey).toBe('jk-123');
    expect(parsed.settings.deck).toBe('Mining');
    expect(parsed.shows['km:show:crunchyroll:id:GG5:s1']).toMatchObject({ entryId: 7, offset: 1.5 });
  });

  it('imports backups exported under the old name', () => {
    const parsed = parseBackup(JSON.stringify({ ...makeBackup(store), format: 'kotoba-mine-backup' }));
    expect(parsed.settings.jimakuKey).toBe('jk-123');
    expect(Object.keys(parsed.shows)).toEqual(['km:show:crunchyroll:id:GG5:s1']);
  });

  it('rejects files that are not a Mannengo backup', () => {
    expect(() => parseBackup('not json')).toThrow(/not a Mannengo settings file/);
    expect(() => parseBackup(JSON.stringify({ hello: 1 }))).toThrow(/not a Mannengo settings file/);
  });

  it('ignores non-show keys smuggled into shows', () => {
    const evil = { ...makeBackup(store), shows: { settings: { jimakuKey: 'x' }, 'km:show:a': { title: 'A', updatedAt: 1 } } };
    expect(Object.keys(parseBackup(JSON.stringify(evil)).shows)).toEqual(['km:show:a']);
  });
});
