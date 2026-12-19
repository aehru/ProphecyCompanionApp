import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from 'react-native-paper';

import StatChip from '@/components/ui/stat-chip';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';

/**
 * A labelled grid of stat tiles — the fiche's Attributs and Caractéristiques,
 * which share ONE card (the caller's) to save a header and its margins; the
 * small `title` above each grid keeps the two apart. `stats` is a static catalogue slice;
 * the two accessors keep this component free of the character record itself, so
 * it only re-renders when a value it actually shows changes.
 */
export default function StatGrid({
  title,
  stats,
  valueOf,
  modifierOf,
  onRoll,
}: {
  title: string;
  stats: readonly { key: string; label: string }[];
  valueOf: (key: string) => string;
  modifierOf: (key: string) => number;
  /** Tapping a tile rolls that stat. Omitted where a grid is just a reading. */
  onRoll?: (key: string) => void;
}) {
  const theme = useProphecyTheme();
  return (
    <View style={styles.block}>
      <Text style={[styles.title, { color: theme.colors.onSurfaceVariant }]}>{title}</Text>
      <View style={styles.grid}>
        {stats.map((s) => (
          <StatChip
            key={s.key}
            label={s.label}
            value={valueOf(s.key)}
            modifier={modifierOf(s.key)}
            style={styles.col4}
            onPress={onRoll ? () => onRoll(s.key) : undefined}
            accessibilityLabel={`Lancer ${s.label}, ${valueOf(s.key)}`}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 4 },
  title: { fontSize: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // Grow to fill each row so tiles sit flush to both card edges (no trailing
  // gap on the right). flexBasis keeps the wrap at 4 columns.
  col4: { flexGrow: 1, flexBasis: '22%', minWidth: 0 },
});
