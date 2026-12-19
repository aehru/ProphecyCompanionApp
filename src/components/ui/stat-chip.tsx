import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from 'react-native-paper';

import Icon, { type IconName } from '@/components/ui/icon';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { fmtSignedMod } from '@/lib/modifiers';

/**
 * A labelled stat box. `modifier` (optional) renders a small signed badge — green
 * for a net bonus, red for a net malus. Omitted or 0 → no badge. `style` lets the
 * parent size it as a grid column (e.g. flexGrow to fill the row).
 *
 * What goes in `modifier` is the caller's call: a stat grid passes only the
 * effects aimed at that stat (the wound malus is shown once by
 * <GlobalModifierRow>, since a roll uses two stats), while an initiative die —
 * one roll on its own — passes the wound malus itself.
 */
export default function StatChip({
  label,
  value,
  modifier,
  icon,
  style,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  value: string;
  modifier?: number;
  /** Optional glyph in the label row — e.g. what an initiative die is for. */
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  /** Makes the whole tile a button — the fiche rolls the stat with it. */
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const theme = useProphecyTheme();
  const showMod = modifier != null && modifier !== 0;
  // A Pressable in both cases: with no handler it is inert and announces
  // nothing, so a tile that does nothing stays a tile rather than a dead button.
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? accessibilityLabel : undefined}
      style={({ pressed }) => [
        styles.chip,
        {
          borderColor: theme.prophecy.borderSoft,
          backgroundColor: theme.colors.surfaceVariant,
          opacity: pressed ? 0.7 : 1,
        },
        style,
      ]}>
      <View style={styles.labelRow}>
        {icon ? <Icon name={icon} size={10} color={theme.colors.secondary} /> : null}
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={[styles.label, { color: theme.colors.secondary }]}>
          {label}
        </Text>
      </View>
      <View style={styles.valueRow}>
        <Text variant="titleMedium" style={styles.value}>
          {value}
        </Text>
        {showMod ? (
          <Text
            style={[
              styles.mod,
              { color: modifier > 0 ? theme.colors.primary : theme.colors.error },
            ]}>
            {fmtSignedMod(modifier)}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // DS tile: 1px soft gold hairline, 10px radius, tonal parchment fill.
  chip: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 4,
    paddingHorizontal: 12,
    minWidth: 64,
    alignItems: 'center',
    overflow: 'hidden',
  },
  // Centers the optional glyph with the label; `label` still stretches inside it
  // so adjustsFontSizeToFit keeps its shrink room.
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 3, alignSelf: 'stretch' },
  // Engraved label: Noto Sans, uppercase, widely tracked, gold. Stretched to the
  // chip width + centered, giving adjustsFontSizeToFit room to shrink long
  // labels ("Physique") onto one line instead of clipping.
  label: {
    flexShrink: 1,
    flexGrow: 1,
    textAlign: 'center',
    fontFamily: 'NotoSans_500Medium',
    fontSize: 8,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  // value inherits Cinzel via the titleMedium variant.
  value: { fontSize: 17, lineHeight: 22 },
  mod: { fontFamily: 'NotoSans_500Medium', fontSize: 12 },
});
