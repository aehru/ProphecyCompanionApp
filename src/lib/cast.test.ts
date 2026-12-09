import { describe, expect, it } from 'vitest';

import { castPools, resolvedDuration } from './cast';

describe('resolvedDuration', () => {
  it('resolves a NR formula once the NR is known', () => {
    expect(resolvedDuration('1 + NR', { nr: 2 })).toBe(3);
  });

  it('stays null while anything is symbolic, empty or not positive', () => {
    expect(resolvedDuration('1 + NR', {})).toBeNull();
    expect(resolvedDuration('1D10', { nr: 1 })).toBeNull();
    expect(resolvedDuration('', { nr: 1 })).toBeNull();
    expect(resolvedDuration('0', {})).toBeNull();
  });

  it('reads a constant durée with no NR at all', () => {
    expect(resolvedDuration('3', {})).toBe(3);
  });
});

describe('castPools', () => {
  it('offers the spell sphère first, then the réserve, then the objects', () => {
    const pools = castPools(
      { sphereFeuMax: 6, sphereVentsMax: 4, reserveMagiqueMax: 12 },
      { sphereFeuCurrent: 5, reserveMagiqueCurrent: 0 },
      [
        { id: 3, nom: 'Gemme', max: 3, current: 2 },
        { id: 4, nom: 'Vide', max: 0, current: 0 },
      ],
      'sphereFeu',
    );
    expect(pools.map((p) => [p.key, p.available])).toEqual([
      ['sphere:sphereFeu', 5],
      ['reserve', 0],
      ['object:3', 2],
    ]);
  });

  it('leaves out a sphère the caster does not have', () => {
    expect(castPools({ reserveMagiqueMax: 4 }, {}, [], 'sphereOmbre').map((p) => p.key)).toEqual([
      'reserve',
    ]);
  });
});
