// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import type { ReferenceProfile } from '@atrium-protocol/protocol';
import {
  BUILTIN_REFERENCE_PROFILES,
  DEFAULT_REFERENCE_PROFILE,
} from './generated/profiles.js';

export { BUILTIN_REFERENCE_PROFILES, DEFAULT_REFERENCE_PROFILE };

export function listReferenceProfiles(): readonly ReferenceProfile[] {
  return BUILTIN_REFERENCE_PROFILES;
}

export function getReferenceProfile(profileId: string): ReferenceProfile | undefined {
  return BUILTIN_REFERENCE_PROFILES.find((p) => p.profile_id === profileId);
}

export function getProfilePowerSliderMinW(profile: ReferenceProfile): number {
  if (typeof profile.power_budget.slider_min_w === 'number') {
    return Math.max(500, Math.min(profile.power_budget.breaker_hard_limit_w, profile.power_budget.slider_min_w));
  }
  return Math.max(
    500,
    Math.round((profile.power_budget.breaker_hard_limit_w * 0.5) / 100) * 100
  );
}

export function getProfileChaosDropTargetW(profile: ReferenceProfile): number {
  if (typeof profile.power_budget.chaos_drop_target_w === 'number') {
    return Math.max(
      500,
      Math.min(profile.power_budget.breaker_hard_limit_w, profile.power_budget.chaos_drop_target_w)
    );
  }
  return Math.max(
    1000,
    Math.round((profile.power_budget.available_power_budget_w * 0.6) / 100) * 100
  );
}
