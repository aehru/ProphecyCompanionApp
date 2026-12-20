import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text, TextInput } from 'react-native-paper';

import ArmorCard from '@/components/armor-card';
import ItemCard from '@/components/item-card';
import GearGroup from '@/components/inventory/gear-group';
import PurseLine from '@/components/inventory/purse-line';
import FavoriteManoeuvres from '@/components/manoeuvre/favorite-manoeuvres';
import ShieldCard from '@/components/shield-card';
import AppFab from '@/components/ui/app-fab';
import { dsIcon } from '@/components/ui/icon';
import { characterFallback } from '@/components/ui/character-gate';
import TabPage from '@/components/ui/tab-page';
import TabPager from '@/components/ui/tab-pager';
import TipCard from '@/components/ui/tip-card';
import WeaponCard from '@/components/weapon-card';
import { MONEY } from '@/constants/prophecy';
import type { Armor, Item, Shield, Weapon } from '@/db/schema';
import { useCharacterId } from '@/hooks/use-character-id';
import { useCharacterState } from '@/hooks/use-character-state';
import { useFieldChain } from '@/hooks/use-field-chain';
import { useInPlayWriters } from '@/hooks/use-in-play-writers';
import { openRoller } from '@/lib/dice-roller';
import { useSplitWidth } from '@/hooks/use-layout';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { asNumRecord } from '@/lib/character-values';
import { applyShieldBonus, applyWeaponBonus, withHitBonus } from '@/lib/gear-bonus';
import { damageModifier, woundMalus } from '@/lib/modifiers';
import { withActionCumul } from '@/lib/action-cumul';
import { weaponRollContext } from '@/lib/roll-context';
import { weaponSkillReading } from '@/lib/weapon-skill';
import { armorQuery } from '@/repositories/armor';
import { enchantsQuery } from '@/repositories/enchants';
import { effectsQuery } from '@/repositories/effects';
import { createItem, itemsQuery } from '@/repositories/items';
import { detachWrite } from '@/repositories/log';
import { shieldsQuery } from '@/repositories/shields';
import { skillsQuery } from '@/repositories/skills';
import { weaponsQuery } from '@/repositories/weapons';

/**
 * Two pages, by WHEN a player reaches for the gear rather than by what table it
 * sits in: what is used in a fight (armes, boucliers, manœuvres) and what is
 * carried (armures, objets). Each page leads with what is equipped.
 */
const TABS = ['Combat', 'Équipement'] as const;
const MONEY_KEYS = MONEY.map((m) => m.key);

