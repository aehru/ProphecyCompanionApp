import React from 'react';
import { Text } from 'react-native-paper';

import ReservePoolsSection from '@/components/magic/reserve-pools-section';
import SectionCard from '@/components/ui/section-card';
import type { Spell } from '@/db/schema';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { useSpellCasting } from '@/hooks/use-spell-casting';
import { useSpellTotal } from '@/hooks/use-spell-total';

/**
 * Magie on the combat screen: the pools to spend, then the sortilèges the mage
 * STARRED in the Sorts tab (the same `favorite` flag its « Favoris » section
 * reads) — the whole spellbook is one tab away, a fight needs the shortlist.
 */
export default function CombatMagicSection({
  characterId,
  spells,
  rec,
  stRec,
  onSetCurrent,
}: {
  characterId: number;
  /** Known spells only — the caller filters. */
  spells: Spell[];
  rec: Record<string, number>;
  stRec: Record<string, number>;
  onSetCurrent: (key: string, value: number) => void;
}) {
  const theme = useProphecyTheme();
  const { card, dialog } = useSpellCasting(useSpellTotal(characterId));
  const starred = spells.filter((s) => s.favorite);

  return (
    <>
      <ReservePoolsSection rec={rec} stRec={stRec} editing onSetCurrent={onSetCurrent} />
      <SectionCard title="SORTS FAVORIS" icon="magic">
        {starred.length === 0 ? (
          <Text style={{ color: theme.colors.onSurfaceVariant }}>
            Aucun sort favori. Marquez-les d’une étoile dans l’onglet Magie.
          </Text>
        ) : (
          starred.map(card)
        )}
      </SectionCard>
      {dialog}
    </>
  );
}
