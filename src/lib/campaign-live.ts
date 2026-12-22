// Live-broadcast policy helpers (pure, unit-tested). The sync pushes the whole
// SharedCharacter; `projectionSignature` lets the sync layer compare snapshots
// and skip no-op refetches (drizzle live queries re-fire on ANY write to a
// watched table, most of which don't touch the projection at all).
//
// ANY visible change pushes — in-play values (wounds, resources, tendances,
// conditions, initiative, active effects) AND sheet edits (caractéristiques,
// attributs, maxes, skills): a player finishing a character edit syncs to the
// GM within one debounce, no "edit finished" event needed. The 5s debounce
// absorbs typing bursts while the edit FAB is open.

import { shareMsg, unshareMsg } from '@/lib/campaign-protocol';
import type { SharedCharacter } from '@/lib/character-share';

/** Debounce between the last projection change and the push to the server. */
export const LIVE_DEBOUNCE_MS = 5000;

/**
 * Set difference between two share lists (character uuids). The broadcaster
 * diffs the previous shared set against the current one on every change:
 * `removed` uuids get an immediate `unshare` on the live socket (the ghost-
 * roster fix), `added` ones simply start pushing.
 */
export function diffShares(
  prev: string[],
  next: string[],
): { added: string[]; removed: string[] } {
  const prevSet = new Set(prev);
  const nextSet = new Set(next);
  return {
    added: next.filter((id) => !prevSet.has(id)),
    removed: prev.filter((id) => !nextSet.has(id)),
  };
}

/**
 * A stable string of the whole projection. `toSharedCharacter` builds its
 * object with a fixed key order, so identical projections stringify
 * identically — two snapshots differ iff something the GM can see changed.
 */
export function projectionSignature(shared: SharedCharacter): string {
  return JSON.stringify(shared);
}

/** One shared character as it stands now. */
export interface ShareSnapshot {
  uuid: string;
  projection: SharedCharacter;
}

/**
 * Decides what one live connection sends as the shared set changes: a new
 * character goes out at once, a removed one is unshared at once, a changed one
 * waits for the debounce.
 *
 * A pending push always belongs to the LATEST snapshot. Every `update` drops the
 * previous timer first, even when nothing is left to send: a timer that outlived
 * its snapshot would push a value the player already undid, or re-share a
 * character they just withdrew.
 */
export class ShareBroadcaster {
  private readonly send: (msg: object) => void;
  /** Last pushed projection signature per character uuid. */
  private readonly lastSigs = new Map<string, string>();
  private prevUuids: string[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(send: (msg: object) => void) {
    this.send = send;
  }

  /** The connection is fresh: the next `update` pushes every character. */
  resync(): void {
    this.cancel();
    this.lastSigs.clear();
  }

  /** Drop the pending push, if any. */
  cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Call only while online, so a removal is never consumed without being sent. */
  update(shared: readonly ShareSnapshot[]): void {
    this.cancel();

    const uuids = shared.map((s) => s.uuid);
    for (const uuid of diffShares(this.prevUuids, uuids).removed) {
      this.send(unshareMsg(uuid));
      this.lastSigs.delete(uuid);
    }
    this.prevUuids = uuids;

    const changed: ShareSnapshot[] = [];
    for (const s of shared) {
      const last = this.lastSigs.get(s.uuid);
      if (last === undefined) this.push(s);
      else if (last !== projectionSignature(s.projection)) changed.push(s);
    }
    if (changed.length > 0) {
      this.timer = setTimeout(() => {
        this.timer = null;
        changed.forEach((s) => this.push(s));
      }, LIVE_DEBOUNCE_MS);
    }
  }

  private push(s: ShareSnapshot): void {
    this.lastSigs.set(s.uuid, projectionSignature(s.projection));
    this.send(shareMsg(s.uuid, s.projection));
  }
}
