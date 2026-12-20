import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Chip, Searchbar, Text } from 'react-native-paper';

import ChipSelect, { ChipMultiSelect } from '@/components/ui/chip-select';
import FavoritesChip from '@/components/ui/favorites-chip';
import Icon from '@/components/ui/icon';
import SelectField from '@/components/ui/select-field';
import {
  DISCIPLINE_LABEL,
  DISCIPLINES,
  SPELL_TAG_GROUP,
  SPELL_TAG_GROUPS,
  SPELL_TAGS,
  SPHERE_LABEL,
  SPHERES,
} from '@/constants/prophecy';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { type SpellFilterCriteria } from '@/lib/spell-catalog-filter';

/** How the rulebook writes a spell's niveau. */
export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];

const DISCIPLINE_OPTIONS = [
  { key: '', label: 'Toutes' },
  ...DISCIPLINES.map((d) => ({ key: d.key, label: d.abbr })),
];

const SPHERE_OPTIONS = [{ key: '', label: 'Toutes' }, ...SPHERES];

/**
 * Tag options per axis, in `SPELL_TAGS` order. Split here rather than in the
 * screen so the three chip groups can never drift from the taxonomy.
 */
const TAG_GROUPS = SPELL_TAG_GROUPS.map((g) => ({
  ...g,
  options: SPELL_TAGS.filter((t) => t.group === g.key).map((t) => ({ key: t.key, label: t.label })),
}));

/**
 * The spell catalogue's whole filter surface: name search, the three always-on
 * facets (sphère / discipline / niveau), and the tag axes behind a « Plus de
 * filtres » disclosure.
 *
 * Rendered in TWO places — the list header and the FAB's dialog — which is
 * exactly why it is a component: a player who scrolled to the bottom gets the
 * same controls, not a reduced copy of them that slowly drifts.
 */
export default function SpellFilterPanel({
  criteria,
  onChange,
  levelOptions,
  favoritesOnly,
  onFavoritesOnly,
  autoFocus,
  search = true,
}: {
  criteria: SpellFilterCriteria;
  onChange: (next: SpellFilterCriteria) => void;
  /** Niveaux present in the catalogue, read from the data by the screen. */
  levelOptions: readonly { key: string; label: string }[];
  /**
   * Narrowed to the character's starred entries. Kept OUT of
   * {@link SpellFilterCriteria}: every facet in there is a property of the
   * preset, which a favourite is not — it belongs to whoever is reading the
   * catalogue. Absent (with `onFavoritesOnly`) when nobody is: the home
   * catalogue has no character to have starred anything.
   */
  favoritesOnly?: boolean;
  onFavoritesOnly?: (next: boolean) => void;
  autoFocus?: boolean;
  /**
   * Whether the panel carries its own Searchbar. Off when the list header's
   * search box is on screen right behind the dialog — two boxes for one query.
   */
  search?: boolean;
}) {
  // Open when tags are already narrowing the list, so reopening the panel never
  // hides a filter that is currently in force.
  const [more, setMore] = useState(criteria.tags.length > 0);
  const theme = useProphecyTheme();

  const set = <K extends keyof SpellFilterCriteria>(key: K, value: SpellFilterCriteria[K]) =>
    onChange({ ...criteria, [key]: value });

  // Each group reports only its own keys, so the other axes are carried over by
  // hand — and the result is re-sorted into SPELL_TAGS order so two identical
  // selections always produce the same array.
  const setGroupTags = (groupKey: string, next: readonly string[]) => {
    const kept = criteria.tags.filter((t) => SPELL_TAG_GROUP[t] !== groupKey);
    const merged = new Set([...kept, ...next]);
    set('tags', SPELL_TAGS.filter((t) => merged.has(t.key)).map((t) => t.key));
  };

  return (
    <View style={styles.panel}>
      {search ? (
        <Searchbar
          placeholder="Rechercher un sortilège"
          value={criteria.query}
          onChangeText={(v) => set('query', v)}
          autoFocus={autoFocus}
          icon={({ size, color }) => <Icon name="search" size={size} color={color} />}
        />
      ) : null}

      {/* Discipline and niveau are few and short — chips, visible at a glance.
          The 9 spheres would be a wall of them, so that one stays a dropdown
          (and doubles as a jump to one section). */}
      <View style={styles.filters}>
        <SelectField
          label="Sphère"
          options={SPHERE_OPTIONS}
          value={criteria.sphere}
          onChange={(v) => set('sphere', v)}
          style={styles.sphereFilter}
          inline
        />
        <View style={styles.disciplineFilter}>
          <ChipSelect
            label="Discipline"
            options={DISCIPLINE_OPTIONS}
            value={criteria.discipline}
            onChange={(v) => set('discipline', v)}
          />
        </View>
        <View style={styles.levelFilter}>
          <ChipSelect
            label="Niveau"
            options={levelOptions}
            value={criteria.level}
            onChange={(v) => set('level', v)}
          />
        </View>
        {onFavoritesOnly ? (
          <View style={styles.levelFilter}>
            <FavoritesChip checked={!!favoritesOnly} onChange={onFavoritesOnly} />
          </View>
        ) : null}
      </View>

      {/* 23 tag chips on three axes would double the header's height for a
          filter most picks don't need — so they fold. */}
      <Pressable
        onPress={() => setMore((m) => !m)}
        accessibilityRole="button"
        accessibilityState={{ expanded: more }}
        style={styles.moreToggle}>
        <View style={more ? styles.chevronOpen : undefined}>
          <Icon name="chev" size={14} color={theme.colors.onSurfaceVariant} />
        </View>
        <Text style={[styles.moreLabel, { color: theme.colors.onSurfaceVariant }]}>
          Plus de filtres
          {criteria.tags.length > 0 ? ` (${criteria.tags.length})` : ''}
        </Text>
      </Pressable>

      {more
        ? TAG_GROUPS.map((g) => (
            <ChipMultiSelect
              key={g.key}
              label={g.label}
              options={g.options}
              values={criteria.tags}
              onChange={(next) => setGroupTags(g.key, next)}
            />
          ))
        : null}
    </View>
  );
}

