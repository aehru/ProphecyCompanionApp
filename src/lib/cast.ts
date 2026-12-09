// What « Lancer le sort » and « Déclencher » need to decide, kept pure.
//
// Both flows end the same way — maybe pay something, maybe start an effect —
// and both need the same two answers: which pools could pay the coût, and what
// a durée formula comes to once the NR is known. The writes themselves live in
// repositories/cast.ts.

import { SPHERE_LABEL } from '@/constants/prophecy';
import { type FormulaVars, spellFormulaResult } from '@/lib/formula';

/**
 * A durée formula resolved to a whole number of units, or null when it cannot
 * be: empty, still symbolic (a dé, a variable nobody answered), or not a
 * positive integer. Null is what keeps the « Créer l'effet » box off — an
 * effect started from a guessed duration would tick down a wrong number.
 */
export function resolvedDuration(raw: string | null | undefined, vars: FormulaVars): number | null {
  const text = spellFormulaResult(raw, vars);
  if (text == null || !/^\d+$/.test(text.trim())) return null;
  const n = Number(text);
  return n > 0 ? n : null;
}

/**
 * Where a coût can be taken from, as the dialog offers it. `key` is what the
 * writer understands: `reserve`, `sphere:<sphereKey>` or `object:<id>`.
 */
export type CastPool = { key: string; label: string; available: number };

/**
 * The pools that exist for this caster, in the order the dialog offers them:
 * the spell's own sphère first (the usual payer), then the global réserve,
 * then each reserve object. A pool with no maximum is not one the character
 * has, so it is left out; an EMPTY pool stays — the player sees it is dry.
 *
 * Which one pays is the player's call, every time: the rulebook question
 * (ROADMAP « which pool the coût comes from ») is not settled by the app.
 */
export function castPools(
  sheet: Record<string, number>,
  state: Record<string, number>,
  reserves: readonly { id: number; nom: string; max: number; current: number }[],
  sphere: string,
): CastPool[] {
  const pools: CastPool[] = [];
  if ((sheet[`${sphere}Max`] ?? 0) > 0) {
    pools.push({
      key: `sphere:${sphere}`,
      label: SPHERE_LABEL[sphere] ?? sphere,
      available: state[`${sphere}Current`] ?? 0,
    });
  }
  if ((sheet.reserveMagiqueMax ?? 0) > 0) {
    pools.push({ key: 'reserve', label: 'Réserve', available: state.reserveMagiqueCurrent ?? 0 });
  }
  for (const r of reserves) {
    if (r.max > 0) {
      pools.push({ key: `object:${r.id}`, label: r.nom.trim() || 'Réserve sans nom', available: r.current });
    }
  }
  return pools;
}
