import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';

import Bullets from '@/components/bullets';
import SectionCard from '@/components/ui/section-card';
import { WOUND_LEVELS } from '@/constants/prophecy';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';

/**
 * SANTÉ: one single-line row per wound level — label, damage range, the bullets tracking how
 * many boxes are ticked, and the level's roll malus. In edit mode tapping a
 * bullet sets the current count. `maxOf` reads the character sheet, `currentOf`
 * the live actual_state.
 */
export default function HealthSection({
  maxOf,
  currentOf,
  onSet,
  editing,
}: {
  maxOf: (key: string) => number;
  currentOf: (key: string) => number;
  onSet: (key: string, n: number) => void;
  editing: boolean;
}) {
  const theme = useProphecyTheme();
  return (
    <SectionCard title="SANTÉ" icon="heart">
      {WOUND_LEVELS.map((w) => (
        <View key={w.key} style={styles.woundRow}>
          <Text style={styles.woundLabel}>{w.label}</Text>
          <Text style={[styles.woundRange, { color: theme.colors.onSurfaceVariant }]}>
            {w.damage}
          </Text>
          <View style={styles.woundBullets}>
            <Bullets
              count={maxOf(`${w.key}Max`)}
              filled={currentOf(`${w.key}Current`)}
              color={editing ? theme.colors.error : theme.colors.onSurfaceVariant}
              size={20}
              gap={4}
              perRow={5}
              onSet={editing ? (n) => onSet(`${w.key}Current`, n) : undefined}
            />
          </View>
          <Text style={[styles.woundMalus, { color: theme.colors.onSurfaceVariant }]}>
            {w.malus ?? ''}
          </Text>
        </View>
      ))}
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  // paddingVertical 4 + a 20dp bullet = 32dp, exactly the bullet's hitSlop
  // reach (20 + 2×6), so neighbouring rows' tap zones never overlap.
  woundRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  woundRange: { width: 48, fontSize: 14 },
  woundBullets: { flex: 1, alignItems: 'flex-end' },
  woundLabel: { width: 96, fontSize: 16 },
  woundMalus: { width: 32, textAlign: 'right', fontSize: 16 },
});
