import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { ThemeProvider } from 'react-native-paper';

import { SectionHeader } from '@/components/ui/section-card';
import type { IconName } from '@/components/ui/icon';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { inCardTheme } from '@/theme/prophecyTheme';

/**
 * A catalogue section whose fold is driven from outside (see `useFolds`) — the
 * `<SectionHeader>` disclosure the trait and spell catalogues draw, with the row
 * count on the header so a folded section still says how much it holds.
 *
 * Drawn as a card, like `<SectionCard>`: folded, a catalogue reads as a short
 * stack of headings; open, the rows sit inside the card under hairline dividers
 * (each `<CatalogRow>` draws the one above it).
 */
export default function FoldSection({
  title,
  icon,
  count,
  open,
  onToggle,
  children,
}: {
  title: string;
  icon?: IconName;
  count?: number;
  open: boolean;
  /** Omit for a heading that cannot fold (the only section on the page). */
  onToggle?: () => void;
  children: React.ReactNode;
}) {
  const theme = useProphecyTheme();
  const inner = useMemo(() => inCardTheme(theme), [theme]);
  return (
    <View
      style={[
        styles.section,
        { backgroundColor: theme.colors.surface, borderColor: theme.prophecy.border },
      ]}>
      <View style={styles.header}>
        <SectionHeader
          title={title}
          icon={icon}
          helper={count === undefined ? undefined : String(count)}
          expanded={open}
          onPress={onToggle}
        />
      </View>
      {open ? <ThemeProvider theme={inner}>{children}</ThemeProvider> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, borderWidth: 1 },
  header: { minHeight: 40, justifyContent: 'center' },
});
