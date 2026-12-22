// The single database connection, exposed to the app as a Drizzle instance.
//
// The driver is `sqlite-proxy` (async) rather than `drizzle-orm/expo-sqlite`
// (sync), because expo-sqlite's SYNC API only exists on web through a
// SharedArrayBuffer + busy-spin bridge: it needs the page to be cross-origin
// isolated (COOP/COEP), and its very first call times out while the worker is
// still fetching/compiling the wasm. The async API is plain postMessage — it
// works on web with no special headers — so going async everywhere buys the web
// (and therefore desktop) target with ONE code path instead of a per-platform
// fork. Native loses nothing but a promise hop.
//
// Consequences, both good: `db.transaction()` now takes an `async` callback and
// really awaits it (the sync driver committed as soon as the callback returned),
// and every query must be awaited for real. See the `transaction` helper below
// for the one thing async transactions need that sync ones did not.

import { drizzle } from 'drizzle-orm/sqlite-proxy';
import {
  deleteDatabaseAsync,
  openDatabaseAsync,
  type SQLiteBindValue,
  type SQLiteDatabase,
} from 'expo-sqlite';

import { isStorageLockError } from '@/lib/storage-lock';
import { backupDatabase } from './backup';
import { DATABASE_NAME } from './database-name';
import * as schema from './schema';

export { DATABASE_NAME };

let handle: Promise<SQLiteDatabase> | null = null;
let closing: Promise<void> | null = null;

/**
 * Backoff between open attempts while another window holds the storage lock, in
 * ms. Short and finite on purpose: the usual case is a browser tab dying moments
 * after the installed app launched, and a user staring at a spinner deserves an
 * answer — even a bad one — rather than an unbounded wait.
 */
const LOCK_RETRY_DELAYS = [300, 700, 1500, 3000];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Open the database, retrying while the exclusive OPFS lock is held by another
 * window of the same origin (web only — native has no such lock and always
 * returns on the first attempt). Any OTHER failure is rethrown immediately:
 * retrying a genuinely broken database only delays the error screen.
 */
async function openWithRetry(): Promise<SQLiteDatabase> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await openDatabaseAsync(DATABASE_NAME, { enableChangeListener: true });
    } catch (error) {
      if (attempt >= LOCK_RETRY_DELAYS.length || !isStorageLockError(error)) throw error;
      await sleep(LOCK_RETRY_DELAYS[attempt]);
    }
  }
}

/**
 * Open (once) the app's connection. `enableChangeListener` powers Drizzle's
 * `useLiveQuery` reactivity — it fires over postMessage on web too.
 *
 * The pre-migration snapshot is taken inside this promise, so it always lands
 * before the first query resolves — migrations included — without any caller
 * having to sequence it. Best-effort: a failed snapshot never blocks the open.
 */
export async function connection(): Promise<SQLiteDatabase> {
  // A close in flight has to finish first. The restore path deletes the database
  // file and copies a snapshot over it; a connection opened underneath that would
  // be writing into a file that is being replaced.
  while (closing) await closing;

  if (!handle) {
    const open = (async () => {
      const conn = await openWithRetry();
      // Off through the migrations, on right after: see ./foreign-keys. Stated
      // rather than assumed, since a reload can be handed a connection that is
      // already open with them on.
      await conn.execAsync('PRAGMA foreign_keys = OFF');
      await backupDatabase(conn);
      return conn;
    })();
    handle = open;
    // A FAILED open must not be cached. Web opens the database through OPFS sync
    // access handles, which are exclusive per file: a second tab cannot open it.
    // Keeping the rejected promise would replay that failure for the lifetime of
    // the page, so the tab would stay dead even after the other one closed.
    void open.catch(() => {
      if (handle === open) handle = null;
    });
  }
  return handle;
}

/** Execute one statement on the connection, with no queueing of any kind. */
async function execute(
  sqlText: string,
  params: unknown[],
  method: 'run' | 'all' | 'values' | 'get',
): Promise<{ rows: unknown[] }> {
  const conn = await connection();
  const bind = params as SQLiteBindValue[];

  // `run` has no result to map — drizzle only reads `rows` for the other three.
  if (method === 'run') {
    await conn.runAsync(sqlText, bind);
    return { rows: [] };
  }

  // Drizzle maps result rows POSITIONALLY (mapResultRow walks the selected
  // fields in order), so the raw variant is required — `getAllAsync` would
  // hand back objects and every column would land as undefined.
  const stmt = await conn.prepareAsync(sqlText);
  try {
    const result = await stmt.executeForRawResultAsync(bind);
    const rows = (await result.getAllAsync()) as unknown[][];
    // `get` wants the row itself (undefined when there is none), not a list.
    return { rows: method === 'get' ? (rows[0] as unknown as unknown[]) : rows };
  } finally {
    await stmt.finalizeAsync();
  }
}

// Everything the app runs goes through ONE connection, and a transaction on that
// connection is just `BEGIN` … `COMMIT` sent as separate statements. So any query
// issued while a transaction is open joins it — and is rolled back with it. The
// sync driver could not hit this (a whole transaction ran in one uninterrupted
// tick); this queue restores the guarantee.
let chain: Promise<unknown> = Promise.resolve();

