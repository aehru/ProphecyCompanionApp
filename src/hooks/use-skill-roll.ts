import { useCallback } from 'react';

import type { SkillLineData } from '@/components/campaign/skill-groups-view';
import { isDodgeSkill, withActionCumul, type DieUsage } from '@/lib/action-cumul';
import { openRoller } from '@/lib/dice-roller';
import { skillRollContext } from '@/lib/roll-context';

/**
 * Tapping a skill's TOT rolls against it — shared by the Compétences tab and the
 * combat screen. An Esquive past the first défense this turn carries the cumul;
 * see lib/roll-context for why the total and the confirmation are two numbers.
 */
export function useSkillRoll(usage: readonly DieUsage[] | null | undefined) {
  return useCallback(
    (skill: SkillLineData) =>
      openRoller(
        isDodgeSkill(skill.name)
          ? withActionCumul(skillRollContext(skill), usage, 'def')
          : skillRollContext(skill),
      ),
    [usage],
  );
}
