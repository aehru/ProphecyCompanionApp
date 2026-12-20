// One attribut's COMP · MOD · TOT block in read mode — a pager page, or one
// section of the search results.
//
// Both are a DS <SectionCard>. A PAGE's card carries no title: the strip already
// names the attribut, so a « Physique » header right under the « Physique » tab
// would only repeat it — its first row is the attribut value and the legend. In
// the search results the strip is covered and nothing else names the group, so
// the caller passes `title` and the card gets its header back.

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';

import {
  SkillColumnLegend,
  SkillRows,
  type SkillLineData,
} from '@/components/campaign/skill-groups-view';
import SectionCard from '@/components/ui/section-card';
import type { Favorites } from '@/hooks/use-favorites';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import type { SkillGroup } from '@/lib/skill-groups';

export default function SkillsReadPage({
  group,
  attrVal,
  title,
  onRoll,
  pins,
}: {
  /** The attribut's group, or undefined when nothing is trained in it. */
  group?: SkillGroup;
  /** The sheet's attribut value — the group carries it, but an empty one has none. */
  attrVal: number;
  /** Set outside the pager, where the attribut isn't named by the strip. */
  title?: string;
  /** Tapping a TOT rolls against it. Absent on a read-only reading. */
  onRoll?: (skill: SkillLineData) => void;
  /** Adds the « épingler au combat » star on each row (the combat screen). */
  pins?: Favorites;
}) {
  const theme = useProphecyTheme();

  const body = (
    <>
      {title ? (
        <View style={styles.legendRow}>
          <SkillColumnLegend density="comfortable" />
        </View>
      ) : (
        // No title: the attribut value takes the eyebrow's place, and the legend
        // rides the same rule instead of needing a row of its own.
        <View style={styles.header}>
          <Text style={[styles.attr, { color: theme.colors.onSurfaceVariant }]}>
            Attribut: {attrVal}
          </Text>
          <SkillColumnLegend density="comfortable" />
        </View>
      )}

      {group ? (
        <SkillRows group={group} density="comfortable" onRoll={onRoll} pins={pins} />
      ) : (
        <Text style={[styles.empty, { color: theme.colors.onSurfaceVariant }]}>
          Aucune compétence.
        </Text>
      )}
    </>
  );

  return (
    <SectionCard title={title} helper={title ? `Attribut: ${attrVal}` : undefined}>
      {body}
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  legendRow: { alignItems: 'flex-end' },
  attr: { fontSize: 12 },
  empty: { textAlign: 'center', paddingVertical: 14, fontStyle: 'italic' },
});
