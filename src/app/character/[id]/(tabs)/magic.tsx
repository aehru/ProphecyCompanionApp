import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useNavigation, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';

import GearGroup from '@/components/inventory/gear-group';
import EnchantRow from '@/components/magic/enchant-row';
import ReserveObjectDialog, {
  type ReserveObjectDraft,
} from '@/components/magic/reserve-object-dialog';
import ReserveTab from '@/components/magic/reserve-tab';
import SpellBook from '@/components/magic/spell-book';
import AppFab from '@/components/ui/app-fab';
import { characterFallback } from '@/components/ui/character-gate';
import { dsIcon } from '@/components/ui/icon';
import TabPage from '@/components/ui/tab-page';
import TabPager from '@/components/ui/tab-pager';
import type {
  Armor,
  Enchant,
  Item,
  MagicReserve,
  Shield,
  Weapon,
} from '@/db/schema';
import { useCharacterId } from '@/hooks/use-character-id';
import { useCharacterState } from '@/hooks/use-character-state';
import { useInPlayWriters } from '@/hooks/use-in-play-writers';
import { useEditToggle } from '@/hooks/use-edit-toggle';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { useSpellTotal } from '@/hooks/use-spell-total';
import { Alert } from '@/lib/alert';
import { asNumRecord } from '@/lib/character-values';
import { findTarget, firstTarget, isTargetEquipped } from '@/lib/enchant-targets';
import { errorMessage } from '@/lib/error-chain';
import { armorQuery } from '@/repositories/armor';
import { createEnchant, enchantsQuery } from '@/repositories/enchants';
import { itemsQuery } from '@/repositories/items';
import { detachWrite } from '@/repositories/log';
import {
  createMagicReserve,
  deleteMagicReserve,
  magicReservesQuery,
  updateMagicReserve,
} from '@/repositories/magic-reserves';
import { shieldsQuery } from '@/repositories/shields';
import { spellsQuery } from '@/repositories/spells';
import { weaponsQuery } from '@/repositories/weapons';

const TABS = [
  { full: 'Réserve', short: 'Rés.' },
  { full: 'Sortilèges', short: 'Sorts' },
  { full: 'Enchantements', short: 'Enchant.' },
] as const;
const SPELLS_TAB = 1;
const ENCHANTS_TAB = 2;

/**
 * Magie tab — live in-play tracking only. Reserve and spheres are pools whose
 * max lives on the character (set in the sheet form's Magie tab); here the
 * current value is adjusted by tapping bullets, 5 per row. A sphere appears once
 * its max > 0. Disciplines are read-only stats (edited in the form).
 */
