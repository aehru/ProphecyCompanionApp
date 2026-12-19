import React, { useState } from 'react';

import CastSpellDialog from '@/components/magic/cast-spell-dialog';
import SpellCard from '@/components/spell-card';
import type { Spell } from '@/db/schema';
import type { SpellReadings } from '@/hooks/use-spell-total';
import { openRoller } from '@/lib/dice-roller';
import { spellRollContext } from '@/lib/roll-context';

/**
 * A spell card that rolls and casts, plus the ONE « Lancer le sort » dialog the
 * cards share — the Sorts tab and the combat screen render spells through this,
 * so a sortilège rolls and casts the same way in both. Render `dialog` once,
 * anywhere in the caller's tree.
 */
export function useSpellCasting(readings: SpellReadings) {
  // The spell « Lancer le sort » is open on; one dialog for the whole list.
  const [casting, setCasting] = useState<Spell | null>(null);
  const { totalFor, caracValue, statut } = readings;

  const card = (s: Spell) => {
    // Once per card: the badge shows this score and the roll uses it, and the
    // two must not drift apart.
    const total = totalFor(s);
    return (
      <SpellCard
        key={s.id}
        spell={s}
        total={total}
        caracValue={caracValue}
        onRoll={() =>
          openRoller(
            spellRollContext(s, total),
            // The roller remembers the total, so the cast dialog opens on it.
            total ? { label: 'Lancer le sort', run: () => setCasting(s) } : undefined,
          )
        }
        onCast={total ? () => setCasting(s) : undefined}
      />
    );
  };

  const castTotal = casting ? totalFor(casting) : null;
  const dialog =
    casting && castTotal ? (
      <CastSpellDialog
        key={casting.id}
        spell={casting}
        total={castTotal}
        caracValue={caracValue}
        statut={statut}
        onDismiss={() => setCasting(null)}
      />
    ) : null;

  return { card, dialog };
}
