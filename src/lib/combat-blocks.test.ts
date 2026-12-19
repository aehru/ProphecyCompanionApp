import { describe, expect, it } from 'vitest';

import { defaultCombatBlocks, parseCombatBlocks } from '@/lib/combat-blocks';

describe('combat blocks', () => {
  it('hides Magie only for a character with no spell and no réserve', () => {
    expect(defaultCombatBlocks({ knownSpells: 0, reserveMax: 0 }).magic).toBe(false);
    expect(defaultCombatBlocks({ knownSpells: 0, reserveMax: 3 }).magic).toBe(true);
    expect(defaultCombatBlocks({ knownSpells: 2, reserveMax: 0 }).magic).toBe(true);
    expect(defaultCombatBlocks({ knownSpells: 0, reserveMax: 0 }).weapons).toBe(true);
  });

  it('lays a stored choice over the defaults, ignoring junk', () => {
    const d = defaultCombatBlocks({ knownSpells: 0, reserveMax: 0 });
    const parsed = parseCombatBlocks('{"magic":true,"weapons":false,"bogus":true,"skills":"no"}', d);
    expect(parsed.magic).toBe(true);
    expect(parsed.weapons).toBe(false);
    expect(parsed.skills).toBe(true);
    expect('bogus' in parsed).toBe(false);
    expect(parseCombatBlocks('not json', d)).toEqual(d);
    expect(parseCombatBlocks(null, d)).toEqual(d);
  });
});
