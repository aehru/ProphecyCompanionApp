// « Le temps passe », against a real migrated database.
//
// `tickUnit` is two statements in one transaction — decrement, then expire what
// reached 0 — and the rule worth pinning is its SCOPE: one unit, one character,
// active rows only. Units never convert into one another (a round elapsing
// leaves the minutes alone), a permanent effect sits outside the time scale
// altogether, and an expired one does not count down below zero.

import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PERMANENT_UNIT } from '@/constants/prophecy';
import { effects } from '@/db/schema';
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
const { createEffect, tickUnit, updateEffect } = await import('@/repositories/effects');
const { createSpell, deleteSpell } = await import('@/repositories/spells');
const { createEnchant, deleteEnchant } = await import('@/repositories/enchants');
const { createItem, deleteItem, updateItem } = await import('@/repositories/items');

beforeEach(() => {
  harness?.close();
  harness = createTestDb();
});

const read = async (id: number) =>
  (await harness.db.select().from(effects).where(eq(effects.id, id)))[0];

describe('tickUnit', () => {
  it('decrements the chosen unit only, and expires what reaches 0', async () => {
    const c = await createCharacter({ nom: 'Aldric' });
    const last = await createEffect(c.id, { target: 'all', value: 1, durationUnit: 'round', durationRemaining: 1 });
    const more = await createEffect(c.id, { target: 'all', value: 1, durationUnit: 'round', durationRemaining: 3 });
    const minutes = await createEffect(c.id, { target: 'all', value: 1, durationUnit: 'minute', durationRemaining: 2 });

    await tickUnit(c.id, 'round');

    expect(await read(last.id)).toMatchObject({ durationRemaining: 0, expired: true });
    expect(await read(more.id)).toMatchObject({ durationRemaining: 2, expired: false });
    expect(await read(minutes.id)).toMatchObject({ durationRemaining: 2, expired: false });
  });

  it('leaves expired and permanent effects alone', async () => {
    const c = await createCharacter({ nom: 'Aldric' });
    const spent = await createEffect(c.id, {
      target: 'all',
      value: 1,
      durationUnit: 'round',
      durationRemaining: 0,
      expired: true,
    });
    const forever = await createEffect(c.id, {
      target: 'all',
      value: 1,
      durationUnit: PERMANENT_UNIT,
      durationRemaining: 0,
    });

    await tickUnit(c.id, 'round');

    expect(await read(spent.id)).toMatchObject({ durationRemaining: 0, expired: true });
    expect(await read(forever.id)).toMatchObject({ durationRemaining: 0, expired: false });
  });

  it('is scoped to one character', async () => {
    const a = await createCharacter({ nom: 'Aldric' });
    const b = await createCharacter({ nom: 'Brahim' });
    const other = await createEffect(b.id, { target: 'all', value: 1, durationUnit: 'round', durationRemaining: 2 });

    await tickUnit(a.id, 'round');

    expect((await read(other.id)).durationRemaining).toBe(2);
  });
});

// The progress bar's « 2 / 3 tours » reads durationTotal; the tick must not
// move it, and the dialog — which resends the duration on every save — must
// not reset it either.
describe('durationTotal', () => {
  it('starts at the created duration and survives the tick', async () => {
    const c = await createCharacter({ nom: 'Aldric' });
    const fx = await createEffect(c.id, { durationUnit: 'round', durationRemaining: 3 });

    await tickUnit(c.id, 'round');

    expect(await read(fx.id)).toMatchObject({ durationRemaining: 2, durationTotal: 3 });
  });

  it('is kept by an edit and grown by a longer renew', async () => {
    const c = await createCharacter({ nom: 'Aldric' });
    const fx = await createEffect(c.id, { durationUnit: 'round', durationRemaining: 3 });
    await tickUnit(c.id, 'round');

    await updateEffect(fx.id, { label: 'Souffle', durationRemaining: 2 });
    expect(await read(fx.id)).toMatchObject({ durationRemaining: 2, durationTotal: 3 });

    await updateEffect(fx.id, { durationRemaining: 5, expired: false });
    expect(await read(fx.id)).toMatchObject({ durationRemaining: 5, durationTotal: 5 });
  });
});

describe('effect sources', () => {
  it('refuses two sources on one row', async () => {
    const c = await createCharacter({ nom: 'Aldric' });
    const sp = await createSpell(c.id, { name: 'Souffle ardent' });
    const it = await createItem(c.id, 'Cape');
    const en = await createEnchant(c.id, 'item', it.id);

    await expect(createEffect(c.id, { spellId: sp.id, enchantId: en.id })).rejects.toThrow();
  });

  // drizzle's ADD COLUMN dropped `on delete set null` (0046): without the
  // repository's detach, these deletes would fail on the FK instead.
  it('keeps a cast running when its spell is deleted', async () => {
    const c = await createCharacter({ nom: 'Aldric' });
    const sp = await createSpell(c.id, { name: 'Souffle ardent' });
    const fx = await createEffect(c.id, { label: 'Souffle ardent', spellId: sp.id, nr: 2, durationRemaining: 3 });

    await deleteSpell(sp.id);

    expect(await read(fx.id)).toMatchObject({ spellId: null, label: 'Souffle ardent', nr: 2 });
  });

  it('keeps a triggered enchant running when the enchant or its object goes', async () => {
    const c = await createCharacter({ nom: 'Aldric' });
    const cape = await createItem(c.id, 'Cape');
    const ring = await createItem(c.id, 'Anneau');
    const onCape = await createEnchant(c.id, 'item', cape.id);
    const onRing = await createEnchant(c.id, 'item', ring.id);
    const a = await createEffect(c.id, { enchantId: onCape.id, target: 'all', value: 5 });
    const b = await createEffect(c.id, { enchantId: onRing.id, target: 'all', value: 1 });

    await deleteEnchant(onCape.id);
    await deleteItem(ring.id);

    expect(await read(a.id)).toMatchObject({ enchantId: null, value: 5 });
    expect(await read(b.id)).toMatchObject({ enchantId: null, value: 1 });
  });

  // Same drizzle gap on item_id (0044): its cascade never reached the DB.
  it('deletes an equipped item together with its bonus row', async () => {
    const c = await createCharacter({ nom: 'Aldric' });
    const ring = await createItem(c.id, 'Anneau');
    await updateItem(ring.id, { equipped: true, bonusValue: 1, bonusTarget: 'all' });
    expect(await harness.db.select().from(effects)).toHaveLength(1);

    await deleteItem(ring.id);

    expect(await harness.db.select().from(effects)).toHaveLength(0);
  });
});
