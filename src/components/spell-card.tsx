import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, HelperText, Switch, Text, TextInput } from 'react-native-paper';

import NumberField from '@/components/number-field';
import SpellDetail from '@/components/spell-detail';
import ChipSelect, { ChipMultiSelect } from '@/components/ui/chip-select';
import Icon from '@/components/ui/icon';
import SelectField from '@/components/ui/select-field';
import {
  CLE_PARFAITE_BONUS,
  DISCIPLINE_LABEL,
  dragonMageLabel,
  DISCIPLINES,
  SPELL_TAGS,
  SPHERE_LABEL,
  SPHERES,
  TIME_UNITS,
} from '@/constants/prophecy';
import type { NewSpell, Spell } from '@/db/schema';
import { useDebouncedText } from '@/hooks/use-debounced-text';
import TotalBadge from '@/components/ui/total-badge';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { Alert } from '@/lib/alert';
import { parseFormula } from '@/lib/formula';
import type { SpellTotal } from '@/lib/spell-total';
import { detachWrite } from '@/repositories/log';
import { deleteSpell, updateSpell } from '@/repositories/spells';

/** Validation message for a spell formula field (null = valid or empty). */
function spellFormulaError(raw: string): string | null {
  const res = parseFormula(raw, { nr: true, sphere: true, statut: true });
  return res.ok ? null : res.error;
}

/**
 * One spell: a read-only summary that opens the editor in a modal (`spell/[sid]`)
 * via the pencil — mirrors WeaponCard. Spells are always "known" (no equip).
 * `total` is this character's casting score (see lib/spell-total): shown as a
 * badge on the collapsed row, then broken down in the detail.
 */
export default function SpellCard({
  spell,
  total,
  caracValue,
  statut,
  onRoll,
  onCast,
}: {
  spell: Spell;
  total?: SpellTotal | null;
  /** Passed through to the detail — resolves a durée written against a stat. */
  caracValue?: (caracKey: string) => number;
  /** Passed through to the detail — the caster's Statut. */
  statut?: number;
  /** Rolls the incantation. Omitted where the card is only a reading. */
  onRoll?: () => void;
  /** Opens « Lancer le sort ». Omitted where the card is only a reading. */
  onCast?: () => void;
}) {
  const router = useRouter();
  return (
    <SpellSummary
      spell={spell}
      total={total}
      caracValue={caracValue}
      statut={statut}
      onRoll={onRoll}
      onCast={onCast}
      onEdit={() => router.push(`/character/${spell.characterId}/spell/${spell.id}`)}
    />
  );
}

