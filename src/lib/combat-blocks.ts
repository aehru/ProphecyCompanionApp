// The blocks the combat screen can show, and which ones a character sees.
//
// PURE so the default and the stored-preference parsing are testable. The
// choice itself is a DEVICE preference per character (AsyncStorage, never
// exported — see hooks/use-combat-blocks): it is how this player likes to lay
// out the screen, not part of the sheet.

export const COMBAT_BLOCKS = [
  { key: 'health', label: 'Santé', hint: 'blessures' },
  { key: 'resources', label: 'Ressources', hint: 'maîtrise, chance' },
  { key: 'initiative', label: 'Initiative', hint: 'dés et cumul' },
  { key: 'skills', label: 'Compétences', hint: 'raccourcis épinglés' },
  { key: 'weapons', label: 'Armes', hint: 'attaque en un tap' },
  { key: 'defense', label: 'Défense', hint: 'armure, bouclier' },
  { key: 'magic', label: 'Magie', hint: 'réserve, sorts favoris' },
  { key: 'manoeuvres', label: 'Manœuvres', hint: 'favorites' },
  { key: 'effects', label: 'Effets actifs', hint: 'bonus et malus' },
] as const;

export type CombatBlock = (typeof COMBAT_BLOCKS)[number]['key'];
export type CombatBlocks = Record<CombatBlock, boolean>;

/**
 * What a character sees before choosing anything: every block, except Magie
 * for someone with no sortilège and no réserve — a warrior should not have to
 * hide it by hand.
 */
export function defaultCombatBlocks(sheet: { knownSpells: number; reserveMax: number }): CombatBlocks {
  const all = Object.fromEntries(COMBAT_BLOCKS.map((b) => [b.key, true])) as CombatBlocks;
  return { ...all, magic: sheet.knownSpells > 0 || sheet.reserveMax > 0 };
}

/**
 * Read a stored choice over the defaults. Unknown keys are dropped and missing
 * ones keep their default, so a block added in a later version shows up on its
 * own; anything unreadable is no choice at all.
 */
export function parseCombatBlocks(raw: string | null, defaults: CombatBlocks): CombatBlocks {
  return { ...defaults, ...storedChoices(raw) };
}

/**
 * The stored string once `key` is flipped from what the screen showed. Only the
 * blocks the player actually tapped are written, so every other one keeps
 * following its default (Magie appears on its own once a spell is learnt).
 */
export function toggleCombatBlock(raw: string | null, key: CombatBlock, shown: boolean): string {
  return JSON.stringify({ ...storedChoices(raw), [key]: !shown });
}

/** The valid choices in a stored string; anything unreadable is no choice at all. */
function storedChoices(raw: string | null): Partial<CombatBlocks> {
  if (!raw) return {};
  try {
    const stored: unknown = JSON.parse(raw);
    if (!stored || typeof stored !== 'object') return {};
    const out: Partial<CombatBlocks> = {};
    for (const b of COMBAT_BLOCKS) {
      const v = (stored as Record<string, unknown>)[b.key];
      if (typeof v === 'boolean') out[b.key] = v;
    }
    return out;
  } catch {
    return {};
  }
}
