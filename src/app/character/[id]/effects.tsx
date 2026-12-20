import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import EffectsCard from '@/components/effects-card';
import TimePassesBar from '@/components/effects/time-passes-bar';
import TipCard from '@/components/ui/tip-card';
import { useCharacterId } from '@/hooks/use-character-id';
import { contentWidth } from '@/hooks/use-layout';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { effectsQuery } from '@/repositories/effects';
import { skillsQuery } from '@/repositories/skills';

/**
 * « Effets actifs » — every effect on the character, grouped by where it came
 * from, with « Le temps passe » pinned under the list so a turn ends in one tap
 * whatever is scrolled into view. Reached from the strip at the top of the
 * Fiche. The body is <EffectsCard>, the same one the GM's NPC editor embeds.
 */
export default function EffectsScreen() {
  const characterId = useCharacterId();
  const theme = useProphecyTheme();
  const { data: effects } = useLiveQuery(effectsQuery(characterId), [characterId]);
  const { data: skills } = useLiveQuery(skillsQuery(characterId), [characterId]);
  const list = effects ?? [];

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={[styles.container, contentWidth]}>
        {/* Here and not in EffectsCard: the GM's NPC editor embeds that card too. */}
        <TipCard screen="effects" />
        <EffectsCard
          characterId={characterId}
          effects={list}
          skills={skills ?? []}
          editing={false}
          addInHeader
        />
      </ScrollView>
      {list.some((e) => !e.expired) ? (
        <View
          style={[
            styles.bar,
            { borderTopColor: theme.prophecy.borderSoft, backgroundColor: theme.colors.surface },
          ]}>
          <View style={[contentWidth, styles.barInner]}>
            <TimePassesBar characterId={characterId} effects={list} defaultOpen />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  container: { padding: 16, paddingBottom: 32, gap: 12 },
  bar: { borderTopWidth: 1, paddingTop: 10, paddingBottom: 16 },
  // Same inset as the list above, so the buttons line up with the rows.
  barInner: { paddingHorizontal: 16 },
});
