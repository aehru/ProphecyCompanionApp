import { useLiveQuery } from 'drizzle-orm/expo-sqlite';

import { gearTargetOptions } from '@/lib/gear-bonus';
import { effectTargetLabel } from '@/lib/modifiers';
import { shieldsQuery } from '@/repositories/shields';
import { weaponsQuery } from '@/repositories/weapons';

/**
 * An effect target's display label, gear targets included (« Épée — toucher »
 * needs the weapon's name, which only the character's rows hold). Shared by
 * every place that prints an effect so a gear bonus reads the same on the
 * Fiche strip, the Effets screen and the GM's NPC editor. `gearTargets` is the
 * dialog's Cible list.
 */
export function useEffectTargetLabel(characterId: number) {
  const { data: weapons } = useLiveQuery(weaponsQuery(characterId), [characterId]);
  const { data: shields } = useLiveQuery(shieldsQuery(characterId), [characterId]);
  const gearTargets = gearTargetOptions(weapons ?? [], shields ?? []);
  const labelOf = (target: string) =>
    gearTargets.find((t) => t.key === target)?.label ?? effectTargetLabel(target);
  return { gearTargets, labelOf };
}
