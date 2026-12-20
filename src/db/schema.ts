import { sql } from 'drizzle-orm';
import { check, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import {
  CASTES,
  type CasteKey,
  DISCIPLINES,
  GREAT_DRAGONS,
  type GreatDragonKey,
  type ManoeuvreContext,
  type ManoeuvreFamily,
  SPHERES,
  TIME_UNITS,
  TRAIT_KINDS,
  type TraitKind,
  type TraitRarity,
  VALEUR_KEYS,
} from '@/constants/prophecy';
import type { ArmorCategory } from '@/data/armor-constants';
import type { DieUsage } from '@/lib/action-cumul';
import { newUuid } from '@/lib/uuid';

// The caste list lives in `constants/prophecy` (it carries the accented labels);
// drizzle's text enum wants a non-empty tuple, which `.map` can't prove.
const CASTE_KEYS = CASTES.map((c) => c.key) as unknown as readonly [CasteKey, ...CasteKey[]];
const DRAGON_KEYS = GREAT_DRAGONS.map((d) => d.key) as unknown as readonly [
  GreatDragonKey,
  ...GreatDragonKey[],
];
const TRAIT_KIND_KEYS = TRAIT_KINDS.map((k) => k.key) as unknown as readonly [
  TraitKind,
  ...TraitKind[],
];

type DisciplineKey = (typeof DISCIPLINES)[number]['key'];
type SphereKey = (typeof SPHERES)[number]['key'];
type TimeUnit = (typeof TIME_UNITS)[number]['key'];

/**
 * A Prophecy (2e) character sheet.
 *
 * Naming convention: generic columns are English; Prophecy-specific game terms
 * stay French, stored without accents (safe as keys) and displayed with accents.
 */
export const characters = sqliteTable('characters', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),

  // Portable, stable id that survives export/import and device changes — used to
  // re-link a character to its campaign roster slot (see docs/campaign-protocol).
  // NULLABLE at the DB level on purpose: SQLite can't ADD a NOT NULL column
  // without a constant default, and a UUID can't have one. New rows get a value
  // via $defaultFn; existing rows are filled by a startup backfill
  // (repositories/characters.backfillCharacterUuids). Uniqueness is a separate
  // index below (SQLite treats each NULL as distinct, so pre-backfill rows are OK).
  uuid: text('uuid').$defaultFn(() => newUuid()),

  // Identity
  nom: text('nom').notNull().default(''),
  concept: text('concept').notNull().default(''),

  // Social order the character belongs to, stored accent-free (see CASTES).
  // NULLABLE and NULL by default on purpose: « Sans Caste » is a legitimate
  // choice, and an existing row that predates the column is in exactly that
  // state — so no backfill is needed and no sentinel string is invented.
  // A label only: nothing computes from it (see the CASTES doc comment).
  caste: text('caste', { enum: CASTE_KEYS }),

  // What this character IS to its owner: a player character, or an NPC the GM
  // runs at the table. Purely a label — an NPC is a full character row with the
  // same columns, so a PC can be promoted to NPC and back. Drives the badge in
  // the character list and the "Nouveau PNJ" flow (UI says PNJ, code says NPC).
  kind: text('kind', { enum: ['pc', 'npc'] })
    .notNull()
    .default('pc'),

  // Rank inside the caste (« Statuts et expérience »): 1–5, each level a named
  // rung with its own prerequisites and bénéfices. 0 is « aucun Statut » — the
  // state of a fresh character, of every row that predates the column, and the
  // only possible one for « Sans Caste ». NOT NULL rather than nullable so the
  // column rides NUMERIC_KEYS with the other stats (form, export and the import
  // schema all derive from that list) — a nullable stat would need its own case
  // in each. No CHECK on the range, unlike the tendance puces: SQLite can only
  // add one by rebuilding the table, and the rebuild drizzle generates reads the
  // new column out of the old table. The stepper caps it and the catalogue
  // lookup simply finds nothing outside 1–5. The level's TEXT is not stored: it is looked up by (caste, statut)
  // in the generated catalogue, so a rulebook correction reaches every sheet.
  statut: integer('statut').notNull().default(0),

  // Sworn to Kalimsshar — « Les Ordres Noirs ». Switches the Statut lookup to
  // the caste's black ladder where the catalogue has one (see lib/statut); every
  // privilège of the caste stays open. A boolean and not in NUMERIC_KEYS: it is
  // no stat, and keeping it out of that list keeps it off the campaign wire.
  darkOrders: integer('dark_orders', { mode: 'boolean' }).notNull().default(false),

  // Élu — the Great Dragon who chose this character (NULL = not an Élu), and
  // the Lien (0–5) between them. Same contract as `statut`: a number, never a
  // copy — Faveur N is granted at Lien N and its text is looked up by
  // (dragon, niveau) in the generated catalogue (see lib/favor). Out of
  // NUMERIC_KEYS on purpose, like `darkOrders`: it stays off the campaign wire.
  chosenBy: text('chosen_by', { enum: DRAGON_KEYS }),
  bond: integer('bond').notNull().default(0),

  // Tendances — each has a main number + a subnumber (0–10)
  dragon: integer('dragon').notNull().default(0),
  dragonSub: integer('dragon_sub').notNull().default(0),
  fatalite: integer('fatalite').notNull().default(0),
  fataliteSub: integer('fatalite_sub').notNull().default(0),
  homme: integer('homme').notNull().default(0),
  hommeSub: integer('homme_sub').notNull().default(0),

  // Characteristics (full name stored; UI shows abbreviation)
  force: integer('force').notNull().default(0),
  resistance: integer('resistance').notNull().default(0),
  intelligence: integer('intelligence').notNull().default(0),
  volonte: integer('volonte').notNull().default(0),
  coordination: integer('coordination').notNull().default(0),
  perception: integer('perception').notNull().default(0),
  presence: integer('presence').notNull().default(0),
  empathie: integer('empathie').notNull().default(0),

  // Attributs
  physique: integer('physique').notNull().default(0),
  mental: integer('mental').notNull().default(0),
  manuel: integer('manuel').notNull().default(0),
  social: integer('social').notNull().default(0),

  // Health — max boxes per wound level, set at creation
  egratignureMax: integer('egratignure_max').notNull().default(0),
  legereMax: integer('legere_max').notNull().default(0),
  graveMax: integer('grave_max').notNull().default(0),
  fataleMax: integer('fatale_max').notNull().default(0),
  mortMax: integer('mort_max').notNull().default(0),

  // Resource pools — max set at creation, current value changes in play
  maitriseMax: integer('maitrise_max').notNull().default(0),
  chanceMax: integer('chance_max').notNull().default(0),
  // Number of initiative actions/dice per turn
  initiativeMax: integer('initiative_max').notNull().default(0),

  // Magic — global reserve max (prefilled = Volonté at creation, then editable
  // in the Magie tab; current value lives on actual_state).
  reserveMagiqueMax: integer('reserve_magique_max').notNull().default(0),
  // Per-sphere max (0 = sphere not known). Current values live on actual_state.
  sphereCitesMax: integer('sphere_cites_max').notNull().default(0),
  sphereFeuMax: integer('sphere_feu_max').notNull().default(0),
  sphereMetalMax: integer('sphere_metal_max').notNull().default(0),
  sphereNatureMax: integer('sphere_nature_max').notNull().default(0),
  sphereOceansMax: integer('sphere_oceans_max').notNull().default(0),
  spherePierreMax: integer('sphere_pierre_max').notNull().default(0),
  sphereRevesMax: integer('sphere_reves_max').notNull().default(0),
  sphereVentsMax: integer('sphere_vents_max').notNull().default(0),
  sphereOmbreMax: integer('sphere_ombre_max').notNull().default(0),
  // Disciplines — plain stats like the caractéristiques.
  magieInvocatoire: integer('magie_invocatoire').notNull().default(0),
  magieInstinctive: integer('magie_instinctive').notNull().default(0),
  sorcellerie: integer('sorcellerie').notNull().default(0),

  biographie: text('biographie').notNull().default(''),

  // Media — relative paths under <Paths.document>/media/characters/<id>/.
  // Relative (not absolute) so they survive the document dir changing across
  // reinstalls; resolved to a file:// uri at read (see lib/media). Null = unset.
  avatarPath: text('avatar_path'),
  portraitPath: text('portrait_path'),
}, (table) => [
  // Tendance puces are always 0–10, enforced at the DB level.
  // Use raw unqualified column names — SQLite rejects table-qualified names in a CHECK.
  check('dragon_sub_range', sql`dragon_sub >= 0 AND dragon_sub <= 10`),
  check('fatalite_sub_range', sql`fatalite_sub >= 0 AND fatalite_sub <= 10`),
  check('homme_sub_range', sql`homme_sub >= 0 AND homme_sub <= 10`),
  // Portable character id is unique when set (NULLs allowed pre-backfill).
  uniqueIndex('characters_uuid_unique').on(table.uuid),
]);

