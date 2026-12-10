import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Checkbox, Chip, Text } from 'react-native-paper';

import { EffectDraftList, useEffectDrafts } from '@/components/magic/effect-drafts';
import NumberField from '@/components/number-field';
import DsDialog from '@/components/ui/ds-dialog';
import { dsIcon } from '@/components/ui/icon';
import { timeUnitLabel } from '@/constants/prophecy';
import type { Spell } from '@/db/schema';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { castPools, resolvedDuration } from '@/lib/cast';
import { asNumRecord, parseInteger } from '@/lib/character-values';
import { enchantScoreReading } from '@/lib/enchant-score';
import { type FormulaVars, spellFormulaResult } from '@/lib/formula';
import { DEFAULT_DIFFICULTY } from '@/lib/roll';
import type { SpellTotal } from '@/lib/spell-total';
import { actualStateQuery } from '@/repositories/actual-state';
import { castSpell } from '@/repositories/cast';
import { characterQuery } from '@/repositories/characters';
import { detachWrite } from '@/repositories/log';
import { magicReservesQuery } from '@/repositories/magic-reserves';

/**
 * « Lancer le sort » — the flow agreed in ROADMAP. The player types the result
 * they rolled; the NR and, through it, the durée resolve on the spot. Then two
 * boxes, BOTH OFF by default: take the coût from a pool the player picks, and
 * start the effect. Nothing fires on its own — a player who keeps the puces by
 * hand ticks neither, and « Lancer » stays disabled.
 *
 * The effect starts with no modifier (the spell's bonus is prose, never parsed:
 * see ROADMAP); the player adds one from the Effets screen if the spell grants
 * one. It is offered only when the durée resolved to a number — a guessed
 * duration would tick down a wrong one.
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
  const characterId = spell.characterId;
  const { data: sheet } = useLiveQuery(characterQuery(characterId), [characterId]);
  const { data: state } = useLiveQuery(actualStateQuery(characterId), [characterId]);
  const { data: reserves } = useLiveQuery(magicReservesQuery(characterId), [characterId]);
  const pools = castPools(asNumRecord(sheet?.[0] ?? {}), asNumRecord(state?.[0] ?? {}), reserves ?? [], spell.sphere);

  const [score, setScore] = useState('');
  const [pay, setPay] = useState(false);
  const [pool, setPool] = useState<string | null>(null);
  const [makeEffect, setMakeEffect] = useState(false);

  // The RAW difficulté: the clé parfaite is already +5 in the total (lib/roll-context).
  const difficulty = spell.difficulty > 0 ? spell.difficulty : DEFAULT_DIFFICULTY;
  const reading = enchantScoreReading(score.trim() === '' ? null : parseInteger(score), difficulty);
  const nr = reading?.success ? reading.nr : null;
  const vars: FormulaVars = {
    nr,
    sphere: (key) => (key == null ? total.sphere : null),
    carac: caracValue,
    statut,
  };
  const duration = resolvedDuration(spell.duration, vars);
  const targets = spellFormulaResult(spell.targets, vars);
  const effectDrafts = useEffectDrafts(spell.modifiers, vars);
  const canEffect = nr != null && duration != null;
  const chosenPool = pool ?? pools[0]?.key ?? null;
  const canPay = spell.cost > 0 && chosenPool != null;
  const willPay = pay && canPay;
  const willEffect = makeEffect && canEffect;
  const label = spell.name.trim() || 'Sortilège';

  const effectHint = !reading
    ? 'Saisis d’abord le résultat du jet.'
    : !reading.success
      ? 'Échec : le sort ne produit pas d’effet.'
      : duration == null
        ? 'Durée non calculable : crée l’effet à la main si besoin.'
        : null;

  const cast = () => {
    detachWrite(
      'spells',
      castSpell(characterId, spell.id, {
        nr,
        pay: willPay && chosenPool ? { pool: chosenPool, amount: spell.cost } : undefined,
        effects:
          willEffect && duration != null
            ? effectDrafts.build({ label, durationUnit: spell.durationUnit, durationRemaining: duration })
            : undefined,
      }),
      { characterId, spellId: spell.id },
    );
    onDismiss();
  };

  return (
    <DsDialog
      visible
      onDismiss={onDismiss}
      title={`Lancer · ${spell.name.trim() || 'Sortilège'}`}
      dismiss={<Button onPress={onDismiss}>Annuler</Button>}
      actions={
        <Button
          mode="contained"
          icon={dsIcon('magic')}
          onPress={cast}
          disabled={(!willPay && !willEffect) || (willEffect && !effectDrafts.ready)}>
          Lancer
        </Button>
      }>
      <View style={styles.scoreRow}>
        <NumberField
          fieldKey="score"
          label="Résultat du jet"
          value={score}
          onChange={(_, t) => setScore(t)}
          style={styles.scoreField}
        />
        <View style={styles.scoreInfo}>
          <Text style={{ color: theme.colors.onSurfaceVariant }}>
            Total {total.total} · Difficulté {difficulty}
          </Text>
          {reading ? (
            <Text style={[styles.reading, { color: reading.success ? theme.colors.primary : theme.colors.error }]}>
              {reading.success ? `Réussite · NR ${reading.nr}` : 'Échec'}
            </Text>
          ) : null}
        </View>
      </View>

      {spell.duration.trim() !== '' ? (
        <Text>
          Durée : {spell.duration.trim()}
          {duration != null ? ` → ${duration} ${timeUnitLabel(spell.durationUnit, duration)}` : ''}
        </Text>
      ) : null}

      {targets ? <Text>Cibles : {targets}</Text> : null}

      {canPay ? (
        <View>
          <Checkbox.Item
            label={`Déduire le coût (${spell.cost})`}
            position="leading"
            status={pay ? 'checked' : 'unchecked'}
            onPress={() => setPay((v) => !v)}
            style={styles.checkbox}
          />
          {pay ? (
            <View style={styles.pools}>
              {pools.map((p) => (
                <Chip
                  key={p.key}
                  compact
                  mode="outlined"
                  selected={p.key === chosenPool}
                  showSelectedCheck
                  onPress={() => setPool(p.key)}>
                  {p.label} · {p.available}
                </Chip>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      <View>
        <Checkbox.Item
          label="Créer l'effet"
          position="leading"
          status={willEffect ? 'checked' : 'unchecked'}
          disabled={!canEffect}
          onPress={() => setMakeEffect((v) => !v)}
          style={styles.checkbox}
        />
        {effectHint ? (
          <Text style={[styles.hint, { color: theme.colors.onSurfaceVariant }]}>{effectHint}</Text>
        ) : willEffect && duration != null ? (
          <>
            <Text style={[styles.hint, { color: theme.colors.onSurfaceVariant }]}>
              {label} · {duration} {timeUnitLabel(spell.durationUnit, duration)}
              {effectDrafts.drafts.length === 0 ? ' · sans modificateur, à ajouter dans Effets actifs' : ''}
            </Text>
            <EffectDraftList
              characterId={characterId}
              drafts={effectDrafts.drafts}
              picks={effectDrafts.picks}
              onPick={effectDrafts.pick}
            />
          </>
        ) : null}
      </View>
    </DsDialog>
  );
}

const styles = StyleSheet.create({
  scoreRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  scoreField: { width: 120 },
  scoreInfo: { flex: 1, gap: 2 },
  reading: { fontWeight: '700' },
  checkbox: { paddingHorizontal: 0 },
  pools: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingLeft: 8 },
  hint: { fontSize: 12, paddingLeft: 8 },
});
