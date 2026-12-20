import React from 'react';
import { StyleSheet, View, type TextInputInstance } from 'react-native';

import NumberField from '@/components/number-field';
import { MONEY } from '@/constants/prophecy';

/** Keyboard "next" wiring the caller hands down for each editable field. */
export type FieldChain = (key: string) => {
  inputRef: (el: TextInputInstance | null) => void;
  returnKeyType: 'done' | 'next';
  submitBehavior: 'blurAndSubmit' | 'submit';
  onSubmitEditing: () => void;
};

/**
 * The four Drac coin counts as numeric fields, chained to each other by the
 * keyboard's "next" key. No chrome of its own — the Inventaire's `<PurseLine>`
 * opens it under its one-line summary.
 */
export default function MoneySection({
  valueOf,
  onChange,
  chain,
}: {
  valueOf: (key: string) => string;
  onChange: (key: string, text: string) => void;
  chain: FieldChain;
}) {
  return (
    <View style={styles.grid}>
      {MONEY.map((m) => (
        <NumberField
          key={m.key}
          fieldKey={m.key}
          label={m.abbr}
          value={valueOf(m.key)}
          onChange={onChange}
          style={styles.coin}
          {...chain(m.key)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  coin: { flexGrow: 1, flexBasis: 64, minWidth: 64 },
});
