import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';

import { DetailRow } from '@/components/magic/effect-drafts';
import { Tile } from '@/components/magic/cast-spell-dialog';
import NumberField from '@/components/number-field';
import DsDialog from '@/components/ui/ds-dialog';
import { dsIcon } from '@/components/ui/icon';
import type { Weapon } from '@/db/schema';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { parseInteger } from '@/lib/character-values';
import { rollDie } from '@/lib/dice';
import { forgetRoll, lastRoll, type RollerNext } from '@/lib/dice-roller';
import { enchantScoreReading } from '@/lib/enchant-score';
import type { FormulaVars } from '@/lib/formula';
import { DEFAULT_DIFFICULTY } from '@/lib/roll';
import { weaponRollSource } from '@/lib/roll-context';
import { damageDiceSides, damagePlan } from '@/lib/weapon-damage';

// ponytail: a fixed pool of throws, so lowering the défense NR drops the LAST
// dice instead of rerolling them all. 64 dice is far past any real attack.
const POOL = 64;
const freshPool = () => Array.from({ length: POOL }, Math.random);

/**
 * « Dégâts » — opened from the roller once a weapon's attack resolved, the way
 * « Lancer le sort » follows a cast. The attack's total comes back from the
 * roller (editable for real dice), its NR adds one D10 each, and the defender's
 * NR cancels those one for one (lib/weapon-damage). The app throws the dice;
 * the « Dés » field takes over for a player rolling their own. Nothing is
 * written: the number is for the table.
 */
export default function WeaponDamageDialog({
  weapon,
  vars,
  onDismiss,
}: {
  /** The DISPLAY copy, gear bonuses folded in (lib/gear-bonus). */
  weapon: Weapon;
  vars: FormulaVars;
  onDismiss: () => void;
}) {
  const theme = useProphecyTheme();
  const muted = { color: theme.colors.onSurfaceVariant };
  const source = weaponRollSource(weapon.id);
  const [rolled] = useState(() => lastRoll(source));
  const [score, setScore] = useState(rolled != null ? String(rolled.total) : '');
  const [defense, setDefense] = useState('0');
  const [pool, setPool] = useState(freshPool);
  const [diceOverride, setDiceOverride] = useState<string | null>(null);
  const close = () => {
    forgetRoll(source);
    onDismiss();
  };

  const difficulty = rolled?.difficulty ?? DEFAULT_DIFFICULTY;
  const reading = enchantScoreReading(score.trim() === '' ? null : parseInteger(score), difficulty);
  const attackNr = reading?.success ? reading.nr : 0;
  const defenseNr = parseInteger(defense) ?? 0;
  const plan = damagePlan(weapon.damage, vars, attackNr, defenseNr);
  const faces = damageDiceSides(plan).map((sides, i) => rollDie(sides, () => pool[i % POOL]));
  const weaponFaces = faces.slice(0, plan.formulaDice.length);
  const nrFaces = faces.slice(plan.formulaDice.length);
  const diceSum = faces.reduce((a, b) => a + b, 0);
  const diceValue = diceOverride != null ? (parseInteger(diceOverride) ?? 0) : diceSum;
  const total = (plan.fixed ?? 0) + diceValue;
  const formula = weapon.damage.trim();
  const label = weapon.name.trim() || 'Arme';
  const reroll = () => {
    setPool(freshPool());
    setDiceOverride(null);
  };

  return (
    <DsDialog
      visible
      onDismiss={close}
      title={`Dégâts · ${label}`}
      dismiss={<Button onPress={close}>Fermer</Button>}
      actions={
        <Button mode="contained" icon={dsIcon('dice')} onPress={reroll} disabled={!reading?.success}>
          Relancer
        </Button>
      }
    >
      {formula !== '' ? <Text style={[styles.subtitle, muted]}>{formula}</Text> : null}

      <View style={styles.tiles}>
        <NumberField
          fieldKey="score"
          label="Résultat du jet"
          value={score}
          onChange={(_, t) => setScore(t)}
          style={styles.field}
        />
        <Tile label="Difficulté" value={difficulty} />
        <Tile label="NR" value={reading?.success ? attackNr : '–'} />
      </View>
      <Text style={[styles.verdict, muted]}>
        {reading ? (
          <Text
            style={[
              styles.bold,
              {
                color: reading.success ? theme.colors.primary : theme.colors.error,
              },
            ]}
          >
            {reading.success ? 'Touché' : 'Raté'}
          </Text>
        ) : (
          'Saisis le résultat du jet'
        )}
        {rolled != null && score === String(rolled.total) ? ' · repris du dernier jet de dés' : ''}
      </Text>

      {reading?.success ? (
        <>
          <NumberField
            fieldKey="defense"
            label="NR du défenseur"
            value={defense}
            onChange={(_, t) => setDefense(t)}
          />
          <View style={[styles.details, { borderColor: theme.prophecy.borderSoft }]}>
            {plan.fixed != null ? (
              <DetailRow label="Arme">
                {plan.fixed}
                {plan.unresolved.length > 0 ? ` + ${plan.unresolved.join(' + ')} (non compté)` : ''}
              </DetailRow>
            ) : formula !== '' ? (
              <DetailRow label="Arme">{formula} (non compté)</DetailRow>
            ) : null}
            {weaponFaces.length > 0 ? (
              <DetailRow label="Dés de l’arme">{weaponFaces.join(' + ')}</DetailRow>
            ) : null}
            <DetailRow label={`Dés de NR (${plan.nrDice}D10)`}>
              {nrFaces.length > 0 ? nrFaces.join(' + ') : attackNr > 0 ? 'annulés par la défense' : 'aucun'}
            </DetailRow>
          </View>
          <View style={styles.tiles}>
            <NumberField
              fieldKey="dice"
              label="Total des dés"
              value={diceOverride ?? String(diceSum)}
              onChange={(_, t) => setDiceOverride(t)}
              style={styles.field}
            />
            <Tile label="Dégâts" value={total} accent />
          </View>
        </>
      ) : null}
    </DsDialog>
  );
}

/**
 * The ONE damage dialog a weapon list shares, and the roller follow-up that
 * opens it. Render `dialog` once, anywhere in the caller's tree.
 */
export function useWeaponDamage() {
  const [open, setOpen] = useState<{
    weapon: Weapon;
    vars: FormulaVars;
  } | null>(null);
  const followUp = (weapon: Weapon, vars: FormulaVars): RollerNext => ({
    label: 'Dégâts',
    icon: 'sword',
    run: () => setOpen({ weapon, vars }),
  });
  const dialog = open ? (
    <WeaponDamageDialog
      key={open.weapon.id}
      weapon={open.weapon}
      vars={open.vars}
      onDismiss={() => setOpen(null)}
    />
  ) : null;
  return { followUp, dialog };
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 12 },
  tiles: { flexDirection: 'row', gap: 8, alignItems: 'stretch' },
  field: { flex: 1, flexBasis: 0, minWidth: 0 },
  verdict: { fontSize: 12, marginTop: -4 },
  bold: { fontWeight: '700' },
  details: { borderTopWidth: 1, paddingTop: 10, gap: 6 },
});
