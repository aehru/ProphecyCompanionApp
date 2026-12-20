import { describe, expect, it } from 'vitest';

import { damageDiceSides, damagePlan } from '@/lib/weapon-damage';

const vars = { carac: (k: string) => (k === 'force' ? 4 : null) };

describe('damagePlan', () => {
  it('resolves the fixed part and adds one D10 per NR', () => {
    const plan = damagePlan('FOR x2 +3 +1D10', vars, 2, 0);
    expect(plan.fixed).toBe(11);
    expect(plan.formulaDice).toEqual([10]);
    expect(plan.nrDice).toBe(2);
    expect(damageDiceSides(plan)).toEqual([10, 10, 10]);
  });

  it('lets the defender cancel NR dice only, never below zero', () => {
    expect(damagePlan('FOR +1D10', vars, 3, 1).nrDice).toBe(2);
    const cancelled = damagePlan('FOR +1D10', vars, 1, 4);
    expect(cancelled.nrDice).toBe(0);
    expect(cancelled.formulaDice).toEqual([10]);
  });

  it('keeps an unparseable formula out of the sum but still adds NR dice', () => {
    const plan = damagePlan('selon la cible', vars, 1, 0);
    expect(plan.fixed).toBeNull();
    expect(damageDiceSides(plan)).toEqual([10]);
  });

  it('reports a declined carac instead of counting it as zero', () => {
    expect(damagePlan('RES +2', vars, 0, 0)).toMatchObject({ fixed: 2, unresolved: ['RES'] });
  });
});
