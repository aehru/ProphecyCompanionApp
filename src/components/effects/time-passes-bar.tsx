import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';

import { TIME_UNITS } from '@/constants/prophecy';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { tickUnit } from '@/repositories/effects';
import { detachWrite } from '@/repositories/log';

/**
 * « Le temps passe » — one −1 button per unit that still has an active effect.
 * PERMANENT_UNIT is not in TIME_UNITS, so permanent effects never offer one,
 * and with nothing left to tick the bar renders nothing at all.
 */
export default function TimePassesBar({
  characterId,
  effects,
}: {
  characterId: number;
  effects: readonly { expired: boolean; durationUnit: string }[];
}) {
  const theme = useProphecyTheme();
  const liveUnits = TIME_UNITS.filter((u) =>
    effects.some((e) => !e.expired && e.durationUnit === u.key),
  );
  if (liveUnits.length === 0) return null;

  return (
    <View style={styles.block}>
      <Text style={[styles.label, { color: theme.colors.onSurfaceVariant }]}>Le temps passe :</Text>
      <View style={styles.row}>
        {liveUnits.map((u) => (
          <Button
            key={u.key}
            mode="outlined"
            compact
            icon="clock-minus-outline"
            onPress={() => detachWrite('effects', tickUnit(characterId, u.key), { characterId })}>
            {u.label} −1
          </Button>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 6 },
  label: { fontSize: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
