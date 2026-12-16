// The `modificateurs` grammar: what a spell, a faveur, a statut rung, a trait
// or a manœuvre GRANTS, written once in its catalogue CSV and read the same way
// everywhere (ROADMAP « Authored modifiers »).
//
//   skill:Discrétion=+5          a flat bonus on one target
//   all=1+NR ; init=+1           several, `;`-separated; values are lib/formula
//   physique=x3                  a multiplier — on the SHEET value only
//   attribut:?=+1                the player picks the target at creation
//   objet:degats=+5              the enchanted object's own stat
//   skill:Orientation=+5 [en milieu urbain]
//                                a situation note: the bonus still applies,
//                                the note tells the player when it counts
//
// Parsing is strict and returns the first error, in French, so the generator
// can refuse a cell and a future editor can show why. The grammar never says
// how LONG a modifier lasts — that belongs to its source.
//
// Pure — no framework imports, like the other engines in lib/.

import { ATTRIBUTS, CARACTERISTIQUES, WOUND_RELIEF_TARGET } from '@/constants/prophecy';
import { computeFormula, type FormulaVars, type ParsedFormula, parseFormula } from '@/lib/formula';
import type { GearStat } from '@/lib/gear-bonus';
import { skillTarget } from '@/lib/modifiers';
import { fold } from '@/lib/text-fold';

/** `add` sums onto the reading; `mul` scales the sheet value before any `add`. */
export type ModifierOp = 'add' | 'mul';

/** What a `?` target lets the player pick from. */
export type ModifierChoice = 'any' | 'carac' | 'attribut' | 'skill';

export type ModifierTarget =
  /** An `effects.target` as stored: `all`, `wounds`, a carac, an attribut, `skill:<name>`. */
  | { kind: 'fixed'; key: string }
  | { kind: 'choice'; among: ModifierChoice }
  /** A stat of the object the source is cast into — resolved by the trigger. */
  | { kind: 'gear'; stat: GearStat };

export interface AuthoredModifier {
  target: ModifierTarget;
  op: ModifierOp;
  value: ParsedFormula;
  /** When the bonus counts (« en milieu urbain »), shown to the player — never checked. */
  condition?: string;
}

export type ModifiersParse = { ok: true; modifiers: AuthoredModifier[] } | { ok: false; error: string };

export interface ModifierParseOptions {
  /** Variables the source may use — the same opt-ins as `parseFormula`. */
  nr?: boolean;
  sphere?: boolean;
  statut?: boolean;
  tendance?: boolean;
  /**
   * Known compétence names. Given (the generator passes `DEFAULT_SKILLS`), a
   * `skill:` target must match one, loosely, and lands on its canonical
   * spelling; omitted, the name is kept as typed.
   */
  skills?: readonly string[];
}

/** Folded spelling → target key. Keys, labels and abbreviations all count. */
const FIXED: Record<string, string> = Object.fromEntries([
  ...['all', 'tous', 'tous les jets'].map((s) => [s, 'all']),
  ...['wounds', 'blessures'].map((s) => [s, WOUND_RELIEF_TARGET]),
  ...CARACTERISTIQUES.flatMap((c) => [c.key, c.label, c.abbr].map((s) => [fold(s), c.key])),
  ...ATTRIBUTS.flatMap((a) => [a.key, a.label].map((s) => [fold(s), a.key])),
]);

const CARAC_KEYS = new Set<string>(CARACTERISTIQUES.map((c) => c.key));
const ATTRIBUT_KEYS = new Set<string>(ATTRIBUTS.map((a) => a.key));

const CHOICE: Record<string, ModifierChoice> = {
  carac: 'carac',
  caracteristique: 'carac',
  attribut: 'attribut',
  skill: 'skill',
  competence: 'skill',
};

const SKILL_PREFIX = /^(?:skill|competence)\s*:\s*/;
const GEAR_PREFIX = /^(?:objet|arme)\s*:\s*/;
const GEAR_STAT: Record<string, GearStat> = {
  toucher: 'hit',
  hit: 'hit',
  degats: 'damage',
  dommages: 'damage',
  damage: 'damage',
  init: 'init',
  initiative: 'init',
};

type TargetParse = { ok: true; target: ModifierTarget } | { ok: false; error: string };

