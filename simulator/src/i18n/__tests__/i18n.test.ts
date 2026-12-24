// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { EN_DICT, JA_DICT } from '../dict';

describe('i18n bilingual dictionary', () => {
  it('has identical keys in EN_DICT and JA_DICT', () => {
    expect(Object.keys(JA_DICT).sort()).toEqual(Object.keys(EN_DICT).sort());
  });

  it('keeps protocol terms untranslated English in JA_DICT', () => {
    expect(JA_DICT['left.chaos.budgetDropDesc']).toBe('BUDGET_DROP_CURTAILMENT');
    expect(JA_DICT['left.chaos.riceLockDesc']).toBe('PRESSURIZED_VESSEL_LOCK');
    expect(JA_DICT['left.chaos.lowBatteryDesc']).toBe('ROBOT_LOW_BATTERY');
    expect(JA_DICT['left.chaos.dropCableDesc']).toBe('OBSTACLE_FOUND');
    expect(JA_DICT['topbar.modeLocal']).toBe('LOCAL');
    expect(JA_DICT['topbar.modeLive']).toBe('LIVE');
    expect(JA_DICT['right.tabSystem2']).toBe('System 2');
    expect(JA_DICT['right.tabBus']).toBe('M2M Bus');
    expect(JA_DICT['stage.lockTag']).toBe('LOCK');
    expect(JA_DICT['stage.holdTag']).toBe('HOLD');
    expect(JA_DICT['stage.prepRequiredTag']).toBe('PREP');
  });
});
