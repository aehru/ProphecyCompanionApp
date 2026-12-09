import { PERMANENT_UNIT } from '@/constants/prophecy';

/**
 * How the « Effets actifs » screen and the Fiche strip read a character's
 * effects: by WHERE each came from. The source is derived from which link
 * column is set (see the `effects` schema) — never stored — so a row whose
 * spell or enchant was deleted simply falls into « Autres ».
 */

type EffectLike = {
  id: number;
  target: string;
  value: number;
  expired: boolean;
  durationUnit: string;
  durationRemaining: number;
  durationTotal: number | null;
  itemId: number | null;
  spellId: number | null;
  enchantId: number | null;
};

export type EffectSource = 'spell' | 'enchant' | 'other';

/** Items and hand-made effects share « Autres »: both are one-line rows. */
export function effectSource(e: EffectLike): EffectSource {
  if (e.spellId != null) return 'spell';
  if (e.enchantId != null) return 'enchant';
  return 'other';
}

/** Display order on the screen: what was just cast first, the old rest last. */
export const EFFECT_SOURCE_ORDER: EffectSource[] = ['spell', 'enchant', 'other'];

export function groupEffects<T extends EffectLike>(effects: readonly T[]) {
  const active: Record<EffectSource, T[]> = { spell: [], enchant: [], other: [] };
  const expired: T[] = [];
  for (const e of effects) {
    if (e.expired) expired.push(e);
    else active[effectSource(e)].push(e);
  }
  return { active, expired };
}

/**
 * The fraction of an effect still to run, for its progress bar — or null when
 * there is no bar to draw: permanent, already expired, or a row older than
 * `durationTotal` (or with a total of 0). Clamped, since a hand-edited
 * remaining can exceed a total the dialog never raised.
 */
export function effectProgress(e: EffectLike): number | null {
  if (e.expired || e.durationUnit === PERMANENT_UNIT) return null;
  if (!e.durationTotal || e.durationTotal <= 0) return null;
  return Math.min(1, Math.max(0, e.durationRemaining / e.durationTotal));
}

/**
 * « Ce qui modifie tes jets »: the active, non-zero values summed per target,
 * in the order each target first appears. A sum and not a list of rows because
 * that is what a roll reads — two +1 on Discrétion are one +2 at the table.
 * Targets that sum back to 0 are dropped for the same reason.
 */
export function modifierSummary(effects: readonly EffectLike[]): { target: string; value: number }[] {
  const sums = new Map<string, number>();
  for (const e of effects) {
    if (e.expired || e.value === 0) continue;
    sums.set(e.target, (sums.get(e.target) ?? 0) + e.value);
  }
  return [...sums].filter(([, v]) => v !== 0).map(([target, value]) => ({ target, value }));
}
