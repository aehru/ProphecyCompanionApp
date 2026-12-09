import { useLiveQuery } from "drizzle-orm/expo-sqlite";
import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Button, Icon, Text } from "react-native-paper";

import EffectDialog from "@/components/effect-dialog";
import ModifierSummary from "@/components/effects/modifier-summary";
import TimePassesBar from "@/components/effects/time-passes-bar";
import SpellDetail from "@/components/spell-detail";
import { dsIcon, type IconName } from "@/components/ui/icon";
import SectionCard from "@/components/ui/section-card";
import type { Effect, Enchant, Skill, Spell } from "@/db/schema";
import { useEffectTargetLabel } from "@/hooks/use-effect-target-label";
import { useProphecyTheme } from "@/hooks/use-prophecy-theme";
import {
  EFFECT_SOURCE_ORDER,
  type EffectSource,
  effectProgress,
  groupEffects,
} from "@/lib/effect-groups";
import {
  effectDurationLabel,
  effectValueLabel,
  isSkillTarget,
  skillTargetName,
} from "@/lib/modifiers";
import { enchantsQuery } from "@/repositories/enchants";
import { spellsQuery } from "@/repositories/spells";

const GROUPS: Record<EffectSource, { title: string; icon: IconName }> = {
  spell: { title: "SORTILÈGES LANCÉS", icon: "magic" },
  enchant: { title: "ENCHANTEMENTS DÉCLENCHÉS", icon: "rune" },
  other: { title: "OBJETS ÉQUIPÉS · AUTRES", icon: "backpack" },
};

/** An effect targets a skill that the character no longer owns (renamed/deleted). */
function isOrphanSkill(target: string, skills: Skill[]): boolean {
  return (
    isSkillTarget(target) &&
    !skills.some((s) => s.name === skillTargetName(target))
  );
}

/**
 * A character's effects, grouped by WHERE each came from (lib/effect-groups):
 * a head section with « Ajouter un effet » and what the effects add up to on
 * the rolls, then one section per source, then the expired ones folded away.
 * Tapping a row opens <EffectDialog>; an item's bonus is edited on the item.
 *
 * Creating and editing stay INSIDE the card because it is reused by the GM's NPC
 * editor: the GM adjusting an NPC's malus never leaves the campaign screen.
 * `editing` adds the « Le temps passe » controls to the head section; the
 * Effets screen pins its own bar instead and passes false.
 */
export default function EffectsCard({
  characterId,
  effects,
  skills,
  editing,
}: {
  characterId: number;
  effects: Effect[];
  // Character's owned skills — used to flag orphaned skill targets, and offered
  // as targets in the dialog.
  skills: Skill[];
  editing: boolean;
}) {
  const theme = useProphecyTheme();
  // null = closed. 'new' = create; an Effect = edit that row. The dialog is
  // KEYED on this so each open mounts a fresh draft rather than reusing the
  // previous row's fields.
  const [open, setOpen] = useState<Effect | "new" | null>(null);
  const { gearTargets, labelOf } = useEffectTargetLabel(characterId);
  const { data: spells } = useLiveQuery(spellsQuery(characterId), [
    characterId,
  ]);
  const { data: enchants } = useLiveQuery(enchantsQuery(characterId), [
    characterId,
  ]);
  const { active, expired } = groupEffects(effects);
  const anyActive = EFFECT_SOURCE_ORDER.some((s) => active[s].length > 0);

  const row = (e: Effect) => {
    const enchant = enchants?.find((x) => x.id === e.enchantId);
    // A triggered enchant reads through to the spell cast into the object.
    const spellId = e.spellId ?? enchant?.sourceSpellId;
    return (
      <EffectRow
        key={e.id}
        effect={e}
        orphan={isOrphanSkill(e.target, skills)}
        targetLabel={labelOf(e.target)}
        spell={
          spellId != null ? spells?.find((s) => s.id === spellId) : undefined
        }
        enchant={enchant}
        onPress={e.itemId == null ? () => setOpen(e) : undefined}
      />
    );
  };

  return (
    <View style={styles.stack}>
      <SectionCard title="EFFETS" icon="fire">
        <Button
          mode="outlined"
          icon={dsIcon("plus")}
          onPress={() => setOpen("new")}
        >
          Ajouter un effet
        </Button>
        {anyActive ? (
          <ModifierSummary effects={effects} labelOf={labelOf} />
        ) : (
          <Text style={{ color: theme.colors.onSurfaceVariant }}>
            Aucun effet actif.
          </Text>
        )}
        {editing ? (
          <TimePassesBar characterId={characterId} effects={effects} />
        ) : null}
      </SectionCard>

      {EFFECT_SOURCE_ORDER.map((s) =>
        active[s].length > 0 ? (
          <SectionCard key={s} title={GROUPS[s].title} icon={GROUPS[s].icon}>
            {active[s].map(row)}
          </SectionCard>
        ) : null,
      )}

      {expired.length > 0 ? (
        <SectionCard
          title={`EXPIRÉS · ${expired.length}`}
          collapsible
          defaultExpanded={false}
        >
          {expired.map(row)}
        </SectionCard>
      ) : null}

      {open ? (
        <EffectDialog
          key={open === "new" ? "new" : open.id}
          visible
          effect={open === "new" ? null : open}
          characterId={characterId}
          skills={skills}
          gearTargets={gearTargets}
          onDismiss={() => setOpen(null)}
        />
      ) : null}
    </View>
  );
}

