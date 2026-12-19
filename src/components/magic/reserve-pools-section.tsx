// The magic pools a caster spends: the global réserve and each known sphère,
// tapped bullet by bullet. The Réserve tab and the combat screen share it.

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';

import Bullets from '@/components/bullets';
import SectionCard from '@/components/ui/section-card';
import { SPHERES } from '@/constants/prophecy';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';

export default function ReservePoolsSection({
  rec,
  stRec,
  editing,
  onSetCurrent,
}: {
  /** Numeric view of the character row (maximums). */
  rec: Record<string, number>;
  /** Numeric view of actual_state (current values). */
  stRec: Record<string, number>;
  /** Unlocks tapping the bullets. */
  editing: boolean;
  onSetCurrent: (key: string, value: number) => void;
}) {
  const theme = useProphecyTheme();
  const dotColor = editing ? theme.colors.primary : theme.colors.onSurfaceVariant;
  const knownSpheres = SPHERES.filter((s) => (rec[`${s.key}Max`] ?? 0) > 0);

  return (
    <SectionCard title="RÉSERVE" icon="magic">
      <View style={styles.sphereRow}>
        <Text style={styles.sphereLabel}>Globale</Text>
        <Bullets
          count={rec.reserveMagiqueMax ?? 0}
          filled={stRec.reserveMagiqueCurrent ?? 0}
          perRow={5}
          color={dotColor}
          size={18}
          gap={6}
          onSet={editing ? (n) => onSetCurrent('reserveMagiqueCurrent', n) : undefined}
        />
      </View>

      {knownSpheres.map((s) => {
        const curKey = `${s.key}Current`;
        return (
          <View
            key={s.key}
            style={[
              styles.sphereRow,
              styles.sphereDivider,
              { borderTopColor: theme.colors.outlineVariant },
            ]}>
            <Text style={styles.sphereLabel}>{s.label}</Text>
            <Bullets
              count={rec[`${s.key}Max`] ?? 0}
              filled={stRec[curKey] ?? 0}
              perRow={5}
              color={dotColor}
              size={18}
              gap={6}
              onSet={editing ? (n) => onSetCurrent(curKey, n) : undefined}
            />
          </View>
        );
      })}
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  sphereRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  sphereDivider: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  sphereLabel: { width: 72, fontSize: 15, lineHeight: 16 },
});