function SpellSummary({
  spell: s,
  total,
  caracValue,
  statut,
  onRoll,
  onCast,
  onEdit,
}: {
  spell: Spell;
  total?: SpellTotal | null;
  caracValue?: (caracKey: string) => number;
  statut?: number;
  onRoll?: () => void;
  onCast?: () => void;
  onEdit: () => void;
}) {
  const theme = useProphecyTheme();
  const [expanded, setExpanded] = useState(false);

  // The draconic restriction rides in the subtitle rather than as a badge of
  // its own: it is the same kind of fact as the sphère, and only a handful of
  // sortilèges carry one.
  const subtitle = [
    `Niv. ${s.level}`,
    DISCIPLINE_LABEL[s.discipline],
    SPHERE_LABEL[s.sphere],
    s.dragonOnly ? dragonMageLabel(s.sphere) : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={[styles.item, { borderBottomColor: theme.prophecy.borderSoft }]}>
      <Pressable style={styles.itemRow} onPress={() => setExpanded((e) => !e)}>
        <View
          style={[
            styles.tile,
            { backgroundColor: theme.colors.surface, borderColor: theme.prophecy.borderSoft },
          ]}>
          <Icon name="magic" size={22} color={theme.colors.primary} />
        </View>
        <View style={styles.itemMain}>
          <View style={styles.nameRow}>
            <Text style={styles.itemName} numberOfLines={1}>
              {s.name || 'Sortilège'}
            </Text>
            {s.cleParfaite ? (
              <View
                accessibilityLabel={`Clé parfaite, +${CLE_PARFAITE_BONUS} à l'incantation`}
                style={styles.keyBadge}>
                <Icon name="key" size={16} color={theme.colors.primary} />
              </View>
            ) : null}
          </View>
          {subtitle !== '' ? (
            <Text
              style={[styles.itemSub, { color: theme.colors.onSurfaceVariant }]}
              numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {/* Toggled from the card itself rather than through a prop: both
            callers are the sheet of the character who owns the row, and
            `updateSpell` is the same write the editor below makes. A plain
            Pressable like <TotalBadge> beside it — the row is a Pressable with
            no button role, so this nests legally on web. */}
        <Pressable
          onPress={() =>
            detachWrite('spells', updateSpell(s.id, { favorite: !s.favorite }), { spellId: s.id })
          }
          hitSlop={8}
          accessibilityRole="button"
          accessibilityState={{ selected: s.favorite }}
          accessibilityLabel={
            s.favorite ? `Retirer ${s.name} des favoris` : `Mettre ${s.name} en favori`
          }
          style={styles.star}>
          <Icon
            name="star"
            size={18}
            color={s.favorite ? theme.colors.primary : theme.colors.onSurfaceVariant}
          />
        </Pressable>

        {/* The score is the number a player needs at a glance, so it stays on
            the collapsed row — and it is the roll button: it casts, the row
            around it still expands. */}
        {total ? (
          <TotalBadge
            value={total.total}
            onPress={onRoll}
            accessibilityLabel={
              onRoll
                ? `Lancer ${s.name}, total ${total.total}`
                : `Total d'incantation ${total.total}`
            }
          />
        ) : null}
        <Icon name={expanded ? 'arrowup' : 'chev'} size={18} color={theme.colors.onSurfaceVariant} />
      </Pressable>

      {expanded ? (
        <SpellDetail
          spell={s}
          total={total}
          caracValue={caracValue}
          statut={statut}
          onEdit={onEdit}
          onCast={onCast}
        />
      ) : null}
    </View>
  );
}

/**
 * Spell editor form, rendered in the `spell/[sid]` modal. Edits persist live
 * (debounced text; enum/number fields write immediately) like the weapon editor;
 * `onClose` returns after a delete.
 */
export function SpellEditor({ spell: s, onClose }: { spell: Spell; onClose: () => void }) {
  const theme = useProphecyTheme();
  // Every field writes straight through and nobody awaits it — see detachWrite.
  const patch = (data: Partial<NewSpell>) =>
    detachWrite('spells', updateSpell(s.id, data), { spellId: s.id });
  const [name, setName] = useDebouncedText(s.name, (t) => patch({ name: t }));
  const [cle, setCle] = useDebouncedText(s.cle, (t) => patch({ cle: t }));
  const [effect, setEffect] = useDebouncedText(s.effect, (t) => patch({ effect: t }));
  const [inGameEffect, setInGameEffect] = useDebouncedText(s.inGameEffect, (t) =>
    patch({ inGameEffect: t }),
  );
  const [sensoryEffect, setSensoryEffect] = useDebouncedText(s.sensoryEffect, (t) =>
    patch({ sensoryEffect: t }),
  );
  const [duration, setDuration] = useDebouncedText(s.duration, (t) =>
    patch({ duration: t }),
  );
  const [targets, setTargets] = useDebouncedText(s.targets, (t) =>
    patch({ targets: t }),
  );

  // Same parser, same opt-ins as the catalogue build (scripts/build-catalogs).
  const durationErr = spellFormulaError(duration);
  const targetsErr = spellFormulaError(targets);

  const confirmDelete = () =>
    Alert.alert('Supprimer', 'Supprimer ce sortilège ?', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: () => detachWrite('spells', deleteSpell(s.id).then(onClose), { spellId: s.id }),
      },
    ]);

  return (
    <>
      <TextInput label="Nom" value={name} onChangeText={setName} mode="outlined" dense />

      <ChipSelect
        label="Discipline"
        options={DISCIPLINES}
        value={s.discipline}
        onChange={(k) => patch({ discipline: k as Spell['discipline'] })}
      />

      <ChipSelect
        label="Sphère"
        options={SPHERES}
        value={s.sphere}
        onChange={(k) => patch({ sphere: k as Spell['sphere'] })}
      />

      <View style={styles.grid}>
        <NumberField
          fieldKey="level"
          label="Niveau"
          value={s.level ? String(s.level) : ''}
          onChange={(_, t) => patch({ level: Number(t) || 0 })}
          style={styles.numCol}
        />
        <NumberField
          fieldKey="complexity"
          label="Complexité"
          value={s.complexity ? String(s.complexity) : ''}
          onChange={(_, t) => patch({ complexity: Number(t) || 0 })}
          style={styles.numCol}
        />
        <NumberField
          fieldKey="cost"
          label="Coût"
          value={s.cost ? String(s.cost) : ''}
          onChange={(_, t) => patch({ cost: Number(t) || 0 })}
          style={styles.numCol}
        />
        <NumberField
          fieldKey="difficulty"
          label="Difficulté"
          value={s.difficulty ? String(s.difficulty) : ''}
          onChange={(_, t) => patch({ difficulty: Number(t) || 0 })}
          style={styles.numCol}
        />
      </View>

      {/* Amount + unit read as one value ("3 Tours"), so they share one title
          and one row instead of a labelled field plus a separate chip row. */}
      <View>
        <Text style={[styles.fieldLabel, { color: theme.colors.onSurfaceVariant }]}>
          Temps d&apos;incantation
        </Text>
        <View style={styles.castRow}>
          <NumberField
            fieldKey="castTimeAmount"
            value={s.castTimeAmount ? String(s.castTimeAmount) : ''}
            onChange={(_, t) => patch({ castTimeAmount: Number(t) || 0 })}
            style={styles.castAmount}
          />
          <SelectField
            options={TIME_UNITS}
            value={s.castTimeUnit}
            onChange={(k) => patch({ castTimeUnit: k as Spell['castTimeUnit'] })}
            style={styles.castUnit}
            inline
          />
        </View>
      </View>

      <TextInput label="Clé" value={cle} onChangeText={setCle} mode="outlined" dense />

      {/* Crafted / used up — flipped in play, so it writes immediately. */}
      <View style={styles.switchRow}>
        <View style={styles.switchMain}>
          <Text style={styles.switchLabel}>Clé parfaite</Text>
          <Text style={[styles.switchHint, { color: theme.colors.onSurfaceVariant }]}>
            {`+${CLE_PARFAITE_BONUS} à l'incantation (difficulté −${CLE_PARFAITE_BONUS})`}
          </Text>
        </View>
        <Switch
          value={s.cleParfaite}
          onValueChange={(v) => patch({ cleParfaite: v })}
        />
      </View>

      <TextInput
        label="Effet"
        value={effect}
        onChangeText={setEffect}
        mode="outlined"
        multiline
        style={styles.effect}
      />

      {/* Durée and cibles accept the rulebook's own wording — « 1 + NR », « 30 +
          30 par NR », « SPHERE x2 » — so a spell can be typed straight off the
          page. Validated against the same parser the catalogue build runs, or
          the two authoring surfaces would disagree on what counts as a formula.
          Amount + unit share one title, exactly like the cast time above. */}
      <View>
        <Text style={[styles.fieldLabel, { color: theme.colors.onSurfaceVariant }]}>Durée</Text>
        <View style={styles.castRow}>
          <TextInput
            value={duration}
            onChangeText={setDuration}
            placeholder="1 + NR"
            mode="outlined"
            dense
            error={!!durationErr}
            style={styles.formulaField}
          />
          <SelectField
            options={TIME_UNITS}
            value={s.durationUnit}
            onChange={(k) => patch({ durationUnit: k as Spell['durationUnit'] })}
            style={styles.castUnit}
            inline
          />
        </View>
      </View>
      {durationErr ? (
        <HelperText type="error" visible>
          {durationErr}
        </HelperText>
      ) : null}

      <TextInput
        label="Cibles"
        value={targets}
        onChangeText={setTargets}
        placeholder="1 + NR"
        mode="outlined"
        dense
        error={!!targetsErr}
      />
      {targetsErr ? (
        <HelperText type="error" visible>
          {targetsErr}
        </HelperText>
      ) : null}

      <TextInput
        label="Effet de jeu"
        value={inGameEffect}
        onChangeText={setInGameEffect}
        mode="outlined"
        multiline
        style={styles.effect}
      />

      <TextInput
        label="Ce que l'on perçoit"
        value={sensoryEffect}
        onChangeText={setSensoryEffect}
        mode="outlined"
        multiline
        style={styles.effect}
      />

      <ChipMultiSelect
        label="Tags"
        options={SPELL_TAGS}
        values={s.tags}
        onChange={(next) => patch({ tags: next })}
      />

      <Button mode="outlined" icon="delete" textColor={theme.colors.error} onPress={confirmDelete}>
        Supprimer
      </Button>
    </>
  );
}

const styles = StyleSheet.create({
  star: { padding: 2 },
  // DS inventory row (shared shape with weapon/armor cards).
  item: { borderBottomWidth: 1 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 12 },
  tile: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemMain: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  itemName: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  keyBadge: { alignItems: 'center', justifyContent: 'center' },
  itemSub: { fontSize: 12, marginTop: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  numCol: { flexGrow: 1, flexBasis: 120, minWidth: 120 },
  fieldLabel: { fontSize: 12, marginBottom: 2 },
  // Tops, not the default stretch: the unit field expands its options in place,
  // and a stretched neighbour would grow just as tall to match it.
  castRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  castAmount: { flexGrow: 0, flexBasis: 90 },
  castUnit: { flexGrow: 1, flexBasis: 120 },
  // Wider than `castAmount`: this one holds a formula ("30 + 30 par NR"), not a
  // two-digit count.
  formulaField: { flexGrow: 1, flexBasis: 150 },
  effect: { minHeight: 72 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  switchMain: { flex: 1, minWidth: 0 },
  switchLabel: { fontSize: 15 },
  switchHint: { fontSize: 12, marginTop: 1 },
});
