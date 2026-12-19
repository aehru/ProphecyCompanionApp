import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, ThemeProvider } from 'react-native-paper';

import Icon, { type IconName } from '@/components/ui/icon';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { inCardTheme } from '@/theme/prophecyTheme';

/**
 * Prophecy Mobile DS section: a CARD — surface fill, 12dp corners, gold
 * hairline — headed by an optional leading icon and a Cinzel title, so each
 * block reads as one whole instead of loose rows on the page. Its children get
 * {@link inCardTheme}: the surface ladder shifted one step, so the weapon,
 * spell and item cards inside stay distinct from the card holding them without
 * any of them knowing where they sit. Pass `icon` to add the DS
 * leading glyph; omit it for a plain title + rule. `helper` is a small trailing
 * note (e.g. an edit hint).
 *
 * Pass `collapsible` to turn the header into a disclosure — the same one
 * `SectionHeader` already draws for the spell catalogue's groups, so a folded
 * section looks identical wherever it appears. With `defaultExpanded={false}`
 * the section starts folded: for a block that is occasionally useful but always
 * in the way otherwise. Omit `title` for a card with no header at all — a
 * pager page whose tab already names it. The state is the card's own; a caller that needs to
 * drive the fold from outside should use `<SectionHeader>` directly.
 */
export default function SectionCard({
  title,
  children,
  helper,
  icon,
  collapsible = false,
  defaultExpanded = true,
}: {
  title?: string;
  helper?: string;
  icon?: IconName;
  collapsible?: boolean;
  /** Only read when `collapsible`; a plain section is always open. */
  defaultExpanded?: boolean;
  children: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const theme = useProphecyTheme();
  const inner = useMemo(() => inCardTheme(theme), [theme]);

  return (
    <View
      style={[
        styles.section,
        { backgroundColor: theme.colors.surface, borderColor: theme.prophecy.border },
      ]}>
      {title ? (
        <SectionHeader
          title={title}
          helper={helper}
          icon={icon}
          // Both undefined unless collapsible: `onPress` is what turns the header
          // into a button and puts the chevron there.
          expanded={collapsible ? expanded : undefined}
          onPress={collapsible ? () => setExpanded((open) => !open) : undefined}
        />
      ) : null}
      {!collapsible || expanded ? <ThemeProvider theme={inner}>{children}</ThemeProvider> : null}
    </View>
  );
}

/**
 * The header row on its own — for a virtualized list, where the section's rows
 * are items rather than children (`SectionList`'s `renderSectionHeader`).
 *
 * Pass `onPress` to make it a **disclosure**: the whole row becomes the tap
 * target (a 16px chevron alone is a miss on a phone) and a chevron appears at
 * the end, pointing right when folded and down when `expanded`.
 */
export function SectionHeader({
  title,
  helper,
  icon,
  expanded,
  onPress,
}: {
  title: string;
  helper?: string;
  icon?: IconName;
  /** Only meaningful with `onPress`; drives the chevron and the a11y state. */
  expanded?: boolean;
  onPress?: () => void;
}) {
  const theme = useProphecyTheme();
  // The lighter gold reads better on a dark card; on parchment the deep brown.
  const titleColor = theme.dark ? theme.colors.secondary : theme.colors.primary;
  const row = (
    <View style={styles.header}>
      {icon ? <Icon name={icon} size={15} color={titleColor} /> : null}
      <Text variant="titleSmall" style={[styles.title, { color: titleColor }]}>
        {title}
      </Text>
      {helper ? (
        <Text
          variant="titleSmall"
          style={[styles.helper, { color: theme.colors.onSurfaceVariant }]}>
          {helper}
        </Text>
      ) : null}
      {onPress ? (
        <View style={[styles.chevron, expanded ? styles.chevronOpen : null]}>
          <Icon name="chev" size={16} color={theme.colors.onSurfaceVariant} />
        </View>
      ) : null}
    </View>
  );

  if (!onPress) return row;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityHint="Replie ou déplie cette section">
      {row}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 20 },
  // Takes the free width so a helper/chevron sits at the row's end.
  title: { flex: 1, fontFamily: 'Cinzel_600SemiBold' },
  helper: { flexShrink: 0, fontSize: 12 },
  // Rotated rather than a second glyph, so the fold reads as one motion.
  chevron: { flexShrink: 0 },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
});
