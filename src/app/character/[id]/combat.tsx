import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useNavigation, useRouter } from 'expo-router';
import React, { useEffect, useLayoutEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { IconButton, Text } from 'react-native-paper';

import CombatBlocksDialog from '@/components/combat/combat-blocks-dialog';
import CombatMagicSection from '@/components/combat/combat-magic-section';
import CombatSkillsSection from '@/components/combat/combat-skills-section';
import DiceRollerButton from '@/components/dice-roller-button';
import EffectsStrip from '@/components/effects/effects-strip';
import ArmorSection from '@/components/fiche/armor-section';
import HealthSection from '@/components/fiche/health-section';
import InitiativeSection from '@/components/fiche/initiative-section';
import ResourcesSection from '@/components/fiche/resources-section';
import ShieldSection from '@/components/fiche/shield-section';
import FavoriteManoeuvres from '@/components/manoeuvre/favorite-manoeuvres';
import SkillsSearchOverlay from '@/components/skills/skills-search-overlay';
import SkillsSearchResults from '@/components/skills/skills-search-results';
import { characterFallback } from '@/components/ui/character-gate';
import Columns from '@/components/ui/columns';
import { dsIcon } from '@/components/ui/icon';
import SectionCard from '@/components/ui/section-card';
import WeaponList from '@/components/weapon-list';
import { useCharacterId } from '@/hooks/use-character-id';
import { useCharacterState } from '@/hooks/use-character-state';
import { useCombatBlocks } from '@/hooks/use-combat-blocks';
import { useFavorites } from '@/hooks/use-favorites';
import { useInPlayWriters } from '@/hooks/use-in-play-writers';
import { useSplitWidth } from '@/hooks/use-layout';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { useSkillRoll } from '@/hooks/use-skill-roll';
import { asNumRecord } from '@/lib/character-values';
import { defaultCombatBlocks } from '@/lib/combat-blocks';
import { woundMalus } from '@/lib/modifiers';
import { armorQuery } from '@/repositories/armor';
import { effectsQuery } from '@/repositories/effects';
import { shieldsQuery } from '@/repositories/shields';
import { skillsQuery } from '@/repositories/skills';
import { knownSpellsQuery } from '@/repositories/spells';
import { weaponsQuery } from '@/repositories/weapons';

/**
 * Mode combat — one screen gathering what a player reads and taps mid-fight,
 * built from the very sections the Fiche, the Inventaire, the Magie and the
 * Compétences tabs draw, always in their live (tappable) state. Which blocks
 * show is the character's own choice (« Blocs affichés », a device preference).
 *
 * Leaving the screen ends the combat: the initiative dice — rolled and spent —
 * are cleared, so the next fight starts from a fresh roll.
 */
export default function CombatScreen() {
  const numId = useCharacterId();
  const router = useRouter();
  const navigation = useNavigation();
  const theme = useProphecyTheme();
  const splitWidth = useSplitWidth();
  const { char, state, setState } = useCharacterState(numId, { ensure: true, reloadOnFocus: true });
  const { persistState, setStateValue, adjustRes, refillRes, initiative } = useInPlayWriters({
    characterId: numId,
    char,
    state,
    mirror: setState,
  });
  const { data: armors } = useLiveQuery(armorQuery(numId), [numId]);
  const { data: shieldRows } = useLiveQuery(shieldsQuery(numId), [numId]);
  const { data: effects } = useLiveQuery(effectsQuery(numId), [numId]);
  const { data: weapons } = useLiveQuery(weaponsQuery(numId), [numId]);
  const { data: skills } = useLiveQuery(skillsQuery(numId), [numId]);
  const { data: spells } = useLiveQuery(knownSpellsQuery(numId), [numId]);
  const pins = useFavorites(numId, 'skill');
  const rollSkill = useSkillRoll(state?.initiativeUsage);
  const [choosing, setChoosing] = useState(false);
  const [allSkills, setAllSkills] = useState(false);
  const [skillQuery, setSkillQuery] = useState('');

  const rec = asNumRecord(char);
  const stRec = asNumRecord(state);
  const spellList = spells ?? [];
  const { blocks, toggle } = useCombatBlocks(
    numId,
    defaultCombatBlocks({ knownSpells: spellList.length, reserveMax: rec.reserveMagiqueMax ?? 0 }),
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      title: 'Combat',
      headerLeft: () => (
        <IconButton icon={dsIcon('close')} accessibilityLabel="Quitter le combat" onPress={() => router.back()} />
      ),
      headerRight: () => (
        <View style={styles.headerActions}>
          <DiceRollerButton />
          <IconButton
            icon={dsIcon('settings')}
            accessibilityLabel="Choisir les blocs affichés"
            onPress={() => setChoosing(true)}
          />
        </View>
      ),
    });
  }, [navigation, router]);

  // However the screen is left (the ✕, system back, a swipe), it unmounts and
  // the combat is over: clear the turn's dice so they don't linger on the Fiche.
  // The write never depends on the row, so the first render's writer is as good
  // as the last.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => persistState({ initiativeValues: [], initiativeUsage: [] }), []);

  const fallback = characterFallback(char);
  if (fallback || !char) return fallback;

  const effectList = effects ?? [];
  const skillList = skills ?? [];
  const wound = woundMalus(stRec, effectList);
  // What is in hand comes first — the bag stays reachable, but it is not what a
  // fight reaches for.
  const weaponList = [
    ...(weapons ?? []).filter((w) => w.equippedHand != null),
    ...(weapons ?? []).filter((w) => w.equippedHand == null),
  ];
  const equippedArmor = (armors ?? []).find((a) => a.equipped) ?? null;
  const equippedShield = (shieldRows ?? []).find((s) => s.equipped) ?? null;
  const nothingShown = !Object.values(blocks).some(Boolean);

  const closeAllSkills = () => {
    setAllSkills(false);
    setSkillQuery('');
  };

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={[styles.container, splitWidth]}>
        {blocks.effects ? <EffectsStrip characterId={numId} effects={effectList} editing={false} /> : null}
        <Columns>
          {blocks.health ? (
            <HealthSection
              maxOf={(k) => rec[k] ?? 0}
              currentOf={(k) => stRec[k] ?? 0}
              onSet={setStateValue}
              editing
            />
          ) : null}

          {blocks.resources ? (
            <ResourcesSection
              currentOf={(k) => stRec[k] ?? 0}
              maxOf={(k) => rec[k] ?? 0}
              adjust={adjustRes}
              onRefill={refillRes}
              editing
            />
          ) : null}

          {blocks.initiative ? <InitiativeSection {...initiative} wound={wound} /> : null}

          {blocks.skills ? (
            <CombatSkillsSection
              skills={skillList}
              attributs={rec}
              effects={effectList}
              wound={wound}
              pins={pins}
              onRoll={rollSkill}
              onOpenAll={() => setAllSkills(true)}
            />
          ) : null}

          {blocks.weapons ? (
            <SectionCard title="ARMES" icon="sword">
              <WeaponList
                weapons={weaponList}
                skills={skillList}
                effects={effectList}
                attributs={rec}
                wound={wound}
                usage={state?.initiativeUsage}
                emptyLabel="Aucune arme. Ajoutez-en depuis l’onglet Inventaire."
              />
            </SectionCard>
          ) : null}

          {blocks.defense ? (
            equippedArmor || equippedShield ? (
              <>
                {equippedArmor ? <ArmorSection armor={equippedArmor} editing /> : null}
                {equippedShield ? <ShieldSection shield={equippedShield} editing /> : null}
              </>
            ) : (
              <SectionCard title="DÉFENSE" icon="shield">
                <Text style={{ color: theme.colors.onSurfaceVariant }}>
                  Aucune armure ni aucun bouclier équipé.
                </Text>
              </SectionCard>
            )
          ) : null}

          {blocks.magic ? (
            <CombatMagicSection
              characterId={numId}
              spells={spellList}
              rec={rec}
              stRec={stRec}
              onSetCurrent={setStateValue}
            />
          ) : null}

          {blocks.manoeuvres ? <FavoriteManoeuvres characterId={numId} /> : null}
        </Columns>

        {nothingShown ? (
          <Text style={[styles.empty, { color: theme.colors.onSurfaceVariant }]}>
            Aucun bloc affiché. Choisissez-en avec le bouton réglages, en haut.
          </Text>
        ) : null}
      </ScrollView>

      {allSkills ? (
        <SkillsSearchOverlay value={skillQuery} onChange={setSkillQuery} onClose={closeAllSkills}>
          <SkillsSearchResults
            skills={skillList}
            attributs={rec}
            effects={effectList}
            wound={wound}
            query={skillQuery}
            onRoll={rollSkill}
            pins={pins}
          />
        </SkillsSearchOverlay>
      ) : null}

      <CombatBlocksDialog
        visible={choosing}
        blocks={blocks}
        onToggle={toggle}
        onDismiss={() => setChoosing(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  container: { padding: 12, gap: 12, paddingBottom: 48 },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  empty: { textAlign: 'center', paddingVertical: 32 },
});
