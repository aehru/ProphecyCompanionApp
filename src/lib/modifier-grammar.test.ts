import { describe, expect, it } from 'vitest';

import { DEFAULT_SKILLS } from '@/constants/prophecy';

import { type ModifierParseOptions, parseModifiers, resolveModifier } from './modifier-grammar';

const SPELL: ModifierParseOptions = { nr: true, sphere: true, statut: true, skills: DEFAULT_SKILLS.map((s) => s.name) };

const ok = (cell: string, opts: ModifierParseOptions = SPELL) => {
  const r = parseModifiers(cell, opts);
  if (!r.ok) throw new Error(r.error);
  return r.modifiers;
};
const error = (cell: string, opts: ModifierParseOptions = SPELL) => {
  const r = parseModifiers(cell, opts);
  if (r.ok) throw new Error(`parsed: ${cell}`);
  return r.error;
};

describe('parseModifiers', () => {
  it('reads an empty cell as no modifier', () => {
    expect(ok('')).toEqual([]);
    expect(ok('  ;  ')).toEqual([]);
  });

  it('matches stat targets by key, label or abbreviation, accents and case ignored', () => {
    expect(ok('FOR=+1 ; Volonté=-2 ; physique=+1 ; Tous les jets=+3 ; blessures=+2').map((m) => m.target)).toEqual([
      { kind: 'fixed', key: 'force' },
      { kind: 'fixed', key: 'volonte' },
      { kind: 'fixed', key: 'physique' },
      { kind: 'fixed', key: 'all' },
      { kind: 'fixed', key: 'wounds' },
    ]);
  });

  it('lands a skill on its canonical name, and refuses one the rulebook lacks', () => {
    const discretion = DEFAULT_SKILLS.find((s) => s.name.startsWith('Discr'))!.name;
    expect(ok('competence:discretion=+5')[0].target).toEqual({ kind: 'fixed', key: `skill:${discretion}` });
    expect(error('skill:Jonglage=+1')).toMatch(/Compétence inconnue/);
    // Without a list (a house entry), the name is kept as typed.
    expect(ok('skill:Jonglage=+1', {})[0].target).toEqual({ kind: 'fixed', key: 'skill:Jonglage' });
  });

  it('reads choices and object stats', () => {
    expect(ok('?=+1 ; attribut:?=+1 ; Compétence:?=+2').map((m) => m.target)).toEqual([
      { kind: 'choice', among: 'any' },
      { kind: 'choice', among: 'attribut' },
      { kind: 'choice', among: 'skill' },
    ]);
    expect(ok('objet:dégâts=+5 ; arme:toucher=+2')[0].target).toEqual({ kind: 'gear', stat: 'damage' });
    expect(error('objet:poids=+1')).toMatch(/Statistique d'objet/);
  });

  it('tells add from mul, and takes every formula the rulebook writes', () => {
    const [bonus, triple, scaled] = ok('all=3+2/NR ; physique=x3 ; force=×(1 + NR)');
    expect(bonus).toMatchObject({ op: 'add' });
    expect(triple).toMatchObject({ op: 'mul' });
    expect(scaled).toMatchObject({ op: 'mul' });
  });

  it('refuses what a modifier cannot be', () => {
    expect(error('force+1')).toMatch(/« = » manquant/);
    expect(error('force=')).toMatch(/Valeur manquante/);
    expect(error('chance=+1')).toMatch(/Cible inconnue/);
    expect(error('all=1D10')).toMatch(/pas un jet/);
    expect(error('all=x2')).toMatch(/valeur de la fiche/);
    expect(error('objet:degats=x2')).toMatch(/valeur de la fiche/);
    expect(error('physique=x0')).toMatch(/nul ou négatif/);
  });

  it('keeps a situation note apart from the value', () => {
    const [m] = ok('skill:Orientation=+5 [en milieu urbain]');
    expect(m).toMatchObject({ target: { key: 'skill:Orientation' }, condition: 'en milieu urbain' });
    expect(resolveModifier(m)).toBe(5);
    expect(ok('force=+1')[0].condition).toBeUndefined();
    expect(error('force=+1 []')).toMatch(/Situation vide/);
  });

  it('only lets through the variables its source opts into', () => {
    expect(error('all=1+NR', {})).toBeTruthy();
    expect(ok('all=TENDANCE_DRAGON', { tendance: true })).toHaveLength(1);
  });
});

describe('resolveModifier', () => {
  it('resolves once the NR is known, and stays null before', () => {
    const [m] = ok('all=3+2/NR');
    expect(resolveModifier(m)).toBeNull();
    expect(resolveModifier(m, { nr: 2 })).toBe(7);
    expect(resolveModifier(ok('physique=x3')[0])).toBe(3);
  });
});
