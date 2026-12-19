// Grouping a shared character's trained skills for the GM's reading, and the
// three columns they read off: COMP · MOD · TOT.
//
// PURE (no React, no DB, no theme) so the arithmetic is unit-testable. The
// colours are passed in by the caller; everything else comes from the
// projection.

import { ATTRIBUTS } from '@/constants/prophecy';
import { skillModifier, type ModifierSource } from '@/lib/modifiers';

/** A trained skill as the projection carries it (see lib/character-share). */
export interface SharedSkill {
  name: string;
  attribut: string;
  value: number;
  parentName?: string | null;
  specLabel?: string | null;
}

/** The bits of an active effect that matter to a skill roll. */
export type SharedEffect = ModifierSource;

export interface SkillGroup {
  key: string;
  label: string;
  color: string;
  attrVal: number;
  skills: {
    key: string;
    /** What the row prints: a specialization's short label, else the name. */
    name: string;
    /** The canonical `skills.name` — what a pin or an effect target keys on. */
    skillName: string;
    isSpec: boolean;
    value: number;
    bonus: number;
    total: number;
  }[];
}

/**
 * Net modifier applying to a skill roll: the wound malus (it hits EVERY roll,
 * including a GM reading a shared character) plus the effects targeting
 * `'all'`, the skill's attribut, or that skill by name (`skill:<name>`).
 *
 * This IS lib/modifiers `skillModifier` — the projection's effects satisfy
 * `ModifierSource` just like an `Effect` row does, so the GM's columns and the
 * player's own sheet compute the same number instead of drifting.
 */
export function skillBonus(
  attribut: string,
  name: string,
  effects: SharedEffect[],
  wound = 0,
): number {
  return skillModifier(attribut, name, effects, wound);
}

/**
 * A specialization whose mother isn't owned is NOT a child row: the GM may allow
 * a spec without the base skill, so it must stand on its own — un-indented,
 * under its full composite name — instead of hanging off a mother that never
 * renders. Detaching it here means {@link groupSkills} sees a plain skill.
 *
 * Only the player's own sheet needs this: a shared projection carries trained
 * skills only, so a mother it links to is either present or was never owned.
 */
export function detachOrphanSpecs(skills: readonly SharedSkill[]): SharedSkill[] {
  const baseNames = new Set(skills.filter((s) => !s.parentName).map((s) => s.name));
  return skills.map((s) =>
    s.parentName && !baseNames.has(s.parentName) ? { ...s, parentName: null, specLabel: null } : s,
  );
}

/**
 * Group a character's trained skills by attribut (in the canonical ATTRIBUTS
 * order) and compute the three GM columns per skill:
 *   value  — the raw skill points
 *   bonus  — net active bonus/malus (wound malus + effects on all / attribut /
 *            this skill)
 *   total  — value + attribut value + bonus (the roll base the GM reads off)
 * Optionally filtered by a search query. Specializations (parentName set) render
 * as their own rows labelled by specLabel; effect matching still uses the raw
 * skill name. Empty groups are dropped.
 *
 * `wound` is the character's current wound malus (non-positive), read off the
 * projection with `sharedWoundMalus`. It defaults to 0 so a caller that has no
 * wound state still gets the effects-only reading.
 */
export function groupSkills(
  skills: SharedSkill[],
  attributs: Record<string, number>,
  colors: Record<string, string>,
  query = '',
  effects: SharedEffect[] = [],
  wound = 0,
): SkillGroup[] {
  const q = query.trim().toLowerCase();
  return ATTRIBUTS.map((a) => {
    const attrVal = attributs[a.key] ?? 0;
    const rows = skills
      .filter((s) => s.attribut === a.key)
      .filter((s) => {
        if (q === '') return true;
        const hay = `${s.name} ${s.specLabel ?? ''} ${s.parentName ?? ''}`.toLowerCase();
        return hay.includes(q);
      })
      .map((s) => {
        const isSpec = !!s.parentName;
        const name = isSpec ? (s.specLabel ?? s.name) : s.name;
        const bonus = skillBonus(a.key, s.name, effects, wound);
        return {
          key: `${s.name}·${s.specLabel ?? ''}`,
          name,
          skillName: s.name,
          isSpec,
          value: s.value,
          bonus,
          total: s.value + attrVal + bonus,
        };
      });
    return { key: a.key, label: a.label, color: colors[a.key], attrVal, skills: rows };
  }).filter((g) => g.skills.length > 0);
}