/**
 * The character's live state across the whole game (1 row per character):
 * current wound boxes per level, resource pools, conditions, notes.
 */
export const actualState = sqliteTable('actual_state', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  characterId: integer('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),

  // Health — current filled boxes per wound level
  egratignureCurrent: integer('egratignure_current').notNull().default(0),
  legereCurrent: integer('legere_current').notNull().default(0),
  graveCurrent: integer('grave_current').notNull().default(0),
  fataleCurrent: integer('fatale_current').notNull().default(0),
  mortCurrent: integer('mort_current').notNull().default(0),

  // Resource pools — current in-play value (max lives on the character)
  maitriseCurrent: integer('maitrise_current').notNull().default(0),
  chanceCurrent: integer('chance_current').notNull().default(0),

  // Expérience — two counters, not a balance. `xpTotal` is what the character
  // has ever been awarded, `xpSpent` what has gone into raising things; the
  // disponible is derived (lib/xp), never stored, so the two can't drift.
  // Deliberately NOT in RESOURCES: those are a sheet max with a live current,
  // while XP has no max at all. Spending is manual — the app knows no cost
  // table — and the disponible MAY go negative: a GM lets a player buy on
  // credit, and refusing to record that would just push it off the app.
  xpTotal: integer('xp_total').notNull().default(0),
  xpSpent: integer('xp_spent').notNull().default(0),

  // Magic — current reserve + per-sphere current (maxes live on the character)
  reserveMagiqueCurrent: integer('reserve_magique_current').notNull().default(0),
  sphereCitesCurrent: integer('sphere_cites_current').notNull().default(0),
  sphereFeuCurrent: integer('sphere_feu_current').notNull().default(0),
  sphereMetalCurrent: integer('sphere_metal_current').notNull().default(0),
  sphereNatureCurrent: integer('sphere_nature_current').notNull().default(0),
  sphereOceansCurrent: integer('sphere_oceans_current').notNull().default(0),
  spherePierreCurrent: integer('sphere_pierre_current').notNull().default(0),
  sphereRevesCurrent: integer('sphere_reves_current').notNull().default(0),
  sphereVentsCurrent: integer('sphere_vents_current').notNull().default(0),
  sphereOmbreCurrent: integer('sphere_ombre_current').notNull().default(0),

  // Money — count of each Drac coin. Kept separate (no universal conversion).
  dracFer: integer('drac_fer').notNull().default(0),
  dracBronze: integer('drac_bronze').notNull().default(0),
  dracArgent: integer('drac_argent').notNull().default(0),
  dracOr: integer('drac_or').notNull().default(0),

  // Current-turn initiative values (X = the character's effective dice count)
  initiativeValues: text('initiative_values', { mode: 'json' })
    .$type<number[]>()
    .notNull()
    .default(sql`'[]'`),
  // Temporary initiative dice, in play. SIGNED: two-weapon fighting and some
  // spells grant extra actions, other situations take one away. Deliberately a
  // plain count the player manages by hand rather than a rules engine — the
  // rulebook has too many sources to enumerate, and any malus that comes with
  // the extra die is entered as a normal `effects` row. Never auto-cleared.
  initiativeBonusDice: integer('initiative_bonus_dice').notNull().default(0),
  // What each die is FOR — one DS icon key per slot, index-aligned with
  // `initiativeValues` ('' = unmarked). A player fighting with two weapons marks
  // which die is the off hand; the app attaches no rule to the mark, it is a
  // memo. A SEPARATE array rather than making `initiativeValues` an array of
  // objects: that column shipped as `number[]`, crosses the wire, and reshaping
  // it would force a tolerant reader on every consumer forever. Device-local —
  // it is not projected to a GM (see ROADMAP, revisited for the co-GM).
  initiativeDiceIcons: text('initiative_dice_icons', { mode: 'json' })
    .$type<string[]>()
    .notNull()
    .default(sql`'[]'`),
  // What each die was SPENT on this turn (attaque / défense / autre) and the
  // value it was spent at — index-aligned with `initiativeValues`, null = still
  // to play. Drives the « cumul des actions » malus and freezes a played die's
  // place in the GM's order (see lib/action-cumul). Cleared by every roll.
  initiativeUsage: text('initiative_usage', { mode: 'json' })
    .$type<DieUsage[]>()
    .notNull()
    .default(sql`'[]'`),

  conditions: text('conditions').notNull().default(''),
  notes: text('notes').notNull().default(''),

  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * A character's skills (compétences). One row per owned skill.
 * `name` matches a DEFAULT_SKILLS entry for catalogue skills, or is free text
 * for player-added ("free") skills. `attribut` is the linked attribut key
 * (physique/mental/manuel/social). Skills at value 0 are not persisted.
 */
export const skills = sqliteTable('skills', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  characterId: integer('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  name: text('name').notNull().default(''),
  attribut: text('attribut').notNull().default(''),
  value: integer('value').notNull().default(0),
  // Specialization link (name-keyed). A base skill has both null. A
  // specialization ("Herboristerie (Curative)") derives from a mother skill:
  // `parentName` is the mother's `name`, `specLabel` the short label ("Curative"),
  // and `name` stays the canonical composite so effect targeting (`skill:<name>`)
  // stays unique. It's seeded from the mother's value at creation, then evolves
  // on its own and shares the mother's `attribut`. Cascade (mother gone → specs
  // dropped) is enforced in the repository, not by a FK.
  parentName: text('parent_name'),
  specLabel: text('spec_label'),
});

/**
 * A character's armor catalogue. One row per owned armor (a character can hold
 * several and swap between them across a campaign). `equipped` marks the single
 * active armor — enforced one-at-a-time in the repository. `defenseMax` is the
 * armor's full protection; `defenseCurrent` drops as it absorbs hits in a fight
 * (floored at 0 = broken, but kept until the player deletes it). `category`,
 * `prerequisites`, `creationDifficulty`/`creationTime` and `special` mirror the
 * matching `weapons` columns. `encombrementMalus` (pénalité d'encombrement) is
 * display-only for now — not folded into `lib/modifiers` roll computation yet.
 */
export const armor = sqliteTable('armor', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  characterId: integer('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  name: text('name').notNull().default(''),
  category: text('category').$type<ArmorCategory>().notNull().default('Armures légères'),
  defenseMax: integer('defense_max').notNull().default(0),
  defenseCurrent: integer('defense_current').notNull().default(0),
  equipped: integer('equipped', { mode: 'boolean' }).notNull().default(false),
  prerequisites: text('prerequisites').notNull().default(''),
  creationDifficulty: integer('creation_difficulty').notNull().default(0),
  creationTime: real('creation_time').notNull().default(0),
  special: text('special').notNull().default(''),
  encombrementMalus: integer('encombrement_malus').notNull().default(0),
});

/**
 * A character's generic inventory: loot that isn't a weapon/armor/spell (a
 * rune, a potion, a trinket, coils of rope...). Free text, no catalogue link —
 * `name` + `description` are whatever the player types. `quantity` stacks
 * identical pickups on one row instead of one row per item. `equipped` is
 * multi-slot (unlike `armor.equipped`, which is exclusive): several items can
 * be worn/held at once, so toggling one never touches the others.
 */
export const items = sqliteTable('items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  characterId: integer('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  name: text('name').notNull().default(''),
  description: text('description').notNull().default(''),
  quantity: integer('quantity').notNull().default(1),
  equipped: integer('equipped', { mode: 'boolean' }).notNull().default(false),
  // A bonus the item grants while equipped: an effect target (`'all'`, a stat,
  // `skill:<name>`) and a signed value, 0 = none. Stored here so it survives
  // being unequipped; the live `effects` row is derived (see `effects.itemId`).
  bonusTarget: text('bonus_target').notNull().default('all'),
  bonusValue: integer('bonus_value').notNull().default(0),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * Which hand a weapon is currently equipped in. `null` = not equipped; `'main'`
 * / `'off'` for a one-handed weapon (dual-wield = one in each); `'both'` for a
 * two-handed weapon occupying both hands.
 */
export const EQUIPPED_HANDS = ['main', 'off', 'both'] as const;
export type EquippedHand = (typeof EQUIPPED_HANDS)[number];

/**
 * A character's weapon catalogue. One row per owned weapon. `damage`,
 * `prerequisites`, `rangeEffective` and `rangeMax` hold raw formula strings
 * (e.g. `FOR x2 +3 +1D10`) parsed/computed at display by `lib/formula`; range
 * columns are nullable (null = melee weapon, no range). The two initiative
 * columns are plain signed ints (display-only for now). `hands` is the weapon's
 * handedness; `equippedHand` tracks which hand it's wielded in (see enum above).
 * Enchantments are deferred — they'll get their own `weapon_enchants` table
 * (FK weaponId, cascade), not a json column here.
 */
export const weapons = sqliteTable('weapons', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  characterId: integer('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  name: text('name').notNull().default(''),
  damage: text('damage').notNull().default(''),
  prerequisites: text('prerequisites').notNull().default(''),
  creationDifficulty: integer('creation_difficulty').notNull().default(0),
  // REAL, not integer: a few rulebook weapons take half a day to craft (0.5).
  creationTime: real('creation_time').notNull().default(0),
  initMelee: integer('init_melee').notNull().default(0),
  initCorpsACorps: integer('init_corps_a_corps').notNull().default(0),
  special: text('special').notNull().default(''),
  rangeEffective: text('range_effective'),
  rangeMax: text('range_max'),
  // Handedness as a count: 1 = one-handed, 2 = two-handed.
  hands: integer('hands').$type<1 | 2>().notNull().default(1),
  equippedHand: text('equipped_hand', { enum: EQUIPPED_HANDS }),
  // The compétence this weapon is wielded with — a `skills.name` (or a
  // DEFAULT_SKILLS name the character hasn't bought yet), which is what makes
  // the attack total readable: attribut + points + modificateurs. NULLABLE on
  // purpose, and the only column here that is: a catalogue weapon arrives with
  // it filled (resolved from the preset's category at build time), but a
  // hand-made weapon and every row predating this column legitimately have no
  // skill until the player picks one — « Compétence non définie » is a real
  // state, not an empty string. Name-keyed like `skills.parentName` and the
  // `skill:<name>` effect targets; may hold a spécialisation's composite name
  // ("Armes tranchantes (Épée longue)") when the player overrides it.
  skillName: text('skill_name'),
  // Permanent bonuses (a masterwork blade). Temporary ones are `effects` rows
  // targeting this weapon — see lib/gear-bonus, which sums the two.
  hitBonus: integer('hit_bonus').notNull().default(0),
  damageBonus: integer('damage_bonus').notNull().default(0),
  initBonus: integer('init_bonus').notNull().default(0),
});

/**
 * A character's known spells. One row per learned spell (mirrors `weapons` —
 * plain list, always "known", no prepared/active state). `discipline` and
 * `sphere` store the corresponding `constants/prophecy` key; `castTimeUnit`
 * reuses the effect time units. `level` (niveau), `complexity`, `cost`,
 * `difficulty` and cast time are display-only for now (no casting/pool
 * interaction yet). `cle` (clé) and `effect` are free text; `cleParfaite` marks
 * a crafted perfect key (+5 to cast).
 *
 * `effect` is the rulebook paragraph, verbatim and untouched — it stays the
 * source of truth. The fields around it (`inGameEffect`, `sensoryEffect`,
 * `duration`, `targets`, `tags`) are a CONVENIENCE LAYER extracted from it
 * so the app can show the mechanics apart from the prose, resolve a durée once
 * NR is known, and filter 300+ spells by what they do. Every one of them is
 * optional and empty by default: a spell with none renders exactly as it did
 * before they existed, which is what keeps a partially-filled catalogue
 * shippable.
 */
export const spells = sqliteTable('spells', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  characterId: integer('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  name: text('name').notNull().default(''),
  /** Niveau du sortilège (1 = le plus bas). */
  level: integer('level').notNull().default(1),
  complexity: integer('complexity').notNull().default(0),
  discipline: text('discipline').$type<DisciplineKey>().notNull().default('sorcellerie'),
  sphere: text('sphere').$type<SphereKey>().notNull().default('sphereFeu'),
  /**
   * Draconic restriction: this sortilège is open only to a mage sworn to the
   * dragon who patrons its sphère (« Mage de Kroryn » for a Sphère du Feu
   * spell), rather than to everyone who knows the sphère.
   *
   * A BOOLEAN and not the dragon's name: the nine dragons pair one-to-one with
   * the nine sphères (`GREAT_DRAGONS`), so the name is already implied by
   * `sphere` — storing it too could only repeat it or contradict it. Which
   * dragon it reads as comes from `dragonMageLabel(sphere)`.
   *
   * Informative: the app shows it and never blocks a pick on it. Whether a
   * character is sworn to that dragon is not something the sheet records, and
   * the GM rules on it either way. Catalogue-authored only — no editor writes
   * it, which is why the sync treats `false` as "nothing recorded yet".
   */
  dragonOnly: integer('dragon_only', { mode: 'boolean' }).notNull().default(false),
  cost: integer('cost').notNull().default(0),
  castTimeAmount: integer('cast_time_amount').notNull().default(1),
  castTimeUnit: text('cast_time_unit').$type<TimeUnit>().notNull().default('action'),
  difficulty: integer('difficulty').notNull().default(0),
  cle: text('cle').notNull().default(''),
  /**
   * The mage crafted a "clé parfaite" for this spell: casting it gets
   * `CLE_PARFAITE_BONUS` (+5), rendered as a difficulty lowered by that much.
   * Toggled in play (crafted / used up), so it flips from the spell editor.
   */
  cleParfaite: integer('cle_parfaite', { mode: 'boolean' }).notNull().default(false),
  effect: text('effect').notNull().default(''),

  // --- convenience layer, all derived from `effect` (see the doc comment) ----

  /** The mechanical half of `effect`: numbers, durations, restrictions. */
  inGameEffect: text('in_game_effect').notNull().default(''),
  /**
   * What the character and the witnesses actually perceive — named for the
   * senses, not for the Perception caractéristique, which it has nothing to do
   * with. Extracted ONLY where `effect` already describes it: most spells say
   * nothing sensory, and this app does not invent rulebook text, so empty is
   * the common case (69 of the 136 base-rulebook spells have one).
   */
  sensoryEffect: text('sensory_effect').notNull().default(''),
  /**
   * How long the spell lasts, as an NR formula (`1 + NR`, `30 + 30 x NR`) —
   * `lib/formula` with `{ nr: true }`. Symbolic until the player enters the NR
   * they rolled. Empty = instantaneous, permanent, or not stated.
   */
  duration: text('duration').notNull().default(''),
  /** Unit `duration` counts in — a `TIME_UNITS` key. */
  durationUnit: text('duration_unit').$type<TimeUnit>().notNull().default('round'),
  /** How many targets, same NR formula grammar as `duration`. */
  targets: text('targets').notNull().default(''),
  /**
   * What the spell GRANTS once cast, in the `modificateurs` grammar
   * (lib/modifier-grammar: `skill:Discrétion=+5 ; physique=x3`). Authored,
   * never scraped — empty when the spell grants no number, which is most of
   * them; « Lancer le sort » pre-fills the effect from it.
   */
  modifiers: text('modifiers').notNull().default(''),
  /**
   * What the spell DOES, as `SPELL_TAGS` keys — our taxonomy, not the
   * rulebook's. Drives the catalogue filter; carries no rules.
   */
  tags: text('tags', { mode: 'json' })
    .$type<string[]>()
    .notNull()
    .default(sql`'[]'`),

  // --- provenance: which catalogue entry this row was copied from ------------

  /**
   * The `SpellPreset.id` slug this spell was picked from, or NULL for a spell
   * the player wrote themselves. NULLABLE and never inferred: that asymmetry IS
   * the safety property — a rulebook correction may only ever touch rows that
   * can prove where they came from, so a hand-made sortilège is untouchable by
   * construction rather than by a name heuristic that could misfire.
   *
   * Rows created before this column exist stay NULL, i.e. read as hand-made.
   * Deliberate: no backfill ships with this (public beta, a handful of spells
   * per sheet — re-adding them from the catalogue is the cheaper migration).
   */
  presetId: text('preset_id'),
  /**
   * The preset's `revision` at the moment this row was copied (see
   * `lib/preset-revision`). Differs from the catalogue's current revision ⇒ the
   * entry was corrected since. Nothing acts on that yet; the column exists now
   * so a later "mettre à jour depuis le catalogue" flow has the history it
   * cannot reconstruct after the fact.
   */
  presetRevision: text('preset_revision'),

  // --- is this sortilège part of the character's own repertoire? -------------

  /**
   * FALSE marks a spell the character CANNOT cast: it lives in this row only
   * because an `enchants` row points at it — the object was enchanted by
   * somebody else, another mage the character paid or asked, and the sheet has
   * to remember which sortilège was used without ever pretending the character
   * learned it.
   *
   * Stored as a flag on `spells` rather than duplicated onto the enchant so the
   * whole sortilège — difficulté, durée, cibles, tags, `effect` — stays one
   * shape everywhere, and `SpellDetail` renders an enchant's source with no
   * special case. The cost is that every reader of the spellbook must filter:
   * `knownSpellsQuery` is that filter, and the catalogue's "déjà ajouté" badge
   * ignores unknown rows too (they get an « Enchanté » badge instead).
   *
   * Defaults to TRUE so every row written before this column reads as known —
   * which is what they all were.
   */
  known: integer('known', { mode: 'boolean' }).notNull().default(true),
  /**
   * The mage's own shortlist — the sortilèges they reach for every session,
   * pulled to the top of the Sorts tab.
   *
   * A column on the ROW and not a `favorites` entry, even though the catalogues
   * star through that table: a hand-written sortilège has no `preset_id`, so the
   * table could never hold it. `favorites` also survives an export precisely
   * because a slug means the same thing on every device — pointing it at a local
   * `spells.id` would need the positional-index machinery `enchants` carries,
   * for a boolean.
   *
   * The two marks are one star at two moments — « je compte l'apprendre », then
   * « je le lance tout le temps ». Learning a starred entry carries it onto the
   * new row and clears the catalogue's (see the spell picker), so the mark
   * follows the spell instead of living in two places that can disagree.
   *
   * Meaningless on a `known: false` row: an enchantment's source is not in the
   * spellbook, and nothing writes it there.
   */
  favorite: integer('favorite', { mode: 'boolean' }).notNull().default(false),
});

/**
 * A character's shields. One row per owned shield — a hybrid of `weapons`
 * (damage formula, prerequisites, creation, special — a shield can bash) and
 * `armor` (defenseMax/defenseCurrent, exclusive `equipped`). No category:
 * unlike armor's three weight classes, shields are one kind. No initiative
 * columns — unlike a weapon, a shield doesn't change turn order. Equip is
 * independent of both `armor.equipped` and any weapon's `equippedHand` — a
 * character can equip one armor + one shield + weapons simultaneously, with
 * no enforced interaction (see the "separate tables" note on `enchants`
 * below for why this isn't folded into `armor`).
 */
export const shields = sqliteTable('shields', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  characterId: integer('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  name: text('name').notNull().default(''),
  damage: text('damage').notNull().default(''),
  prerequisites: text('prerequisites').notNull().default(''),
  creationDifficulty: integer('creation_difficulty').notNull().default(0),
  creationTime: real('creation_time').notNull().default(0),
  special: text('special').notNull().default(''),
  defenseMax: integer('defense_max').notNull().default(0),
  defenseCurrent: integer('defense_current').notNull().default(0),
  encombrementMalus: integer('encombrement_malus').notNull().default(0),
  equipped: integer('equipped', { mode: 'boolean' }).notNull().default(false),
  // Permanent bonuses, as on `weapons`.
  hitBonus: integer('hit_bonus').notNull().default(0),
  damageBonus: integer('damage_bonus').notNull().default(0),
});

/** Which kind of gear an enchant is bound to (see `enchants` below). */
export const ENCHANT_TARGETS = ['weapon', 'armor', 'item', 'shield'] as const;
export type EnchantTarget = (typeof ENCHANT_TARGETS)[number];

/**
 * An enchantment bound to one weapon/armor/item/shield — a character can
 * stack several on the same object (`targetType` + `targetId` is not
 * unique). Weapons/armor/items/shields are deliberately separate tables (very
 * different column shapes), so there's no single "equipment" table to FK
 * against: the target is a polymorphic pointer instead of a real FK. SQLite
 * can't cascade across four possible parent tables, so
 * `deleteWeapon`/`deleteArmor`/`deleteItem`/`deleteShield` each explicitly
 * purge matching rows here (repositories/enchants.ts `deleteEnchantsFor`)
 * before deleting the object itself.
 *
 * `sourceSpellName` is a display-only snapshot, frozen at creation — the
 * enchant may have been cast into the object by someone else's spell, so
 * `effect` is copied in (or typed directly for a from-scratch enchant) and
 * never re-reads the live spell. `sourceSpellId` is a *soft* link kept
 * alongside it purely so the UI can offer "view this spell" — `onDelete:
 * 'set null'` clears it if the source spell is later deleted, while
 * `sourceSpellName`/`effect` stay put as history.
 *
 * That link may point at a sortilège the character does NOT know (`spells.known`
 * false): a mage the character hired cast it into the object, so the spell is
 * recorded for what it explains — difficulté, durée, cibles — while staying out
 * of the spellbook. Which is why the source can be picked from the whole
 * catalogue and not just from what the character can cast. Using an enchant never
 * touches the magic reserve — `usesCurrent`/`usesMax` is its own independent
 * charge pool, ticked by hand like `magic_reserves`.
 */
export const enchants = sqliteTable('enchants', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  characterId: integer('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  targetType: text('target_type', { enum: ENCHANT_TARGETS }).notNull(),
  targetId: integer('target_id').notNull(),
  name: text('name').notNull().default(''),
  sourceSpellName: text('source_spell_name'),
  sourceSpellId: integer('source_spell_id').references(() => spells.id, { onDelete: 'set null' }),
  effect: text('effect').notNull().default(''),
  usesMax: integer('uses_max').notNull().default(1),
  usesCurrent: integer('uses_current').notNull().default(1),
  /**
   * The score the ENCHANTER rolled when casting the sortilège into the object,
   * and the difficulté it was rolled against (snapshotted from the spell at
   * link time, editable afterwards — the GM may have set another).
   *
   * Both NULLABLE, and that is the whole design: an enchant may be a line of
   * flavour text with no numbers behind it, and every row written before these
   * columns existed is exactly that. A failed enchantment is storable too — a
   * score BELOW the difficulté is recorded as rolled, never rejected.
   *
   * They are stored and not recomputed because the roll belongs to whoever cast
   * it — usually not this character, sometimes not anyone the sheet knows — so
   * there is no score to derive it from. Everything else (réussite, NR, and
   * through it the durée and the number of cibles) IS derived from this pair by
   * `lib/enchant-score`, never stored: two numbers can't drift, five can.
   */
  castScore: integer('cast_score'),
  difficulty: integer('difficulty'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * Magic reserve objects (issue #51): items a mage crafts or carries that hold
 * their own pool of magic puces — a gem, a staff, a talisman. Each row is an
 * INDEPENDENT pool: `max` puces total, `current` filled, spent on its own. The
 * character's global reserve (`characters.reserveMagiqueMax` /
 * `actual_state.reserveMagiqueCurrent`) is untouched, so the player always knows
 * which dots came from which object.
 *
 * Both the max and the current live here (unlike the sheet/state split used for
 * the character's own pools): an object is gear, it comes and goes with play,
 * and splitting one row across two tables would buy nothing.
 */
export const magicReserves = sqliteTable('magic_reserves', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  characterId: integer('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  nom: text('nom').notNull().default(''),
  max: integer('max').notNull().default(0),
  current: integer('current').notNull().default(0),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * Temporary bonuses/maluses applied to a character during play. Each row targets
 * one stat — a caractéristique key, an attribut key, or `'all'` (every roll) —
 * and carries a signed `value` (positive = bonus, negative = malus). Effects last
 * `durationRemaining` units of `durationUnit`; "time passes" controls tick a
 * single unit down by 1. An effect at 0 flips `expired` (kept in the list so the
 * player can renew or delete it) and stops counting toward roll modifiers.
 *
 * Wound maluses are NOT stored here — they derive live from `actual_state` wound
 * boxes (see `lib/modifiers`). Effects stack additively; the wound malus is the
 * single biggest active wound level (max, not sum).
 */
export const effects = sqliteTable('effects', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  characterId: integer('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  label: text('label').notNull().default(''),
  // 'all' = every roll; otherwise a caractéristique or attribut key.
  target: text('target').notNull().default('all'),
  // Signed: positive = bonus, negative = malus.
  value: integer('value').notNull().default(0),
  // One of TIME_UNITS: 'action' | 'round' (« Tour ») | 'minute' | 'hour' | 'day',
  // or PERMANENT_UNIT. Plain text on purpose (no CHECK), so adding a unit to the
  // enum never needs a migration.
  durationUnit: text('duration_unit').notNull().default('round'),
  durationRemaining: integer('duration_remaining').notNull().default(0),
  expired: integer('expired', { mode: 'boolean' }).notNull().default(false),
  // Set on the row an equipped item's bonus derives (repositories/items
  // `syncItemBonus`): every roll reader picks it up as a normal effect, and it
  // exists only while the item is worn. Never exported — import re-derives it.
  itemId: integer('item_id').references(() => items.id, { onDelete: 'cascade' }),
  // Where a cast or a triggered enchant came from. AT MOST ONE of itemId /
  // spellId / enchantId is set (repositories/effects guards it — SQLite can
  // only add a CHECK by rebuilding the table); none = a hand-made effect. The
  // source is DERIVED from which one is set, never stored as its own column.
  // `set null`, not cascade, unlike itemId: forgetting a spell or losing the
  // enchanted object does not end what was already cast — the row simply
  // becomes a manual one, its label still carrying the name. The live DB has
  // NO ACTION here (drizzle's ADD COLUMN drops it): repositories/effects
  // `detachEffects` does the nulling, in the delete's transaction.
  spellId: integer('spell_id').references(() => spells.id, { onDelete: 'set null' }),
  enchantId: integer('enchant_id').references(() => enchants.id, { onDelete: 'set null' }),
  // The duration the effect started with, for the « 2 / 3 tours » progress.
  // Defaulted from durationRemaining whenever that is SET (create, renew);
  // the tick never touches it. NULL on rows older than the column: no bar.
  durationTotal: integer('duration_total'),
  // The NR rolled when casting — the only place a cast's roll is kept. NULL for
  // every non-cast; an enchant's NR is derived from its own stored roll
  // (lib/enchant-score), never copied here.
  nr: integer('nr'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * A character's avantages and désavantages. One row per taken entry.
 *
 * ONE table for both, discriminated by `kind`, because they are the two halves
 * of a single transaction: a désavantage grants points, an avantage spends them,
 * and every screen that reads one reads the other to show the balance
 * (`lib/trait-pool`). Two tables would mean every such reader joining them back
 * together, and the columns would be identical anyway.
 *
 * The `cost` is a POSITIVE magnitude on both sides — its sign is `kind`'s job,
 * not the number's. A stored −3 would be ambiguous the moment a kind changes,
 * and the pool arithmetic reads better as `Σ désavantages − Σ avantages` than as
 * a sum of numbers whose sign has to be trusted.
 *
 * Purely DESCRIPTIVE for now: nothing computes from a trait, no roll is
 * modified. The rulebook's mechanical effects come once the catalogue is
 * complete (see ROADMAP), at which point a trait that does grant a bonus will
 * write an `effects` row rather than growing a second modifier engine here.
 */
export const traits = sqliteTable('traits', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  characterId: integer('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  /** Which side of the pool this row sits on (see TRAIT_KINDS). */
  kind: text('kind', { enum: TRAIT_KIND_KEYS }).notNull(),
  name: text('name').notNull().default(''),
  /**
   * Rulebook availability heading — a badge, never a rule (see TRAIT_RARITIES).
   * Plain text with no CHECK, like `effects.durationUnit`: adding a heading to
   * the enum must not need a migration.
   */
  rarity: text('rarity').$type<TraitRarity>().notNull().default('commun'),
  /** Points granted (désavantage) or spent (avantage). Always positive. */
  cost: integer('cost').notNull().default(0),
  /** The rulebook paragraph, copied from the catalogue or written by the player. */
  description: text('description').notNull().default(''),
  /**
   * The mechanical half of `description`, extracted from it — the numbers, the
   * jets and the restrictions, with the flavour left behind. Same contract as
   * `spells.inGameEffect`: `description` stays the source of truth and is never
   * rewritten from this, and an entry carrying none renders the paragraph alone.
   *
   * It earns its place because a désavantage's rulebook text is a paragraph of
   * fiction wrapped around one sentence that matters (« Difficulté augmentée de
   * 3 sur les actions sociales »), and that sentence is the one a player looks
   * up mid-game.
   */
  inGameEffect: text('in_game_effect').notNull().default(''),
  /**
   * The rulebook's asterisk: this entry can CHANGE HANDS during play.
   *
   * The two kinds read it in opposite directions, which is why one column is
   * enough — `kind` already says which: a marked *désavantage* can be overcome
   * and struck off in the course of a campaign (« Phobie », « Dette »), while a
   * marked *avantage* is one a character can come to acquire rather than buy at
   * creation (see « Choix des avantages »). Unmarked is the permanent case:
   * « Impotent » says in so many words that it cannot be surmounted, and no
   * désavantage of the anciens is marked at all.
   *
   * Informative, like `rarity`: the app shows it and enforces nothing. Acquiring
   * one mid-campaign is an Expérience matter the sheet does not model yet.
   */
  evolving: integer('evolving', { mode: 'boolean' }).notNull().default(false),
  /**
   * What THIS character's copy of the entry actually is — « les araignées » on a
   * Phobie, « la jambe gauche » on une Infirmité. Kept apart from `description`
   * (which stays the generic rulebook text, shared by every character who took
   * the entry) so a catalogue correction can one day rewrite the paragraph
   * without touching what the player wrote about their own character.
   */
  note: text('note').notNull().default(''),

  // --- provenance: which catalogue entry this row was copied from ------------
  // Same contract as `spells` — see the long comment there. NULL on both ⇒ the
  // player wrote it, and no catalogue correction may ever touch it.
  presetId: text('preset_id'),
  presetRevision: text('preset_revision'),
});

/**
 * A character's Privilèges. One row per taken entry, always picked from the
 * caste's catalogue (`data-src/privileges.csv`).
 *
 * `caste` and `darkOrders` are COPIED from the entry rather than looked up: a
 * character who changes caste (or breaks the oath) keeps what they bought, and
 * the sheet flags those rows « Hors caste » from the row alone (`lib/privilege`).
 *
 * `cost` is the tier paid, out of expérience — never out of the avantages' pool.
 * Purely descriptive, like `traits`: nothing computes from a privilège.
 */
export const privileges = sqliteTable('privileges', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  characterId: integer('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  caste: text('caste', { enum: CASTE_KEYS }).notNull(),
  /** `caste` | `annexe` (PRIVILEGE_FAMILIES). Plain text, like `traits.rarity`. */
  family: text('family').notNull().default('caste'),
  darkOrders: integer('dark_orders', { mode: 'boolean' }).notNull().default(false),
  name: text('name').notNull().default(''),
  cost: integer('cost').notNull().default(0),
  /** The rulebook paragraph, copied from the catalogue. */
  description: text('description').notNull().default(''),
  /** The player's précision — « Royaume de Kor » on a Faveur politique. */
  note: text('note').notNull().default(''),
  presetId: text('preset_id'),
  presetRevision: text('preset_revision'),
});

/**
 * One scénario's Expérience award (N per character). The player picks a Valeur
 * at the START — the row is created then, `endedAt` NULL — and types the GM's
 * five 0–5 scores at the END, which closes it. Choosing before the scores exist
 * is the rule's whole point, hence two steps rather than one form.
 *
 * Only the scores are stored; the award (sum, chosen Valeur doubled) is derived
 * in `lib/xp`, and the character's earned total is `actual_state.xpTotal` (the
 * hand-typed base, « XP initiale ») plus the sum over closed rows.
 */
export const xpAwards = sqliteTable('xp_awards', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  characterId: integer('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  /** Optional scénario name, typed by the player. */
  label: text('label').notNull().default(''),
  chosenValeur: text('chosen_valeur', { enum: VALEUR_KEYS }).notNull(),
  danger: integer('danger').notNull().default(0),
  decouverte: integer('decouverte').notNull().default(0),
  magie: integer('magie').notNull().default(0),
  implication: integer('implication').notNull().default(0),
  initiatives: integer('initiatives').notNull().default(0),
  startedAt: integer('started_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
  /** NULL while the scénario is being played; set when the scores are typed. */
  endedAt: integer('ended_at', { mode: 'timestamp_ms' }),
});

/**
 * A table this device runs or plays at (docs/campaign-protocol.md §5). One row
 * per created/joined campaign. `role` fixes what the row means: `gm` rows may
 * carry the portable `gmToken` (proof of ownership — travels in backups so a GM
 * who changes phones keeps the campaign); `player` rows leave it null.
 *
 * A GM row is LOCAL-FIRST: `code`, `serverUrl` and `gmToken` are all nullable,
 * because a table exists (NPCs, roster, initiative) with no server at all. They
 * are filled when the GM attaches a relay to also see the players' characters
 * (repositories/campaigns.attachServer). A `player` row always has both — you
 * cannot join a table without a server to join through.
 */
export const campaigns = sqliteTable('campaigns', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  code: text('code'),
  name: text('name').notNull().default(''),
  role: text('role', { enum: ['gm', 'player'] }).notNull(),
  gmToken: text('gm_token'),
  serverUrl: text('server_url'),
  // Off by default: the GM's NPCs are rendered from the local DB and have no
  // reason to leave the device. Turning it on republishes them to the relay —
  // groundwork for a co-GM seeing the same NPCs (docs/campaign-protocol.md §2).
  shareNpcs: integer('share_npcs', { mode: 'boolean' }).notNull().default(false),
  // The combat turn the table is on — a GM-local counter bumped by « Nouveau
  // tour ». 0 = no fight started. Not on the wire (yet — see ROADMAP).
  round: integer('round').notNull().default(0),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
}, (table) => [
  // One local row per campaign — re-joining the same code updates, not
  // duplicates. Local tables have a NULL code; SQLite treats each NULL as
  // distinct, so any number of them coexist.
  uniqueIndex('campaigns_code_unique').on(table.code),
]);

/**
 * Membership: which local character belongs to which table.
 *  - player row: the characters broadcast to the GM (the share toggle).
 *  - gm row: the NPCs that make up the table's roster — read locally, and only
 *    published when `campaigns.shareNpcs` is on.
 */
export const campaignShares = sqliteTable('campaign_shares', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  campaignId: integer('campaign_id')
    .notNull()
    .references(() => campaigns.id, { onDelete: 'cascade' }),
  characterId: integer('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
});

/**
 * The GM's private notes about a roster character. GM device only — never sent
 * to the server or the player (docs/campaign-protocol.md §2). Keyed by the
 * character's portable uuid (`charUuid`), NOT a local FK: the subject character
 * lives on the player's phone, and the uuid survives the player changing devices.
 */
export const gmNotes = sqliteTable('gm_notes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  campaignId: integer('campaign_id')
    .notNull()
    .references(() => campaigns.id, { onDelete: 'cascade' }),
  charUuid: text('char_uuid').notNull(),
  body: text('body').notNull().default(''),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
}, (table) => [
  uniqueIndex('gm_notes_campaign_char_unique').on(table.campaignId, table.charUuid),
]);

/** The catalogues a favourite can point into — one per `*-catalog-list`. */
// `manoeuvre` has no owned table at all: starring is the only way a character
// keeps one (the catalogue is reference — see ManoeuvrePreset).
// `favor` stars only « Maison » Faveurs: a rulebook one is granted by the Lien
// alone, while a house one is held by the Élus who opted into it.
// `skill` is the one non-catalogue kind: a compétence pinned to the combat
// screen, `preset_id` holding its `skills.name` (name-keyed, like `skill:<name>`
// effect targets). Like the manœuvres, a pin on a skill the sheet no longer
// carries is simply not shown.
export const CATALOG_KINDS = ['spell', 'weapon', 'armor', 'shield', 'trait', 'manoeuvre', 'favor', 'skill'] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];

/**
 * Entries a character has STARRED in a catalogue — a shopping list of what they
 * mean to acquire later, not anything they own.
 *
 * Its own table rather than a flag on `spells`/`traits`/… because a favourite is
 * the opposite of a row: nothing has been bought, there is no cost, no name to
 * edit, no provenance to keep. Folding it into the owned tables would also walk
 * straight into `pruneUnknownSpell`, which deletes any `spells` row flagged
 * unknown once no enchant points at it — a starred spell stored that way would
 * vanish the next time an enchant changed source.
 *
 * A POINTER, deliberately thin. No `preset_revision`: provenance exists because
 * a picked row is a *copy* a later catalogue correction must find again, while a
 * favourite always means "whatever this entry is now". No name or cost snapshot,
 * which could only go stale. No `created_at`: favoris are read in the
 * catalogue's own order, and nothing sorts them by when they were starred.
 *
 * `kind` is not redundant with `preset_id`: slugs are unique WITHIN a catalogue,
 * not across them.
 *
 * Catalogue entries only — a hand-written sortilège has no slug, and starring
 * something the character already wrote is a note, not a plan.
 */
export const favorites = sqliteTable(
  'favorites',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    characterId: integer('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<CatalogKind>().notNull(),
    presetId: text('preset_id').notNull(),
  },
  (table) => [
    // Starring twice is the same statement made twice; the index makes the
    // repository's toggle a plain delete-or-insert with no read-modify-write.
    uniqueIndex('favorites_char_kind_preset').on(table.characterId, table.kind, table.presetId),
  ],
);

/**
 * Manœuvres a table made up, or adapted from the rulebook with its GM — the
 * catalogue's « Maison » entries. DEVICE-WIDE, not a character's child: every
 * character on this device sees them in the catalogue and can star them, so
 * there is no `character_id` and no cascade.
 *
 * The id is a UUID, not an autoincrement: a character's star on one is a
 * `favorites` row whose `preset_id` is this id, and a uuid keeps that pointer
 * unambiguous next to the rulebook slugs — and still meaningful if house
 * manœuvres ever travel between devices.
 *
 * The three rating cells are stored AS TYPED and parsed on read with
 * `lib/manoeuvre` `parseRating`: a cell the grammar refuses is kept and printed
 * verbatim, the editor only warns. `preset_id` names the rulebook entry a
 * variant was derived from (NULL = written from scratch); it is provenance, not
 * a link — nothing follows it.
 */
export const customManoeuvres = sqliteTable('custom_manoeuvres', {
  id: text('id').primaryKey().$defaultFn(() => newUuid()),
  context: text('context').$type<ManoeuvreContext>().notNull().default('melee'),
  family: text('family').$type<ManoeuvreFamily>().notNull().default('manoeuvre'),
  name: text('name').notNull().default(''),
  difficulty: text('difficulty').notNull().default(''),
  dodge: text('dodge').notNull().default(''),
  parry: text('parry').notNull().default(''),
  damage: text('damage').notNull().default(''),
  roll: text('roll').notNull().default(''),
  inGameEffect: text('in_game_effect').notNull().default(''),
  description: text('description').notNull().default(''),
  presetId: text('preset_id'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * Faveurs a GM invented for an Élu — the catalogue's « Maison » entries, same
 * contract as `custom_manoeuvres`: DEVICE-WIDE (no `character_id`), uuid id. An
 * entry is held by the Élus who STARRED it (`favorites`, kind `favor`), at its
 * `level` once their Lien reaches it, NEXT TO the rulebook Faveur of that level.
 *
 * `roll` is the caractéristique + attribut/compétence as prose (« Mental +
 * Volonté »), `difficulty` the number; `duration` is a `lib/formula` stored as
 * typed — a refused one is printed verbatim. `preset_id` is the `dragon-niveau`
 * of the rulebook Faveur a variant was copied from (provenance only).
 */
export const customFavors = sqliteTable('custom_favors', {
  id: text('id').primaryKey().$defaultFn(() => newUuid()),
  dragon: text('dragon').$type<GreatDragonKey>().notNull(),
  level: integer('level').notNull().default(1),
  name: text('name').notNull().default(''),
  description: text('description').notNull().default(''),
  inGameEffect: text('in_game_effect').notNull().default(''),
  roll: text('roll').notNull().default(''),
  difficulty: integer('difficulty'),
  usages: text('usages').notNull().default(''),
  duration: text('duration').notNull().default(''),
  durationUnit: text('duration_unit'),
  presetId: text('preset_id'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type Character = typeof characters.$inferSelect;
export type NewCharacter = typeof characters.$inferInsert;
export type ActualState = typeof actualState.$inferSelect;
export type NewActualState = typeof actualState.$inferInsert;
export type Skill = typeof skills.$inferSelect;
export type NewSkill = typeof skills.$inferInsert;
export type Armor = typeof armor.$inferSelect;
export type NewArmor = typeof armor.$inferInsert;
export type Item = typeof items.$inferSelect;
export type NewItem = typeof items.$inferInsert;
export type Weapon = typeof weapons.$inferSelect;
export type NewWeapon = typeof weapons.$inferInsert;
export type Shield = typeof shields.$inferSelect;
export type NewShield = typeof shields.$inferInsert;
export type Spell = typeof spells.$inferSelect;
export type NewSpell = typeof spells.$inferInsert;
export type Enchant = typeof enchants.$inferSelect;
export type NewEnchant = typeof enchants.$inferInsert;
export type MagicReserve = typeof magicReserves.$inferSelect;
export type NewMagicReserve = typeof magicReserves.$inferInsert;
export type Effect = typeof effects.$inferSelect;
export type NewEffect = typeof effects.$inferInsert;
export type Trait = typeof traits.$inferSelect;
export type NewTrait = typeof traits.$inferInsert;
export type Privilege = typeof privileges.$inferSelect;
export type NewPrivilege = typeof privileges.$inferInsert;
export type XpAward = typeof xpAwards.$inferSelect;
export type NewXpAward = typeof xpAwards.$inferInsert;
export type Campaign = typeof campaigns.$inferSelect;
export type NewCampaign = typeof campaigns.$inferInsert;
export type CampaignShare = typeof campaignShares.$inferSelect;
export type GmNote = typeof gmNotes.$inferSelect;
export type Favorite = typeof favorites.$inferSelect;
export type NewFavorite = typeof favorites.$inferInsert;
export type CustomManoeuvre = typeof customManoeuvres.$inferSelect;
export type NewCustomManoeuvre = typeof customManoeuvres.$inferInsert;
export type CustomFavor = typeof customFavors.$inferSelect;
export type NewCustomFavor = typeof customFavors.$inferInsert;
