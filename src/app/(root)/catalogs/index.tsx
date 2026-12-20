import { type Href, useFocusEffect, useNavigation, useRouter } from 'expo-router';
import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { IconButton, Menu, Text } from 'react-native-paper';

import CatalogSyncBanner from '@/components/catalog/catalog-sync-banner';
import DiceRollerButton from '@/components/dice-roller-button';
import Icon from '@/components/ui/icon';
import { contentWidth } from '@/hooks/use-layout';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { useSpellSyncPlan } from '@/hooks/use-spell-sync-plan';

/** Module-level: an inline component type would remount the spinner every render. */
function CatalogLoading() {
  return (
    <View style={styles.loading}>
      <ActivityIndicator />
    </View>
  );
}

/**
 * One tile of the home grid. `Page` is loaded the first time the tile is
 * tapped, never before.
 *
 * Not a micro-optimisation: Expo's Metro config sets `inlineRequires: false`, so
 * a plain top-level import evaluates the module the moment THIS screen is
 * required — every generated data module, on the tap that opens the tab.
 * They are not small: measured in Node, `spell-catalog.gen` alone costs ~139ms
 * to evaluate (338 spells of rulebook prose) against ~43ms for the weapon,
 * armor and shield catalogues put together. Behind `lazy`, opening Catalogues
 * to look up a sword never touches the sortilèges at all.
 *
 * The loader sits ON the entry, keyed by `id`, so reordering the grid can never
 * open the wrong catalogue.
 */
type CatalogEntry = {
  id: string;
  title: string;
  hint?: string;
  Page: React.LazyExoticComponent<React.ComponentType>;
};

/**
 * The home grid, by what a player is looking for — nine catalogues that, as a
 * tab strip, meant scrolling sideways on a phone to find « Boucliers ». The
 * hints name each catalogue's grouping; no counts, since counting would load
 * every generated module this screen keeps lazy.
 */
const FAMILIES: readonly { title: string; items: readonly CatalogEntry[] }[] = [
  {
    title: 'Magie',
    items: [
      {
        id: 'spells',
        title: 'Sortilèges',
        hint: 'Par sphère',
        Page: lazy(() => import('@/components/catalog/spell-catalog-list')),
      },
      {
        id: 'favors',
        title: 'Faveurs',
        hint: 'Par Grand Dragon',
        Page: lazy(() => import('@/components/catalog/favor-catalog-list')),
      },
    ],
  },
  {
    title: 'Équipement',
    items: [
      {
        id: 'weapons',
        title: 'Armes',
        hint: 'Par catégorie',
        Page: lazy(() => import('@/components/catalog/weapon-catalog-list')),
      },
      {
        id: 'armor',
        title: 'Armures',
        Page: lazy(() => import('@/components/catalog/armor-catalog-list')),
      },
      {
        id: 'shields',
        title: 'Boucliers',
        Page: lazy(() => import('@/components/catalog/shield-catalog-list')),
      },
    ],
  },
  {
    title: 'Personnage',
    items: [
      {
        id: 'traits',
        title: 'Avantages et désavantages',
        hint: 'Par rareté',
        Page: lazy(() => import('@/components/catalog/trait-catalog-list')),
      },
      {
        id: 'statuses',
        title: 'Statuts',
        hint: 'Par caste',
        Page: lazy(() => import('@/components/catalog/status-catalog-list')),
      },
      {
        id: 'privileges',
        title: 'Privilèges',
        hint: 'Par caste',
        Page: lazy(() => import('@/components/catalog/privilege-catalog-list')),
      },
      {
        id: 'manoeuvres',
        title: 'Manœuvres',
        hint: 'Par contexte de combat',
        Page: lazy(() => import('@/components/catalog/manoeuvre-catalog-list')),
      },
    ],
  },
];
const ENTRIES = new Map(FAMILIES.flatMap((f) => f.items.map((i) => [i.id, i])));

/**
 * The rulebook, read outside any character: the same catalogues a player picks
 * from on a sheet, with nothing to pick INTO. No `onAdd`, no readings and no
 * point pool, so the rows lose their `+`, every formula stays symbolic
 * — « FOR × 2 + 1D10 » rather than a number that would belong to a character who
 * is not here — and no avantage is flagged as unaffordable by a balance that
 * belongs to nobody.
 *
 * A home grid that opens a catalogue IN PLACE rather than pushing a screen:
 * pages mount lazily and then stay mounted (hidden), so going back to the
 * sortilège after checking the arme it is cast alongside keeps its scroll
 * position and its filters — which a stack would lose.
 *
 * No `<TabPage>` wrapper here, unlike the character tabs: each catalogue list
 * already owns its scroll (a `ScrollView`, or a `SectionList` for the
 * sortilèges), and a second scroller around it would fight both.
 */