function parseTarget(raw: string, skills: readonly string[] | undefined): TargetParse {
  const typed = raw.trim();
  const f = fold(typed).replace(/\s+/g, ' ');
  if (f === '') return { ok: false, error: 'Cible manquante' };
  if (f === '?') return { ok: true, target: { kind: 'choice', among: 'any' } };

  const choice = /^([a-z]+)\s*:\s*\?$/.exec(f);
  if (choice) {
    const among = CHOICE[choice[1]];
    return among
      ? { ok: true, target: { kind: 'choice', among } }
      : { ok: false, error: `Choix inconnu : ${typed}` };
  }

  if (GEAR_PREFIX.test(f)) {
    const stat = GEAR_STAT[f.replace(GEAR_PREFIX, '')];
    return stat
      ? { ok: true, target: { kind: 'gear', stat } }
      : { ok: false, error: `Statistique d'objet inconnue : ${typed} (toucher, degats, init)` };
  }

  if (SKILL_PREFIX.test(f)) {
    // The name keeps its accents: `skills.name` is matched exactly downstream.
    const name = typed.replace(/^[^:]*:\s*/, '').trim();
    if (name === '') return { ok: false, error: `Compétence manquante : ${typed}` };
    if (!skills) return { ok: true, target: { kind: 'fixed', key: skillTarget(name) } };
    const known = skills.find((s) => fold(s) === fold(name));
    return known
      ? { ok: true, target: { kind: 'fixed', key: skillTarget(known) } }
      : { ok: false, error: `Compétence inconnue : ${name}` };
  }

  const key = FIXED[f];
  return key ? { ok: true, target: { kind: 'fixed', key } } : { ok: false, error: `Cible inconnue : ${typed}` };
}

/** Only a value the sheet holds can be multiplied; a bonus pool or a gear stat cannot. */
function multipliable(t: ModifierTarget): boolean {
  if (t.kind === 'gear') return false;
  if (t.kind === 'choice') return t.among !== 'any';
  return CARAC_KEYS.has(t.key) || ATTRIBUT_KEYS.has(t.key) || t.key.startsWith('skill:');
}

/** Parse a whole `modificateurs` cell. Empty parses to no modifier. */
export function parseModifiers(input: string | null | undefined, opts: ModifierParseOptions = {}): ModifiersParse {
  const modifiers: AuthoredModifier[] = [];
  for (const entry of (input ?? '').split(/[;\n]/)) {
    if (entry.trim() === '') continue;
    const eq = entry.indexOf('=');
    if (eq < 0) return { ok: false, error: `« = » manquant : ${entry.trim()}` };

    const target = parseTarget(entry.slice(0, eq), opts.skills);
    if (!target.ok) return target;

    let rawValue = entry.slice(eq + 1).trim();
    const note = /\s*\[([^\]]*)\]$/.exec(rawValue);
    const condition = note?.[1].trim();
    if (note) {
      if (!condition) return { ok: false, error: `Situation vide : ${entry.trim()}` };
      rawValue = rawValue.slice(0, note.index).trim();
    }
    const op: ModifierOp = /^[x×*]/i.test(rawValue) ? 'mul' : 'add';
    if (op === 'mul') rawValue = rawValue.slice(1).trim();
    if (rawValue === '') return { ok: false, error: `Valeur manquante : ${entry.trim()}` };

    const parsed = parseFormula(rawValue, opts);
    if (!parsed.ok) return parsed;
    if (parsed.formula.terms.some((t) => t.kind === 'dice')) {
      return { ok: false, error: `Un modificateur est un nombre, pas un jet : ${rawValue}` };
    }
    if (op === 'mul') {
      if (!multipliable(target.target)) {
        return { ok: false, error: `Seule une valeur de la fiche se multiplie : ${entry.trim()}` };
      }
      const terms = parsed.formula.terms;
      if (terms.every((t) => t.kind === 'flat') && computeFormula(parsed.formula).total <= 0) {
        return { ok: false, error: `Multiplicateur nul ou négatif : ${entry.trim()}` };
      }
    }
    modifiers.push({ target: target.target, op, value: parsed.formula, ...(condition && { condition }) });
  }
  return { ok: true, modifiers };
}

/**
 * The modifier's number once its variables are known (the NR after the roll),
 * or null while any term is still symbolic — a guessed value would be applied
 * to every roll for the whole durée.
 */
export function resolveModifier(m: AuthoredModifier, vars: FormulaVars = {}): number | null {
  const { total, symbolic } = computeFormula(m.value, vars);
  return symbolic.length > 0 ? null : total;
}
