import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

import { parseCombatBlocks, toggleCombatBlock, type CombatBlock, type CombatBlocks } from '@/lib/combat-blocks';

const keyOf = (characterId: number) => `combat.blocks.${characterId}`;

/**
 * Which combat blocks this character shows — a DEVICE preference per character
 * (AsyncStorage, never exported), laid over `defaults` by `parseCombatBlocks`.
 * Only the raw string is held, so defaults that arrive after the first render
 * (the spells query) still apply to every block the player never touched.
 */
export function useCombatBlocks(characterId: number, defaults: CombatBlocks) {
  const [raw, setRaw] = useState<string | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(keyOf(characterId))
      .then(setRaw)
      .catch(() => {});
  }, [characterId]);

  const blocks = parseCombatBlocks(raw, defaults);

  const toggle = (key: CombatBlock) => {
    const next = toggleCombatBlock(raw, key, blocks[key]);
    setRaw(next);
    void AsyncStorage.setItem(keyOf(characterId), next).catch(() => {});
  };

  return { blocks, toggle };
}
