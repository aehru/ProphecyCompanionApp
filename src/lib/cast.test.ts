import { describe, expect, it } from 'vitest';

import { castPools, choiceOptions, effectDrafts, resolvedDuration, splitCost } from './cast';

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

describe('splitCost', () => {
  const pools = [
    { key: 'sphere:sphereFeu', label: 'Feu', available: 3 },
    { key: 'reserve', label: 'Réserve', available: 0 },
    { key: 'object:3', label: 'Gemme', available: 4 },
  ];

  it('takes from the picked pools in pick order, each up to what it holds', () => {
    expect(splitCost(pools, ['object:3', 'sphere:sphereFeu'], 5)).toEqual({
      parts: [
        { pool: 'object:3', label: 'Gemme', amount: 4 },
        { pool: 'sphere:sphereFeu', label: 'Feu', amount: 1 },
      ],
      missing: 0,
    });
  });

  it('stops once paid, and skips a dry pool', () => {
    expect(splitCost(pools, ['reserve', 'sphere:sphereFeu', 'object:3'], 2)).toEqual({
      parts: [{ pool: 'sphere:sphereFeu', label: 'Feu', amount: 2 }],
      missing: 0,
    });
  });

  it('reports what no picked pool could cover', () => {
    expect(splitCost(pools, ['sphere:sphereFeu'], 5)).toEqual({
      parts: [{ pool: 'sphere:sphereFeu', label: 'Feu', amount: 3 }],
      missing: 2,
    });
    expect(splitCost(pools, [], 5)).toEqual({ parts: [], missing: 5 });
  });
});

describe('effectDrafts', () => {
  it('resolves each modifier against the cast, and lets a choice wait for the player', () => {
    expect(effectDrafts('competence:Discrétion=+5 ; all=1+NR ; attribut:?=+1', { nr: 2 })).toEqual([
      { target: 'skill:Discrétion', among: null, value: 5, condition: null, problem: null },
      { target: 'all', among: null, value: 3, condition: null, problem: null },
      { target: null, among: 'attribut', value: 1, condition: null, problem: null },
    ]);
  });

  it('skips what it cannot apply, saying why', () => {
    const [mul, symbolic, gear] = effectDrafts('physique=x3 ; all=1+NR ; objet:degats=+5', {});
    expect(mul.problem).toMatch(/multiplicateur/);
    expect(symbolic.problem).toMatch(/non calculable/);
    expect(gear.problem).toMatch(/objet/);
  });

  it('lands an object stat on the enchanted weapon', () => {
    expect(effectDrafts('objet:degats=+5', {}, { kind: 'weapon', id: 7 })[0].target).toBe('weapon:7:damage');
  });

  it('carries the situation note and reads a tendance', () => {
    const [d] = effectDrafts('skill:Esquive=TENDANCE_DRAGON [contre une attaque]', { tendance: () => 4 });
    expect(d).toMatchObject({ value: 4, condition: 'contre une attaque', problem: null });
  });

  it('pre-fills nothing from an empty or broken cell', () => {
    expect(effectDrafts('', {})).toEqual([]);
    expect(effectDrafts('nope', {})).toEqual([]);
  });
});

describe('choiceOptions', () => {
  it('offers the kind asked for', () => {
    expect(choiceOptions('attribut', ['Discrétion']).map((o) => o.key)).toEqual([
      'physique',
      'mental',
      'manuel',
      'social',
    ]);
    expect(choiceOptions('skill', ['Discrétion'])).toEqual([{ key: 'skill:Discrétion', label: 'Discrétion' }]);
    expect(choiceOptions('any', ['Discrétion']).at(-1)).toEqual({ key: 'skill:Discrétion', label: 'Discrétion' });
  });
});
