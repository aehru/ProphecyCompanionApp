import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { Stack } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';

import EffectDialog from '@/components/effect-dialog';
import ModifierSummary from '@/components/effects/modifier-summary';
import TimePassesBar from '@/components/effects/time-passes-bar';
import SpellDetail from '@/components/spell-detail';
import Icon, { dsIcon, type IconName } from '@/components/ui/icon';
import SectionCard from '@/components/ui/section-card';
import { SPHERE_LABEL, timeUnitLabel } from '@/constants/prophecy';
import type { Effect, Enchant, Skill, Spell } from '@/db/schema';
import { useEffectTargetLabel } from '@/hooks/use-effect-target-label';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { EFFECT_SOURCE_ORDER, type EffectSource, effectProgress, groupEffects } from '@/lib/effect-groups';
import { effectDurationLabel, effectValueLabel, isSkillTarget, skillTargetName } from '@/lib/modifiers';
import { enchantsQuery } from '@/repositories/enchants';
import { spellsQuery } from '@/repositories/spells';

const GROUPS: Record<EffectSource, { title: string; icon: IconName }> = {
  spell: { title: 'SORTILÈGES LANCÉS', icon: 'magic' },
  enchant: { title: 'ENCHANTEMENTS DÉCLENCHÉS', icon: 'rune' },
  other: { title: 'OBJETS ÉQUIPÉS · AUTRES', icon: 'backpack' },
};

/** An effect targets a skill that the character no longer owns (renamed/deleted). */
function isOrphanSkill(target: string, skills: Skill[]): boolean {
  return isSkillTarget(target) && !skills.some((s) => s.name === skillTargetName(target));
}

/**
 * A character's effects, grouped by WHERE each came from (lib/effect-groups):
 * what they add up to on the rolls, then one section per source — a cast or a
 * trigger as its own card, the rest as one list — then the expired ones folded
 * away. Tapping an effect opens <EffectDialog>; an item's bonus is edited on the
 * item.
 *
 * Creating and editing stay INSIDE the card because it is reused by the GM's NPC
 * editor: the GM adjusting an NPC's malus never leaves the campaign screen.
 * `addInHeader` moves « Ajouter » into the screen's header (the Effets screen);
 * `editing` adds the « Le temps passe » controls — the Effets screen pins its
 * own bar instead and passes false.
 */
