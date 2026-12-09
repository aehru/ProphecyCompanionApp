import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';

import ModifierSummary from '@/components/effects/modifier-summary';
import TimePassesBar from '@/components/effects/time-passes-bar';
import Icon from '@/components/ui/icon';
import type { Effect } from '@/db/schema';
import { useEffectTargetLabel } from '@/hooks/use-effect-target-label';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { effectDurationLabel } from '@/lib/modifiers';

/** How many effects the strip names before it says « +N autres ». */
const SHOWN = 3;

/**
 * The Fiche's window onto the effects: how many are running, the first few by
 * name with what is left of them, and what they add up to on the rolls. The
 * whole card opens the « Effets actifs » screen, where they are managed. The
 * Fiche's edit toggle adds « Le temps passe » under it, so a turn can still be
 * ended without leaving the sheet mid-fight.
 */
export default function EffectsStrip({
  characterId,
  effects,
  editing,
}: {
  characterId: number;
  effects: Effect[];
  editing: boolean;
}) {
  const theme = useProphecyTheme();
  const router = useRouter();
  const { labelOf } = useEffectTargetLabel(characterId);
  const active = effects.filter((e) => !e.expired);
  const more = active.length - SHOWN;

  return (
    <View style={styles.stack}>
      <Pressable
        accessibilityRole="button"
        accessibilityHint="Ouvre les effets actifs"
        onPress={() => router.push(`/character/${characterId}/effects`)}
        style={[
          styles.card,
          { borderColor: theme.prophecy.border, backgroundColor: theme.prophecy.surfaceContainerLow },
        ]}>
        <View style={styles.header}>
          <Icon name="fire" size={16} color={theme.colors.secondary} />
          <Text variant="titleSmall" style={[styles.title, { color: theme.colors.primary }]}>
            {active.length > 0 ? `Effets actifs · ${active.length}` : 'Aucun effet actif'}
          </Text>
          <Text style={[styles.link, { color: theme.colors.primary }]}>
            {active.length > 0 ? 'Tout voir' : 'Ajouter'}
          </Text>
          <Icon name="chev" size={16} color={theme.colors.primary} />
        </View>
        {active.length > 0 ? (
          <View style={styles.chips}>
            {active.slice(0, SHOWN).map((e) => (
              <View key={e.id} style={[styles.chip, { backgroundColor: theme.prophecy.surfaceContainerHigh }]}>
                <Text style={styles.chipText} numberOfLines={1}>
                  {e.label.trim() || labelOf(e.target)} · {effectDurationLabel(e)}
                </Text>
              </View>
            ))}
            {more > 0 ? (
              <View style={[styles.chip, { backgroundColor: theme.prophecy.surfaceContainerHigh }]}>
                <Text style={styles.chipText}>+{more} {more > 1 ? 'autres' : 'autre'}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
        <ModifierSummary effects={effects} labelOf={labelOf} />
      </Pressable>
      {editing ? <TimePassesBar characterId={characterId} effects={effects} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 8 },
  card: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, letterSpacing: 1.6, textTransform: 'uppercase' },
  link: { fontSize: 12, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, maxWidth: '100%' },
  chipText: { fontSize: 12 },
});