/** Run `fn` once every previously queued unit of work has finished. */
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  // Settled either way: one caller's failure must not stall the queue.
  const run = chain.then(fn, fn);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * The app-facing database. Every statement takes its turn in the queue, so a
 * plain `db.update(...)` can never land inside someone else's transaction.
 */
export const db = drizzle((sqlText, params, method) => enqueue(() => execute(sqlText, params, method)), {
  schema,
});

/**
 * A second Drizzle instance over the SAME connection that bypasses the queue.
 * Reserved for the body of `transaction()`, which already holds the queue for
 * its whole duration — routing its own statements through the queue again would
 * deadlock, and telling them apart from other callers' is not possible inside a
 * single client function.
 */
const dbDirect = drizzle(
  async (sqlText, params, method) => {
    const tx = openTx;
    if (tx) tx.running++;
    try {
      return await execute(sqlText, params, method);
    } finally {
      if (tx) {
        tx.running--;
        tx.done++;
      }
    }
  },
  { schema },
);

/** The transaction handle handed to a `transaction()` body. */
export type Tx = Parameters<Parameters<typeof dbDirect.transaction>[0]>[0];

/**
 * Whatever can run statements: the app-facing `db`, or a `transaction()` handle.
 *
 * A repository helper that another repository calls MID-transaction takes one of
 * these and defaults to `db`, so the same function works standalone and as a
 * step inside someone else's transaction. Without it a helper would open its own
 * statements on the queue while the caller holds it — see `deleteEnchantsFor`,
 * which every gear delete has to run before dropping its row.
 */
export type Executor = typeof db | Tx;

/** The open transaction's statement activity — see the nesting guard below. */
let openTx: { running: number; done: number } | null = null;

/** How long an open transaction may issue nothing before a caller waiting on it gives up. */
const NEST_IDLE_TICKS = 5;
const NEST_TICK_MS = 1000;

const nestError = () =>
  new Error(
    'transaction() cannot nest: the outer one holds the queue until it returns, so this ' +
      'would wait forever. Pass the `tx` down as an Executor instead.',
  );

/**
 * Run `body` in a transaction that owns the connection for its whole duration:
 * it takes the queue once, and its own statements go straight through on
 * `dbDirect`. Nothing else can slip between the BEGIN and the COMMIT, so a
 * rollback can only ever undo this body's writes.
 *
 * ALWAYS use this instead of `db.transaction` directly — that one would take the
 * queue per statement and deadlock against itself.
 *
 * **Transactions do not nest.** The outer one holds the queue for its whole
 * body, so an inner `transaction()` would wait on a queue that cannot drain
 * until it returns — a deadlock, and a silent one: the app would simply stop
 * writing. A repository function that is BOTH a public entry point and a step
 * inside someone else's transaction therefore takes an optional {@link Executor}
 * and opens a transaction only when it wasn't given one (`setMember`,
 * `updateCharacter`).
 *
 * **Overlapping callers simply queue.** Two taps in a row are not a nested call,
 * and nothing at call time tells the two apart (Hermes has no async context). What
 * does is what happens next: an unrelated transaction keeps issuing statements and
 * finishes, while one awaiting a nested call goes silent for good. So a caller that
 * arrives mid-transaction waits its turn, and is rejected with the error naming the
 * fix only once the open one has been idle for {@link NEST_IDLE_TICKS} seconds.
 */
export function transaction<T>(body: (tx: Tx) => Promise<T>): Promise<T> {
  const blocker = openTx;
  let started = false;
  let abandoned = false;

  const run = enqueue(async () => {
    started = true;
    if (abandoned) throw nestError();
    openTx = { running: 0, done: 0 };
    try {
      return await dbDirect.transaction(body);
    } finally {
      openTx = null;
    }
  });
  if (!blocker) return run;

  const watchdog = new Promise<never>((_, reject) => {
    let seen = blocker.done;
    let idle = 0;
    const tick = () => {
      if (started || openTx !== blocker) return;
      idle = blocker.running === 0 && blocker.done === seen ? idle + 1 : 0;
      seen = blocker.done;
      if (idle >= NEST_IDLE_TICKS) {
        abandoned = true;
        reject(nestError());
      } else setTimeout(tick, NEST_TICK_MS);
    };
    setTimeout(tick, NEST_TICK_MS);
  });
  return Promise.race([run, watchdog]);
}

/**
 * Close the connection. Callers that then touch the DB FILE (restore) must do
 * this first; the next `connection()` reopens on whatever is on disk.
 *
 * `connection()` waits on the close rather than racing it, so nothing can reopen
 * the file while a restore is swapping it.
 */
export async function closeConnection(): Promise<void> {
  const open = handle;
  handle = null;
  if (!open) return;

  const done = (async () => {
    try {
      await (await open).closeAsync();
    } catch {
      // already closed / never opened — ignore
    }
  })();
  closing = done;
  try {
    await done;
  } finally {
    if (closing === done) closing = null;
  }
}

/** Close + delete the DB (used to auto-heal a failed/stale migration in dev). */
export async function resetDatabase(): Promise<void> {
  await closeConnection();
  try {
    await deleteDatabaseAsync(DATABASE_NAME);
  } catch {
    // not present — ignore
  }
}
