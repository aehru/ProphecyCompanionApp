import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestDb, type TestDb } from '@/repositories/test-db';

let harness: TestDb;

vi.mock('./client', () => ({
  get db() {
    return harness.db;
  },
  transaction: <T,>(body: (tx: unknown) => Promise<T>) => harness.transaction(body),
}));

const { enforceForeignKeys } = await import('./foreign-keys');

beforeEach(() => {
  harness = createTestDb();
  harness.raw.pragma('foreign_keys = OFF'); // what a device had until now
});
afterEach(() => harness.close());

type Column = { name: string; type: string; notnull: number; dflt_value: unknown; pk: number };
type ForeignKey = { from: string; table: string };

const tables = () =>
  (harness.raw.prepare("select name from sqlite_master where type = 'table'").all() as { name: string }[])
    .map((t) => t.name)
    .filter((t) => !t.startsWith('sqlite_'));
const foreignKeys = (t: string) => harness.raw.pragma(`foreign_key_list(${t})`) as ForeignKey[];
const count = (t: string) =>
  (harness.raw.prepare(`select count(*) as n from ${t}`).get() as { n: number }).n;

/** Insert a row holding only `values` plus a filler for whatever has no default. */
function insert(table: string, values: Record<string, unknown>): void {
  const row: Record<string, unknown> = {};
  for (const c of harness.raw.pragma(`table_info(${table})`) as Column[]) {
    if (c.name in values) row[c.name] = values[c.name];
    else if (c.notnull && c.dflt_value === null && !c.pk) row[c.name] = c.type === 'text' ? 'x' : 0;
  }
  const keys = Object.keys(row);
  harness.raw
    .prepare(`insert into ${table} (${keys.join(',')}) values (${keys.map(() => '?').join(',')})`)
    .run(Object.values(row));
}

describe('enforceForeignKeys', () => {
  // Walks the real schema, so a child table added later and forgotten in the
  // sweep fails here.
  it('leaves no dangling reference in any table', async () => {
    const GONE = 999;
    const children = tables().filter((t) => foreignKeys(t).length > 0);
    for (const t of children) {
      insert(t, Object.fromEntries(foreignKeys(t).map((fk) => [fk.from, GONE])));
    }
    expect(harness.raw.pragma('foreign_key_check')).not.toEqual([]);

    await enforceForeignKeys();

    expect(harness.raw.pragma('foreign_key_check')).toEqual([]);
    for (const t of children) expect([t, count(t)]).toEqual([t, 0]);
  });

  it('keeps the rows of a living character, unlinking what pointed at a deleted spell', async () => {
    insert('characters', { id: 1 });
    insert('skills', { character_id: 1 });
    insert('effects', { id: 1, character_id: 1, spell_id: 999 });
    insert('effects', { id: 2, character_id: 1, item_id: 999 });
    insert('effects', { id: 3, character_id: 1 });

    await enforceForeignKeys();

    expect(count('skills')).toBe(1);
    expect(harness.raw.prepare('select id, spell_id from effects order by id').all()).toEqual([
      { id: 1, spell_id: null },
      { id: 3, spell_id: null },
    ]);
  });

  it('makes deleting a character take everything with it from then on', async () => {
    insert('characters', { id: 1 });
    insert('items', { id: 1, character_id: 1 });
    insert('effects', { character_id: 1, item_id: 1 });

    await enforceForeignKeys();
    harness.raw.prepare('delete from characters where id = 1').run();

    expect([count('items'), count('effects')]).toEqual([0, 0]);
  });
});
