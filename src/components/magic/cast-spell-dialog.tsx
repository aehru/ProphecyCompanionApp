import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Checkbox, Chip, Text } from 'react-native-paper';

import {
  CreateEffectSection,
  DetailRow,
  DurationLine,
  leadingLabel,
  useEffectDrafts,
} from '@/components/magic/effect-drafts';
import NumberField from '@/components/number-field';
import DsDialog from '@/components/ui/ds-dialog';
import { dsIcon } from '@/components/ui/icon';
import TipCard from '@/components/ui/tip-card';
import type { Spell } from '@/db/schema';
import { DISCIPLINE_LABEL, SPHERE_LABEL } from '@/constants/prophecy';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { castPools, resolvedDuration, splitCost } from '@/lib/cast';
import { asNumRecord, parseInteger } from '@/lib/character-values';
import { forgetRoll, lastRoll } from '@/lib/dice-roller';
import { enchantScoreReading } from '@/lib/enchant-score';
import { type FormulaVars, spellFormulaResult } from '@/lib/formula';
import { DEFAULT_DIFFICULTY } from '@/lib/roll';
import { spellRollSource } from '@/lib/roll-context';
import type { SpellTotal } from '@/lib/spell-total';
import { actualStateQuery } from '@/repositories/actual-state';
import { castSpell } from '@/repositories/cast';
import { characterQuery } from '@/repositories/characters';
import { detachWrite } from '@/repositories/log';
import { magicReservesQuery } from '@/repositories/magic-reserves';

/**
 * « Lancer le sort » — the flow agreed in ROADMAP. The result starts from this
 * spell's last roll in the dice roller, if any, and stays editable for a roll
 * made with real dice; the NR and, through it, the durée resolve on the spot. Then two
 * boxes, BOTH OFF by default: take the coût from the pools the player picks, and
 * start the effect. Nothing fires on its own — a player who keeps the puces by
 * hand ticks neither, and « Lancer » stays disabled.
 *
 * The effects are pre-filled from the spell's authored `modifiers`
 * (lib/modifier-grammar), one per modifier; a spell with none starts one bare
 * effect, whose bonus the player adds from Effets actifs. Offered only on a
 * success whose durée resolved to a number — a guessed duration would tick
 * down a wrong one.
 */
