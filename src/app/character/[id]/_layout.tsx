import { Stack } from 'expo-router';
import React from 'react';

import DiceRollerButton from '@/components/dice-roller-button';

/**
 * Per-character stack. The `(tabs)` group is the character sheet with a bottom
 * navbar (Résumé / Compétences / Armes) and draws its own header. Each tab flips
 * between a read view and a live edit mode in place — no separate status screen.
 * `weapon/[wid]` opens the weapon editor as a modal over the tabs.
 */
export default function CharacterLayout() {
  return (
    <Stack
      screenOptions={{
        headerTitleStyle: { fontFamily: 'Cinzel_600SemiBold' },
        // Modal editors and catalogues get the dice roller too — a damage
        // formula is read here as often as anywhere else.
        headerRight: () => <DiceRollerButton />,
      }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      {/* Full screen, not a modal: a fight lasts, and leaving it ends it. */}
      <Stack.Screen name="combat" options={{ title: 'Combat' }} />
      <Stack.Screen
        name="weapon/catalog"
        options={{
          presentation: 'modal',
          title: "Catalogue d'armes",
        }}
      />
      <Stack.Screen
        name="weapon/[wid]"
        options={{
          presentation: 'modal',
          title: "Modifier l'arme",
        }}
      />
      <Stack.Screen
        name="armor/catalog"
        options={{
          presentation: 'modal',
          title: "Catalogue d'armures",
        }}
      />
      <Stack.Screen
        name="armor/[aid]"
        options={{
          presentation: 'modal',
          title: "Modifier l'armure",
        }}
      />
      <Stack.Screen
        name="shield/catalog"
        options={{
          presentation: 'modal',
          title: 'Catalogue de boucliers',
        }}
      />
      <Stack.Screen
        name="shield/[sid]"
        options={{
          presentation: 'modal',
          title: 'Modifier le bouclier',
        }}
      />
      <Stack.Screen
        name="spell/catalog"
        options={{
          presentation: 'modal',
          title: 'Catalogue de sorts',
        }}
      />
      <Stack.Screen
        name="spell/[sid]"
        options={{
          presentation: 'modal',
          title: 'Modifier le sortilège',
        }}
      />
      <Stack.Screen
        name="trait/catalog"
        options={{
          presentation: 'modal',
          title: 'Avantages et désavantages',
        }}
      />
      <Stack.Screen
        name="trait/[tid]"
        options={{
          presentation: 'modal',
          // Not « Modifier … » like the gear editors: this one opens on the
          // entry as it reads, and the FAB is what flips it to a form.
          title: "Détail de l'entrée",
        }}
      />
      <Stack.Screen
        name="privilege/catalog"
        options={{
          presentation: 'modal',
          title: 'Privilèges',
        }}
      />
      <Stack.Screen
        name="privilege/[pid]"
        options={{
          presentation: 'modal',
          title: 'Détail du privilège',
        }}
      />
      <Stack.Screen
        name="enchant/[eid]"
        options={{
          presentation: 'modal',
          title: "Modifier l'enchantement",
        }}
      />
      <Stack.Screen
        name="manoeuvre/catalog"
        options={{
          presentation: 'modal',
          title: 'Manœuvres de combat',
        }}
      />
      <Stack.Screen
        name="favor/catalog"
        options={{
          presentation: 'modal',
          title: 'Faveurs',
        }}
      />
      <Stack.Screen
        name="effects"
        options={{
          presentation: 'modal',
          title: 'Effets actifs',
        }}
      />
      <Stack.Screen
        name="xp"
        options={{
          presentation: 'modal',
          title: 'Expérience',
        }}
      />
      <Stack.Screen
        name="enchant/catalog"
        options={{
          presentation: 'modal',
          title: 'Sort de l’enchantement',
        }}
      />
    </Stack>
  );
}
