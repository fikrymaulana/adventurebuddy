import { describe, expect, it } from 'vitest';
import { findLeaks, packStrings } from './bundle-leaks.ts';

describe('bundle leak check', () => {
  const pack = {
    strings: {
      en: { short: 'Red', long: 'Walk slowly around the room and find "something" red.' },
    },
  };

  it('collects only strings long enough to identify a pack', () => {
    expect(packStrings(pack)).toEqual(['Walk slowly around the room and find "something" red.']);
    expect(packStrings({})).toEqual([]);
  });

  it('finds pack text in a built file, plain or JSON-escaped', () => {
    const strings = packStrings(pack);
    expect(findLeaks('const a = "Red";', strings)).toEqual([]);
    expect(
      findLeaks('x="Walk slowly around the room and find \\"something\\" red."', strings),
    ).toHaveLength(1);
    expect(
      findLeaks('Walk slowly around the room and find "something" red.', strings),
    ).toHaveLength(1);
  });
});