export default function CharacterMagicScreen() {
  const numId = useCharacterId();
  const navigation = useNavigation();
  const router = useRouter();
  const theme = useProphecyTheme();
  // ensure: current magic values live on actual_state, edited here.
  const { char, state, setState } = useCharacterState(numId, {
    ensure: true,
    reloadOnFocus: true,
  });

  // Live writes go through the shared writers (local copy first, DB after) —
  // see hooks/use-in-play-writers.
  const { setStateValue } = useInPlayWriters({ characterId: numId, char, state, mirror: setState });
  const { data: spells } = useLiveQuery(spellsQuery(numId), [numId]);
  const { data: reserves } = useLiveQuery(magicReservesQuery(numId), [numId]);
  const { data: weapons } = useLiveQuery(weaponsQuery(numId), [numId]);
  const { data: armors } = useLiveQuery(armorQuery(numId), [numId]);
  const { data: shieldRows } = useLiveQuery(shieldsQuery(numId), [numId]);
  const { data: items } = useLiveQuery(itemsQuery(numId), [numId]);
  const { data: enchantList } = useLiveQuery(enchantsQuery(numId), [numId]);
  const readings = useSpellTotal(numId);
  const [tab, setTab] = useState(0);
  // Shared by the Réserve and Enchantements tabs: unlocks bullet-tapping plus
  // the reserve-object add/delete controls, same convention across this screen.
  const [editing, setEditing] = useEditToggle(navigation);
  const [draft, setDraft] = useState<ReserveObjectDraft | null>(null);

  const fallback = characterFallback(char);
  if (fallback || !char) return fallback;

  const rec = asNumRecord(char);
  const stRec = asNumRecord(state);


  const objects: MagicReserve[] = reserves ?? [];
  const weaponList: Weapon[] = weapons ?? [];
  const armorList: Armor[] = armors ?? [];
  const shieldList: Shield[] = shieldRows ?? [];
  const itemList: Item[] = items ?? [];
  const enchants: Enchant[] = enchantList ?? [];
  // EVERY row, unknown sources included: EnchantRow resolves its own source
  // through this list. The Sorts tab shows only what the character can cast —
  // an enchant's source is on the object, not in the spellbook.
  const spellList = spells ?? [];
  const knownSpells = spellList.filter((sp) => sp.known);

  const lists = { weapons: weaponList, armor: armorList, shields: shieldList, items: itemList };

  // Reserve objects: each is its own pool, so saving only writes nom/max —
  // `current` is driven by the bullets (and clamped by the repository).
  const saveDraft = () => {
    if (!draft) return;
    const nom = draft.nom.trim();
    const max = Math.max(0, parseInt(draft.max, 10) || 0);
    detachWrite(
      'magic_reserves',
      draft.id == null
        ? createMagicReserve(numId, { nom, max })
        : updateMagicReserve(draft.id, { nom, max }),
      { characterId: numId },
    );
    setDraft(null);
  };

  const confirmDeleteObject = (o: MagicReserve) =>
    Alert.alert('Supprimer', `Supprimer « ${o.nom.trim() || 'cet objet'} » ?`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: () => detachWrite('magic_reserves', deleteMagicReserve(o.id), { reserveId: o.id }),
      },
    ]);

  // New enchant starts blank on the first object the character owns (any
  // kind) — the editor screen lets the player fix the target, add a name, a
  // linked spell or free effect text, and a charge count.
  const target0 = firstTarget(lists);

  const addEnchant = async () => {
    if (!target0) return;
    try {
      const row = await createEnchant(numId, target0.type, target0.id, {
        name: '',
        effect: '',
        usesMax: 1,
        usesCurrent: 1,
      });
      router.push(`/character/${numId}/enchant/${row.id}`);
    } catch (e) {
      Alert.alert('Ajout impossible', errorMessage(e));
    }
  };

  // One page per tab. Each owns its scrolling, so the strip above stays pinned
  // while a page scrolls — and a horizontal swipe moves between them.
  const renderPage = (index: number) => {
    if (index === 0) {
      return (
        <TabPage>
          <ReserveTab
            rec={rec}
            stRec={stRec}
            editing={editing}
            objects={objects}
            onSetCurrent={setStateValue}
            onSetObjectCurrent={(o, n) =>
              detachWrite('magic_reserves', updateMagicReserve(o.id, { current: n }), {
                reserveId: o.id,
              })
            }
            onEditObject={(o) => setDraft({ id: o.id, nom: o.nom, max: String(o.max) })}
            onAddObject={() => setDraft({ id: null, nom: '', max: '3' })}
            onDeleteObject={confirmDeleteObject}
          />
        </TabPage>
      );
    }
    if (index === SPELLS_TAB) {
      // Owns its own page: groups by sphère, and pins a search field above the
      // scroll once the spellbook is long enough to need one.
      return <SpellBook spells={knownSpells} readings={readings} />;
    }
    return (
      <TabPage>
        {enchants.length === 0 ? (
          <Text style={{ color: theme.colors.onSurfaceVariant }}>
            Aucun enchantement.{' '}
            {target0
              ? 'Ajoutez-en un avec le bouton « Enchantement ».'
              : 'Ajoutez d’abord une arme, une armure, un bouclier ou un objet à enchanter.'}
          </Text>
        ) : (
          // One untitled card, like an Inventaire block: the tab names it.
          <GearGroup>
            {enchants.map((e) => {
              const target = findTarget(e, lists);
              return (
                <EnchantRow
                  key={e.id}
                  enchant={e}
                  target={target}
                  equipped={target ? isTargetEquipped(e.targetType, target) : false}
                  editing={editing}
                  spells={spellList}
                  onOpen={() => router.push(`/character/${numId}/enchant/${e.id}`)}
                />
              );
            })}
          </GearGroup>
        )}
      </TabPage>
    );
  };

  return (
    <View style={styles.root}>
      <TabPager labels={TABS} active={tab} onChange={setTab} renderPage={renderPage} />

      {tab === SPELLS_TAB ? (
        <AppFab
          icon={dsIcon('magic')}
          onPress={() => router.push(`/character/${numId}/spell/catalog`)}
        />
      ) : tab === ENCHANTS_TAB ? (
        <>
          <AppFab icon={dsIcon('plus')} onPress={addEnchant} disabled={!target0} offset={72} />
          <AppFab icon={editing ? dsIcon('check') : dsIcon('edit')} onPress={() => setEditing((e) => !e)} />
        </>
      ) : (
        <AppFab icon={editing ? dsIcon('check') : dsIcon('edit')} onPress={() => setEditing((e) => !e)} />
      )}

      <ReserveObjectDialog
        draft={draft}
        onChange={setDraft}
        onDismiss={() => setDraft(null)}
        onSave={saveDraft}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
