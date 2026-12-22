// The export/import round trip, against a REAL migrated database.
//
// `lib/character-transfer.test.ts` covers the envelope's pure half (validation,
// import planning, enchant link resolution). This covers the half that talks to
// SQLite: that a bundle assembled from N characters at once carries the same
// rows — in the same ORDER — that a per-character walk produced, because an
// enchant's target travels as a POSITION into its sibling array and a reordered
// export binds it to the wrong sword.

import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { effects as effectsTable, weapons as weaponsTable } from '@/db/schema';
import { createTestDb, type TestDb } from '@/repositories/test-db';

let harness: TestDb;

// The repositories import the app's singleton; hand them the test database
// instead. `vi.mock` is hoisted, so the getters defer to `harness` at call time.
vi.mock('@/db/client', () => ({
  get db() {
    return harness.db;
  },
  transaction: <T,>(body: (tx: unknown) => Promise<T>) => harness.transaction(body),
}));

// Two leaves of the import graph reach React Native (expo-file-system, the
// platform log sink, AsyncStorage) and cannot load under Node. Neither is what
// this file is about: media lives on the filesystem, not in the bundle, and the
// log is write-only here.
vi.mock('@/lib/media', () => ({
  copyMedia: () => null,
  deleteMedia: () => {},
  deleteCharacterMedia: () => {},
}));
vi.mock('@/lib/log', () => ({
  log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
}));

const { createCharacter } = await import('@/repositories/characters');
const { createWeapon, deleteWeapon } = await import('@/repositories/weapons');
const { createEffect } = await import('@/repositories/effects');
const { createItem, updateItem } = await import('@/repositories/items');
const { createSpell } = await import('@/repositories/spells');
const { createEnchant } = await import('@/repositories/enchants');
const { createTrait } = await import('@/repositories/traits');
const { setFavorite } = await import('@/repositories/favorites');
const { createCustomFavor, updateCustomFavor } = await import('@/repositories/custom-favors');
const { createCustomManoeuvre } = await import('@/repositories/custom-manoeuvres');
const { endScenario, startScenario } = await import('@/repositories/xp-awards');
const { parseImport, serializeExport } = await import('@/lib/character-transfer');
const { exportCharacters, importCharacters } = await import('@/repositories/transfer');

beforeEach(() => {
  harness?.close();
  harness = createTestDb();
});

/** A character with `count` weapons, named so their order is checkable. */
async function seedCharacter(nom: string, weaponNames: string[]) {
  const c = await createCharacter({ nom, force: 4, volonte: 3 });
  const weapons = [];
  for (const name of weaponNames) weapons.push(await createWeapon(c.id, { name }));
  return { character: c, weapons };
}

describe('createCharacter', () => {
  it('creates the state row with the sheet, in one transaction', async () => {
    const c = await createCharacter({ nom: 'Aldric', maitriseMax: 5, chanceMax: 2 });
    const state = harness.raw
      .prepare('SELECT * FROM actual_state WHERE character_id = ?')
      .get(c.id) as { maitrise_current: number; chance_current: number } | undefined;
    expect(state).toBeDefined();
    // Pools start full — a fresh character isn't created empty.
    expect(state?.maitrise_current).toBe(5);
    expect(state?.chance_current).toBe(2);
  });
});

