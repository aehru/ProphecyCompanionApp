// What the wire projection cannot carry, for the GM's OWN characters: weapons
// (with their damage formulas resolved), armour, shields and spells.
//
// The projection is deliberately minimal — it is the privacy boundary for a
// PLAYER's character (see lib/character-share.ts). An NPC, though, lives in this
// device's DB, so there is nothing to minimise: the GM gets the real rows and
// the same cards the Fiche uses, damage formulas included. Renders nothing at
// all when the character has no gear and no spells (the common garde case), and
// nothing either when the uuid belongs to a player's character.

import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import ArmorCard from '@/components/armor-card';
import Section from '@/components/campaign/sheet-section';
import ShieldCard from '@/components/shield-card';
import SpellCard from '@/components/spell-card';
import WeaponCard from '@/components/weapon-card';
import { useWeaponDamage } from '@/components/weapon-damage-dialog';
import type { Character, Weapon } from '@/db/schema';
import { openRoller } from '@/lib/dice-roller';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { asNumRecord } from '@/lib/character-values';
import { applyShieldBonus, applyWeaponBonus, withHitBonus } from '@/lib/gear-bonus';
import { damageModifier, woundMalus } from '@/lib/modifiers';
import { withActionCumul } from '@/lib/action-cumul';
import { spellRollContext, weaponRollContext } from '@/lib/roll-context';
import { spellTotal } from '@/lib/spell-total';
import { weaponSkillReading } from '@/lib/weapon-skill';
import { actualStateQuery } from '@/repositories/actual-state';
import { armorQuery } from '@/repositories/armor';
import { characterByUuidQuery } from '@/repositories/characters';
import { effectsQuery } from '@/repositories/effects';
import { enchantsQuery } from '@/repositories/enchants';
import { shieldsQuery } from '@/repositories/shields';
import { skillsQuery } from '@/repositories/skills';
import { knownSpellsQuery } from '@/repositories/spells';
import { weaponsQuery } from '@/repositories/weapons';

export default function NpcGearSections({ charUuid }: { charUuid: string }) {
  const { data: charRows } = useLiveQuery(characterByUuidQuery(charUuid), [charUuid]);
  const char = charRows?.[0] ?? null;
  // The eight gear queries live in a child mounted only once the uuid RESOLVES.
  // Hooks can't be conditional, so keeping them here meant running all eight
  // against `id = 0` — eight round-trips that match nothing on every open, and
  // eight standing subscriptions forever for a character that only exists on a
  // player's phone. Same split, for the same reason, as <LiveBroadcaster>.
  if (!char) return null;
  return <GearBody char={char} />;
}

