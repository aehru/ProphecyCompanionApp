import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { db, transaction } from './client';

// The real queue and transaction() over an in-memory database: `test-db.ts`
// replaces this module wholesale, so nothing else in the suite runs it.
vi.mock('expo-sqlite', () => {
  const raw = new Database(':memory:');
  raw.exec('create table t (id integer)');
  return {
    deleteDatabaseAsync: async () => {},
    openDatabaseAsync: async () => ({
      execAsync: async (text: string) => void raw.exec(text),
      runAsync: async (text: string, params: unknown[]) => {
        await Promise.resolve();
        raw.prepare(text).run(params);
      },
      prepareAsync: async (text: string) => ({
        executeForRawResultAsync: async (params: unknown[]) => {
          const rows = raw.prepare(text).raw().all(params);
          return { getAllAsync: async () => rows };
        },
        finalizeAsync: async () => {},
      }),
    }),
  };
});
vi.mock('./backup', () => ({ backupDatabase: async () => false }));

const add = (id: number) => sql`insert into t values (${id})`;
const ids = async () => (await db.values<[number]>(sql`select id from t order by rowid`)).map((r) => r[0]);

afterEach(async () => {
  vi.useRealTimers();
  await db.run(sql`delete from t`);
});

describe('transaction', () => {
  it('queues a caller that arrives while another transaction is open', async () => {
    let second: Promise<void> | undefined;
    await transaction(async (tx) => {
      await tx.run(add(1));
      // Not awaited: an unrelated tap landing mid-transaction.
      second = transaction(async (other) => {
        await other.run(add(3));
      });
      await tx.run(add(2));
    });
    await second;
    expect(await ids()).toEqual([1, 2, 3]);
  });

  it('does not give up on a long transaction that keeps working', async () => {
    vi.useFakeTimers();
    let second: Promise<void> | undefined;
    const first = transaction(async (tx) => {
      await tx.run(add(1));
      second = transaction(async (other) => {
        await other.run(add(99));
      });
      for (let i = 2; i <= 11; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        await tx.run(add(i));
      }
    });
    await vi.advanceTimersByTimeAsync(30_000);
    await first;
    await second;
    expect((await ids()).at(-1)).toBe(99);
  });

  it('rejects a genuinely nested call instead of hanging, and the queue survives', async () => {
    vi.useFakeTimers();
    const nested = vi.fn(async () => {});
    const outer = transaction(async (tx) => {
      await tx.run(add(1));
      await transaction(nested);
    });
    const failure = expect(outer).rejects.toThrow('cannot nest');
    await vi.advanceTimersByTimeAsync(10_000);
    await failure;

    await transaction(async (tx) => {
      await tx.run(add(2));
    });
    expect(nested).not.toHaveBeenCalled();
    expect(await ids()).toEqual([2]); // the outer one rolled back
  });
});
