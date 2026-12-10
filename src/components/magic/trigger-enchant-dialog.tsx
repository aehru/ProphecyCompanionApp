import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Checkbox, Text } from 'react-native-paper';

import { EffectDraftList, useEffectDrafts } from '@/components/magic/effect-drafts';
import DsDialog from '@/components/ui/ds-dialog';
import { dsIcon } from '@/components/ui/icon';
import { timeUnitLabel } from '@/constants/prophecy';
import type { Enchant, Spell } from '@/db/schema';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { resolvedDuration } from '@/lib/cast';
import { enchantScoreReading } from '@/lib/enchant-score';
import { triggerEnchant } from '@/repositories/cast';
import { detachWrite } from '@/repositories/log';

/**
 * « Déclencher » — the enchant counterpart of « Lancer le sort ». Nothing is
 * rolled: the NR is the ENCHANTER's, fixed when the object was made
 * (lib/enchant-score), so the durée resolves before the dialog even opens.
 * Same two boxes, off by default: spend a charge, start the effect. The effect
 * starts without a modifier, for the same reason as a cast's.
 */
export default function TriggerEnchantDialog({
  enchant: e,
  spell,
  onDismiss,
}: {
  enchant: Enchant;
  /** The source sortilège, when the link still resolves — supplies the durée. */
  spell?: Spell;
  onDismiss: () => void;
}) {
  const theme = useProphecyTheme();
  const [useCharge, setUseCharge] = useState(false);
  const [makeEffect, setMakeEffect] = useState(false);

  const reading = enchantScoreReading(e.castScore, e.difficulty);
  // A failed enchantment does nothing; one with no recorded roll still runs on
  // a durée that needs no NR (« 3 tours »).
  const nr = reading?.success ? reading.nr : null;
  const failed = reading != null && !reading.success;
  const duration = failed ? null : resolvedDuration(spell?.duration, { nr });
  const unit = spell?.durationUnit ?? 'round';
  const label = e.name.trim() || e.sourceSpellName?.trim() || 'Enchantement';
  const canCharge = e.usesCurrent > 0;
  const willCharge = useCharge && canCharge;
  const willEffect = makeEffect && duration != null;
  // `objet:` modifiers land on the enchanted object when it carries rollable stats.
  const gear =
    e.targetType === 'weapon' || e.targetType === 'shield' ? { kind: e.targetType, id: e.targetId } : null;
  const effectDrafts = useEffectDrafts(failed ? '' : spell?.modifiers, { nr }, gear);

  const effectHint = failed
    ? 'Enchantement raté : pas d’effet.'
    : duration == null
      ? 'Durée non calculable : crée l’effet à la main si besoin.'
      : null;

  const trigger = () => {
    detachWrite(
      'enchants',
      triggerEnchant(e.characterId, e.id, {
        useCharge: willCharge,
        effects:
          willEffect && duration != null
            ? effectDrafts.build({ label, durationUnit: unit, durationRemaining: duration })
            : undefined,
      }),
      { characterId: e.characterId, enchantId: e.id },
    );
    onDismiss();
  };

  return (
    <DsDialog
      visible
      onDismiss={onDismiss}
      title={`Déclencher · ${label}`}
      dismiss={<Button onPress={onDismiss}>Annuler</Button>}
      actions={
        <Button
          mode="contained"
          icon={dsIcon('rune')}
          onPress={trigger}
          disabled={(!willCharge && !willEffect) || (willEffect && !effectDrafts.ready)}>
          Déclencher
        </Button>
      }>
      {reading ? (
        <Text style={{ color: reading.success ? theme.colors.primary : theme.colors.error }}>
          Jet de l’enchanteur : {reading.score} contre {reading.difficulty} ·{' '}
          {reading.success ? `${reading.nr} NR` : 'échec'}
        </Text>
      ) : (
        <Text style={{ color: theme.colors.onSurfaceVariant }}>Aucun jet d’enchanteur enregistré.</Text>
      )}
      {spell?.duration.trim() ? (
        <Text>
          Durée : {spell.duration.trim()}
          {duration != null ? ` → ${duration} ${timeUnitLabel(unit, duration)}` : ''}
        </Text>
      ) : null}

      <Checkbox.Item
        label={`Consommer une charge (${e.usesCurrent} / ${e.usesMax})`}
        position="leading"
        status={willCharge ? 'checked' : 'unchecked'}
        disabled={!canCharge}
        onPress={() => setUseCharge((v) => !v)}
        style={styles.checkbox}
      />

      <View>
        <Checkbox.Item
          label="Créer l'effet"
          position="leading"
          status={willEffect ? 'checked' : 'unchecked'}
          disabled={duration == null}
          onPress={() => setMakeEffect((v) => !v)}
          style={styles.checkbox}
        />
        {effectHint ? (
          <Text style={[styles.hint, { color: theme.colors.onSurfaceVariant }]}>{effectHint}</Text>
        ) : willEffect && duration != null ? (
          <>
            <Text style={[styles.hint, { color: theme.colors.onSurfaceVariant }]}>
              {label} · {duration} {timeUnitLabel(unit, duration)}
              {effectDrafts.drafts.length === 0 ? ' · sans modificateur, à ajouter dans Effets actifs' : ''}
            </Text>
            <EffectDraftList
              characterId={e.characterId}
              drafts={effectDrafts.drafts}
              picks={effectDrafts.picks}
              onPick={effectDrafts.pick}
            />
          </>
        ) : null}
      </View>
    </DsDialog>
  );
}

const styles = StyleSheet.create({
  checkbox: { paddingHorizontal: 0 },
  hint: { fontSize: 12, paddingLeft: 8 },
});
