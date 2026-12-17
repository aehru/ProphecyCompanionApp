// What « Lancer le sort » and « Déclencher » need to decide, kept pure.
//
// Both flows end the same way — maybe pay something, maybe start an effect —
// and both need the same two answers: which pools could pay the coût, and what
// a durée formula comes to once the NR is known. The writes themselves live in
// repositories/cast.ts.

import { ATTRIBUTS, CARACTERISTIQUES, EFFECT_TARGETS, SPHERE_LABEL } from '@/constants/prophecy';
import { computeFormula, type FormulaVars, parseFormula, SPELL_VARIABLES } from '@/lib/formula';
import { gearTarget, type GearKind } from '@/lib/gear-bonus';
import { type ModifierChoice, parseModifiers, resolveModifier } from '@/lib/modifier-grammar';
import { skillTarget } from '@/lib/modifiers';

/**
 * A durée formula resolved to a whole number of units, or null when it cannot
 * be: empty, still symbolic (a dé, a variable nobody answered), or not a
 * positive integer. Null is what keeps the « Créer l'effet » box off — an
 * effect started from a guessed duration would tick down a wrong number.
 */
export function resolvedDuration(raw: string | null | undefined, vars: FormulaVars): number | null {
  const parsed = parseFormula(raw ?? '', SPELL_VARIABLES);
  if (!parsed.ok || parsed.formula.terms.length === 0) return null;
  const { total, symbolic } = computeFormula(parsed.formula, vars);
  return symbolic.length === 0 && Number.isInteger(total) && total > 0 ? total : null;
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
 * Which ones pay is the player's call, every time — several may share the coût
 * ({@link splitCost}): the rulebook question (ROADMAP « which pool the coût
 * comes from ») is not settled by the app.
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

/** One pool's share of a coût: what the writer takes from it. */
export type CostPart = { pool: string; label: string; amount: number };

/**
 * Split a coût over the pools the player picked, IN THE ORDER they picked them:
 * each pays what it holds, up to what is still owed. A dry pool pays nothing and
 * is left out of `parts`. What no picked pool could cover comes back as
 * `missing` — shown as a warning, never blocking the cast: whether a mage may
 * overspend is the table's call, and a shortfall is simply not taken.
 */
export function splitCost(
  pools: readonly CastPool[],
  picked: readonly string[],
  cost: number,
): { parts: CostPart[]; missing: number } {
  const parts: CostPart[] = [];
  let owed = Math.max(0, cost);
  for (const key of picked) {
    const pool = pools.find((p) => p.key === key);
    if (!pool || owed === 0) continue;
    const amount = Math.min(owed, Math.max(0, pool.available));
    if (amount === 0) continue;
    parts.push({ pool: key, label: pool.label, amount });
    owed -= amount;
  }
  return { parts, missing: owed };
}

/**
 * One effect a cast or a trigger would start, read off the source's
 * `modifiers` cell. `target` null with `among` set = the player still has to
 * pick (a `?` in the grammar). `problem` says why the modifier cannot become an
 * effect here — it is then shown and skipped, never approximated.
 */
export type EffectDraft = {
  target: string | null;
  among: ModifierChoice | null;
  value: number;
  /** The modifier's situation note (« en milieu urbain »), null when it always applies. */
  condition: string | null;
  problem: string | null;
};

/**
 * The effects to pre-fill from a `modifiers` cell, resolved against the cast's
 * variables. `gear` is the enchanted object, for `objet:` targets — a cast has
 * none, a trigger on a weapon or shield has one.
 */
export function effectDrafts(
  raw: string | null | undefined,
  vars: FormulaVars,
  gear: { kind: GearKind; id: number } | null = null,
): EffectDraft[] {
  const parsed = parseModifiers(raw, SPELL_VARIABLES);
  // The catalogue never ships a broken cell; a hand-written one just pre-fills nothing.
  if (!parsed.ok) return [];
  return parsed.modifiers.map((m) => {
    const value = resolveModifier(m, vars);
    const base = { target: null, among: null, value: value ?? 0, condition: m.condition ?? null };
    // ponytail: the readers only add for now — a multiplier waits for effects.op (ROADMAP).
    if (m.op === 'mul') return { ...base, problem: 'multiplicateur, pas encore appliqué' };
    if (value == null) return { ...base, problem: 'valeur non calculable' };
    if (m.target.kind === 'gear') {
      return gear
        ? { ...base, target: gearTarget(gear.kind, gear.id, m.target.stat), problem: null }
        : { ...base, problem: 'concerne un objet enchanté' };
    }
    if (m.target.kind === 'choice') return { ...base, among: m.target.among, problem: null };
    return { ...base, target: m.target.key, problem: null };
  });
}

/** What a `?` target offers: the stats of that kind, or the character's skills. */
export function choiceOptions(
  among: ModifierChoice,
  skillNames: readonly string[],
): { key: string; label: string }[] {
  const skills = skillNames.map((n) => ({ key: skillTarget(n), label: n }));
  switch (among) {
    case 'carac':
      return CARACTERISTIQUES.map((c) => ({ key: c.key, label: c.label }));
    case 'attribut':
      return ATTRIBUTS.map((a) => ({ key: a.key, label: a.label }));
    case 'skill':
      return skills;
    default:
      return [...EFFECT_TARGETS, ...skills];
  }
}
