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
 * ended without leaving the sheet mid-fight. With nothing running it shrinks
 * to a plain line: an empty card would cost a whole block for one sentence.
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
        style={
          active.length > 0
            ? [
                styles.card,
                { borderColor: theme.prophecy.border, backgroundColor: theme.colors.surface },
              ]
            : styles.line
        }>
        <View style={styles.header}>
          <Icon name="fire" size={16} color={theme.colors.secondary} />
          <Text
            variant={active.length > 0 ? 'titleSmall' : 'bodyMedium'}
            style={[
              styles.title,
              active.length > 0
                ? { color: theme.dark ? theme.colors.secondary : theme.colors.primary }
                : { color: theme.colors.onSurfaceVariant, fontFamily: 'NotoSans_400Regular' },
            ]}>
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
  card: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
  line: { paddingHorizontal: 12, paddingVertical: 2 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // Same title as a <SectionCard>, so the strip reads as one of them.
  title: { flex: 1, fontFamily: 'Cinzel_600SemiBold' },
  link: { fontSize: 12, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, maxWidth: '100%' },
  chipText: { fontSize: 12 },
});
