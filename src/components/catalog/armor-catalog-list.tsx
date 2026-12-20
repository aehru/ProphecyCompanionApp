import React, { useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { Searchbar, Text } from 'react-native-paper';

import ArmorDetail from '@/components/armor-detail';
import CatalogCustomRow from '@/components/catalog-custom-row';
import CatalogRow from '@/components/catalog-row';
import { CatalogScrollProvider, useCatalogScrollHost } from '@/components/catalog-scroll';
import { prerequisitesUnmet } from '@/components/gear-detail-rows';
import Icon, { type IconName } from '@/components/ui/icon';
import FoldSection from '@/components/ui/fold-section';
import { ARMOR_CATALOG, ARMOR_CATEGORIES, type ArmorCategory, type ArmorPreset } from '@/data/armor-catalog';
import type { CaracReadings } from '@/hooks/use-carac-readings';
import type { Favorites } from '@/hooks/use-favorites';
import { useFolds } from '@/hooks/use-folds';
import { contentWidth } from '@/hooks/use-layout';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { fold, foldQuery } from '@/lib/text-fold';

// Kept here rather than in armor-constants: that file is imported by the
// catalogue generator, which must not reach the UI icon set.
const CATEGORY_ICON: Record<ArmorCategory, IconName> = {
  'Armures légères': 'lightArmor',
  'Armures moyennes': 'mediumArmor',
  'Armures lourdes': 'heavyArmor',
};

/**
 * The armor catalogue itself — search, weight-category grouping and rows, with
 * no idea whose it is. No handedness sub-grouping (armor has none).
 *
 * Both props are optional: see {@link WeaponCatalogList} for why the picker and
 * the character-free reference are the same list.
 */
export default function ArmorCatalogList({
  readings,
  onAdd,
  favorites,
}: {
  /** Resolves prérequis against a sheet. */
  readings?: CaracReadings;
  /** Called with a preset, or with nothing for « Armure personnalisée ». */
  onAdd?: (preset?: ArmorPreset) => void;
  /** The reader's shopping list. Absent when no character is reading. */
  favorites?: Favorites;
}) {
  const theme = useProphecyTheme();
  const [query, setQuery] = useState('');
  // Lets a row's « Replier » put itself back at the top of the screen.
  const { scrollRef, onScroll, value: catalogScroll } = useCatalogScrollHost();

  const q = foldQuery(query);
  const { isOpen, toggle } = useFolds(q !== '');
  const filtered = useMemo(
    () =>
      q === '' ? ARMOR_CATALOG : ARMOR_CATALOG.filter((p) => fold(p.data.name ?? '').includes(q)),
    [q],
  );

  // One renderer for both places: the Favoris card must show the very same row
  // as the catégorie below it.
  const renderRow = (p: ArmorPreset) => (
    <CatalogRow
      key={p.id}
      name={p.data.name ?? ''}
      subtitle={[`Défense ${p.data.defenseMax}`, p.data.prerequisites]
        .filter((s) => s && String(s).trim() !== '')
        .join(' · ')}
      addLabel={`Ajouter ${p.data.name}`}
      alert={prerequisitesUnmet(p.data.prerequisites, readings?.caracValue)}
      presetId={p.id}
      favorites={favorites}
      onAdd={onAdd && (() => onAdd(p))}>
      <ArmorDetail armor={p.data} caracValue={readings?.caracValue} />
    </CatalogRow>
  );

  // Starred entries first, and they STAY in their catégorie below: moving them
  // out would mean a player opening « Légère » cannot find what they starred.
  const starred = favorites ? filtered.filter((p) => favorites.ids.has(p.id)) : [];

  return (
    <CatalogScrollProvider value={catalogScroll}>
      <KeyboardAwareScrollView
        ref={scrollRef}
        onScroll={onScroll}
        contentContainerStyle={[styles.container, contentWidth]}
        bottomOffset={24}>
        <Searchbar
          placeholder="Rechercher une armure"
          value={query}
          onChangeText={setQuery}
          icon={({ size, color }) => <Icon name="search" size={size} color={color} />}
        />

        {onAdd ? <CatalogCustomRow label="Armure personnalisée" onPress={() => onAdd()} /> : null}

        {starred.length > 0 ? (
          <FoldSection
            title="Favoris"
            icon="star"
            count={starred.length}
            open={isOpen('favorites', true)}
            onToggle={() => toggle('favorites')}>
            {starred.map(renderRow)}
          </FoldSection>
        ) : null}

        {ARMOR_CATEGORIES.map((cat) => {
          const items = filtered.filter((p) => p.category === cat);
          if (items.length === 0) return null;
          return (
            <FoldSection
              key={cat}
              title={cat}
              icon={CATEGORY_ICON[cat]}
              count={items.length}
              open={isOpen(cat)}
              onToggle={() => toggle(cat)}>
              {items.map(renderRow)}
            </FoldSection>
          );
        })}

        {filtered.length === 0 ? (
          <Text style={[styles.empty, { color: theme.colors.onSurfaceVariant }]}>
            Aucune armure ne correspond.
          </Text>
        ) : null}
      </KeyboardAwareScrollView>
    </CatalogScrollProvider>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  empty: { textAlign: 'center', marginTop: 8 },
});