export default function CastSpellDialog({
  spell,
  total,
  caracValue,
  statut,
  onDismiss,
}: {
  spell: Spell;
  total: SpellTotal;
  caracValue?: (caracKey: string) => number;
  statut?: number;
  onDismiss: () => void;
}) {
  const theme = useProphecyTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  const characterId = spell.characterId;
  const { data: sheet } = useLiveQuery(characterQuery(characterId), [characterId]);
  const { data: state } = useLiveQuery(actualStateQuery(characterId), [characterId]);
  const { data: reserves } = useLiveQuery(magicReservesQuery(characterId), [characterId]);
  const rec = asNumRecord(sheet?.[0] ?? {});
  const pools = castPools(rec, asNumRecord(state?.[0] ?? {}), reserves ?? [], spell.sphere);

  const source = spellRollSource(spell.id);
  const [rolled] = useState(() => lastRoll(source));
  const [score, setScore] = useState(rolled != null ? String(rolled.total) : '');
  // Closing either way spends the remembered roll: an hour later it would be stale.
  const close = () => {
    forgetRoll(source);
    onDismiss();
  };
  const [pay, setPay] = useState(false);
  // Pick ORDER matters: the first pool tapped pays first (lib/cast splitCost).
  const [picked, setPicked] = useState<string[] | null>(null);
  const [makeEffect, setMakeEffect] = useState(false);

  // The RAW difficulté: the clé parfaite is already +5 in the total (lib/roll-context).
  // A remembered roll brings the one it was read against — the roller's field may
  // have been changed (a GM's 20), and the NR must match what the roller showed.
  const difficulty = rolled?.difficulty ?? (spell.difficulty > 0 ? spell.difficulty : DEFAULT_DIFFICULTY);
  const reading = enchantScoreReading(score.trim() === '' ? null : parseInteger(score), difficulty);
  const nr = reading?.success ? reading.nr : null;
  const vars: FormulaVars = {
    nr,
    sphere: (key) => (key == null ? total.sphere : null),
    carac: caracValue,
    statut,
    tendance: (k) => rec[k] ?? 0,
  };
  const duration = resolvedDuration(spell.duration, vars);
  const targets = spellFormulaResult(spell.targets, vars);
  const effectDrafts = useEffectDrafts(spell.modifiers, vars);
  const canEffect = nr != null && duration != null;
  // Untouched, the first pool that can pay at all: a dry sphère must not open on
  // a shortfall the player then has to untick.
  const firstPayer = pools.find((p) => p.available > 0) ?? pools[0];
  const chosen = picked ?? (firstPayer ? [firstPayer.key] : []);
  const toggle = (key: string) =>
    setPicked(chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key]);
  const split = splitCost(pools, chosen, spell.cost);
  const canPay = spell.cost > 0 && pools.length > 0;
  const willPay = pay && canPay && split.parts.length > 0;
  const willEffect = makeEffect && canEffect;
  const label = spell.name.trim() || 'Sortilège';

  const effectHint = !reading
    ? 'Saisis d’abord le résultat du jet.'
    : !reading.success
      ? 'Échec : le sort ne produit pas d’effet.'
      : null;

  const cast = () => {
    detachWrite(
      'spells',
      castSpell(characterId, spell.id, {
        nr,
        pay: willPay ? split.parts : undefined,
        effects: willEffect ? effectDrafts.build(label, spell.durationUnit, duration) : undefined,
      }),
      { characterId, spellId: spell.id },
    );
    close();
  };

  return (
    <DsDialog
      visible
      onDismiss={close}
      title={`Lancer · ${label}`}
      dismiss={<Button onPress={close}>Annuler</Button>}
      actions={
        <Button
          mode="contained"
          icon={dsIcon('magic')}
          onPress={cast}
          disabled={(!willPay && !willEffect) || (willEffect && !effectDrafts.ready)}>
          Lancer
        </Button>
      }>
      <Text style={[styles.subtitle, muted]}>
        {[
          DISCIPLINE_LABEL[spell.discipline] ?? spell.discipline,
          SPHERE_LABEL[spell.sphere] ?? spell.sphere,
          `base ${total.total}`,
          spell.cost > 0 ? `coût ${spell.cost}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      <TipCard screen="cast" />

      <View style={styles.tiles}>
        <NumberField
          fieldKey="score"
          label="Résultat du jet"
          value={score}
          onChange={(_, t) => setScore(t)}
          style={styles.scoreField}
        />
        <Tile label="Difficulté" value={difficulty} />
        <Tile label="NR" value={nr ?? '–'} accent />
      </View>
      <Text style={[styles.verdict, muted]}>
        {reading ? (
          <Text style={[styles.bold, { color: reading.success ? theme.colors.primary : theme.colors.error }]}>
            {reading.success ? 'Réussite' : 'Échec'}
          </Text>
        ) : (
          'Saisis le résultat du jet'
        )}
        {rolled != null && score === String(rolled.total) ? ' · repris du dernier jet de dés' : ''}
      </Text>

      {spell.duration || targets ? (
        <View style={[styles.details, { borderColor: theme.prophecy.borderSoft }]}>
          <DurationLine raw={spell.duration} duration={duration} unit={spell.durationUnit} />
          {targets ? <DetailRow label="Cibles">{targets}</DetailRow> : null}
        </View>
      ) : null}

      {canPay ? (
        <View>
          <Checkbox.Item
            label={`Déduire ${spell.cost} points de`}
            position="leading"
            status={pay ? 'checked' : 'unchecked'}
            onPress={() => setPay((v) => !v)}
            style={styles.checkbox}
            labelStyle={leadingLabel}
          />
          {pay ? (
            <View style={styles.payBody}>
              <View style={styles.pools}>
                {pools.map((p) => {
                  const on = chosen.includes(p.key);
                  return (
                    <Chip
                      key={p.key}
                      compact
                      mode={on ? 'flat' : 'outlined'}
                      selected={on}
                      onPress={() => toggle(p.key)}>
                      {p.label} · {p.available}
                    </Chip>
                  );
                })}
              </View>
              {/* What leaves each pool, then what none of them could cover. */}
              <Text style={[styles.payLine, muted]}>
                {split.parts.length > 0
                  ? split.parts.map((part) => `${part.label} −${part.amount}`).join(' · ')
                  : 'Aucune réserve choisie ne peut payer.'}
              </Text>
              {split.missing > 0 ? (
                <Text style={[styles.payLine, { color: theme.colors.error }]}>
                  Il manque {split.missing} point{split.missing > 1 ? 's' : ''} : touche une autre réserve pour
                  compléter.
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      <CreateEffectSection
        characterId={characterId}
        checked={willEffect}
        disabled={!canEffect}
        onToggle={() => setMakeEffect((v) => !v)}
        hint={effectHint}
        label={label}
        duration={duration}
        unit={spell.durationUnit}
        drafts={effectDrafts}
      />
    </DsDialog>
  );
}

/** A read-only figure beside the result field; `accent` rings the one that matters. */
export function Tile({ label, value, accent = false }: { label: string; value: number | string; accent?: boolean }) {
  const theme = useProphecyTheme();
  return (
    <View
      style={[
        styles.tile,
        { backgroundColor: theme.prophecy.surfaceContainerHigh },
        accent && { borderWidth: 1, borderColor: theme.colors.primary },
      ]}>
      <Text style={[styles.tileLabel, { color: theme.colors.onSurfaceVariant }]}>{label}</Text>
      <Text style={[styles.tileValue, accent && { color: theme.colors.primary }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 12 },
  tiles: { flexDirection: 'row', gap: 8, alignItems: 'stretch' },
  scoreField: { flex: 1, flexBasis: 0, minWidth: 0 },
  tile: { flex: 1, borderRadius: 10, paddingVertical: 6, alignItems: 'center', justifyContent: 'center' },
  tileLabel: { fontSize: 11 },
  tileValue: { fontSize: 22, fontWeight: '700' },
  verdict: { fontSize: 12, marginTop: -4 },
  bold: { fontWeight: '700' },
  details: { borderTopWidth: 1, paddingTop: 10, gap: 6 },
  checkbox: { paddingHorizontal: 0 },
  payBody: { paddingLeft: 36, gap: 4 },
  pools: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  payLine: { fontSize: 12 },
});
