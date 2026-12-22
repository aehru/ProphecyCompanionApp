// Turning on foreign keys, which SQLite leaves OFF on every new connection.
//
// Until this ran, no `on delete cascade` in the schema ever fired: deleting a
// character left its compétences, notes and gear behind, invisible but still in
// the file and in every backup of it. So the sweep below comes first, clearing
// what earlier deletions left, and enforcement takes over from there.
//
// AFTER the migrations, never before. Drizzle rebuilds a table as create / copy /
// drop / rename, and with foreign keys on that `DROP TABLE` cascades into every
// child row. The generated `PRAGMA foreign_keys=OFF` does not protect against it:
// SQLite ignores the pragma inside a transaction, which is where the migrator
// runs it. `connection()` therefore opens with them off.

import { and, isNotNull, notInArray, sql } from 'drizzle-orm';

import { db, transaction } from './client';
import {
  actualState,
  armor,
  campaigns,
  campaignShares,
  characters,
  effects,
  enchants,
  favorites,
  gmNotes,
  items,
  magicReserves,
  privileges,
  shields,
  skills,
  spells,
  traits,
  weapons,
  xpAwards,
} from './schema';

const CHARACTER_CHILDREN = [
  actualState,
  skills,
  armor,
  weapons,
  shields,
  items,
  spells,
  enchants,
  magicReserves,
  traits,
  privileges,
  effects,
  favorites,
  xpAwards,
  campaignShares,
] as const;

/** Apply, to rows orphaned while foreign keys were off, what the schema meant to happen. */
async function sweepOrphans(): Promise<void> {
  await transaction(async (tx) => {
    const characterIds = tx.select({ id: characters.id }).from(characters);
    for (const t of CHARACTER_CHILDREN) {
      await tx.delete(t).where(notInArray(t.characterId, characterIds));
    }
    const campaignIds = tx.select({ id: campaigns.id }).from(campaigns);
    for (const t of [campaignShares, gmNotes]) {
      await tx.delete(t).where(notInArray(t.campaignId, campaignIds));
    }

    // An item's bonus goes with the item; what a spell or an enchant started
    // outlives it, unlinked (see `detachEffects`).
    const itemIds = tx.select({ id: items.id }).from(items);
    const spellIds = tx.select({ id: spells.id }).from(spells);
    const enchantIds = tx.select({ id: enchants.id }).from(enchants);
    await tx.delete(effects).where(and(isNotNull(effects.itemId), notInArray(effects.itemId, itemIds)));
    await tx
      .update(effects)
      .set({ spellId: null })
      .where(and(isNotNull(effects.spellId), notInArray(effects.spellId, spellIds)));
    await tx
      .update(effects)
      .set({ enchantId: null })
      .where(and(isNotNull(effects.enchantId), notInArray(effects.enchantId, enchantIds)));
    await tx
      .update(enchants)
      .set({ sourceSpellId: null })
      .where(and(isNotNull(enchants.sourceSpellId), notInArray(enchants.sourceSpellId, spellIds)));
  });
}

/** Clear old orphans, then enforce foreign keys for the rest of the connection's life. */
export async function enforceForeignKeys(): Promise<void> {
  await sweepOrphans();
  // Outside any transaction, where SQLite would silently ignore it.
  await db.run(sql`PRAGMA foreign_keys = ON`);
}
