import { eq } from 'drizzle-orm';

import { SPHERES } from '@/constants/prophecy';
import { type Executor, transaction } from '@/db/client';
import { actualState, enchants, magicReserves, type NewActualState } from '@/db/schema';
import { createEffect } from '@/repositories/effects';
import { logWrite } from '@/repositories/log';

/**
 * One effect a cast or a trigger starts, as its dialog resolved it. `target` /
 * `value` come from the source's modifiers (lib/cast `effectDrafts`); omitted,
 * the effect only lasts — a +0 on every roll, edited later from Effets actifs.
 */
export type CastEffect = {
  label: string;
  durationUnit: string;
  durationRemaining: number;
  target?: string;
  value?: number;
};

/**
 * Take `amount` from one pool (see lib/cast `CastPool.key`), never below 0: the
 * dialog splits the coût so no part exceeds its pool (lib/cast `splitCost`), and
 * a negative réserve is not a state the sheet can display.
 */
async function spend(characterId: number, pool: string, amount: number, x: Executor) {
  if (pool.startsWith('object:')) {
    const id = Number(pool.slice('object:'.length));
    const [row] = await x.select().from(magicReserves).where(eq(magicReserves.id, id));
    if (!row || row.characterId !== characterId) throw new Error(`Unknown reserve object ${id}`);
    await x
      .update(magicReserves)
      .set({ current: Math.max(0, row.current - amount) })
      .where(eq(magicReserves.id, id));
    return;
  }
  // Only a real sphère key builds a column name: `sphere:maitrise` would
  // otherwise land on maitriseCurrent, a pool that is not magic at all.
  const sphere = pool.startsWith('sphere:') ? pool.slice('sphere:'.length) : null;
  const column =
    pool === 'reserve'
      ? 'reserveMagiqueCurrent'
      : sphere && SPHERES.some((s) => s.key === sphere)
        ? `${sphere}Current`
        : null;
  const [state] = await x.select().from(actualState).where(eq(actualState.characterId, characterId));
  const current = column && state ? (state as Record<string, unknown>)[column] : undefined;
  if (typeof current !== 'number') throw new Error(`Unknown pool ${pool}`);
  await x
    .update(actualState)
    .set({ [column as string]: Math.max(0, current - amount) } as Partial<NewActualState>)
    .where(eq(actualState.characterId, characterId));
}

/**
 * « Lancer le sort »: pay the coût and/or start the effect, in ONE transaction —
 * a cast that took the puces but lost the effect (or the reverse) is a state
 * nobody could fix from the sheet. Both halves are optional; the dialog's boxes
 * start unticked and nothing happens unless the player asks for it.
 */
export async function castSpell(
  characterId: number,
  spellId: number,
  opts: { nr: number | null; pay?: { pool: string; amount: number }[]; effects?: CastEffect[] },
) {
  await transaction(async (tx) => {
    // A coût split over several pools is still one payment: all parts or none.
    for (const part of opts.pay ?? []) {
      if (part.amount > 0) await spend(characterId, part.pool, part.amount, tx);
    }
    for (const e of opts.effects ?? []) await createEffect(characterId, { spellId, nr: opts.nr, ...e }, tx);
  });
  logWrite('spells', 'update', { characterId, spellId, phase: 'cast' });
}

/**
 * « Déclencher »: one charge and/or the effect, same all-or-nothing rule. The
 * effect carries no NR: an enchant's is derived from its own stored roll
 * (lib/enchant-score), never copied.
 */
export async function triggerEnchant(
  characterId: number,
  enchantId: number,
  opts: { useCharge: boolean; effects?: CastEffect[] },
) {
  await transaction(async (tx) => {
    if (opts.useCharge) {
      const [row] = await tx.select().from(enchants).where(eq(enchants.id, enchantId));
      if (!row) throw new Error(`Unknown enchant ${enchantId}`);
      await tx
        .update(enchants)
        .set({ usesCurrent: Math.max(0, row.usesCurrent - 1) })
        .where(eq(enchants.id, enchantId));
    }
    for (const e of opts.effects ?? []) await createEffect(characterId, { enchantId, ...e }, tx);
  });
  logWrite('enchants', 'update', { characterId, enchantId, phase: 'trigger' });
}