describe('gear bonuses', () => {
  it('carries a temporary weapon bonus to the same weapon under its new id', async () => {
    const a = await seedCharacter('Aldric', ['Épée', 'Dague']);
    const dague = a.weapons[1];
    await createEffect(a.character.id, { target: `weapon:${dague.id}:hit`, value: 2 });
    await createEffect(a.character.id, { target: 'weapon:9999:hit', value: 9 });

    const exp = await exportCharacters([a.character.id], 'share');
    expect(exp.characters[0].effects.map((e) => e.target)).toEqual(['weapon:1:hit']);

    const [newId] = (await importCharacters(exp)).ids;
    const weapons = await harness.db.select().from(weaponsTable).where(eq(weaponsTable.characterId, newId));
    const copied = await harness.db.select().from(effectsTable).where(eq(effectsTable.characterId, newId));
    expect(copied.map((e) => e.target)).toEqual([`weapon:${weapons[1].id}:hit`]);
    expect(weapons[1].name).toBe('Dague');
  });

  it('purges a weapon bonus with its weapon', async () => {
    const a = await seedCharacter('Aldric', ['Épée']);
    await createEffect(a.character.id, { target: `weapon:${a.weapons[0].id}:damage`, value: 2 });
    await deleteWeapon(a.weapons[0].id);
    expect(await harness.db.select().from(effectsTable)).toEqual([]);
  });

  it('derives an item bonus while equipped, and rebuilds it on import', async () => {
    const { character } = await seedCharacter('Aldric', []);
    const item = await createItem(character.id, 'Anneau');
    await updateItem(item.id, { bonusTarget: 'force', bonusValue: 2 });
    expect(await harness.db.select().from(effectsTable)).toEqual([]);

    await updateItem(item.id, { equipped: true });
    const [live] = await harness.db.select().from(effectsTable);
    expect(live).toMatchObject({ itemId: item.id, target: 'force', value: 2, label: 'Anneau' });

    const exp = await exportCharacters([character.id], 'share');
    expect(exp.characters[0].effects).toEqual([]);
    const [newId] = (await importCharacters(exp)).ids;
    const copied = await harness.db.select().from(effectsTable).where(eq(effectsTable.characterId, newId));
    expect(copied).toHaveLength(1);
    expect(copied[0]).toMatchObject({ target: 'force', value: 2 });

    await updateItem(item.id, { equipped: false });
    expect(
      await harness.db.select().from(effectsTable).where(eq(effectsTable.characterId, character.id)),
    ).toEqual([]);
  });
});

describe('exportCharacters', () => {
  it('keeps each character with its own children', async () => {
    const a = await seedCharacter('Aldric', ['Épée', 'Dague']);
    const b = await seedCharacter('Brahim', ['Arc']);

    const exp = await exportCharacters([a.character.id, b.character.id]);
    const byName = new Map(exp.characters.map((x) => [(x.character as { nom: string }).nom, x]));
    expect(byName.get('Aldric')?.weapons.map((w) => (w as { name: string }).name)).toEqual([
      'Épée',
      'Dague',
    ]);
    expect(byName.get('Brahim')?.weapons.map((w) => (w as { name: string }).name)).toEqual(['Arc']);
  });

  it('orders each character’s children by id, which is what enchant links index into', async () => {
    const { character, weapons } = await seedCharacter('Aldric', ['A', 'B', 'C', 'D']);
    // Bind an enchant to the THIRD weapon; it must survive as index 2.
    await createEnchant(character.id, 'weapon', weapons[2].id, { name: 'Flamme' });

    const exp = await exportCharacters([character.id]);
    const bundle = exp.characters[0];
    expect(bundle.weapons.map((w) => (w as { name: string }).name)).toEqual(['A', 'B', 'C', 'D']);
    expect(bundle.enchants?.[0].targetIndex).toBe(2);
    expect(bundle.enchants?.[0].targetType).toBe('weapon');
  });

  it('exports the whole roster when no ids are given, and nothing for an empty list', async () => {
    await seedCharacter('Aldric', ['Épée']);
    await seedCharacter('Brahim', []);
    expect((await exportCharacters()).characters).toHaveLength(2);
    // An empty selection is not "everything" — `inArray(id, [])` is invalid SQL.
    expect((await exportCharacters([])).characters).toHaveLength(0);
  });
});

