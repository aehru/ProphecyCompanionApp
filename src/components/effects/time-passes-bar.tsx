import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';

import Icon from '@/components/ui/icon';
import { TIME_UNITS } from '@/constants/prophecy';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { tickUnit } from '@/repositories/effects';
import { detachWrite } from '@/repositories/log';

/**
 * « Le temps passe » — one −1 button per unit that still has an active effect.
 * PERMANENT_UNIT is not in TIME_UNITS, so permanent effects never offer one,
 * and with nothing left to tick the bar renders nothing at all.
 *
 * Folded by default: the Fiche and the GM's editor show it under the effects
 * whenever editing is on, where it is the exception rather than the task. The
 * « Effets actifs » screen, which exists to manage them, passes `defaultOpen`.
 */
export default function TimePassesBar({
  characterId,
  effects,
  defaultOpen = false,
}: {
  characterId: number;
  effects: readonly { expired: boolean; durationUnit: string }[];
  defaultOpen?: boolean;
}) {
  const theme = useProphecyTheme();
  const [open, setOpen] = useState(defaultOpen);
  const liveUnits = TIME_UNITS.filter((u) =>
    effects.some((e) => !e.expired && e.durationUnit === u.key),
  );
  if (liveUnits.length === 0) return null;

  return (
    <View style={styles.block}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.toggle}>
        <Text style={[styles.label, { color: theme.colors.onSurfaceVariant }]}>Le temps passe</Text>
        <View style={open ? styles.chevronOpen : null}>
          <Icon name="chev" size={14} color={theme.colors.onSurfaceVariant} />
        </View>
      </Pressable>
      {open ? (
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
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 6 },
  // minHeight keeps the folded line a comfortable tap target.
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 32,
    alignSelf: 'flex-start',
  },
  label: { fontSize: 12 },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
