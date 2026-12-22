import { desc, eq, inArray, isNull } from 'drizzle-orm';

import { SPHERES } from '@/constants/prophecy';
import { db, transaction, type Executor } from '@/db/client';
import {
  actualState,
  characters,
  type Character,
  type NewActualState,
  type NewCharacter,
} from '@/db/schema';
import { markDie, type DieUse } from '@/lib/action-cumul';
import { initiativeDiceCount, rollInitiative } from '@/lib/dice';
import { deleteCharacterMedia, deleteMedia, type MediaSlot } from '@/lib/media';
import { newUuid } from '@/lib/uuid';
import { updateActualState } from '@/repositories/actual-state';
import { publishedShares, unshareManyFromServer } from '@/repositories/campaign-purge';
import { logWrite } from '@/repositories/log';

/**
 * Give a portable uuid to any character that predates the `uuid` column (the
 * migration adds it nullable; see schema.ts). Idempotent — only touches NULL
 * rows — so it's safe to run on every launch after migrations succeed.
 */
export async function backfillCharacterUuids(): Promise<void> {
  const rows = await db.select({ id: characters.id }).from(characters).where(isNull(characters.uuid));
  if (rows.length === 0) return;
  // One transaction rather than N queued statements: this runs on every launch
  // right after the migrations, and a half-backfilled roster would leave some
  // characters without a campaign identity until the next start.
  await transaction(async (tx) => {
    for (const r of rows) {
      await tx.update(characters).set({ uuid: newUuid() }).where(eq(characters.id, r.id));
    }
  });
  logWrite('characters', 'update', { count: rows.length, phase: 'uuid-backfill' });
}

/** Magic pools whose current value should follow their max when the max changes. */
const MAGIC_MAX_TO_CURRENT: [string, string][] = [
  ['reserveMagiqueMax', 'reserveMagiqueCurrent'],
  ...SPHERES.map((s) => [`${s.key}Max`, `${s.key}Current`] as [string, string]),
];

/**
 * Live query for the character list, newest first. Use with useLiveQuery.
 *
 * Deliberately a narrow projection rather than `select()`. On web an
 * illustration IS its bytes — media/web stores a base64 data URL in the column —
 * so selecting the whole row would drag every portrait, biography and note
 * through the driver on every refetch, and `useLiveQuery` refetches on every
 * write to the table. These seven columns are the union of what the list rows
 * and the campaign pickers actually read.
 */
export function charactersListQuery() {
  return db
    .select({
      id: characters.id,
      nom: characters.nom,
      concept: characters.concept,
      caste: characters.caste,
      avatarPath: characters.avatarPath,
      kind: characters.kind,
      uuid: characters.uuid,
    })
    .from(characters)
    .orderBy(desc(characters.updatedAt));
}

/** Live query for one character by local id. Use with useLiveQuery. */
export function characterQuery(id: number) {
  return db.select().from(characters).where(eq(characters.id, id)).limit(1);
}

/**
 * Live query for one character by portable uuid. This is the bridge from a
 * campaign roster entry (whose `charId` IS the uuid) back to the local row —
 * the roster itself carries only the read-only projection.
 */
export function characterByUuidQuery(uuid: string) {
  return db.select().from(characters).where(eq(characters.uuid, uuid)).limit(1);
}

/**
 * Roll initiative for several characters at once — the GM opening a fight for
 * their whole side rather than tapping through each PNJ.
 *
 * Keyed by uuid because the caller holds roster entries. A character with no
 * die in play is skipped rather than given an empty roll, so the count returned
 * is how many actually rolled — and "in play" means the sheet's `initiativeMax`
 * PLUS the temporary `initiativeBonusDice`, hence the join: a PNJ fighting with
 * two weapons must roll its extra die here too, not only on the Fiche.
 */
export async function rollInitiativeFor(charUuids: readonly string[]): Promise<number> {
  if (charUuids.length === 0) return 0;
  const rows = await db
    .select({
      id: characters.id,
      max: characters.initiativeMax,
      bonus: actualState.initiativeBonusDice,
      icons: actualState.initiativeDiceIcons,
    })
    .from(characters)
    // Left join: a character whose state row doesn't exist yet still rolls its
    // sheet dice (bonus reads as null → 0).
    .leftJoin(actualState, eq(actualState.characterId, characters.id))
    .where(inArray(characters.uuid, [...charUuids]));
  // One transaction for the whole side: the GM opening a fight expects every
  // PNJ to have rolled or none to have, not a turn order half of which is last
  // fight's numbers.
  let rolled = 0;
  await transaction(async (tx) => {
    for (const row of rows) {
      const dice = initiativeDiceCount(row.max ?? 0, row.bonus ?? 0);
      if (dice <= 0) continue;
      // Marks ride along with their own roll, exactly as on the Fiche — a bulk
      // roll must not shuffle which die is the PNJ's off hand.
      const { values, icons, usage } = rollInitiative(dice, [], row.icons ?? [], []);
      // A roll is a new turn: every die unspent again.
      await updateActualState(
        row.id,
        { initiativeValues: values, initiativeDiceIcons: icons, initiativeUsage: usage },
        tx,
      );
      rolled++;
    }
  });
  logWrite('actual_state', 'update', { count: rolled, phase: 'roll-initiative' });
  return rolled;
}

/**
 * Spend (or free, with `use: null`) one initiative die of a character held on
 * this device — the GM marking a PNJ's action from the turn order, which holds
 * a roster entry (uuid) rather than the row the Fiche's writers close over.
 */
