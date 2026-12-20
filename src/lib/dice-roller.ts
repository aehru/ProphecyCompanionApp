import type { IconName } from '@/components/ui/icon';
import type { RollContext } from '@/lib/roll';

/**
 * The app-level dice roller, as a module-level store rather than a React
 * context — the same shape as {@link Alert} in `lib/alert`, and for the same
 * reason.
 *
 * A provider only reaches what sits BELOW it in the tree, and Paper's `Portal`
 * does not: a portal's children render under the `PortalHost` inside
 * `<PaperProvider>`, which is ABOVE everything `_layout` mounts. So the GM
 * sheet's bottom sheet — a `Portal` + `Modal` — threw
 * « useDiceRoller must be used within DiceRollerProvider » the moment an NPC's
 * gear tried to roll, and every DsDialog would have done the same. A store has
 * no tree position, so it works from a portal, a dialog, or a non-component
 * module alike.
 *
 * What is kept between opens: the die size, and the last total (and the
 * difficulté it was read against) of each roll that names a `source` — so
 * « Lancer le sort » can start from the cast just rolled.
 * Nothing else: the dialog is mounted only WHILE open ({@link DiceRollerHost}),
 * so its state is recreated on every open. Neither is persisted: an app restart
 * is back to D10, Prophecy's usual die, and to no remembered roll.
 */

/** Prophecy's die. The picker can move off it for a session, never past a restart. */
const DEFAULT_SIDES = 10;

/**
 * What the roll leads to once it has a result — « Lancer le sort » from a spell
 * card. A callback rather than a route: the next dialog belongs to the screen
 * that opened the roller, and only that screen knows how to open it.
 */
export type RollerNext = { label: string; run: () => void; icon?: IconName };

/** An open roller: the context it was opened against, and the current die size. */
export type RollerRequest = {
  /** What is being tested, or null for the free-form roller (the header button). */
  context: RollContext | null;
  sides: number;
  /** Offered once the roll resolves; gone with the roller. */
  next?: RollerNext;
};

// Reference-stable between changes: the host feeds this straight to
// `useSyncExternalStore`, which loops forever on a fresh object per read.
let request: RollerRequest | null = null;
let sides = DEFAULT_SIDES;
const subscribers = new Set<() => void>();
/** A resolved roll as a later screen picks it up. */
export type RememberedRoll = { total: number; difficulty: number };

const lastRolls = new Map<string, RememberedRoll>();

function emit() {
  for (const notify of subscribers) notify();
}

/** Subscribe to roller changes; returns the unsubscribe. For `useSyncExternalStore`. */
export function subscribeRoller(onChange: () => void) {
  subscribers.add(onChange);
  return () => {
    subscribers.delete(onChange);
  };
}

/** The open roller, or null. */
export function currentRoller(): RollerRequest | null {
  return request;
}

/**
 * Open the roller. Reopening it resets the count and clears the last result.
 * With a `context`, the roller opens against it and rolls a D10 immediately —
 * a tap on a value is a request to roll, not to fill a form. The context is not
 * kept: reopening from a header is always contextless, unlike the die size.
 * Neither is `next`.
 */
export function openRoller(context?: RollContext, next?: RollerNext) {
  request = { context: context ?? null, sides, next };
  emit();
}

/** Pick the die size. Held for the session, whether or not the roller is open. */
export function setRollerSides(next: number) {
  sides = next;
  if (request) request = { ...request, sides };
  emit();
}

export function dismissRoller() {
  if (request === null) return;
  request = null;
  emit();
}

/**
 * Record a resolved roll under its context's `source`; the latest wins. The
 * difficulté rides along because the player (or the GM) may have changed it in
 * the roller, and re-reading the total against another one changes the NR.
 */
export function rememberRoll(source: string, roll: RememberedRoll) {
  lastRolls.set(source, roll);
}

/** The last roll made for `source` this session, or null. */
export function lastRoll(source: string): RememberedRoll | null {
  return lastRolls.get(source) ?? null;
}

/** Drop a remembered roll once its screen has closed, so it is never offered stale. */
export function forgetRoll(source: string) {
  lastRolls.delete(source);
}

/** Test-only: close the roller and forget the picked die and every remembered roll. */
export function resetRoller() {
  request = null;
  sides = DEFAULT_SIDES;
  lastRolls.clear();
  emit();
}