export default function CharacterWeaponsScreen() {
  const numId = useCharacterId();
  const router = useRouter();
  const theme = useProphecyTheme();
  const [tab, setTab] = useState(0);
  const [itemQuery, setItemQuery] = useState('');
  const splitWidth = useSplitWidth();
  // Keyboard "next" wiring for the purse fields.
  const { numChain } = useFieldChain(MONEY_KEYS);
  // ensure: money (dracs) lives on actual_state, edited here.
  const { char, state, setState } = useCharacterState(numId, { ensure: true, reloadOnFocus: true });

  // Live writes go through the shared writers (local copy first, DB after) —
  // see hooks/use-in-play-writers.
  const { setStateValue } = useInPlayWriters({ characterId: numId, char, state, mirror: setState });
  const { data: weapons } = useLiveQuery(weaponsQuery(numId), [numId]);
  const { data: armors } = useLiveQuery(armorQuery(numId), [numId]);
  const { data: shields } = useLiveQuery(shieldsQuery(numId), [numId]);
  const { data: items } = useLiveQuery(itemsQuery(numId), [numId]);
  const { data: effects } = useLiveQuery(effectsQuery(numId), [numId]);
  const { data: enchants } = useLiveQuery(enchantsQuery(numId), [numId]);
  // Skills: a weapon's attack total is its linked compétence's total.
  const { data: skills } = useLiveQuery(skillsQuery(numId), [numId]);

  const fallback = characterFallback(char);
  if (fallback || !char) return fallback;

  const rec = asNumRecord(char);
  const list = weapons ?? [];
  const armorList = armors ?? [];
  const shieldList = shields ?? [];
  const itemList = items ?? [];
  const filteredItems = itemQuery.trim()
    ? itemList.filter((it) => {
        const q = itemQuery.trim().toLowerCase();
        return it.name.toLowerCase().includes(q) || it.description.toLowerCase().includes(q);
      })
    : itemList;
  // Which weapons/armor/shields/items carry at least one enchant — drives the
  // small "enchantée" badge on each card (full detail lives in the Magie tab).
  const enchantedKeys = new Set((enchants ?? []).map((e) => `${e.targetType}:${e.targetId}`));
  const isEnchanted = (kind: 'weapon' | 'armor' | 'shield' | 'item', id: number) =>
    enchantedKeys.has(`${kind}:${id}`);
  const stRec = asNumRecord(state);
  // The wound malus hits the attack roll (skillOf), never the damage: a damage
  // formula's carac only folds in the temporary effects, before the multiplier.
  const effectList = effects ?? [];
  const wound = woundMalus(stRec, effectList);
  const skillList = skills ?? [];
  const caracModifier = (caracKey: string) => damageModifier(caracKey, effectList);

  // One place that knows what a weapon's compétence resolves against — the card
  // reads it and the roll re-reads it, and the two must not drift apart.
  const skillOf = (w: Weapon) =>
    withHitBonus(
      weaponSkillReading(w.skillName, skillList, rec, effectList, wound),
      applyWeaponBonus(w, effectList).hitBonus,
    );

  // An attack is its compétence's roll. Nothing happens when the weapon has no
  // compétence linked, or names one that no longer exists — the card already
  // says so, and there is no total to roll (see lib/roll-context).
  const rollWeapon = (w: Weapon) => {
    const ctx = weaponRollContext(w.name, skillOf(w));
    // Past the first attack this turn, the cumul raises the Difficulté.
    if (ctx) openRoller(withActionCumul(ctx, state?.initiativeUsage, 'atk'));
  };

  const weaponRow = (w: Weapon) => (
    <WeaponCard
      key={`w${w.id}`}
      weapon={applyWeaponBonus(w, effectList)}
      caracValue={(k) => rec[k] ?? 0}
      caracModifier={caracModifier}
      skill={skillOf(w)}
      enchanted={isEnchanted('weapon', w.id)}
      onRoll={() => rollWeapon(w)}
    />
  );
  const shieldRow = (sh: Shield) => (
    <ShieldCard
      key={`s${sh.id}`}
      shield={applyShieldBonus(sh, effectList)}
      caracValue={(k) => rec[k] ?? 0}
      caracModifier={caracModifier}
      enchanted={isEnchanted('shield', sh.id)}
    />
  );
  const armorRow = (a: Armor) => (
    <ArmorCard
      key={`a${a.id}`}
      armor={a}
      caracValue={(k) => rec[k] ?? 0}
      enchanted={isEnchanted('armor', a.id)}
    />
  );
  const itemRow = (it: Item) => (
    <ItemCard key={`i${it.id}`} item={it} enchanted={isEnchanted('item', it.id)} />
  );
  const empty = (text: string) => (
    <Text style={{ color: theme.colors.onSurfaceVariant }}>{text}</Text>
  );

  const renderPage = (index: number) => {
    if (index === 0) {
      return (
        <TabPage>
          {list.length + shieldList.length === 0
            ? empty('Aucune arme ni bouclier. Ajoutez-en avec les boutons en bas.')
            : null}
          <GearGroup title="Équipé">
            {[
              ...list.filter((w) => w.equippedHand != null).map(weaponRow),
              ...shieldList.filter((sh) => sh.equipped).map(shieldRow),
            ]}
          </GearGroup>
          <GearGroup title="Dans le sac">
            {[
              ...list.filter((w) => w.equippedHand == null).map(weaponRow),
              ...shieldList.filter((sh) => !sh.equipped).map(shieldRow),
            ]}
          </GearGroup>
          {/* What a player does WITH the weapons, starred from the catalogue. */}
          <FavoriteManoeuvres characterId={numId} />
        </TabPage>
      );
    }
    return (
      <TabPage>
        {armorList.length + itemList.length === 0
          ? empty('Aucune armure ni objet. Ajoutez-en avec les boutons en bas.')
          : null}
        <GearGroup title="Équipé">
          {[
            ...armorList.filter((a) => a.equipped).map(armorRow),
            ...itemList.filter((it) => it.equipped).map(itemRow),
          ]}
        </GearGroup>
        {/* The search only narrows the sac: what is equipped is a handful of
            rows and stays in view. */}
        {itemList.length > 0 ? (
          <TextInput
            mode="outlined"
            dense
            value={itemQuery}
            onChangeText={setItemQuery}
            placeholder="Rechercher un objet…"
            left={<TextInput.Icon icon="magnify" />}
            right={
              itemQuery ? <TextInput.Icon icon="close" onPress={() => setItemQuery('')} /> : undefined
            }
            autoCapitalize="none"
            autoCorrect={false}
          />
        ) : null}
        <GearGroup title="Dans le sac">
          {[
            ...armorList.filter((a) => !a.equipped).map(armorRow),
            ...filteredItems.filter((it) => !it.equipped).map(itemRow),
          ]}
        </GearGroup>
        {itemList.length > 0 && itemQuery.trim() !== '' && filteredItems.length === 0
          ? empty(`Aucun objet ne correspond à « ${itemQuery} ».`)
          : null}
      </TabPage>
    );
  };

  return (
    <View style={styles.root}>
      {/* The purse is pinned: it belongs to the whole inventory rather than to
          one page, and it is what a player checks mid-trade. */}
      <View style={[styles.money, splitWidth]}>
        <PurseLine
          valueOf={(k) => String(stRec[k] ?? 0)}
          onChange={(k, t) => setStateValue(k, Number(t) || 0)}
          chain={numChain}
        />
        <TipCard screen="inventory" />
      </View>

      <TabPager labels={TABS} active={tab} onChange={setTab} renderPage={renderPage} />

      {/* Two kinds of gear per page: the more frequent one is the primary FAB,
          the other stacked above it in the secondary weight. */}
      {tab === 0 ? (
        <>
          <AppFab
            icon="shield-sword"
            variant="secondary"
            offset={72}
            onPress={() => router.push(`/character/${numId}/shield/catalog`)}
          />
          <AppFab
            icon={dsIcon('sword')}
            onPress={() => router.push(`/character/${numId}/weapon/catalog`)}
          />
        </>
      ) : (
        <>
          <AppFab
            icon={dsIcon('armor')}
            variant="secondary"
            offset={72}
            onPress={() => router.push(`/character/${numId}/armor/catalog`)}
          />
          <AppFab
            icon={dsIcon('backpack')}
            onPress={() => detachWrite('items', createItem(numId), { characterId: numId })}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // Matches the pages' own padding, minus the bottom (the strip follows).
  money: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 4, gap: 4 },
});