export async function markInitiativeDie(
  charUuid: string,
  index: number,
  use: DieUse | null,
  at: number,
): Promise<void> {
  const [row] = await db
    .select({ id: characters.id, values: actualState.initiativeValues, usage: actualState.initiativeUsage })
    .from(characters)
    .innerJoin(actualState, eq(actualState.characterId, characters.id))
    .where(eq(characters.uuid, charUuid))
    .limit(1);
  if (!row) return;
  await updateActualState(row.id, {
    initiativeUsage: markDie(row.usage, row.values.length, index, use, at),
  });
}

export async function getCharacter(id: number, x: Executor = db) {
  const rows = await x.select().from(characters).where(eq(characters.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function createCharacter(data: Partial<NewCharacter>) {
  const now = new Date();
  // Magic reserve defaults to Volonté when the form left it blank (rulebook);
  // an explicit form value wins. Never re-syncs if Volonté later changes.
  const reserve = data.reserveMagiqueMax || data.volonte || 0;
  // Both rows or neither: the sheet/state split is 1:1 by construction, and a
  // `characters` row whose `actual_state` never landed is a character with no
  // wounds, no pools and no initiative — a shape nothing else in the app expects.
  const row = await transaction(async (tx) => {
    const created = await tx
      .insert(characters)
      .values({ ...data, reserveMagiqueMax: reserve, createdAt: now, updatedAt: now })
      .returning()
      .get();
    // Spheres start full (current = max), matching the reserve/resource pools.
    const rowRec = created as unknown as Record<string, number>;
    const sphereCurrents = Object.fromEntries(
      SPHERES.map((s) => [`${s.key}Current`, rowRec[`${s.key}Max`] ?? 0]),
    ) as Partial<NewActualState>;
    // Every character gets a matching state row. Pools start full so a fresh
    // character isn't created empty.
    await tx.insert(actualState).values({
      characterId: created.id,
      maitriseCurrent: created.maitriseMax,
      chanceCurrent: created.chanceMax,
      reserveMagiqueCurrent: created.reserveMagiqueMax,
      ...sphereCurrents,
    });
    return created;
  });
  logWrite('characters', 'insert', { characterId: row.id, uuid: row.uuid ?? undefined, kind: row.kind });
  return row;
}

/**
 * Update the sheet, and top up any magic pool whose maximum just became known.
 *
 * Read-modify-write across two tables, so it runs in a transaction: the "was it
 * 0 before?" decision is only correct against the row this same unit of work is
 * about to overwrite, and a concurrent edit landing between the read and the
 * write would make it answer about a value nobody has any more.
 *
 * `x` is for a caller that already holds a transaction (`spawnNpc`) — passing it
 * joins that one instead of opening a second, which would deadlock. See
 * `transaction()` in db/client.
 */
// Return type spelled out: the function references itself (the no-executor case
// re-enters through `transaction`), which TypeScript cannot infer through.
export async function updateCharacter(
  id: number,
  data: Partial<NewCharacter>,
  x?: Executor,
): Promise<Character> {
  if (!x) return transaction((tx) => updateCharacter(id, data, tx));

  // Read the previous maxes first so we can fill a pool that just became known.
  const prev = await getCharacter(id, x);
  const [row] = await x
    .update(characters)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(characters.id, id))
    .returning();

  const prevRec = prev as unknown as Record<string, number> | null;
  const dataRec = data as Record<string, number>;
  const currentPatch: Record<string, number> = {};
  for (const [maxKey, curKey] of MAGIC_MAX_TO_CURRENT) {
    if (!(maxKey in dataRec)) continue;
    const prevMax = prevRec?.[maxKey] ?? 0;
    const nextMax = dataRec[maxKey] ?? 0;
    // Only fill when a pool first becomes known (0 → >0). Adjusting an already
    // known max leaves the current bullets where the player left them.
    if (prevMax === 0 && nextMax > 0) currentPatch[curKey] = nextMax;
  }
  if (Object.keys(currentPatch).length > 0) {
    await updateActualState(id, currentPatch as Partial<NewActualState>, x);
  }
  logWrite('characters', 'update', { characterId: id }, data);
  return row;
}

/**
 * Set (or clear, with null) a character's avatar/portrait. Deletes the file
 * previously held in that slot so replacing an image doesn't orphan it.
 */
export async function setCharacterMedia(id: number, slot: MediaSlot, path: string | null) {
  const column = slot === 'avatar' ? 'avatarPath' : 'portraitPath';
  const prev = await getCharacter(id);
  const oldPath = prev?.[column] ?? null;
  await db
    .update(characters)
    .set({ [column]: path, updatedAt: new Date() })
    .where(eq(characters.id, id));
  if (oldPath && oldPath !== path) deleteMedia(oldPath);
  // The path itself is a filename derived from the id, but never worth logging.
  logWrite('characters', 'update', { characterId: id, slot, ok: path != null }, { [column]: path });
}

export function deleteCharacter(id: number) {
  return deleteCharacters([id]);
}

/**
 * Delete characters: the rows in one statement, whose foreign keys take the child
 * tables, then what SQLite can't reach, namely the media folders and the
 * projections a campaign server still holds.
 *
 * The purge is best effort and not awaited: the local delete is done, and an
 * unreachable server must not keep the user waiting. While a campaign is live its
 * broadcaster sends the same `unshare`; the server ignores the second one.
 */
export async function deleteCharacters(ids: readonly number[]) {
  if (ids.length === 0) return;
  const published = await publishedShares(ids);
  await db.delete(characters).where(inArray(characters.id, [...ids]));
  for (const id of ids) deleteCharacterMedia(id);
  for (const { campaign, charUuids } of published) {
    unshareManyFromServer(campaign, charUuids).catch(() => {});
  }
  // One line however many: this is what explains "my characters disappeared".
  logWrite('characters', 'delete', { ids: [...ids], count: ids.length });
}
