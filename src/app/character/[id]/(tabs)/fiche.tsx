import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { type Href, useNavigation, useRouter } from 'expo-router';
import { useEffect, useLayoutEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { IconButton, Text } from 'react-native-paper';

import CharacterForm from '@/components/character-form';
import CombatButton from '@/components/combat/combat-button';
import ConditionsCard from '@/components/conditions-card';
import DiceRollerButton from '@/components/dice-roller-button';
import EffectsStrip from '@/components/effects/effects-strip';
import ArmorSection from '@/components/fiche/armor-section';
import HealthSection from '@/components/fiche/health-section';
import InitiativeSection from '@/components/fiche/initiative-section';
import ResourcesSection from '@/components/fiche/resources-section';
import ShieldSection from '@/components/fiche/shield-section';
import StatGrid from '@/components/fiche/stat-grid';
import XpSection from '@/components/fiche/xp-section';
import GlobalModifierRow from '@/components/global-modifier-row';
import TendancesTriangle from '@/components/tendances-triangle';
import AppFab from '@/components/ui/app-fab';
import { characterFallback } from '@/components/ui/character-gate';
import Columns from '@/components/ui/columns';
import { dsIcon } from '@/components/ui/icon';
import SectionCard from '@/components/ui/section-card';
import TipCard from '@/components/ui/tip-card';
import { ATTRIBUTS, CARACTERISTIQUES } from '@/constants/prophecy';
import type { Character } from '@/db/schema';
import { useCharacterId } from '@/hooks/use-character-id';
import { useCharacterState } from '@/hooks/use-character-state';
import { useEditToggle } from '@/hooks/use-edit-toggle';
import { useInPlayWriters } from '@/hooks/use-in-play-writers';
import { useSplitWidth } from '@/hooks/use-layout';
import { asNumRecord, clamp, num, txt } from '@/lib/character-values';
import { openRoller } from '@/lib/dice-roller';
import { globalModifier, statModifier, woundMalus } from '@/lib/modifiers';
import { STAT_LABELS, statRollContext } from '@/lib/roll-context';
import { armorQuery } from '@/repositories/armor';
import { deleteCharacter, updateCharacter } from '@/repositories/characters';
import { effectsQuery } from '@/repositories/effects';
import { detachWrite } from '@/repositories/log';
import { shieldsQuery } from '@/repositories/shields';

// Caractéristique tiles are labelled by their abbreviation, not their full name.
// Built once at module load: the catalogue is static.
const CARAC_TILES = CARACTERISTIQUES.map((c) => ({ key: c.key, label: c.abbr }));

/**
 * The full character sheet ("Fiche") — every stat, editable. The dashboard
 * (index) is the glanceable read-only landing; all detailed view + edit lives
 * here. The tab-level FAB flips cards between read and edit; the header pencil
 * opens the full creation/identity form.
 */
export default function CharacterFicheScreen() {
  const numId = useCharacterId();
  const router = useRouter();
  const navigation = useNavigation();
  // ensure: live in-play edits write current values to actual_state.
  const { char, state, setChar, setState, reload } = useCharacterState(numId, {
    ensure: true,
    reloadOnFocus: true,
  });
  const { data: armors } = useLiveQuery(armorQuery(numId), [numId]);
  const { data: shieldRows } = useLiveQuery(shieldsQuery(numId), [numId]);
  const { data: effects } = useLiveQuery(effectsQuery(numId), [numId]);
  // Tab-level live edit: one FAB flips every card between read and edit.
  const [editing, setEditing] = useEditToggle(navigation);
  // The header pencil opens the full sheet form (identity + maximums).
  const [editingSheet, setEditingSheet] = useState(false);
  const splitWidth = useSplitWidth();
  // Every live write, shared with the GM's in-play editor. `mirror` is what
  // makes a long-pressed stepper repeat smoothly here: the local copy moves
  // first, the DB catches up.
  const { setStateValue, persistState, adjustRes, refillRes, initiative } = useInPlayWriters({
    characterId: numId,
    char,
    state,
    mirror: setState,
  });

  // This replaces the tabs layout's headerRight wholesale, so the dice button
  // it puts on every other tab has to be re-added here, left of the pencil.
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerActions}>
          <CombatButton characterId={numId} />
          <DiceRollerButton />
          {editingSheet ? (
            <IconButton icon={dsIcon('close')} onPress={() => setEditingSheet(false)} />
          ) : (
            <IconButton
              testID="edit-sheet"
              icon={dsIcon('edit')}
              onPress={() => setEditingSheet(true)}
            />
          )}
        </View>
      ),
    });
    // No `char?.nom`: the header title belongs to the tabs layout, and this
    // effect only ever swaps the right-hand buttons.
  }, [navigation, editingSheet, numId]);

  // Leaving the tab also closes the full sheet form (the hook handles `editing`).
  useEffect(
    () => navigation.addListener('blur', () => setEditingSheet(false)),
    [navigation],
  );

  const fallback = characterFallback(char);
  if (fallback || !char) return fallback;

  const rec = asNumRecord(char);
  const stRec = asNumRecord(state);
  const equippedArmor = (armors ?? []).find((a) => a.equipped) ?? null;
  const equippedShield = (shieldRows ?? []).find((s) => s.equipped) ?? null;
  const effectList = effects ?? [];
  // Wound malus hits every roll, as do the 'all' effects — read once, above the
  // stat grids. A roll is an attribut PLUS a caractéristique, so badging them on
  // both tiles would show the same malus twice; a tile carries only its own.
  const wound = woundMalus(stRec, effectList);
  const global = globalModifier(effectList, wound);
  // Tapping a tile rolls that stat: the value plus everything modifying it
  // (wound + effects, which the tile's own badge deliberately does NOT show in
  // full), read against a difficulté. See lib/roll-context for the confirm rule.
  const rollStat = (key: string, kind: 'caracteristique' | 'attribut') => {
    const stat = STAT_LABELS[key];
    openRoller(
      statRollContext({
        key,
        label: stat?.label ?? key,
        abbr: stat?.abbr,
        value: rec[key] ?? 0,
        kind,
        effects: effectList,
        wound,
      }),
    );
  };

  // Live writer for the sheet itself (tendances): same local-first shape as the
  // state writers the hook owns, but the row is `characters`.
  const setCharValue = (key: string, value: number) => {
    setChar((p) => (p ? ({ ...p, [key]: value } as Character) : p));
    detachWrite('characters', updateCharacter(numId, { [key]: value } as Partial<Character>), {
      characterId: numId,
    });
  };

  // XP is typed, not stepped, and the two counters are what gets stored: a
  // negative award or a negative spend is meaningless, so both clamp at 0 —
  // while their difference (the disponible) is free to go negative. See lib/xp.
  const setXp = (key: string, text: string) => setStateValue(key, clamp(Number(text) || 0, 0));

  if (editingSheet) {
    return (
      <CharacterForm
        initial={char}
        submitLabel="Enregistrer"
        onSubmit={async (data) => {
          await updateCharacter(numId, data);
          reload();
          setEditingSheet(false);
        }}
        onDelete={async () => {
          await deleteCharacter(numId);
          // Straight back to the character list — back() would land on whatever
          // screen came before (possibly another page of the deleted character).
          // Cast because the typed-routes generator does not emit `/` for a root
          // index that sits inside a group ((root), the tab navigator); it lists
          // `/index` instead. The route is real — the web export builds it.
          router.dismissTo('/' as Href);
        }}
      />
    );
  }

  return (
    <View style={styles.root}>
      <KeyboardAwareScrollView contentContainerStyle={[styles.container, splitWidth]} bottomOffset={24}>
        <TipCard screen="fiche" />
        {/* Above the columns, full width: what is running right now is read
            before any stat, and the card opens the « Effets actifs » screen. */}
        <EffectsStrip characterId={numId} effects={effectList} editing={editing} />
        <Columns>
          {/* No title: each disc already says Dragon, Fatalité or Homme. */}
          <SectionCard>
            <TendancesTriangle
              get={(k) => ({ value: rec[k] ?? 0, sub: rec[`${k}Sub`] ?? 0 })}
              onValue={
                editing ? (k, delta) => setCharValue(k, clamp((rec[k] ?? 0) + delta, 0)) : undefined
              }
              onSub={editing ? (k, n) => setCharValue(`${k}Sub`, n) : undefined}
            />
          </SectionCard>

          <GlobalModifierRow modifier={global} />

          <SectionCard>
            <StatGrid
              title="Attributs"
              stats={ATTRIBUTS}
              valueOf={(k) => num(rec[k])}
              modifierOf={(k) => statModifier(k, effectList)}
              onRoll={(k) => rollStat(k, 'attribut')}
            />

            <StatGrid
              title="Caractéristiques"
              stats={CARAC_TILES}
              valueOf={(k) => num(rec[k])}
              modifierOf={(k) => statModifier(k, effectList)}
              onRoll={(k) => rollStat(k, 'caracteristique')}
            />
          </SectionCard>

          <InitiativeSection {...initiative} wound={wound} />

          <HealthSection
            maxOf={(k) => rec[k] ?? 0}
            currentOf={(k) => stRec[k] ?? 0}
            onSet={setStateValue}
            editing={editing}
          />

          {equippedArmor ? <ArmorSection armor={equippedArmor} editing={editing} /> : null}
          {equippedShield ? <ShieldSection shield={equippedShield} editing={editing} /> : null}

          <ResourcesSection
            currentOf={(k) => stRec[k] ?? 0}
            maxOf={(k) => rec[k] ?? 0}
            adjust={adjustRes}
            onRefill={refillRes}
            editing={editing}
          />

          <XpSection
            characterId={numId}
            valueOf={(k) => stRec[k] ?? 0}
            onChange={setXp}
            editing={editing}
            scenarios={char.kind !== 'npc'}
          />

          {state ? (
            <ConditionsCard state={state} editing={editing} onPersist={persistState} />
          ) : null}

          <SectionCard title="BIOGRAPHIE" icon="scroll">
            <Text>{txt(char.biographie)}</Text>
          </SectionCard>
        </Columns>
      </KeyboardAwareScrollView>

      <AppFab
        icon={editing ? dsIcon('check') : dsIcon('edit')}
        onPress={() => setEditing((e) => !e)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  container: { padding: 12, gap: 12, paddingBottom: 160 },
  // Two header icons side by side; IconButton brings its own spacing.
  headerActions: { flexDirection: 'row', alignItems: 'center' },
});
