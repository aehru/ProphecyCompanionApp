// A weapon's damage once its attack has landed. The formula's fixed part
// resolves as the card already prints it (lib/formula, damage modifier
// included); what this adds is the dice the formula names (« +1D10 ») and the
// rulebook's implicit bonus of **one D10 per NR** of the attack. The defender's
// NR cancels those NR dice one for one — never the formula's own dice, never its
// fixed part, and never below zero.

import { computeFormula, type FormulaVars, formulaTermLabel, parseFormula } from '@/lib/formula';
import { DIE_SIDES } from '@/lib/roll';

export interface DamagePlan {
  /** The formula's resolved number, or null when the formula is empty or does not parse. */
  fixed: number | null;
  /** Sides of each die the formula itself throws, in source order. */
  formulaDice: number[];
  /** How many D10 the net NR adds. */
  nrDice: number;
  /** Non-dice terms a resolver declined (a carac with no value) — printed, never counted. */
  unresolved: string[];
}

export function damagePlan(
  formula: string,
  vars: FormulaVars,
  attackNr: number,
  defenseNr: number,
): DamagePlan {
  const nrDice = Math.max(0, attackNr - Math.max(0, defenseNr));
  const parsed = formula.trim() === '' ? null : parseFormula(formula);
  if (!parsed?.ok) return { fixed: null, formulaDice: [], nrDice, unresolved: [] };
  const { total, symbolic } = computeFormula(parsed.formula, vars);
  const formulaDice: number[] = [];
  const unresolved: string[] = [];
  for (const t of symbolic) {
    if (t.kind === 'dice') for (let i = 0; i < t.count; i++) formulaDice.push(t.sides);
    else unresolved.push(formulaTermLabel(t));
  }
  return { fixed: total, formulaDice, nrDice, unresolved };
}

/** Every die to throw, formula dice first then the NR D10s — the order the dialog shows them in. */
export function damageDiceSides(plan: DamagePlan): number[] {
  return [...plan.formulaDice, ...Array.from({ length: plan.nrDice }, () => DIE_SIDES)];
}
