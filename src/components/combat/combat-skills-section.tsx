import React from 'react';
import { StyleSheet } from 'react-native';
import { Button } from 'react-native-paper';

import SkillGroupsView, { type SkillLineData } from '@/components/campaign/skill-groups-view';
import { dsIcon } from '@/components/ui/icon';
import SectionCard from '@/components/ui/section-card';
import type { Effect, Skill } from '@/db/schema';
import type { Favorites } from '@/hooks/use-favorites';
import { useSkillGroups } from '@/hooks/use-skill-groups';

/**
 * The compétences a player pinned to the combat screen, grouped by attribut
 * with the same COMP · MOD · TOT rows as the Compétences tab — the TOT rolls.
 * « Toutes les compétences » opens the search layer, where the stars are.
 */
export default function CombatSkillsSection({
  skills,
  attributs,
  effects,
  wound,
  pins,
  onRoll,
  onOpenAll,
}: {
  skills: Skill[];
  attributs: Record<string, number>;
  effects: Effect[];
  wound: number;
  pins: Favorites;
  onRoll: (skill: SkillLineData) => void;
  onOpenAll: () => void;
}) {
  const pinned = skills.filter((s) => pins.ids.has(s.name));
  const groups = useSkillGroups({ skills: pinned, attributs, effects, wound });

  return (
    <SectionCard title="COMPÉTENCES" icon="book">
      <SkillGroupsView
        groups={groups}
        density="comfortable"
        onRoll={onRoll}
        emptyLabel="Aucune compétence épinglée. Épinglez-les d’une étoile dans la liste complète."
      />
      <Button mode="outlined" icon={dsIcon('search')} style={styles.all} onPress={onOpenAll}>
        Toutes les compétences
      </Button>
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  all: { alignSelf: 'flex-start' },
});
