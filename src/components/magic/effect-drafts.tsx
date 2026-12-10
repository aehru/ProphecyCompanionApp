import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';

import SelectField from '@/components/ui/select-field';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { choiceOptions, type EffectDraft, effectDrafts } from '@/lib/cast';
import type { FormulaVars } from '@/lib/formula';
import type { GearKind } from '@/lib/gear-bonus';
import { effectTargetLabel, effectValueLabel } from '@/lib/modifiers';
import type { CastEffect } from '@/repositories/cast';
import { skillsQuery } from '@/repositories/skills';

type Timing = Omit<CastEffect, 'target' | 'value'>;

/**
 * The effects « Lancer le sort » / « Déclencher » would start, from the
 * source's `modifiers`, plus the targets the player picked for each `?`.
 * `build` turns them into the writer's list; with nothing usable it falls
 * back to the single bare effect the dialogs started before modifiers existed.
 */
export function useEffectDrafts(
  raw: string | null | undefined,
  vars: FormulaVars,
  gear: { kind: GearKind; id: number } | null = null,
) {
  const drafts = effectDrafts(raw, vars, gear);
  const [picks, setPicks] = useState<Record<number, string>>({});
  const targetOf = (d: EffectDraft, i: number) => d.target ?? picks[i] ?? null;
  const usable = drafts.map((d, i) => ({ d, i })).filter(({ d }) => d.problem == null);
  return {
    drafts,
    picks,
    pick: (i: number, key: string) => setPicks((p) => ({ ...p, [i]: key })),
    /** Every `?` answered — « Lancer » waits for it rather than guessing one. */
    ready: usable.every(({ d, i }) => targetOf(d, i) != null),
    build: (timing: Timing): CastEffect[] =>
      usable.length === 0
        ? [timing]
        : usable.map(({ d, i }) => ({ ...timing, target: targetOf(d, i) ?? 'all', value: d.value })),
  };
}

/** The pre-filled effects, one line each; a `?` gets its picker inline. */
export function EffectDraftList({
  characterId,
  drafts,
  picks,
  onPick,
}: {
  characterId: number;
  drafts: EffectDraft[];
  picks: Record<number, string>;
  onPick: (i: number, key: string) => void;
}) {
  const theme = useProphecyTheme();
  const { data: skills } = useLiveQuery(skillsQuery(characterId), [characterId]);
  const muted = { color: theme.colors.onSurfaceVariant };
  if (drafts.length === 0) return null;

  return (
    <View style={styles.list}>
      {drafts.map((d, i) => {
        const value = effectValueLabel(d.target ?? picks[i], d.value);
        if (d.problem) {
          return (
            <Text key={i} style={[styles.line, muted]}>
              {value} · {d.problem}
            </Text>
          );
        }
        if (d.target) {
          return (
            <Text key={i} style={styles.line}>
              {effectTargetLabel(d.target)} {value}
            </Text>
          );
        }
        return (
          <View key={i} style={styles.choice}>
            <Text style={styles.line}>{value} · au choix</Text>
            <SelectField
              label="Cible"
              options={choiceOptions(d.among ?? 'any', (skills ?? []).map((s) => s.name))}
              value={picks[i] ?? ''}
              onChange={(key) => onPick(i, key)}
              searchable={d.among === 'skill' || d.among === 'any'}
              // A floating Paper Menu does not open inside a dialog's Portal.
              inline
            />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 4, paddingLeft: 8 },
  line: { fontSize: 13 },
  choice: { gap: 4 },
});