export default function CatalogsScreen() {
  const navigation = useNavigation();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  /** The catalogue on screen, or null for the home grid. */
  const [open, setOpen] = useState<string | null>(null);
  /** Every catalogue opened once — kept mounted so it keeps its state. */
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set());
  /**
   * Whether the spell sync plan may load. It needs `spell-catalog.gen` (~139ms
   * to evaluate), which must not land during the navigation animation.
   *
   * `requestIdleCallback` and not InteractionManager, which RN 0.86 deprecates
   * in favour of exactly this. The `timeout` is not optional — idle may never
   * come on a busy thread. The fallback covers runtimes without it (Safari
   * before 17.4, on the web build).
   */
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const run = () => setReady(true);
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(run, { timeout: 500 });
      return () => cancelIdleCallback(id);
    }
    const id = setTimeout(run, 0);
    return () => clearTimeout(id);
  }, []);

  const show = (id: string) => {
    setVisited((v) => (v.has(id) ? v : new Set(v).add(id)));
    setOpen(id);
  };

  // Android's back closes the open catalogue before it leaves the tab — only
  // while this screen is FOCUSED. A plain effect kept the handler alive under a
  // pushed screen (a « Maison » manœuvre's editor) and on the other tabs, where
  // back then folded the hidden catalogue instead of doing its own job.
  useFocusEffect(
    useCallback(() => {
      if (open === null) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        setOpen(null);
        return true;
      });
      return () => sub.remove();
    }, [open]),
  );

  // Overrides the tab navigator's headerRight, so the dice button it puts on
  // every tab is re-added here — same shape as Personnages. The sweep lives on
  // THIS tab and not on a character's Magie: a rulebook correction lands for
  // every sheet at once, and walking a dozen NPCs one by one is the thing it is
  // there to avoid.
  useLayoutEffect(() => {
    navigation.setOptions({
      // headerTitle, not title: `title` is also the bottom tab's label.
      headerTitle: (open !== null && ENTRIES.get(open)?.title) || 'Catalogues',
      headerLeft:
        open === null
          ? undefined
          : () => (
              <IconButton
                icon={({ size, color }) => (
                  <View style={styles.backIcon}>
                    <Icon name="chev" size={size} color={color} />
                  </View>
                )}
                accessibilityLabel="Retour aux catalogues"
                onPress={() => setOpen(null)}
              />
            ),
      headerRight: () => (
        <View style={styles.headerActions}>
          <DiceRollerButton />
          <Menu
            visible={menuOpen}
            onDismiss={() => setMenuOpen(false)}
            anchor={<IconButton icon="dots-vertical" onPress={() => setMenuOpen(true)} />}>
            <Menu.Item
              leadingIcon="sync"
              onPress={() => {
                setMenuOpen(false);
                router.push('/catalog-sync' as Href);
              }}
              title="Mettre à jour les fiches…"
            />
          </Menu>
        </View>
      ),
    });
  }, [navigation, router, menuOpen, open]);

  const { entries } = useSpellSyncPlan(ready);

  return (
    <View style={styles.root}>
      {/* Only while a correction is actually waiting — see CatalogSyncBanner. */}
      {entries.length > 0 && open === null ? (
        <CatalogSyncBanner
          count={entries.length}
          onPress={() => router.push('/catalog-sync' as Href)}
        />
      ) : null}

      <View style={[styles.fill, open !== null && styles.hidden]}>
        <CatalogHome onOpen={show} />
      </View>

      {[...visited].map((id) => {
        const Page = ENTRIES.get(id)?.Page;
        if (!Page) return null;
        // Opened by a tap — a plain state update, not a navigation transition —
        // so this boundary does get to show its spinner while the module loads.
        return (
          <View key={id} style={[styles.fill, open !== id && styles.hidden]}>
            <Suspense fallback={<CatalogLoading />}>
              <Page />
            </Suspense>
          </View>
        );
      })}
    </View>
  );
}

/** The families and their tiles. */
function CatalogHome({ onOpen }: { onOpen: (id: string) => void }) {
  const theme = useProphecyTheme();
  const titleColor = theme.dark ? theme.colors.secondary : theme.colors.primary;
  return (
    <ScrollView contentContainerStyle={[styles.home, contentWidth]}>
      {FAMILIES.map((family) => (
        <View key={family.title} style={styles.family}>
          <Text style={[styles.familyTitle, { color: theme.colors.onSurfaceVariant }]}>
            {family.title}
          </Text>
          <View style={styles.grid}>
            {family.items.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                onPress={() => onOpen(item.id)}
                style={({ pressed }) => [
                  styles.tile,
                  {
                    backgroundColor: pressed
                      ? theme.colors.surfaceVariant
                      : theme.colors.surface,
                    borderColor: theme.prophecy.border,
                  },
                ]}>
                <Text style={[styles.tileTitle, { color: titleColor }]}>{item.title}</Text>
                {item.hint ? (
                  <Text style={[styles.tileHint, { color: theme.colors.onSurfaceVariant }]}>
                    {item.hint}
                  </Text>
                ) : null}
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  fill: { flex: 1 },
  hidden: { display: 'none' },
  headerActions: { flexDirection: 'row' },
  // No left chevron in the DS set — the right one, turned around.
  backIcon: { transform: [{ rotate: '180deg' }] },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  home: { padding: 16, gap: 18, paddingBottom: 48 },
  family: { gap: 8 },
  familyTitle: { fontSize: 12, fontFamily: 'NotoSans_500Medium' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // Two per row on a phone, more once the reading width allows.
  tile: {
    flexGrow: 1,
    flexBasis: 150,
    minHeight: 64,
    padding: 12,
    gap: 2,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
  },
  tileTitle: { fontFamily: 'Cinzel_600SemiBold', fontSize: 14 },
  tileHint: { fontSize: 12 },
});