describe('export → import round trip', () => {
  it('carries the shopping list and the spellbook stars onto the copy', async () => {
    const { character } = await seedCharacter('Sylwen', []);
    await setFavorite(character.id, 'spell', 'boule-de-feu', true);
    await setFavorite(character.id, 'trait', 'fortune', true);
    // Starred, then unstarred: the row must not travel.
    await setFavorite(character.id, 'weapon', 'epee-courte', true);
    await setFavorite(character.id, 'weapon', 'epee-courte', false);
    await createSpell(character.id, { name: 'Trait de feu', favorite: true });
    await createSpell(character.id, { name: 'Mur de pierre' });

    const { ids } = await importCharacters(await exportCharacters([character.id]), 'copy');

    expect(
      harness.raw
        .prepare('SELECT kind, preset_id FROM favorites WHERE character_id = ? ORDER BY kind')
        .all(ids[0]),
    ).toEqual([
      { kind: 'spell', preset_id: 'boule-de-feu' },
      { kind: 'trait', preset_id: 'fortune' },
    ]);
    // The row-level star is a plain column and rides with the spell.
    expect(
      harness.raw
        .prepare('SELECT name, favorite FROM spells WHERE character_id = ? ORDER BY id')
        .all(ids[0]),
    ).toEqual([
      { name: 'Trait de feu', favorite: 1 },
      { name: 'Mur de pierre', favorite: 0 },
    ]);
  });

  it('carries the scénario awards through a real file, the open one included', async () => {
    const { character } = await seedCharacter('Aldric', []);
    const done = await startScenario(character.id, 'magie', 'La tour');
    await endScenario(done.id, { danger: 1, decouverte: 2, magie: 3, implication: 4, initiatives: 5 });
    await startScenario(character.id, 'danger');

    const parsed = parseImport(serializeExport(await exportCharacters([character.id])));
    if (!parsed.ok) throw new Error(parsed.error);
    const { ids } = await importCharacters(parsed.data, 'copy');
    const rows = harness.raw
      .prepare(
        'SELECT label, chosen_valeur, magie, ended_at IS NULL AS open FROM xp_awards WHERE character_id = ? ORDER BY id',
      )
      .all(ids[0]);
    expect(rows).toEqual([
      { label: 'La tour', chosen_valeur: 'magie', magie: 3, open: 0 },
      { label: '', chosen_valeur: 'danger', magie: 0, open: 1 },
    ]);
  });

  it('carries both halves of the point pool onto the copy', async () => {
    const { character } = await seedCharacter('Aldric', []);
    await createTrait(character.id, {
      kind: 'desavantage',
      name: 'Phobie',
      rarity: 'commun',
      cost: 3,
      description: 'Peur irraisonnée.',
      inGameEffect: 'Difficulté augmentée de 5.',
      evolving: true,
      note: 'les araignées',
      presetId: 'phobie',
      presetRevision: 'abc123def456',
    });
    await createTrait(character.id, { kind: 'avantage', name: 'Fortune', cost: 2 });

    const { ids } = await importCharacters(await exportCharacters([character.id]), 'copy');
    const rows = harness.raw
      .prepare(
        'SELECT kind, name, cost, in_game_effect, evolving, note, preset_id FROM traits WHERE character_id = ? ORDER BY id',
      )
      .all(ids[0]);
    expect(rows).toEqual([
      {
        kind: 'desavantage',
        name: 'Phobie',
        cost: 3,
        in_game_effect: 'Difficulté augmentée de 5.',
        // The rulebook's asterisk survives the round trip: a Phobie that can be
        // overcome must not come back permanent.
        evolving: 1,
        note: 'les araignées',
        preset_id: 'phobie',
      },
      {
        kind: 'avantage',
        name: 'Fortune',
        cost: 2,
        in_game_effect: '',
        evolving: 0,
        note: '',
        preset_id: null,
      },
    ]);
  });

  it('rebuilds an enchant against the right weapon after re-insertion', async () => {
    const { character, weapons } = await seedCharacter('Aldric', ['A', 'B', 'C', 'D']);
    await createEnchant(character.id, 'weapon', weapons[2].id, { name: 'Flamme' });

    const exp = await exportCharacters([character.id]);
    const { ids } = await importCharacters(exp, 'copy');
    const copyId = ids[0];
    expect(copyId).not.toBe(character.id);

    // The copy's enchant must point at the copy's own 'C', not at any original
    // row and not at whatever id happened to land at that position.
    const bound = harness.raw
      .prepare(
        `SELECT w.name AS name, w.character_id AS owner
           FROM enchants e JOIN weapons w ON w.id = e.target_id
          WHERE e.character_id = ?`,
      )
      .get(copyId) as { name: string; owner: number } | undefined;
    expect(bound?.name).toBe('C');
    expect(bound?.owner).toBe(copyId);
  });

  it('carries an enchant’s source spell across as a position too', async () => {
    const { character, weapons } = await seedCharacter('Aldric', ['Épée']);
    await createSpell(character.id, { name: 'Trait de feu', known: true });
    const source = await createSpell(character.id, { name: 'Gel', known: false });
    await createEnchant(character.id, 'weapon', weapons[0].id, {
      name: 'Gel',
      sourceSpellId: source.id,
      sourceSpellName: 'Gel',
    });

    const { ids } = await importCharacters(await exportCharacters([character.id]), 'copy');
    const bound = harness.raw
      .prepare(
        `SELECT s.name AS name FROM enchants e JOIN spells s ON s.id = e.source_spell_id
          WHERE e.character_id = ?`,
      )
      .get(ids[0]) as { name: string } | undefined;
    expect(bound?.name).toBe('Gel');
  });

  it('carries an effect’s spell and enchant across as positions', async () => {
    const { character, weapons } = await seedCharacter('Aldric', ['Rouillée', 'Épée']);
    await createSpell(character.id, { name: 'Gel', known: true });
    const cast = await createSpell(character.id, { name: 'Souffle ardent', known: true });
    // The first enchant dangles and is dropped on export: the effect's
    // enchantIndex must count over what is left, not over the rows on disk.
    await createEnchant(character.id, 'weapon', 9999, { name: 'Perdu' });
    const ench = await createEnchant(character.id, 'weapon', weapons[1].id, { name: 'Cache-cache' });
    await createEffect(character.id, { label: 'Souffle', spellId: cast.id, nr: 2, durationRemaining: 3 });
    await createEffect(character.id, { label: 'Cache', enchantId: ench.id, value: 5, durationRemaining: 2 });

    const { ids } = await importCharacters(await exportCharacters([character.id]), 'copy');
    const rows = harness.raw
      .prepare(
        `SELECT f.label AS label, f.nr AS nr, f.duration_total AS total,
                s.name AS spell, e.name AS enchant
           FROM effects f
           LEFT JOIN spells s ON s.id = f.spell_id AND s.character_id = f.character_id
           LEFT JOIN enchants e ON e.id = f.enchant_id AND e.character_id = f.character_id
          WHERE f.character_id = ? ORDER BY f.id`,
      )
      .all(ids[0]);
    expect(rows).toEqual([
      { label: 'Souffle', nr: 2, total: 3, spell: 'Souffle ardent', enchant: null },
      { label: 'Cache', nr: null, total: 2, spell: null, enchant: 'Cache-cache' },
    ]);
  });

  it('restores a character in place on its uuid instead of duplicating it', async () => {
    const { character } = await seedCharacter('Aldric', ['Épée']);
    const exp = await exportCharacters([character.id], 'backup');
    const { ids, restored } = await importCharacters(exp, 'restore');
    expect(restored).toBe(1);
    expect(ids[0]).toBe(character.id);
    expect(harness.raw.prepare('SELECT COUNT(*) AS n FROM characters').get()).toEqual({ n: 1 });
    // And the children were rebuilt, not doubled.
    expect(harness.raw.prepare('SELECT COUNT(*) AS n FROM weapons').get()).toEqual({ n: 1 });
  });

  it('lands a shared export as a new lineage even when a restore was asked for', async () => {
    const { character } = await seedCharacter('Aldric', ['Épée']);
    // A partage strips the uuid, so the file itself decides: copy, not restore.
    const exp = await exportCharacters([character.id], 'share');
    const { ids, restored } = await importCharacters(exp, 'restore');
    expect(restored).toBe(0);
    expect(ids[0]).not.toBe(character.id);
    expect(harness.raw.prepare('SELECT COUNT(*) AS n FROM characters').get()).toEqual({ n: 2 });
  });

  it('round-trips several characters at once without crossing their children', async () => {
    const a = await seedCharacter('Aldric', ['Épée', 'Dague']);
    await seedCharacter('Brahim', ['Arc']);
    await createEnchant(a.character.id, 'weapon', a.weapons[1].id, { name: 'Flamme' });

    const { ids } = await importCharacters(await exportCharacters(), 'copy');
    expect(ids).toHaveLength(2);
    const rows = harness.raw
      .prepare(
        `SELECT c.nom AS nom, COUNT(w.id) AS weapons
           FROM characters c LEFT JOIN weapons w ON w.character_id = c.id
          WHERE c.id IN (?, ?) GROUP BY c.id ORDER BY c.nom`,
      )
      .all(ids[0], ids[1]);
    // No « (copie) » suffix: that is `duplicateCharacter`'s doing, not the
    // importer's — a plain copy-mode import keeps the names it was given.
    expect(rows).toEqual([
      { nom: 'Aldric', weapons: 2 },
      { nom: 'Brahim', weapons: 1 },
    ]);
    // The copied enchant follows Aldric's second weapon, not Brahim's only one.
    const bound = harness.raw
      .prepare(
        `SELECT w.name AS name FROM enchants e JOIN weapons w ON w.id = e.target_id
          WHERE e.character_id = ?`,
      )
      .all(ids[0]);
    expect(bound).toEqual([{ name: 'Dague' }]);
  });
});