function EffectRow({
  effect: e,
  orphan,
  targetLabel,
  spell,
  enchant,
  onPress,
}: {
  effect: Effect;
  orphan: boolean;
  targetLabel: string;
  spell?: Spell;
  enchant?: Enchant;
  onPress?: () => void;
}) {
  const theme = useProphecyTheme();
  // The whole source spell, unfolded in place like an enchant row's.
  const [showSpell, setShowSpell] = useState(false);
  const progress = effectProgress(e);
  const muted = e.expired || orphan;
  const valueColor = muted
    ? theme.colors.onSurfaceVariant
    : e.value > 0
      ? theme.colors.primary
      : theme.colors.error;

  // A row with no number (a cast that only lasts) has no target worth naming:
  // « Tous les jets » there would read as a modifier that isn't one.
  const sub = [
    e.value !== 0 ? targetLabel : null,
    e.expired ? "expiré" : effectDurationLabel(e),
    e.nr != null ? `NR ${e.nr}` : null,
    enchant ? `charges ${enchant.usesCurrent} / ${enchant.usesMax}` : null,
    orphan ? "compétence supprimée" : null,
    e.itemId != null ? "objet équipé" : null,
  ].filter(Boolean);
  // The mechanical half of the source spell, read live — never copied onto the row.
  const detail = spell?.inGameEffect?.trim();

  return (
    <View>
      <Pressable
        style={styles.row}
        onPress={onPress}
        disabled={!onPress}
        accessibilityRole={onPress ? "button" : undefined}
      >
        <View style={styles.rowInfo}>
          <Text style={[styles.rowTitle, e.expired && styles.expiredText]}>
            {e.label.trim() || targetLabel}
          </Text>
          <Text
            style={[styles.rowSub, { color: theme.colors.onSurfaceVariant }]}
          >
            {sub.join(" · ")}
          </Text>
          {detail && !showSpell ? (
            <Text
              style={[styles.rowSub, { color: theme.colors.onSurfaceVariant }]}
              numberOfLines={2}
            >
              {detail}
            </Text>
          ) : null}
          {progress != null ? (
            <View
              style={[
                styles.track,
                { backgroundColor: theme.prophecy.surfaceContainerHigh },
              ]}
            >
              <View
                style={[
                  styles.fill,
                  {
                    width: `${Math.round(progress * 100)}%`,
                    backgroundColor: theme.colors.secondary,
                  },
                ]}
              />
            </View>
          ) : null}
        </View>
        {e.value !== 0 ? (
          <Text style={[styles.rowValue, { color: valueColor }]}>
            {effectValueLabel(e.target, e.value)}
          </Text>
        ) : null}
        {onPress ? (
          <Icon
            source="chevron-right"
            size={20}
            color={theme.colors.onSurfaceVariant}
          />
        ) : null}
      </Pressable>
      {spell ? (
        <Button
          compact
          icon={showSpell ? "chevron-up" : dsIcon("magic")}
          onPress={() => setShowSpell((v) => !v)}
          style={styles.spellToggle}
        >
          {showSpell ? "Masquer le sortilège" : "Sortilège complet"}
        </Button>
      ) : null}
      {showSpell && spell ? <SpellDetail spell={spell} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  rowInfo: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16 },
  rowSub: { fontSize: 12 },
  expiredText: { textDecorationLine: "line-through" },
  track: { height: 4, borderRadius: 2, marginTop: 4, overflow: "hidden" },
  fill: { height: 4, borderRadius: 2 },
  spellToggle: { alignSelf: "flex-start" },
  rowValue: {
    fontSize: 18,
    fontWeight: "700",
    minWidth: 36,
    textAlign: "right",
  },
});
