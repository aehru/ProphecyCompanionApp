import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Checkbox, Text } from 'react-native-paper';

import SelectField from '@/components/ui/select-field';
import { timeUnitLabel } from '@/constants/prophecy';
import { useEffectTargetLabel } from '@/hooks/use-effect-target-label';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { choiceOptions, type EffectDraft, effectDrafts } from '@/lib/cast';
import type { FormulaVars } from '@/lib/formula';
import type { GearKind } from '@/lib/gear-bonus';
import { effectValueLabel } from '@/lib/modifiers';
import type { CastEffect } from '@/repositories/cast';
import { skillsQuery } from '@/repositories/skills';

// What « Lancer le sort » and « Déclencher » share: the durée line, and the
// « Créer l'effet » box with the effects it would start, pre-filled from the
// source spell's `modifiers`. Each dialog keeps only its own half — the roll
// and the pools for a cast, the charge for a trigger.

/**
 * A leading checkbox's label, kept by the box: Paper right-aligns it. Shared by
 * every box of the cast and trigger dialogs so they line up.
 */
export const leadingLabel = { textAlign: 'left' } as const;

/** Why « Créer l'effet » is off when the dialog has no reason of its own. */
const NO_DURATION = 'Durée non calculable : crée l’effet à la main si besoin.';
type Drafts = ReturnType<typeof useEffectDrafts>;

/**
 * The effects a dialog would start, from the source's `modifiers`, plus the
 * targets the player picked for each `?`. `build` turns them into the writer's
 * list; with nothing usable it falls back to one bare effect that only lasts.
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
    /** Every `?` answered — the commit button waits for it rather than guessing one. */
    ready: usable.every(({ d, i }) => targetOf(d, i) != null),
    /** The writer's list, or undefined when there is no number of units to start with. */
    build: (label: string, durationUnit: string, duration: number | null): CastEffect[] | undefined => {
      if (duration == null) return undefined;
      const timing = { label, durationUnit, durationRemaining: duration };
      return usable.length === 0
        ? [timing]
        : usable.map(({ d, i }) => ({
            ...timing,
            // The situation rides in the label: it is what the Effets actifs row shows.
            label: d.condition ? `${timing.label} · ${d.condition}` : timing.label,
            target: targetOf(d, i) ?? 'all',
            value: d.value,
          }));
    },
  };
}

/** One « label … value » row of a dialog's details block (Durée, Cibles). */
export function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  const theme = useProphecyTheme();
  return (
    <View style={styles.detailRow}>
      <Text style={[styles.detailText, { color: theme.colors.onSurfaceVariant }]}>{label}</Text>
      <Text style={[styles.detailText, styles.detailValue]}>{children}</Text>
    </View>
  );
}

/** « Durée   1 + NR → 3 tours » — the formula, then what it came to. */
export function DurationLine({
  raw,
  duration,
  unit,
}: {
  raw: string | null | undefined;
  duration: number | null;
  unit: string;
}) {
  const formula = (raw ?? '').trim();
  if (formula === '') return null;
  return (
    <DetailRow label="Durée">
      {formula}
      {duration != null ? (
        <>
          {' → '}
          <Text style={styles.bold}>
            {duration} {timeUnitLabel(unit, duration)}
          </Text>
        </>
      ) : null}
    </DetailRow>
  );
}

/**
 * The « Créer l'effet » box. `hint` is the dialog's own reason it cannot be
 * ticked (no roll yet, a failure); a durée that did not resolve is handled here.
 * Once ticked it lists what will be started, with a picker for each `?`.
 */
export function CreateEffectSection({
  characterId,
  checked,
  disabled = false,
  onToggle,
  hint,
  label,
  duration,
  unit,
  drafts,
}: {
  characterId: number;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
  hint: string | null;
  label: string;
  duration: number | null;
  unit: string;
  drafts: Drafts;
}) {
  const theme = useProphecyTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  const why = hint ?? (duration == null ? NO_DURATION : null);
  return (
    <View>
      <Checkbox.Item
        label="Créer l'effet"
        position="leading"
        status={checked ? 'checked' : 'unchecked'}
        disabled={disabled || duration == null}
        onPress={onToggle}
        style={styles.checkbox}
        labelStyle={leadingLabel}
      />
      {why ? (
        <Text style={[styles.hint, muted]}>{why}</Text>
      ) : checked && duration != null ? (
        // The effect as it will appear in Effets actifs: name, then what it lasts.
        <View style={[styles.preview, { backgroundColor: theme.prophecy.surfaceContainerHigh }]}>
          <View style={styles.previewTitle}>
            <Text style={[styles.bold, styles.flex]}>{label}</Text>
            <Text style={[styles.small, muted]}>
              {duration} {timeUnitLabel(unit, duration)}
            </Text>
          </View>
          {drafts.drafts.length === 0 ? (
            <Text style={[styles.small, muted]}>Sans modificateur · à ajouter dans Effets actifs</Text>
          ) : (
            <DraftList characterId={characterId} drafts={drafts} />
          )}
        </View>
      ) : null}
    </View>
  );
}

/** One line per pre-filled effect; a `?` gets its picker inline. */
function DraftList({ characterId, drafts: { drafts, picks, pick } }: { characterId: number; drafts: Drafts }) {
  const theme = useProphecyTheme();
  const { data: skills } = useLiveQuery(skillsQuery(characterId), [characterId]);
  // Gear-aware: an enchant's `objet:` bonus reads « Épée · Dégâts », not its key.
  const { labelOf } = useEffectTargetLabel(characterId);
  if (drafts.length === 0) return null;

  return (
    <View style={styles.list}>
      {drafts.map((d, i) => {
        const value = effectValueLabel(d.target ?? picks[i], d.value);
        const when = d.condition ? ` · ⓘ ${d.condition}` : '';
        if (d.problem) {
          return (
            <Text key={i} style={[styles.line, { color: theme.colors.onSurfaceVariant }]}>
              {value}
              {when} · {d.problem}
            </Text>
          );
        }
        if (d.target) {
          return (
            <Text key={i} style={styles.line}>
              {labelOf(d.target)} {value}
              {when}
            </Text>
          );
        }
        return (
          <View key={i} style={styles.choice}>
            <Text style={styles.line}>
              {value} · au choix{when}
            </Text>
            <SelectField
              label="Cible"
              options={choiceOptions(d.among ?? 'any', (skills ?? []).map((s) => s.name))}
              value={picks[i] ?? ''}
              onChange={(key) => pick(i, key)}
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
  checkbox: { paddingHorizontal: 0 },
  hint: { fontSize: 12, paddingLeft: 8 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  detailText: { fontSize: 13 },
  detailValue: { flexShrink: 1, textAlign: 'right' },
  bold: { fontWeight: '700' },
  flex: { flex: 1 },
  small: { fontSize: 12 },
  preview: { marginLeft: 36, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, gap: 4 },
  previewTitle: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  list: { gap: 4 },
  line: { fontSize: 13 },
  choice: { gap: 4 },
});
