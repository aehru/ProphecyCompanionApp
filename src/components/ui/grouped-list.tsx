import React from 'react';
import { StyleSheet, View } from 'react-native';

import { useProphecyTheme } from '@/hooks/use-prophecy-theme';

/**
 * Rows grouped in one bordered surface, split by inset hairlines — the
 * character list and the campaign list. Rows draw no border of their own.
 * Inside a <SectionCard> the card already is that surface, so the list drops
 * its own and keeps only the dividers — a box in a box read as clutter.
 */
export default function GroupedList({
  children,
  testID,
}: {
  children: React.ReactNode;
  testID?: string;
}) {
  const theme = useProphecyTheme();
  const rows = React.Children.toArray(children);
  return (
    <View
      testID={testID}
      style={
        theme.prophecy.inCard
          ? styles.flat
          : [
              styles.list,
              {
                backgroundColor: theme.prophecy.surfaceContainerLow,
                borderColor: theme.prophecy.border,
              },
            ]
      }>
      {rows.map((row, i) => (
        <React.Fragment key={i}>
          {i > 0 ? (
            <View style={[styles.divider, { backgroundColor: theme.prophecy.borderSoft }]} />
          ) : null}
          {row}
        </React.Fragment>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { borderRadius: 18, borderWidth: 1, overflow: 'hidden' },
  // Pulled out to the card's edges so the rows' own padding stays the inset.
  flat: { marginHorizontal: -12 },
  divider: { height: 1, marginHorizontal: 16 },
});