describe('« Maison » entries', () => {
  const houseNames = () => ({
    favors: harness.raw.prepare('SELECT id, name FROM custom_favors').all(),
    manoeuvres: harness.raw.prepare('SELECT id, name FROM custom_manoeuvres').all(),
  });

  it('travel with the stars that point at them, keeping their uuid', async () => {
    const c = await createCharacter({ nom: 'Élu', chosenBy: 'brorne', bond: 2 });
    const gift = await createCustomFavor({ dragon: 'brorne', level: 2, name: 'Don' });
    const move = await createCustomManoeuvre({ name: 'Coup de tête', description: 'x' });
    await createCustomFavor({ dragon: 'khy', name: 'Pas étoilé' });
    await setFavorite(c.id, 'favor', gift.id, true);
    await setFavorite(c.id, 'manoeuvre', move.id, true);

    const json = serializeExport(await exportCharacters([c.id]));
    const parsed = parseImport(json);
    if (!parsed.ok) throw new Error('parse failed');
    // Only what a star points at leaves the device.
    expect(parsed.data.customFavors.map((f) => f.name)).toEqual(['Don']);

    harness.close();
    harness = createTestDb();
    await importCharacters(parsed.data, 'restore');

    expect(houseNames()).toEqual({
      favors: [{ id: gift.id, name: 'Don' }],
      manoeuvres: [{ id: move.id, name: 'Coup de tête' }],
    });
    const stars = harness.raw.prepare('SELECT kind, preset_id FROM favorites ORDER BY kind').all();
    expect(stars).toEqual([
      { kind: 'favor', preset_id: gift.id },
      { kind: 'manoeuvre', preset_id: move.id },
    ]);
  });

  it('never overwrite the copy this device already holds', async () => {
    const c = await createCharacter({ nom: 'Élu' });
    const gift = await createCustomFavor({ dragon: 'brorne', name: 'Don' });
    await setFavorite(c.id, 'favor', gift.id, true);
    const exp = await exportCharacters([c.id]);

    await updateCustomFavor(gift.id, { name: 'Don révisé' });
    await importCharacters(exp, 'copy');

    expect(houseNames().favors).toEqual([{ id: gift.id, name: 'Don révisé' }]);
  });
});

describe('restoring over a character with running effects', () => {
  // Effects reference items, spells and enchants, so the order the old children
  // are cleared in decides whether SQLite accepts the restore at all.
  it('replaces them instead of being refused by a foreign key', async () => {
    const { createItem, updateItem } = await import('@/repositories/items');
    const { createSpell } = await import('@/repositories/spells');
    const { createEffect } = await import('@/repositories/effects');
    const c = await createCharacter({ nom: 'Aldric' });
    const ring = await createItem(c.id, 'Anneau');
    await updateItem(ring.id, { equipped: true, bonusTarget: 'all', bonusValue: 2 });
    const spell = await createSpell(c.id, { name: 'Armure de feu' });
    await createEffect(c.id, { spellId: spell.id, label: 'Armure de feu', durationRemaining: 2 });

    const file = await exportCharacters([c.id]);
    await expect(importCharacters(file, 'restore')).resolves.toMatchObject({ restored: 1 });
    expect(harness.raw.prepare('select count(*) as n from effects').get()).toEqual({ n: 2 });
  });
});