function GearBody({ char }: { char: Character }) {
  const theme = useProphecyTheme();
  const localId = char.id;
  const { data: stateRows } = useLiveQuery(actualStateQuery(localId), [localId]);
  const { data: weapons } = useLiveQuery(weaponsQuery(localId), [localId]);
  const { data: armors } = useLiveQuery(armorQuery(localId), [localId]);
  const { data: shields } = useLiveQuery(shieldsQuery(localId), [localId]);
  const { data: spells } = useLiveQuery(knownSpellsQuery(localId), [localId]);
  const { data: effects } = useLiveQuery(effectsQuery(localId), [localId]);
  const { data: enchants } = useLiveQuery(enchantsQuery(localId), [localId]);
  // Local rows again: an NPC's attack total needs its compétences, which the
  // wire projection would carry but the GM's own characters never travel.
  const { data: skills } = useLiveQuery(skillsQuery(localId), [localId]);
  const damage = useWeaponDamage();

  const weaponList = weapons ?? [];
  const armorList = armors ?? [];
  const shieldList = shields ?? [];
  const spellList = spells ?? [];
  if (
    weaponList.length === 0 &&
    armorList.length === 0 &&
    shieldList.length === 0 &&
    spellList.length === 0
  ) {
    return null;
  }

  const rec = asNumRecord(char);
  const skillList = skills ?? [];
  const caracValue = (key: string) => rec[key] ?? 0;
  // Same reading as the Fiche: the wound malus hits the attack roll, never the
  // damage — a damage formula's carac folds in only the active effects.
  const effectList = effects ?? [];
  const wound = woundMalus(asNumRecord(stateRows?.[0] ?? {}), effectList);
  const caracModifier = (key: string) => damageModifier(key, effectList);

  const enchantedKeys = new Set((enchants ?? []).map((e) => `${e.targetType}:${e.targetId}`));
  const isEnchanted = (kind: 'weapon' | 'armor' | 'shield', id: number) =>
    enchantedKeys.has(`${kind}:${id}`);

  // One place that knows what a weapon's compétence resolves against — the card
  // reads it and the roll re-reads it, and the two must not drift apart.
  const skillOf = (w: Weapon) =>
    withHitBonus(
      weaponSkillReading(w.skillName, skillList, rec, effectList, wound),
      applyWeaponBonus(w, effectList).hitBonus,
    );

  // The GM rolls an NPC's attacks from here — these are their own characters,
  // living in this device's DB, so it is the same roll the player's Inventaire
  // makes. A weapon with no compétence linked has no total and stays unrollable.
  const rollWeapon = (w: Weapon) => {
    const ctx = weaponRollContext(w.name, skillOf(w), w.id);
    if (ctx) {
      openRoller(
        withActionCumul(ctx, stateRows?.[0]?.initiativeUsage, 'atk'),
        damage.followUp(applyWeaponBonus(w, effectList), { carac: caracValue, caracModifier }),
      );
    }
  };

  return (
    <>
      {weaponList.length > 0 ? (
        <Section testID="npc-gear-weapons" title="Armes">
          <View style={[styles.list, { borderColor: theme.prophecy.borderSoft }]}>
            {weaponList.map((w) => (
              <WeaponCard
                key={w.id}
                weapon={applyWeaponBonus(w, effectList)}
                caracValue={caracValue}
                caracModifier={caracModifier}
                skill={skillOf(w)}
                enchanted={isEnchanted('weapon', w.id)}
                onRoll={() => rollWeapon(w)}
              />
            ))}
          </View>
        </Section>
      ) : null}

      {armorList.length > 0 ? (
        <Section testID="npc-gear-armors" title="Armures">
          <View style={[styles.list, { borderColor: theme.prophecy.borderSoft }]}>
            {armorList.map((a) => (
              <ArmorCard
                key={a.id}
                armor={a}
                caracValue={caracValue}
                enchanted={isEnchanted('armor', a.id)}
              />
            ))}
          </View>
        </Section>
      ) : null}

      {shieldList.length > 0 ? (
        <Section testID="npc-gear-shields" title="Boucliers">
          <View style={[styles.list, { borderColor: theme.prophecy.borderSoft }]}>
            {shieldList.map((s) => (
              <ShieldCard
                key={s.id}
                shield={applyShieldBonus(s, effectList)}
                caracValue={caracValue}
                caracModifier={caracModifier}
                enchanted={isEnchanted('shield', s.id)}
              />
            ))}
          </View>
        </Section>
      ) : null}

      {spellList.length > 0 ? (
        <Section testID="npc-gear-spells" title="Sorts">
          <View style={[styles.list, { borderColor: theme.prophecy.borderSoft }]}>
            {spellList.map((s) => {
              // Same score for the badge and for the roll — see the weapons above.
              const total = spellTotal(s, rec, effectList, wound);
              return (
                <SpellCard
                  key={s.id}
                  spell={s}
                  total={total}
                  caracValue={(k) => rec[k] ?? 0}
                  onRoll={() => openRoller(spellRollContext(s, total))}
                />
              );
            })}
          </View>
        </Section>
      ) : null}
      {damage.dialog}
    </>
  );
}

const styles = StyleSheet.create({
  list: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
});