export default function EffectsCard({
  characterId,
  effects,
  skills,
  editing,
  addInHeader = false,
}: {
  characterId: number;
  effects: Effect[];
  // Character's owned skills — used to flag orphaned skill targets, and offered
  // as targets in the dialog.
  skills: Skill[];
  editing: boolean;
  addInHeader?: boolean;
}) {
  const theme = useProphecyTheme();
  // null = closed. 'new' = create; an Effect = edit that row. The dialog is
  // KEYED on this so each open mounts a fresh draft rather than reusing the
  // previous row's fields.
  const [open, setOpen] = useState<Effect | 'new' | null>(null);
  const [showExpired, setShowExpired] = useState(false);
  const { gearTargets, labelOf } = useEffectTargetLabel(characterId);
  const { data: spells } = useLiveQuery(spellsQuery(characterId), [characterId]);
  const { data: enchants } = useLiveQuery(enchantsQuery(characterId), [characterId]);
  const { active, expired } = groupEffects(effects);
  const anyActive = EFFECT_SOURCE_ORDER.some((s) => active[s].length > 0);
  const muted = { color: theme.colors.onSurfaceVariant };

  const props = (e: Effect) => {
    const enchant = enchants?.find((x) => x.id === e.enchantId);
    // A triggered enchant reads through to the spell cast into the object.
    const spellId = e.spellId ?? enchant?.sourceSpellId;
    return {
      effect: e,
      orphan: isOrphanSkill(e.target, skills),
      targetLabel: labelOf(e.target),
      spell: spellId != null ? spells?.find((s) => s.id === spellId) : undefined,
      enchant,
      onPress: e.itemId == null ? () => setOpen(e) : undefined,
    };
  };
  const list = (rows: Effect[]) => (
    <View style={[styles.card, styles.list, { backgroundColor: theme.prophecy.surfaceContainerLow }]}>
      {rows.map((e, i) => (
        <EffectLine key={e.id} {...props(e)} last={i === rows.length - 1} />
      ))}
    </View>
  );
  const add = () => setOpen('new');

  return (
    <View style={styles.stack}>
      {addInHeader ? (
        <Stack.Screen
          options={{
            headerRight: () => (
              <Button mode="contained" compact icon={dsIcon('plus')} onPress={add} style={styles.headerAdd}>
                Ajouter
              </Button>
            ),
          }}
        />
      ) : (
        <Button mode="outlined" icon={dsIcon('plus')} onPress={add}>
          Ajouter un effet
        </Button>
      )}

      {anyActive ? (
        <View
          style={[
            styles.card,
            styles.summary,
            { borderColor: theme.prophecy.border, backgroundColor: theme.prophecy.surfaceContainerLow },
          ]}>
          <Text variant="titleSmall" style={[styles.eyebrow, muted]}>
            Ce qui modifie tes jets
          </Text>
          <ModifierSummary effects={effects} labelOf={labelOf} />
        </View>
      ) : (
        <Text style={muted}>Aucun effet actif.</Text>
      )}
      {editing ? <TimePassesBar characterId={characterId} effects={effects} /> : null}

      {EFFECT_SOURCE_ORDER.map((s) =>
        active[s].length > 0 ? (
          <SectionCard key={s} title={GROUPS[s].title} icon={GROUPS[s].icon}>
            {s === 'other' ? list(active[s]) : active[s].map((e) => <EffectCard key={e.id} {...props(e)} />)}
          </SectionCard>
        ) : null,
      )}

      {expired.length > 0 ? (
        <View style={styles.expired}>
          <Pressable
            onPress={() => setShowExpired((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showExpired }}
            style={styles.expiredToggle}>
            <View style={showExpired ? styles.chevronOpen : null}>
              <Icon name="chev" size={16} color={theme.colors.onSurfaceVariant} />
            </View>
            <Text style={muted}>Expirés ({expired.length})</Text>
          </Pressable>
          {showExpired ? list(expired) : null}
        </View>
      ) : null}

      {open ? (
        <EffectDialog
          key={open === 'new' ? 'new' : open.id}
          visible
          effect={open === 'new' ? null : open}
          characterId={characterId}
          skills={skills}
          gearTargets={gearTargets}
          onDismiss={() => setOpen(null)}
        />
      ) : null}
    </View>
  );
}

type RowProps = {
  effect: Effect;
  orphan: boolean;
  targetLabel: string;
  spell?: Spell;
  enchant?: Enchant;
  onPress?: () => void;
};

/** « +5 » in the bonus colour, the malus colour, or muted on a row that no longer counts. */
function EffectValue({ effect: e, muted, size }: { effect: Effect; muted: boolean; size: number }) {
  const theme = useProphecyTheme();
  if (e.value === 0) return null;
  const color = muted ? theme.colors.onSurfaceVariant : e.value > 0 ? theme.colors.primary : theme.colors.error;
  return <Text style={[styles.value, { color, fontSize: size }]}>{effectValueLabel(e.target, e.value)}</Text>;
}

/**
 * A cast or a trigger: the title with its bonus on the same row, what the
 * source spell does, and a bar with « 2 / 3 tours » beside it. The whole spell
 * unfolds in place under it.
 */
function EffectCard({ effect: e, orphan, targetLabel, spell, enchant, onPress }: RowProps) {
  const theme = useProphecyTheme();
  const [showSpell, setShowSpell] = useState(false);
  const progress = effectProgress(e);
  const muted = { color: theme.colors.onSurfaceVariant };
  const nr = e.nr != null ? `NR ${e.nr}` : null;
  // With no number on the row, the title's right side says what the cast was instead.
  const meta = [spell ? SPHERE_LABEL[spell.sphere] : null, nr].filter(Boolean).join(' · ');
  const sub = [
    e.value !== 0 ? targetLabel : null,
    e.value !== 0 ? nr : null,
    enchant ? `charges ${enchant.usesCurrent} / ${enchant.usesMax}` : null,
    orphan ? 'compétence supprimée' : null,
  ].filter(Boolean);
  // The mechanical half of the source spell, read live — never copied onto the row.
  const detail = spell?.inGameEffect?.trim();

  return (
    <View style={[styles.card, styles.effectCard, { backgroundColor: theme.prophecy.surfaceContainerLow }]}>
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        accessibilityRole={onPress ? 'button' : undefined}
        style={styles.effectBody}>
        <View style={styles.titleRow}>
          <Text style={styles.cardTitle}>{e.label.trim() || targetLabel}</Text>
          {e.value !== 0 ? (
            <EffectValue effect={e} muted={orphan} size={16} />
          ) : meta ? (
            <Text style={[styles.small, muted]}>{meta}</Text>
          ) : null}
        </View>
        {sub.length > 0 ? <Text style={[styles.small, muted]}>{sub.join(' · ')}</Text> : null}
        {detail && !showSpell ? (
          <Text style={styles.small} numberOfLines={2}>
            {detail}
          </Text>
        ) : null}
        <View style={styles.progressRow}>
          {progress != null ? (
            <View style={[styles.track, { backgroundColor: theme.prophecy.surfaceContainerHigh }]}>
              <View
                style={[
                  styles.fill,
                  { width: `${Math.round(progress * 100)}%`, backgroundColor: theme.colors.secondary },
                ]}
              />
            </View>
          ) : null}
          <Text style={styles.remaining}>
            {progress != null && e.durationTotal
              ? `${e.durationRemaining} / ${e.durationTotal} ${timeUnitLabel(e.durationUnit, e.durationTotal)}`
              : effectDurationLabel(e)}
          </Text>
        </View>
      </Pressable>
      {spell ? (
        <Button
          compact
          icon={showSpell ? 'chevron-up' : dsIcon('magic')}
          onPress={() => setShowSpell((v) => !v)}
          style={styles.spellToggle}>
          {showSpell ? 'Masquer le sortilège' : 'Sortilège complet'}
        </Button>
      ) : null}
      {showSpell && spell ? <SpellDetail spell={spell} /> : null}
    </View>
  );
}

/** One line of a list card: an item's bonus, a hand-made effect, an expired one. */
function EffectLine({ effect: e, orphan, targetLabel, onPress, last }: RowProps & { last: boolean }) {
  const theme = useProphecyTheme();
  const sub = [
    targetLabel,
    e.expired ? 'expiré' : e.itemId != null ? 'tant qu’équipé' : effectDurationLabel(e),
    orphan ? 'compétence supprimée' : null,
  ].filter(Boolean);
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={[styles.line, !last && { borderBottomWidth: 1, borderBottomColor: theme.prophecy.borderSoft }]}>
      <View style={styles.lineInfo}>
        <Text style={[styles.lineTitle, e.expired && styles.expiredText]}>{e.label.trim() || targetLabel}</Text>
        <Text style={[styles.small, { color: theme.colors.onSurfaceVariant }]}>{sub.join(' · ')}</Text>
      </View>
      <EffectValue effect={e} muted={e.expired || orphan} size={15} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  headerAdd: { marginRight: 12 },
  card: { borderRadius: 14 },
  summary: { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10, gap: 6 },
  eyebrow: { fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' },
  effectCard: { paddingHorizontal: 14, paddingVertical: 12, gap: 4 },
  effectBody: { gap: 6 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  cardTitle: { flex: 1, fontSize: 15, fontWeight: '700' },
  small: { fontSize: 12 },
  value: { fontWeight: '700' },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  remaining: { fontSize: 12, fontWeight: '700' },
  spellToggle: { alignSelf: 'flex-start' },
  list: { paddingHorizontal: 14, paddingVertical: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  lineInfo: { flex: 1, gap: 2 },
  lineTitle: { fontSize: 14 },
  expiredText: { textDecorationLine: 'line-through' },
  expired: { gap: 8 },
  expiredToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, alignSelf: 'flex-start' },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
});
