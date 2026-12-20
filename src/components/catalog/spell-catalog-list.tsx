import React, {
  useCallback,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import {
  SectionList,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { Button, Searchbar, Text, ThemeProvider } from 'react-native-paper';

import CatalogCustomRow from '@/components/catalog-custom-row';
import CatalogRow from '@/components/catalog-row';
import { CatalogScrollProvider, useCatalogScrollHost } from '@/components/catalog-scroll';
import SpellFilterPanel, { ActiveSpellFilters, ROMAN } from '@/components/spell-catalog-filters';
import SpellDetail from '@/components/spell-detail';
import AppFab from '@/components/ui/app-fab';
import DsDialog from '@/components/ui/ds-dialog';
import Icon, { dsIcon } from '@/components/ui/icon';
import { SectionHeader } from '@/components/ui/section-card';
import { DISCIPLINE_LABEL, dragonMageLabel, SPHERES } from '@/constants/prophecy';
import { SPELL_CATALOG, type SpellPreset } from '@/data/spell-catalog';
import type { Favorites } from '@/hooks/use-favorites';
import type { SpellReadings } from '@/hooks/use-spell-total';
import { contentWidth } from '@/hooks/use-layout';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import type { SpellTotal } from '@/lib/spell-total';
import {
  activeFilterCount,
  buildSpellSections,
  compareSpellEntries,
  hasActiveFilters,
  NO_FILTERS,
  type SpellFilterCriteria,
  type SpellSection,
} from '@/lib/spell-catalog-filter';
import { foldQuery } from '@/lib/text-fold';
import { inCardTheme } from '@/theme/prophecyTheme';

/**
 * Search index, built once at module load: folding 300+ names on every keystroke
 * is pure garbage, and `discipline`/`sphere` are optional on a preset (the
 * columns have DB defaults) so the fallbacks are resolved here too.
 *
 * Sorted here as well — niveau ascending then name — because the order is a
 * property of the catalogue, not of a keystroke: filtering preserves it for
 * free instead of re-sorting every section on every render.
 */
const INDEX = SPELL_CATALOG.map((preset) => ({
  preset,
  search: foldQuery(preset.data.name ?? ''),
  sortKey: (preset.data.name ?? '').toLowerCase(),
  discipline: preset.data.discipline ?? 'sorcellerie',
  sphere: preset.data.sphere ?? 'sphereFeu',
  level: String(preset.data.level ?? ''),
  tags: preset.data.tags ?? [],
})).sort(compareSpellEntries);
type Entry = (typeof INDEX)[number];

// Levels present in the catalogue, read from the data so a new niveau in the CSV
// shows up without touching this screen. Roman numerals — that is how the
// rulebook writes a spell's niveau, and they keep the chips one glyph wide.
const LEVEL_OPTIONS = [
  { key: '', label: 'Tous' },
  ...[...new Set(INDEX.map((e) => e.level).filter(Boolean))]
    .sort()
    .map((l) => ({ key: l, label: ROMAN[Number(l) - 1] ?? l })),
];

const NONE_COLLAPSED: ReadonlySet<string> = new Set();
// Every sphère starts folded, so the catalogue opens as a short list of headings.
// Favoris is left out: it is the reader's own shortlist and starts open.
const ALL_SPHERES_COLLAPSED: ReadonlySet<string> = new Set(SPHERES.map((s) => s.key));

/** Section key for the starred rows. Not a `SphereKey`, so it can never clash. */
const FAVORITES_KEY = 'favorites';
const NONE_OWNED: ReadonlySet<string> = new Set();

// Hoisted: a fresh array or arrow on every render is a changed prop to the
// VirtualizedList, which is exactly what it warns about.
const keyExtractor = (e: { preset: { id: string } }, index: number) => `${e.preset.id}-${index}`;

/**
 * The spell catalogue itself — filters, sections and rows, with no idea whose
 * it is. Presets live in {@link SPELL_CATALOG}.
 *
 * Grouped by **sphère** — the axis a player shops along — and narrowed by name
 * search plus sphère/discipline/niveau/tag facets. Unlike the weapon catalogue
 * this one is a `SectionList`: 300+ spells, so rendering them all up front
 * stalled the modal's opening transition. Only the visible rows mount.
 *
 * Two things make that length navigable:
 * - each sphère **folds**, filtered or not. Its header always carries the match
 *   count, so a fold hides rows but never the fact that they exist — which is
 *   what makes folding safe to keep while a search is running;
 * - a **FAB appears once the header has scrolled off** and reopens the very same
 *   filter panel in a dialog, so the search is one tap away from row 300 —
 *   and its primary action doubles as the « done » that closes it again.
 *
 * Filtering stays **live**: the dialog narrows the list as chips are tapped, so
 * its primary button confirms rather than applies — which is why it is labelled
 * with the count it is about to reveal.
 *
 * Every prop is optional: see {@link WeaponCatalogList} for why the picker and
 * the character-free reference are the same list. With no `readings` a row
 * drops its « Total » and the détail prints the durée symbolically — « Sphère
 * tours » rather than a number nobody can compute yet.
 */
export default function SpellCatalogList({
  readings,
  owned = NONE_OWNED,
  enchanted = NONE_OWNED,
  onAdd,
  favorites,
}: {
  /** Casting score and stat values for this character's sheet. */
  readings?: SpellReadings;
  /** Preset ids already in the spellbook — flagged « Déjà ajouté », never hidden. */
  owned?: ReadonlySet<string>;
  /**
   * Preset ids the character owns only as an ENCHANT's source — a spell cast
   * into one of their objects by someone else. Flagged « Enchanté »: it is not
   * in the spellbook and adding it is a perfectly sensible thing to do.
   */
  enchanted?: ReadonlySet<string>;
  /** Called with a preset, or with nothing for « Sortilège personnalisé ». */
  onAdd?: (preset?: SpellPreset) => void;
  /** The reader's shopping list. Absent when no character is reading. */
  favorites?: Favorites;
}) {
  const theme = useProphecyTheme();

  // One object rather than four states: its identity only changes when the
  // player actually types or taps, so `useDeferredValue` and the memo below
  // still hit on every unrelated render.
  const [criteria, setCriteria] = useState<SpellFilterCriteria>(NO_FILTERS);
  const [folded, setCollapsed] = useState<ReadonlySet<string>>(ALL_SPHERES_COLLAPSED);
  // The header has scrolled off; the FAB stands in for it.
  const [stuck, setStuck] = useState(false);
  const [filterDialog, setFilterDialog] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  // Lets a row's « Replier » put itself back at the top of the screen.
  const { scrollRef, onScroll: trackScroll, value: catalogScroll } = useCatalogScrollHost();

  // Re-sectioning the catalogue is the expensive half of a keystroke; deferring
  // it keeps the Searchbar and the chips responsive while the list catches up.
  const applied = useDeferredValue(criteria);
  // While a filter is active nothing is folded: with every sphère folded by
  // default, a search would otherwise find matches and show none of them.
  const collapsed = hasActiveFilters(applied) ? NONE_COLLAPSED : folded;

  const starred = useMemo(
    () => (favorites ? INDEX.filter((e) => favorites.ids.has(e.preset.id)) : []),
    [favorites],
  );

  // « Favoris » narrows the POOL rather than joining `SpellFilterCriteria`:
  // every facet in there is a property of the preset, and a star is a property
  // of the reader. Filtering the input keeps the tested engine untouched.
  const spheres = useMemo(
    () => buildSpellSections(favoritesOnly ? starred : INDEX, SPHERES, applied, collapsed),
    [favoritesOnly, starred, applied, collapsed],
  );

  /**
   * The starred entries as a section above the sphères — the same sectioner run
   * over the favourites alone and flattened, so it obeys the search and the
   * facets exactly as the sphères do, with no second filtering rule to keep in
   * step.
   *
   * The rows also STAY in their sphère below. Moving them out would mean a
   * player opening « Sphère du Feu » cannot find the spell they starred, which
   * is a worse surprise than seeing it twice.
   */
  const sections = useMemo(() => {
    if (favoritesOnly) return spheres;
    const rows = buildSpellSections(starred, SPHERES, applied, NONE_COLLAPSED).flatMap(
      (sec) => sec.data,
    );
    if (rows.length === 0) return spheres;
    const open = !collapsed.has(FAVORITES_KEY);
    return [
      { key: FAVORITES_KEY, title: 'Favoris', count: rows.length, data: open ? rows : [] },
      ...spheres,
    ];
  }, [spheres, starred, favoritesOnly, applied, collapsed]);

  /**
   * Every preset's casting score, computed once per character change instead of
   * once per row per render. `React.memo` on the row compares by identity, so a
   * freshly built `{ total: 8, … }` per render defeated it outright and every
   * keystroke re-rendered the whole mounted window.
   *
   * Empty with no character: there is no sheet to score against, and a map of
   * zeroes would read as a real (terrible) total rather than as « unknown ».
   */
  const totalFor = readings?.totalFor;
  const totals = useMemo(() => {
    const m = new Map<string, SpellTotal>();
    if (!totalFor) return m;
    for (const e of INDEX) {
      m.set(
        e.preset.id,
        totalFor({
          discipline: e.discipline,
          sphere: e.sphere,
          cleParfaite: e.preset.data.cleParfaite,
        }),
      );
    }
    return m;
  }, [totalFor]);

  // Counted off the sphères, never `sections`: the Favoris block repeats rows
  // that are already below, and « Voir 12 résultats » must not count them twice.
  const resultCount = useMemo(() => spheres.reduce((n, s) => n + s.count, 0), [spheres]);
  const filterCount = activeFilterCount(criteria);
  // The header button counts the FACETS only: the query sits in plain sight in
  // the search box next to it.
  const facetCount = activeFilterCount({ ...criteria, query: '' }) + (favoritesOnly ? 1 : 0);
  const inner = useMemo(() => inCardTheme(theme), [theme]);
  // Counted off the APPLIED criteria, so the button never promises a number the
  // list behind it is not showing yet.
  const resultLabel =
    resultCount === 0
      ? 'Aucun résultat'
      : resultCount === 1
        ? 'Voir 1 résultat'
        : `Voir ${resultCount} résultats`;

  const toggleSphere = useCallback((key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  // The offset the summary bar takes over at, measured rather than guessed: the
  // header's height depends on how far the facet row wrapped.
  const headerHeight = useRef(0);
  const onHeaderLayout = useCallback((e: LayoutChangeEvent) => {
    headerHeight.current = e.nativeEvent.layout.height;
  }, []);
  // Only the CROSSING is state — setting the raw offset would re-render the
  // whole list on every frame of a scroll. `trackScroll` keeps the raw offset
  // in a ref for the same reason; a row's « Replier » reads it once.
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      trackScroll(e);
      const past = e.nativeEvent.contentOffset.y > headerHeight.current;
      setStuck((s) => (s === past ? s : past));
    },
    [trackScroll],
  );

  const caracValue = readings?.caracValue;
  const statut = readings?.statut;
  // Each sphère is drawn as ONE card across virtualized cells: the header is
  // its top, every row a slice with side borders, the last row its bottom.
  const renderItem = useCallback(
    ({ item, index, section }: { item: Entry; index: number; section: SpellSection<Entry> }) => (
      <View
        style={[
          styles.cardSlice,
          { backgroundColor: theme.colors.surface, borderColor: theme.prophecy.border },
          index === section.data.length - 1 && styles.cardBottom,
        ]}>
        <ThemeProvider theme={inner}>
          <SpellRow
        entry={item}
        total={totals.get(item.preset.id)}
        caracValue={caracValue}
        statut={statut}
        owned={owned.has(item.preset.id)}
        enchanted={enchanted.has(item.preset.id)}
            favorites={favorites}
            onAdd={onAdd}
          />
        </ThemeProvider>
      </View>
    ),
    [onAdd, totals, caracValue, statut, owned, enchanted, favorites, theme, inner],
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: SpellSection<Entry> }) => (
      <View
        style={[
          styles.cardTop,
          { backgroundColor: theme.colors.surface, borderColor: theme.prophecy.border },
          section.data.length === 0 && styles.cardClosed,
        ]}>
        <SectionHeader
          title={section.title}
          icon={section.key === FAVORITES_KEY ? 'star' : 'magic'}
          helper={String(section.count)}
          expanded={!collapsed.has(section.key)}
          onPress={() => toggleSphere(section.key)}
        />
      </View>
    ),
    [collapsed, toggleSphere, theme],
  );

  const filterPanel = (props?: Partial<ComponentProps<typeof SpellFilterPanel>>) => (
    <SpellFilterPanel
      criteria={criteria}
      onChange={setCriteria}
      levelOptions={LEVEL_OPTIONS}
      favoritesOnly={favoritesOnly}
      onFavoritesOnly={favorites ? setFavoritesOnly : undefined}
      {...props}
    />
  );

  return (
    <CatalogScrollProvider value={catalogScroll}>
      <SectionList
        ref={scrollRef}
        sections={sections}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        // Rows are cheap but numerous, and they can't be measured ahead
        // (expanding one shows the whole rulebook entry), so no getItemLayout —
        // a smaller window and smaller batches are what keep a fling smooth.
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        updateCellsBatchingPeriod={50}
        windowSize={7}
        // The headers are transparent (a title + a hairline rule), so pinning one
        // over scrolling rows would just overlap them.
        stickySectionHeadersEnabled={false}
        // A tap must reach the row on the first press even with the search
        // keyboard up, instead of being eaten by the dismiss.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScroll={onScroll}
        scrollEventThrottle={32}
        contentContainerStyle={CONTAINER_STYLE}
        ListHeaderComponent={
          // An element, not a component: an inline component type would remount
          // on every render and the Searchbar would lose focus mid-word.
          <View style={styles.header} onLayout={onHeaderLayout}>
            <View style={styles.searchRow}>
              <Searchbar
                // Short: it shares the row with the Filtres button.
                placeholder="Rechercher"
                value={criteria.query}
                onChangeText={(v) => setCriteria({ ...criteria, query: v })}
                icon={({ size, color }) => <Icon name="search" size={size} color={color} />}
                style={styles.search}
              />
              {/* The facets live in the dialog: on a phone they took the whole
                  first screen before a single sortilège showed. */}
              <Button
                mode="outlined"
                icon={dsIcon('filter')}
                onPress={() => setFilterDialog(true)}
                accessibilityLabel={
                  facetCount > 0 ? `Filtres, ${facetCount} actifs` : 'Filtres'
                }>
                {facetCount > 0 ? `Filtres (${facetCount})` : 'Filtres'}
              </Button>
            </View>
            <ActiveSpellFilters
              criteria={criteria}
              onChange={setCriteria}
              favoritesOnly={favoritesOnly}
              onFavoritesOnly={favorites ? setFavoritesOnly : undefined}
              count={resultCount}
            />
            {onAdd ? (
              <CatalogCustomRow label="Sortilège personnalisé" onPress={() => onAdd()} />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <Text style={[styles.empty, { color: theme.colors.onSurfaceVariant }]}>
            Aucun sortilège ne correspond.
          </Text>
        }
      />

      {/* Only once the real header is gone: while it is on screen the FAB would
          just cover the rows it duplicates. */}
      {stuck ? (
        <AppFab
          icon={dsIcon('filter')}
          label={filterCount > 0 ? `Filtres (${filterCount})` : 'Filtres'}
          onPress={() => setFilterDialog(true)}
        />
      ) : null}

      <DsDialog
        visible={filterDialog}
        onDismiss={() => setFilterDialog(false)}
        title="Filtrer les sortilèges"
        dismiss={
          <Button disabled={filterCount === 0} onPress={() => setCriteria(NO_FILTERS)}>
            Réinitialiser
          </Button>
        }
        // Not « Appliquer » — the list narrowed as the chips were tapped. Naming
        // the count is what makes closing the dialog feel like the result of the
        // filtering rather than a separate step.
        actions={
          <Button mode="contained" icon={dsIcon('check')} onPress={() => setFilterDialog(false)}>
            {resultLabel}
          </Button>
        }>
        {/* From the FAB the header's search box is scrolled away, so the
            dialog carries its own; from the header button it would be a
            second box for the same query. */}
        {filterPanel({ autoFocus: stuck, search: stuck })}
      </DsDialog>
    </CatalogScrollProvider>
  );
}

/**
 * One catalogue row. Memoized: scrolling re-renders the list, not every row that
 * happens to still be mounted.
 */
const SpellRow = React.memo(function SpellRow({
  entry,
  total,
  caracValue,
  statut,
  owned,
  enchanted,
  favorites,
  onAdd,
}: {
  entry: Entry;
  /** Absent with no character in context — the row then shows no « Total ». */
  total?: SpellTotal;
  caracValue?: (caracKey: string) => number;
  /** The caster's Statut, for a durée that scales off it. Absent = no character. */
  statut?: number;
  /** Already in this character's spellbook — flagged, never hidden or blocked. */
  owned: boolean;
  /** Known to the character only as an enchantment's source. */
  enchanted: boolean;
  favorites?: Favorites;
  onAdd?: (preset: SpellPreset) => void;
}) {
  const { preset: p } = entry;
  // The sphère is the section title, so the row names its discipline instead.
  const sub = [
    p.data.level ? `Niv. ${p.data.level}` : null,
    DISCIPLINE_LABEL[entry.discipline],
    // Whether the sphère alone is enough decides the pick, so it belongs on the
    // row and not only in the preview below it.
    p.data.dragonOnly ? dragonMageLabel(entry.sphere) : null,
    `Diff. ${p.data.difficulty}`,
    total ? `Total ${total.total}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <CatalogRow
      name={p.data.name ?? ''}
      subtitle={sub}
      badge={owned ? 'Déjà ajouté' : enchanted ? 'Enchanté' : undefined}
      addLabel={`Ajouter ${p.data.name}`}
      presetId={p.id}
      favorites={favorites}
      onAdd={onAdd && (() => onAdd(p))}>
      {/* The preset's discipline/sphère fall back the same way the index does,
          so the preview's total matches the row's. */}
      <SpellDetail
        spell={{ ...p.data, discipline: entry.discipline, sphere: entry.sphere }}
        total={total}
        caracValue={caracValue}
        statut={statut}
      />
    </CatalogRow>
  );
});

const styles = StyleSheet.create({
  // Bottom padding clears the FAB, so the last sortilège is still addable.
  container: { padding: 16, paddingBottom: 96 },
  header: { gap: 10, marginBottom: 6 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: { flex: 1, minWidth: 0 },
  cardTop: {
    marginTop: 10,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
  },
  // Folded (or emptied by a filter): the header is the whole card.
  cardClosed: { borderBottomWidth: 1, borderRadius: 12 },
  cardSlice: { paddingHorizontal: 12, borderLeftWidth: 1, borderRightWidth: 1 },
  cardBottom: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
    paddingBottom: 4,
  },
  empty: { textAlign: 'center', marginTop: 8 },
});

// Declared after `styles`, and once: an inline array literal would be a new
// prop identity on every render of the list.
const CONTAINER_STYLE = [styles.container, contentWidth];
