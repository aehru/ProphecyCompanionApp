import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';

import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { modifierSummary } from '@/lib/effect-groups';
import { effectValueLabel } from '@/lib/modifiers';

/**
 * « Ce qui modifie tes jets »: one pill per target with the summed value
 * (lib/effect-groups `modifierSummary`). Renders nothing when no active effect
 * changes a number — a cast with only a durée is not a modifier.
 */
export default function ModifierSummary({
  effects,
  labelOf,
}: {
  effects: Parameters<typeof modifierSummary>[0];
  labelOf: (target: string) => string;
}) {
  const theme = useProphecyTheme();
  const sums = modifierSummary(effects);
  if (sums.length === 0) return null;

  return (
    <View style={styles.row}>
      {sums.map(({ target, value }) => (
        <View
          key={target}
          style={[
            styles.pill,
            {
              borderColor: theme.prophecy.border,
              backgroundColor: theme.prophecy.surfaceContainerLow,
            },
          ]}>
          <Text style={styles.text}>
            {labelOf(target)}{' '}
            <Text style={[styles.value, { color: value > 0 ? theme.colors.primary : theme.colors.error }]}>
              {effectValueLabel(target, value)}
            </Text>
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  text: { fontSize: 12 },
  value: { fontSize: 12, fontWeight: '700' },
});