const TAG_LABEL: Record<string, string> = Object.fromEntries(
  SPELL_TAGS.map((t) => [t.key, t.label]),
);

/**
 * The facets currently in force, one closable chip each, plus the result count
 * — what stays on screen once the panel itself moved into a dialog. A filter
 * the player cannot see is a filter they forget, and an empty list then reads
 * as « the catalogue has nothing » rather than « I narrowed it ».
 *
 * Renders nothing while no facet is set (the search box shows its own text).
 */
export function ActiveSpellFilters({
  criteria,
  onChange,
  favoritesOnly,
  onFavoritesOnly,
  count,
}: {
  criteria: SpellFilterCriteria;
  onChange: (next: SpellFilterCriteria) => void;
  favoritesOnly?: boolean;
  onFavoritesOnly?: (next: boolean) => void;
  /** Matches in the list behind, already counted by the screen. */
  count: number;
}) {
  const theme = useProphecyTheme();
  const chips: { key: string; label: string; clear: () => void }[] = [];
  if (favoritesOnly && onFavoritesOnly)
    chips.push({ key: 'fav', label: 'Favoris', clear: () => onFavoritesOnly(false) });
  if (criteria.sphere)
    chips.push({
      key: 'sphere',
      label: SPHERE_LABEL[criteria.sphere] ?? criteria.sphere,
      clear: () => onChange({ ...criteria, sphere: '' }),
    });
  if (criteria.discipline)
    chips.push({
      key: 'discipline',
      label: DISCIPLINE_LABEL[criteria.discipline] ?? criteria.discipline,
      clear: () => onChange({ ...criteria, discipline: '' }),
    });
  if (criteria.level)
    chips.push({
      key: 'level',
      label: `Niveau ${ROMAN[Number(criteria.level) - 1] ?? criteria.level}`,
      clear: () => onChange({ ...criteria, level: '' }),
    });
  for (const t of criteria.tags)
    chips.push({
      key: `tag-${t}`,
      label: TAG_LABEL[t] ?? t,
      clear: () => onChange({ ...criteria, tags: criteria.tags.filter((x) => x !== t) }),
    });
  if (chips.length === 0) return null;

  return (
    <View style={styles.active}>
      {chips.map((c) => (
        <Chip
          key={c.key}
          compact
          onClose={c.clear}
          closeIcon={({ size, color }) => <Icon name="close" size={size} color={color} />}
          accessibilityLabel={`Retirer le filtre ${c.label}`}>
          {c.label}
        </Chip>
      ))}
      <Text style={[styles.count, { color: theme.colors.onSurfaceVariant }]}>
        {count === 0 ? 'Aucun résultat' : count === 1 ? '1 résultat' : `${count} résultats`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  active: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  count: { marginLeft: 'auto', fontSize: 12 },
  panel: { gap: 16 },
  // Wraps to one column on a phone, sits on one line once there is room.
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' },
  sphereFilter: { flexGrow: 1, flexBasis: 140, minWidth: 140 },
  disciplineFilter: { flexGrow: 2, flexBasis: 220, minWidth: 200 },
  levelFilter: { flexGrow: 1, flexBasis: 130, minWidth: 130 },
  moreToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 },
  moreLabel: { fontSize: 12 },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
});
