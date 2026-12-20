import React from 'react';
import { StyleSheet, View } from 'react-native';

import SectionCard from '@/components/ui/section-card';

/**
 * One block of the Inventaire — « Équipé » or « Dans le sac » — as a titled
 * card of gear rows; untitled on a page whose tab already names it (the
 * Enchantements). Renders nothing when empty, so a character carrying
 * nothing spare gets no empty « Dans le sac » card.
 *
 * The gear rows each draw a divider UNDER themselves (they are also stacked
 * bare on the GM's NPC sheet), so the last one is clipped here rather than
 * showing a stray rule just above the card's bottom edge.
 */
export default function GearGroup({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode[];
}) {
  if (children.length === 0) return null;
  return (
    <SectionCard title={title}>
      <View style={styles.clip}>
        <View style={styles.rows}>{children}</View>
      </View>
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  rows: { marginBottom: -1 },
});
