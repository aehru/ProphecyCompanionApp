import React from 'react';
import { Button, Checkbox, Text } from 'react-native-paper';

import DsDialog from '@/components/ui/ds-dialog';
import { useProphecyTheme } from '@/hooks/use-prophecy-theme';
import { COMBAT_BLOCKS, type CombatBlock, type CombatBlocks } from '@/lib/combat-blocks';

/**
 * « Blocs affichés »: which sections this character's combat screen shows.
 * Each box applies at once — there is nothing to commit, so the dialog has a
 * way out and no primary action.
 */
export default function CombatBlocksDialog({
  visible,
  blocks,
  onToggle,
  onDismiss,
}: {
  visible: boolean;
  blocks: CombatBlocks;
  onToggle: (key: CombatBlock) => void;
  onDismiss: () => void;
}) {
  const theme = useProphecyTheme();
  return (
    <DsDialog
      visible={visible}
      onDismiss={onDismiss}
      title="Blocs affichés"
      dismiss={<Button onPress={onDismiss}>Fermer</Button>}>
      <Text style={{ color: theme.colors.onSurfaceVariant }}>Réglage propre à ce personnage.</Text>
      {COMBAT_BLOCKS.map((b) => (
        <Checkbox.Item
          key={b.key}
          label={`${b.label} — ${b.hint}`}
          status={blocks[b.key] ? 'checked' : 'unchecked'}
          onPress={() => onToggle(b.key)}
          mode="android"
          position="leading"
          labelStyle={{ textAlign: 'left' }}
        />
      ))}
    </DsDialog>
  );
}
