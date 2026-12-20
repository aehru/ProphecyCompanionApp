import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';

import MoneySection, { type FieldChain } from '@/components/fiche/money-section';
import Icon from '@/components/ui/icon';
import { MONEY } from '@/constants/prophecy';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';

/**
 * The purse as ONE line above the inventory — « Bourse 3 do · 12 da · … » —
 * instead of a card of four tiles: it is read every session and edited only
 * mid-trade. Tapping the line opens the four fields; tapping again folds them.
 */
export default function PurseLine({
  valueOf,
  onChange,
  chain,
}: {
  valueOf: (key: string) => string;
  onChange: (key: string, text: string) => void;
  chain: FieldChain;
}) {
  const theme = useProphecyTheme();
  const [editing, setEditing] = useState(false);
  const summary = MONEY.map((m) => `${valueOf(m.key)} ${m.abbr}`).join(' · ');

  return (
    <View style={styles.root}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: editing }}
        accessibilityHint="Modifie le contenu de la bourse"
        onPress={() => setEditing((e) => !e)}
        style={styles.line}>
        <Icon name="coin" size={16} color={theme.colors.primary} />
        <Text style={[styles.label, { color: theme.colors.onSurfaceVariant }]}>Bourse</Text>
        <Text style={styles.summary} numberOfLines={1}>
          {summary}
        </Text>
        <Icon name={editing ? 'check' : 'edit'} size={16} color={theme.colors.onSurfaceVariant} />
      </Pressable>
      {editing ? <MoneySection valueOf={valueOf} onChange={onChange} chain={chain} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 },
  label: { fontSize: 12 },
  summary: { flex: 1, minWidth: 0, fontSize: 14, fontFamily: 'NotoSans_500Medium' },
});
