import React from 'react';
import { Text } from 'react-native-paper';

import Columns from '@/components/ui/columns';
import WeaponCard from '@/components/weapon-card';
import { useWeaponDamage } from '@/components/weapon-damage-dialog';
import type { Effect, Skill, Weapon } from '@/db/schema';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { withActionCumul, type DieUsage } from '@/lib/action-cumul';
import { openRoller, type RollerNext } from '@/lib/dice-roller';
import type { FormulaVars } from '@/lib/formula';
import { applyWeaponBonus, withHitBonus } from '@/lib/gear-bonus';
import { damageModifier } from '@/lib/modifiers';
import { weaponRollContext } from '@/lib/roll-context';
import { weaponSkillReading } from '@/lib/weapon-skill';

/**
 * What a weapon's card and its roll both read — one place, so the total shown
 * and the total rolled cannot drift apart. Used by {@link WeaponList} and by the
 * Inventaire, which lays its weapons out in Équipé / Dans le sac groups rather
 * than as one list.
 *
 * The wound malus hits the attack roll (the compétence's reading), never the
 * damage: a damage formula's carac only folds in the temporary effects, before
 * the multiplier.
 */
export function weaponAttack({
  skills,
  effects,
  attributs,
  wound,
  usage,
  damage,
}: {
  skills: Skill[];
  effects: Effect[];
  attributs: Record<string, number>;
  wound: number;
  usage: readonly DieUsage[] | null | undefined;
  /** The roller's « Dégâts » follow-up, from {@link useWeaponDamage}. */
  damage?: { followUp: (weapon: Weapon, vars: FormulaVars) => RollerNext };
}) {
  const caracModifier = (caracKey: string) => damageModifier(caracKey, effects);
  const damageVars: FormulaVars = { carac: (k) => attributs[k] ?? 0, caracModifier };
  const skillOf = (w: Weapon) =>
    withHitBonus(
      weaponSkillReading(w.skillName, skills, attributs, effects, wound),
      applyWeaponBonus(w, effects).hitBonus,
    );
  // An attack is its compétence's roll. Nothing happens when the weapon has no
  // compétence linked, or names one that no longer exists — the card already
  // says so, and there is no total to roll (see lib/roll-context). Past the
  // first attack this turn, the cumul raises the Difficulté.
  const rollWeapon = (w: Weapon) => {
    const ctx = weaponRollContext(w.name, skillOf(w), w.id);
    if (ctx) {
      openRoller(
        withActionCumul(ctx, usage, 'atk'),
        damage?.followUp(applyWeaponBonus(w, effects), damageVars),
      );
    }
  };
  return { skillOf, rollWeapon, caracModifier };
}

/**
 * A character's weapons as attack cards — the Inventaire's Armes page and the
 * combat screen draw the same list, so a weapon reads and rolls identically in
 * both (see {@link weaponAttack}).
 */
export default function WeaponList({
  weapons,
  skills,
  effects,
  attributs,
  wound,
  usage,
  enchanted,
  emptyLabel = 'Aucune arme. Ajoutez-en une avec le bouton « Arme ».',
}: {
  weapons: Weapon[];
  skills: Skill[];
  effects: Effect[];
  /** Numeric view of the character row (caracs + attributs). */
  attributs: Record<string, number>;
  /** Current wound malus (non-positive). */
  wound: number;
  /** This turn's spent initiative dice — past the first attack, the cumul. */
  usage: readonly DieUsage[] | null | undefined;
  /** Drives the « enchantée » badge; absent = never shown. */
  enchanted?: (weaponId: number) => boolean;
  /** What an empty list says — the default points at the Inventaire's FAB. */
  emptyLabel?: string;
}) {
  const theme = useProphecyTheme();
  const damage = useWeaponDamage();

  if (weapons.length === 0) {
    return (
      <Text style={{ color: theme.colors.onSurfaceVariant }}>
        {emptyLabel}
      </Text>
    );
  }

  const { skillOf, rollWeapon, caracModifier } = weaponAttack({
    skills,
    effects,
    attributs,
    wound,
    usage,
    damage,
  });

  return (
    <>
      <Columns gap={10}>
        {weapons.map((w) => (
          <WeaponCard
            key={w.id}
            weapon={applyWeaponBonus(w, effects)}
            caracValue={(k) => attributs[k] ?? 0}
            caracModifier={caracModifier}
            skill={skillOf(w)}
            enchanted={enchanted?.(w.id) ?? false}
            onRoll={() => rollWeapon(w)}
          />
        ))}
      </Columns>
      {damage.dialog}
    </>
  );
}
