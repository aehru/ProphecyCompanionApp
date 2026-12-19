import { useRouter } from 'expo-router';
import React from 'react';
import { IconButton } from 'react-native-paper';

import { dsIcon } from '@/components/ui/icon';

/**
 * Header entry to the combat screen — beside the dice roller on every
 * character tab (the Fiche re-adds both, since it overrides `headerRight`).
 */
export default function CombatButton({ characterId }: { characterId: number }) {
  const router = useRouter();
  return (
    <IconButton
      testID="enter-combat"
      icon={dsIcon('crossedSwords')}
      accessibilityLabel="Mode combat"
      onPress={() => router.push(`/character/${characterId}/combat`)}
    />
  );
}
