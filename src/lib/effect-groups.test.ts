import { describe, expect, it } from 'vitest';

import { PERMANENT_UNIT } from '@/constants/prophecy';

import { effectProgress, effectSource, groupEffects, modifierSummary } from './effect-groups';

let nextId = 1;
const fx = (over: Partial<Parameters<typeof effectSource>[0]> = {}) => ({
  id: nextId++,
  target: 'all',
  value: 0,
  expired: false,
  durationUnit: 'round',
  durationRemaining: 1,
  durationTotal: null,
  itemId: null,
  spellId: null,
  enchantId: null,
  ...over,
});

describe('groupEffects', () => {
  it('splits active rows by source and keeps the expired apart', () => {
    const cast = fx({ spellId: 3 });
    const ench = fx({ enchantId: 2 });
    const ring = fx({ itemId: 1 });
    const manual = fx();
    const dead = fx({ spellId: 3, expired: true });

    const { active, expired } = groupEffects([cast, ench, ring, manual, dead]);

    expect(active.spell).toEqual([cast]);
    expect(active.enchant).toEqual([ench]);
    expect(active.other).toEqual([ring, manual]);
    expect(expired).toEqual([dead]);
  });
});

describe('effectProgress', () => {
  it('is the fraction left of the total', () => {
    expect(effectProgress(fx({ durationRemaining: 2, durationTotal: 3 }))).toBeCloseTo(2 / 3);
  });

  it('draws no bar for permanent, expired or total-less rows', () => {
    expect(effectProgress(fx({ durationUnit: PERMANENT_UNIT, durationTotal: 3 }))).toBeNull();
    expect(effectProgress(fx({ expired: true, durationTotal: 3 }))).toBeNull();
    expect(effectProgress(fx({ durationTotal: null }))).toBeNull();
    expect(effectProgress(fx({ durationTotal: 0 }))).toBeNull();
  });

  it('clamps a remaining past its total', () => {
    expect(effectProgress(fx({ durationRemaining: 5, durationTotal: 3 }))).toBe(1);
  });
});

describe('modifierSummary', () => {
  it('sums per target in first-seen order, skipping expired, zero and cancelled', () => {
    expect(
      modifierSummary([
        fx({ target: 'discretion', value: 5 }),
        fx({ target: 'all', value: -2 }),
        fx({ target: 'discretion', value: 1 }),
        fx({ target: 'force', value: 3, expired: true }),
        fx({ target: 'force', value: 0 }),
        fx({ target: 'vol', value: 2 }),
        fx({ target: 'vol', value: -2 }),
      ]),
    ).toEqual([
      { target: 'discretion', value: 6 },
      { target: 'all', value: -2 },
    ]);
  });
});
