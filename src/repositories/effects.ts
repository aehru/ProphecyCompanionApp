import { and, asc, eq, gt, inArray, like, sql } from 'drizzle-orm';

import { db, transaction, type Executor } from '@/db/client';
import { effects, type NewEffect } from '@/db/schema';
import type { GearKind } from '@/lib/gear-bonus';
import { logWrite } from '@/repositories/log';

/** Live query for a character's temporary effects (use with useLiveQuery). */
export function effectsQuery(characterId: number) {
  return db
    .select()
    .from(effects)
    .where(eq(effects.characterId, characterId))
    .orderBy(asc(effects.createdAt));
}

/** Live query for a single effect by id (use with useLiveQuery in the editor). */
export function effectQuery(id: number) {
  return db.select().from(effects).where(eq(effects.id, id));
}

/**
 * At most one source link per row: an effect comes from an item, a spell, an
 * enchant, or nowhere. Only the patch is checked — every writer sets a source
 * once, at creation, and nothing re-points it.
 */
function assertOneSource(data: Partial<NewEffect>) {
  const sources = [data.itemId, data.spellId, data.enchantId].filter((v) => v != null);
  if (sources.length > 1) throw new Error('An effect has at most one source');
}

/** Add an effect. New effects start un-expired. */
export async function createEffect(characterId: number, data: Partial<NewEffect> = {}, x: Executor = db) {
  assertOneSource(data);
  const [row] = await x
    .insert(effects)
    // The duration it starts with is its total, unless the caller says otherwise.
    .values({ characterId, expired: false, durationTotal: data.durationRemaining, ...data })
    .returning();
  logWrite('effects', 'insert', { characterId, effectId: row?.id });
  return row;
}

export async function updateEffect(id: number, data: Partial<NewEffect>) {
  assertOneSource(data);
  // A renew past the old total grows it; a label edit (the dialog always
  // resends the duration) or a manual shortening leaves it, so « 2 / 3 » stays
  // true. The tick never comes through here.
  const total =
    data.durationRemaining != null && data.durationTotal === undefined
      ? { durationTotal: sql<number>`max(coalesce(${effects.durationTotal}, 0), ${data.durationRemaining})` }
      : {};
  await db.update(effects).set({ ...data, ...total }).where(eq(effects.id, id));
  logWrite('effects', 'update', { effectId: id }, data);
}

export async function deleteEffect(id: number) {
  await db.delete(effects).where(eq(effects.id, id));
  logWrite('effects', 'delete', { effectId: id });
}

/** Purge the temporary bonuses on a weapon or shield being deleted: no FK reaches them. */
export async function deleteGearEffects(kind: GearKind, id: number, x: Executor = db) {
  await x.delete(effects).where(like(effects.target, `${kind}:${id}:%`));
}

/**
 * Unlink the effects a spell or enchant being deleted produced: they keep
 * running as manual effects. The schema says `on delete set null`, but drizzle's
 * SQLite `ADD COLUMN` drops the action (0046), leaving NO ACTION — so without
 * this the delete itself would fail on a referenced row. Run it in the delete's
 * transaction.
 */
export async function detachEffects(
  source: 'spellId' | 'enchantId',
  ids: number | readonly number[],
  x: Executor = db,
) {
  const list = typeof ids === 'number' ? [ids] : ids;
  if (list.length === 0) return;
  await x.update(effects).set({ [source]: null }).where(inArray(effects[source], [...list]));
}

/**
 * Advance time by one tick of a single unit: decrement `durationRemaining` for
 * the character's active effects of that unit, then mark any that hit 0 as
 * expired. Effects of other units are untouched.
 */
export async function tickUnit(characterId: number, unit: string) {
  await transaction(async (tx) => {
    await tx
      .update(effects)
      .set({ durationRemaining: sql`${effects.durationRemaining} - 1` })
      .where(
        and(
          eq(effects.characterId, characterId),
          eq(effects.durationUnit, unit),
          eq(effects.expired, false),
          gt(effects.durationRemaining, 0),
        ),
      );
    await tx
      .update(effects)
      .set({ expired: true })
      .where(
        and(
          eq(effects.characterId, characterId),
          eq(effects.durationUnit, unit),
          eq(effects.expired, false),
          sql`${effects.durationRemaining} <= 0`,
        ),
      );
  });
  logWrite('effects', 'update', { characterId, unit, phase: 'tick' });
}
