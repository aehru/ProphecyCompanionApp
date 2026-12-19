// « Lancer le sort » / « Déclencher », against a real migrated database: what
// is paid, what is started, and that the two land together or not at all.

import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { actualState, effects, enchants, magicReserves } from '@/db/schema';
import { createTestDb, type TestDb } from '@/repositories/test-db';

let harness: TestDb;

vi.mock('@/db/client', () => ({
  get db() {
    return harness.db;
  },
  transaction: <T,>(body: (tx: unknown) => Promise<T>) => harness.transaction(body),
}));
vi.mock('@/lib/media', () => ({
  copyMedia: () => null,
  deleteMedia: () => {},
  deleteCharacterMedia: () => {},
}));
vi.mock('@/lib/log', () => ({
  log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
}));

const { createCharacter } = await import('@/repositories/characters');
const { ensureActualState, updateActualState } = await import('@/repositories/actual-state');
const { createMagicReserve } = await import('@/repositories/magic-reserves');
const { createSpell } = await import('@/repositories/spells');
const { createItem } = await import('@/repositories/items');
const { createEnchant } = await import('@/repositories/enchants');
const { castSpell, triggerEnchant } = await import('@/repositories/cast');

beforeEach(() => {
  harness?.close();
  harness = createTestDb();
});

const allEffects = () => harness.db.select().from(effects);

describe('castSpell', () => {
  it('pays from the chosen sphère and starts the effect, linked and with its NR', async () => {
    const c = await createCharacter({ nom: 'Aelis' });
    await ensureActualState(c.id);
    await updateActualState(c.id, { sphereFeuCurrent: 6, reserveMagiqueCurrent: 9 });
    const sp = await createSpell(c.id, { name: 'Souffle ardent' });

    await castSpell(c.id, sp.id, {
      nr: 2,
      pay: [{ pool: 'sphere:sphereFeu', amount: 5 }],
      effects: [{ label: 'Souffle ardent', durationUnit: 'round', durationRemaining: 3 }],
    });

    const [state] = await harness.db.select().from(actualState).where(eq(actualState.characterId, c.id));
    expect(state).toMatchObject({ sphereFeuCurrent: 1, reserveMagiqueCurrent: 9 });
    expect(await allEffects()).toMatchObject([
      { spellId: sp.id, nr: 2, durationRemaining: 3, durationTotal: 3, value: 0, expired: false },
    ]);
  });

  it('never takes a pool below zero, and can pay from a reserve object alone', async () => {
    const c = await createCharacter({ nom: 'Aelis' });
    const gem = await createMagicReserve(c.id, { nom: 'Gemme', max: 3, current: 2 });
    const sp = await createSpell(c.id, { name: 'Souffle ardent' });

    await castSpell(c.id, sp.id, { nr: null, pay: [{ pool: `object:${gem.id}`, amount: 5 }] });

    const [row] = await harness.db.select().from(magicReserves).where(eq(magicReserves.id, gem.id));
    expect(row.current).toBe(0);
    expect(await allEffects()).toEqual([]);
  });

  it('pays a split coût from every part, or from none if one part fails', async () => {
    const c = await createCharacter({ nom: 'Aelis' });
    await ensureActualState(c.id);
    await updateActualState(c.id, { sphereFeuCurrent: 3, reserveMagiqueCurrent: 9 });
    const gem = await createMagicReserve(c.id, { nom: 'Gemme', max: 3, current: 2 });
    const sp = await createSpell(c.id, { name: 'Souffle ardent' });

    await castSpell(c.id, sp.id, {
      nr: 1,
      pay: [
        { pool: 'sphere:sphereFeu', amount: 3 },
        { pool: `object:${gem.id}`, amount: 2 },
      ],
    });
    const [state] = await harness.db.select().from(actualState).where(eq(actualState.characterId, c.id));
    const [row] = await harness.db.select().from(magicReserves).where(eq(magicReserves.id, gem.id));
    expect([state.sphereFeuCurrent, row.current, state.reserveMagiqueCurrent]).toEqual([0, 0, 9]);

    await expect(
      castSpell(c.id, sp.id, {
        nr: 1,
        pay: [
          { pool: 'reserve', amount: 4 },
          { pool: 'object:9999', amount: 1 },
        ],
      }),
    ).rejects.toThrow();
    const [after] = await harness.db.select().from(actualState).where(eq(actualState.characterId, c.id));
    expect(after.reserveMagiqueCurrent).toBe(9);
  });

  it('writes nothing when the pool is unknown', async () => {
    const c = await createCharacter({ nom: 'Aelis' });
    await ensureActualState(c.id);
    const sp = await createSpell(c.id, { name: 'Souffle ardent' });

    await expect(
      castSpell(c.id, sp.id, {
        nr: 1,
        // A real actual_state column, but not a sphère: refused all the same.
        pay: [{ pool: 'sphere:maitrise', amount: 1 }],
        effects: [{ label: 'x', durationUnit: 'round', durationRemaining: 1 }],
      }),
    ).rejects.toThrow();
    expect(await allEffects()).toEqual([]);
  });
});

describe('triggerEnchant', () => {
  it('spends one charge and starts the effect linked to the enchant', async () => {
    const c = await createCharacter({ nom: 'Aelis' });
    const cape = await createItem(c.id, 'Cape');
    const en = await createEnchant(c.id, 'item', cape.id, { name: 'Cache-cache', usesMax: 1, usesCurrent: 1 });

    await triggerEnchant(c.id, en.id, {
      useCharge: true,
      effects: [
        { label: 'Cache-cache', durationUnit: 'day', durationRemaining: 2, target: 'skill:Discrétion', value: 5 },
      ],
    });
    await triggerEnchant(c.id, en.id, { useCharge: true });

    const [row] = await harness.db.select().from(enchants).where(eq(enchants.id, en.id));
    expect(row.usesCurrent).toBe(0);
    expect(await allEffects()).toMatchObject([
      { enchantId: en.id, nr: null, durationUnit: 'day', durationTotal: 2, target: 'skill:Discrétion', value: 5 },
    ]);
  });
});
