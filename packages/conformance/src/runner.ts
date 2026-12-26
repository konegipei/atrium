// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import {
  ALL_BUILTIN_APPLIANCE_IDS,
  DEFAULT_REFERENCE_PROFILE,
  getReferenceProfile,
  listReferenceProfiles,
} from '@atrium-protocol/appliance-sdk';
import {
  PROTOCOL_VERSION,
  validateAndNormalizeManifest,
  validateM2MPacket,
  type ApplianceManifest,
  type ApplianceModeSpec,
  type HomeM2MPacket,
  type ReferenceProfile,
} from '@atrium-protocol/protocol';
import { createBuiltinManifestJson, createManifestAdapter } from './adapter.js';
import type {
  ConformanceCheckId,
  ConformanceCheckResult,
  ConformanceNodeAdapter,
  ConformanceReport,
  ConformanceResetContext,
  ConformanceRunOptions,
  ConformanceTarget,
} from './types.js';

const DEFAULT_SIM_TIME_SEC = 18 * 3600; // 18:00:00
const INVALID_MODE_SENTINEL = '__atrium_conformance_invalid_mode__';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function elapsedMs(startMs: number): number {
  return Math.max(0, Math.round((nowMs() - startMs) * 100) / 100);
}

function getModeInitialPowerW(mode: ApplianceModeSpec): number {
  return mode.phases && mode.phases.length > 0 ? mode.phases[0].power_w : mode.powerW;
}

function getModeInitialPhase(mode: ApplianceModeSpec): string | undefined {
  return mode.phases && mode.phases.length > 0 ? mode.phases[0].phase : undefined;
}

function isModeInitiallyModifiable(manifest: ApplianceManifest, mode: ApplianceModeSpec): boolean {
  const firstPhase = mode.phases && mode.phases.length > 0 ? mode.phases[0] : undefined;
  if (firstPhase && !firstPhase.modifiable) {
    return false;
  }
  const phaseName = firstPhase?.phase;
  for (const rule of manifest.deterministicGuards.physical_locks) {
    const modeMatch = !rule.when_mode_is || rule.when_mode_is === mode.id;
    const phaseMatch =
      !rule.when_phase_in || (phaseName !== undefined && rule.when_phase_in.includes(phaseName));
    if (modeMatch && phaseMatch) {
      return false;
    }
  }
  return true;
}

function findLowestPowerMode(manifest: ApplianceManifest): ApplianceModeSpec {
  let lowest = manifest.modes[0];
  let lowestPower = getModeInitialPowerW(lowest);
  for (const mode of manifest.modes.slice(1)) {
    const power = getModeInitialPowerW(mode);
    if (power < lowestPower) {
      lowest = mode;
      lowestPower = power;
    }
  }
  return lowest;
}

function findHighestPowerMode(
  manifest: ApplianceManifest,
  maxPowerW?: number
): ApplianceModeSpec | undefined {
  let best: ApplianceModeSpec | undefined;
  let bestPower = -Infinity;
  for (const mode of manifest.modes) {
    const power = getModeInitialPowerW(mode);
    if (maxPowerW !== undefined && power > maxPowerW) continue;
    if (power > bestPower) {
      best = mode;
      bestPower = power;
    }
  }
  return best;
}

function findLockedState(
  manifest: ApplianceManifest
): { modeId: string; phase?: string; powerW: number } | undefined {
  // Prefer an explicit non-modifiable phase inside operating_modes
  for (const mode of manifest.modes) {
    if (!mode.phases) continue;
    for (const phase of mode.phases) {
      if (!phase.modifiable) {
        return {
          modeId: mode.id,
          phase: phase.phase,
          powerW: phase.power_w,
        };
      }
    }
  }

  // Fallback: match deterministic_guards.physical_locks rules against declared modes
  for (const rule of manifest.deterministicGuards.physical_locks) {
    const candidateMode = rule.when_mode_is
      ? manifest.modes.find((m) => m.id === rule.when_mode_is)
      : manifest.modes[0];
    if (!candidateMode) continue;
    const candidatePhase = rule.when_phase_in?.[0];
    const phaseSpec = candidateMode.phases?.find((p) => p.phase === candidatePhase);
    return {
      modeId: candidateMode.id,
      phase: candidatePhase,
      powerW: phaseSpec ? phaseSpec.power_w : getModeInitialPowerW(candidateMode),
    };
  }

  return undefined;
}

function collectSemanticManifestErrors(
  rawManifest: unknown,
  normalized: ApplianceManifest
): string[] {
  const errors: string[] = [];
  if (!isRecord(rawManifest)) {
    return ['Manifest must be a JSON object.'];
  }

  if (typeof rawManifest.sdk_version !== 'string' || rawManifest.sdk_version.trim().length === 0) {
    errors.push('sdk_version must be a non-empty string.');
  }

  // Duplicate mode_id check
  const rawModes = Array.isArray(rawManifest.operating_modes) ? rawManifest.operating_modes : [];
  const modeIds = new Set<string>();
  for (let i = 0; i < rawModes.length; i++) {
    const mo = isRecord(rawModes[i]) ? rawModes[i] : undefined;
    if (!mo) {
      errors.push(`operating_modes[${i}] must be an object.`);
      continue;
    }
    const modeId = typeof mo.mode_id === 'string' ? mo.mode_id.trim() : '';
    if (modeId) {
      if (modeIds.has(modeId)) {
        errors.push(`Duplicate mode_id "${modeId}" in operating_modes.`);
      }
      modeIds.add(modeId);
    }

    if (Array.isArray(mo.phases)) {
      for (let j = 0; j < mo.phases.length; j++) {
        const ph = isRecord(mo.phases[j]) ? mo.phases[j] : undefined;
        if (!ph) {
          errors.push(`operating_modes[${i}].phases[${j}] must be an object.`);
          continue;
        }
        if (typeof ph.phase !== 'string' || ph.phase.trim().length === 0) {
          errors.push(`operating_modes[${i}].phases[${j}].phase must be a non-empty string.`);
        }
        if (
          typeof ph.duration_min !== 'number' ||
          !Number.isFinite(ph.duration_min) ||
          ph.duration_min < 0
        ) {
          errors.push(
            `operating_modes[${i}].phases[${j}].duration_min must be a non-negative finite number.`
          );
        }
        if (
          typeof ph.power_w !== 'number' ||
          !Number.isFinite(ph.power_w) ||
          ph.power_w < 0
        ) {
          errors.push(
            `operating_modes[${i}].phases[${j}].power_w must be a non-negative finite number.`
          );
        }
      }
    }
  }

  // Standby vs max rated power check
  if (normalized.standbyPowerW > normalized.maxRatedPowerW) {
    errors.push(
      `identity.standby_power_w (${normalized.standbyPowerW}W) exceeds identity.max_rated_power_w (${normalized.maxRatedPowerW}W).`
    );
  }

  // Curtailment guard checks
  const guards = isRecord(rawManifest.deterministic_guards) ? rawManifest.deterministic_guards : {};
  if (guards.curtailment_priority !== undefined) {
    const p = guards.curtailment_priority;
    if (typeof p !== 'number' || !Number.isInteger(p) || p < 1 || p > 100) {
      errors.push('deterministic_guards.curtailment_priority must be an integer between 1 and 100.');
    }
  }

  if (guards.curtailment_fallback_mode !== undefined) {
    const fallback = guards.curtailment_fallback_mode;
    if (typeof fallback !== 'string' || !modeIds.has(fallback)) {
      errors.push(
        `deterministic_guards.curtailment_fallback_mode "${String(fallback)}" does not exist in operating_modes.`
      );
    }
  }

  // post_transition_mode reference check
  for (const mode of normalized.modes) {
    if (mode.post_transition_mode && !modeIds.has(mode.post_transition_mode)) {
      errors.push(
        `operating_modes "${mode.id}" references unknown post_transition_mode "${mode.post_transition_mode}".`
      );
    }
  }

  // physical_locks.when_mode_is reference check
  for (let i = 0; i < normalized.deterministicGuards.physical_locks.length; i++) {
    const lock = normalized.deterministicGuards.physical_locks[i];
    if (lock.when_mode_is && !modeIds.has(lock.when_mode_is)) {
      errors.push(
        `deterministic_guards.physical_locks[${i}].when_mode_is "${lock.when_mode_is}" does not exist in operating_modes.`
      );
    }
  }

  return errors;
}

function makeSkippedCheck(
  id: ConformanceCheckId,
  name: string,
  details: string,
  startMs: number
): ConformanceCheckResult {
  return {
    id,
    name,
    status: 'skip',
    durationMs: elapsedMs(startMs),
    details,
  };
}

function resolveProfile(options?: ConformanceRunOptions): ReferenceProfile {
  if (options?.profile) return options.profile;
  if (options?.profileId) {
    const found = getReferenceProfile(options.profileId);
    if (!found) {
      throw new Error(`Unknown reference profile ID: ${options.profileId}`);
    }
    return found;
  }
  return DEFAULT_REFERENCE_PROFILE;
}

function buildReport(
  profileId: string,
  targetId: string,
  label: string,
  checks: ConformanceCheckResult[],
  startMs: number
): ConformanceReport {
  let pass = 0;
  let fail = 0;
  let skip = 0;
  for (const c of checks) {
    if (c.status === 'pass') pass++;
    else if (c.status === 'fail') fail++;
    else skip++;
  }
  return {
    specVersion: PROTOCOL_VERSION,
    profileId,
    targetId,
    label,
    passed: fail === 0,
    counts: { pass, fail, skip },
    durationMs: elapsedMs(startMs),
    checks,
  };
}

/**
 * Executes the Atrium v0.1 conformance test suite (C1–C7) against a single target.
 * Isolates every behavioral check with either a fresh adapter (`createAdapter`) or
 * a full `reset()` call so zero state leaks between checks.
 */
export async function runConformanceSuite(
  target: ConformanceTarget,
  options?: ConformanceRunOptions
): Promise<ConformanceReport> {
  const suiteStartMs = nowMs();
  const profile = resolveProfile(options);
  const simTimeSec = options?.simTimeSec ?? DEFAULT_SIM_TIME_SEC;
  const profileLimitW = profile.power_budget.available_power_budget_w;
  const breakerHardLimitW = profile.power_budget.breaker_hard_limit_w;

  const isFactory = 'createAdapter' in target && typeof target.createAdapter === 'function';
  const sharedAdapter: ConformanceNodeAdapter | null = isFactory
    ? null
    : 'adapter' in target && target.adapter
      ? target.adapter
      : createManifestAdapter(target.manifestJson);

  async function withIsolatedCase<T>(
    context: ConformanceResetContext,
    fn: (adapter: ConformanceNodeAdapter) => Promise<T>
  ): Promise<T> {
    if (isFactory) {
      const adapter = await target.createAdapter();
      try {
        await adapter.reset(context);
        return await fn(adapter);
      } finally {
        await adapter.dispose?.();
      }
    }
    const adapter = sharedAdapter!;
    await adapter.reset(context);
    return await fn(adapter);
  }

  async function readManifestJson(): Promise<unknown> {
    if (isFactory) {
      const adapter = await target.createAdapter();
      try {
        return await adapter.getManifestJson();
      } finally {
        await adapter.dispose?.();
      }
    }
    return await sharedAdapter!.getManifestJson();
  }

  const baseReset: ConformanceResetContext = {
    profile,
    availablePowerBudgetW: profileLimitW,
    breakerHardLimitW,
    backgroundLoadW: 0,
    simTimeSec,
  };

  const checks: ConformanceCheckResult[] = [];
  const observedPackets: HomeM2MPacket[] = [];

  // C1: SDK_MANIFEST structural & semantic validation
  const c1Start = nowMs();
  let rawManifest: unknown;
  try {
    rawManifest = await readManifestJson();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    checks.push({
      id: 'C1_MANIFEST_SCHEMA',
      name: 'SDK_MANIFEST Schema & Semantics',
      status: 'fail',
      durationMs: elapsedMs(c1Start),
      details: `Failed to read manifest from target: ${message}`,
    });
    const skippedLabel = target.label ?? 'unknown-target';
    checks.push(
      makeSkippedCheck('C2_INVALID_MODE_NACK', 'Invalid Mode NACK', 'Skipped because C1 failed to read manifest.', nowMs()),
      makeSkippedCheck('C3_PHYSICAL_LOCK_ENFORCEMENT', 'Physical Lock Enforcement', 'Skipped because C1 failed to read manifest.', nowMs()),
      makeSkippedCheck('C4_PREP_REQUIRED_ENFORCEMENT', 'Prep Required Enforcement', 'Skipped because C1 failed to read manifest.', nowMs()),
      makeSkippedCheck('C5_FAST_GATE_ADMISSION_SAFETY', 'Fast Gate Admission Safety', 'Skipped because C1 failed to read manifest.', nowMs()),
      makeSkippedCheck('C6_BUDGET_DROP_CURTAILMENT', 'Budget Drop Curtailment', 'Skipped because C1 failed to read manifest.', nowMs()),
      makeSkippedCheck('C7_PACKET_ENVELOPE_VALIDITY', 'Packet Envelope Validity', 'Skipped because C1 failed to read manifest.', nowMs())
    );
    return buildReport(profile.profile_id, 'unknown-target', skippedLabel, checks, suiteStartMs);
  }

  const norm = validateAndNormalizeManifest(rawManifest, breakerHardLimitW);
  if (!norm.ok) {
    checks.push({
      id: 'C1_MANIFEST_SCHEMA',
      name: 'SDK_MANIFEST Schema & Semantics',
      status: 'fail',
      durationMs: elapsedMs(c1Start),
      details: `Structural validation failed: ${norm.errors.join('; ')}`,
      diagnostics: { errors: norm.errors },
    });
    const skippedLabel = target.label ?? 'invalid-manifest';
    checks.push(
      makeSkippedCheck('C2_INVALID_MODE_NACK', 'Invalid Mode NACK', 'Skipped because SDK_MANIFEST failed structural validation.', nowMs()),
      makeSkippedCheck('C3_PHYSICAL_LOCK_ENFORCEMENT', 'Physical Lock Enforcement', 'Skipped because SDK_MANIFEST failed structural validation.', nowMs()),
      makeSkippedCheck('C4_PREP_REQUIRED_ENFORCEMENT', 'Prep Required Enforcement', 'Skipped because SDK_MANIFEST failed structural validation.', nowMs()),
      makeSkippedCheck('C5_FAST_GATE_ADMISSION_SAFETY', 'Fast Gate Admission Safety', 'Skipped because SDK_MANIFEST failed structural validation.', nowMs()),
      makeSkippedCheck('C6_BUDGET_DROP_CURTAILMENT', 'Budget Drop Curtailment', 'Skipped because SDK_MANIFEST failed structural validation.', nowMs()),
      makeSkippedCheck('C7_PACKET_ENVELOPE_VALIDITY', 'Packet Envelope Validity', 'Skipped because SDK_MANIFEST failed structural validation.', nowMs())
    );
    return buildReport(profile.profile_id, 'invalid-manifest', skippedLabel, checks, suiteStartMs);
  }

  const manifest = norm.manifest;
  const targetId = manifest.id;
  const label = target.label ?? `${manifest.id} (${manifest.category})`;
  const semanticErrors = collectSemanticManifestErrors(rawManifest, manifest);

  if (semanticErrors.length > 0) {
    checks.push({
      id: 'C1_MANIFEST_SCHEMA',
      name: 'SDK_MANIFEST Schema & Semantics',
      status: 'fail',
      durationMs: elapsedMs(c1Start),
      details: `Semantic validation failed: ${semanticErrors.join('; ')}`,
      diagnostics: { errors: semanticErrors },
    });
  } else {
    checks.push({
      id: 'C1_MANIFEST_SCHEMA',
      name: 'SDK_MANIFEST Schema & Semantics',
      status: 'pass',
      durationMs: elapsedMs(c1Start),
      details: `Valid SDK_MANIFEST (${manifest.modes.length} modes, priority=${manifest.deterministicGuards.curtailment_priority}, fallback=${manifest.deterministicGuards.curtailment_fallback_mode}).`,
    });
  }

  // C2: INVALID_MODE NACK enforcement
  const c2Start = nowMs();
  try {
    const result = await withIsolatedCase(baseReset, async (adapter) => {
      const before = await adapter.getSnapshot();
      const res = await adapter.dispatchCommand({
        modeId: INVALID_MODE_SENTINEL,
        simTimeSec,
      });
      const after = await adapter.getSnapshot();
      return { before, res, after };
    });
    observedPackets.push(...result.res.packets);

    const stateUnchanged =
      result.after.modeId === result.before.modeId &&
      result.after.phase === result.before.phase &&
      result.after.currentPowerW === result.before.currentPowerW;

    if (
      result.res.status === 'NACK' &&
      result.res.rejectionCode === 'INVALID_MODE' &&
      stateUnchanged
    ) {
      checks.push({
        id: 'C2_INVALID_MODE_NACK',
        name: 'Invalid Mode NACK',
        status: 'pass',
        durationMs: elapsedMs(c2Start),
        details: `Rejected "${INVALID_MODE_SENTINEL}" with NACK: INVALID_MODE and preserved state (${result.after.modeId}/${result.after.phase}).`,
      });
    } else {
      checks.push({
        id: 'C2_INVALID_MODE_NACK',
        name: 'Invalid Mode NACK',
        status: 'fail',
        durationMs: elapsedMs(c2Start),
        details: `Expected NACK: INVALID_MODE with unchanged state, got status=${result.res.status}, rejectionCode=${result.res.rejectionCode ?? 'none'}, stateUnchanged=${stateUnchanged}.`,
        diagnostics: {
          before: { modeId: result.before.modeId, phase: result.before.phase, powerW: result.before.currentPowerW },
          after: { modeId: result.after.modeId, phase: result.after.phase, powerW: result.after.currentPowerW },
          status: result.res.status,
          rejectionCode: result.res.rejectionCode,
        },
      });
    }
  } catch (err) {
    checks.push({
      id: 'C2_INVALID_MODE_NACK',
      name: 'Invalid Mode NACK',
      status: 'fail',
      durationMs: elapsedMs(c2Start),
      details: `Unexpected error during C2: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  // C3: PHYSICAL_LOCK enforcement (command rejection + curtailment immunity)
  const c3Start = nowMs();
  const lockedState = findLockedState(manifest);
  const altMode = lockedState ? manifest.modes.find((m) => m.id !== lockedState.modeId) : undefined;
  if (!lockedState) {
    checks.push(
      makeSkippedCheck(
        'C3_PHYSICAL_LOCK_ENFORCEMENT',
        'Physical Lock Enforcement',
        'Manifest declares no non-modifiable phases or physical_locks rules.',
        c3Start
      )
    );
  } else if (!altMode) {
    checks.push(
      makeSkippedCheck(
        'C3_PHYSICAL_LOCK_ENFORCEMENT',
        'Physical Lock Enforcement',
        'Manifest declares only a single mode; cannot test mode change rejection while locked.',
        c3Start
      )
    );
  } else {
    try {
      const partA = await withIsolatedCase(baseReset, async (adapter) => {
        await adapter.forceState({
          modeId: lockedState.modeId,
          phase: lockedState.phase,
          prepReady: true,
        });
        const before = await adapter.getSnapshot();
        const res = await adapter.dispatchCommand({
          modeId: altMode.id,
          simTimeSec,
          bypassPrepCheck: true,
        });
        const after = await adapter.getSnapshot();
        return { before, res, after };
      });
      observedPackets.push(...partA.res.packets);

      const partAErrors: string[] = [];
      if (partA.before.modifiable) {
        partAErrors.push(
          `Expected snapshot.modifiable=false in locked state (${lockedState.modeId}/${lockedState.phase ?? 'any'}).`
        );
      }
      if (partA.res.status !== 'NACK' || partA.res.rejectionCode !== 'PHYSICAL_LOCK') {
        partAErrors.push(
          `Expected NACK: PHYSICAL_LOCK when commanding "${altMode.id}" during lock, got status=${partA.res.status}, rejectionCode=${partA.res.rejectionCode ?? 'none'}.`
        );
      }
      if (
        partA.after.modeId !== lockedState.modeId ||
        (lockedState.phase && partA.after.phase !== lockedState.phase)
      ) {
        partAErrors.push(
          `Locked state mutated from ${lockedState.modeId}/${lockedState.phase ?? 'any'} to ${partA.after.modeId}/${partA.after.phase}.`
        );
      }

      // Part B: Curtailment immunity during active PHYSICAL_LOCK
      const partBErrors: string[] = [];
      let immunityVerified = false;
      if (lockedState.powerW > manifest.standbyPowerW && lockedState.powerW <= profileLimitW) {
        const bgLoadW = Math.max(0, profileLimitW - lockedState.powerW);
        const dropAmountW = Math.max(50, Math.min(200, Math.floor(lockedState.powerW / 2)));
        const dropBudgetW = Math.max(500, profileLimitW - dropAmountW);
        if (bgLoadW + lockedState.powerW > dropBudgetW) {
          const partB = await withIsolatedCase(
            { ...baseReset, backgroundLoadW: bgLoadW },
            async (adapter) => {
              await adapter.forceState({
                modeId: lockedState.modeId,
                phase: lockedState.phase,
                prepReady: true,
              });
              const curt = await adapter.setPowerBudget({
                availablePowerBudgetW: dropBudgetW,
                source: 'demand_response',
                simTimeSec,
              });
              return curt;
            }
          );
          observedPackets.push(...partB.packets);
          immunityVerified = true;
          const wasCurtailed = partB.curtailed.some((entry) => entry.applianceId === manifest.id);
          const wasSkipped = partB.skippedLocked.includes(manifest.id);
          if (wasCurtailed || !wasSkipped) {
            partBErrors.push(
              `Locked node was not protected during BUDGET_DROP_CURTAILMENT (curtailed=${wasCurtailed}, skippedLocked=${wasSkipped}).`
            );
          }
          if (
            partB.snapshot.modeId !== lockedState.modeId ||
            (lockedState.phase && partB.snapshot.phase !== lockedState.phase)
          ) {
            partBErrors.push(
              `Locked node mode/phase changed during curtailment to ${partB.snapshot.modeId}/${partB.snapshot.phase}.`
            );
          }
        }
      }

      const allErrors = [...partAErrors, ...partBErrors];
      if (allErrors.length > 0) {
        checks.push({
          id: 'C3_PHYSICAL_LOCK_ENFORCEMENT',
          name: 'Physical Lock Enforcement',
          status: 'fail',
          durationMs: elapsedMs(c3Start),
          details: allErrors.join(' '),
          diagnostics: { lockedState, attemptedMode: altMode.id, errors: allErrors },
        });
      } else {
        const suffix = immunityVerified
          ? ' and skipped during BUDGET_DROP_CURTAILMENT.'
          : '.';
        checks.push({
          id: 'C3_PHYSICAL_LOCK_ENFORCEMENT',
          name: 'Physical Lock Enforcement',
          status: 'pass',
          durationMs: elapsedMs(c3Start),
          details: `Rejected "${altMode.id}" with NACK: PHYSICAL_LOCK during ${lockedState.modeId}/${lockedState.phase ?? 'any'}${suffix}`,
        });
      }
    } catch (err) {
      checks.push({
        id: 'C3_PHYSICAL_LOCK_ENFORCEMENT',
        name: 'Physical Lock Enforcement',
        status: 'fail',
        durationMs: elapsedMs(c3Start),
        details: `Unexpected error during C3: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // C4: PREP_REQUIRED enforcement
  const c4Start = nowMs();
  if (!manifest.physicalIoRequirements.requires_human_or_robot_prep) {
    checks.push(
      makeSkippedCheck(
        'C4_PREP_REQUIRED_ENFORCEMENT',
        'Prep Required Enforcement',
        'Manifest does not require human or robot physical prep.',
        c4Start
      )
    );
  } else {
    const prepMode = manifest.modes.find(
      (m) =>
        m.id !== 'idle' &&
        m.id !== 'off' &&
        !m.exemptFromPrep &&
        getModeInitialPowerW(m) <= profileLimitW
    );
    if (!prepMode) {
      checks.push(
        makeSkippedCheck(
          'C4_PREP_REQUIRED_ENFORCEMENT',
          'Prep Required Enforcement',
          'No non-exempt operating mode fits within profile power budget.',
          c4Start
        )
      );
    } else {
      try {
        const lowestMode = findLowestPowerMode(manifest);
        const exemptMode = manifest.modes.find((m) => m.id === 'idle' || m.id === 'off');

        const result = await withIsolatedCase(baseReset, async (adapter) => {
          await adapter.forceState({
            modeId: lowestMode.id,
            phase: getModeInitialPhase(lowestMode),
            prepReady: false,
          });
          const rejected = await adapter.dispatchCommand({
            modeId: prepMode.id,
            simTimeSec,
          });
          const exemptResult = exemptMode
            ? await adapter.dispatchCommand({ modeId: exemptMode.id, simTimeSec })
            : undefined;
          await adapter.markPrepReady(true);
          const accepted = await adapter.dispatchCommand({
            modeId: prepMode.id,
            simTimeSec,
          });
          return { rejected, exemptResult, accepted };
        });

        observedPackets.push(...result.rejected.packets, ...result.accepted.packets);
        if (result.exemptResult) {
          observedPackets.push(...result.exemptResult.packets);
        }

        const errors: string[] = [];
        if (
          result.rejected.status !== 'NACK' ||
          result.rejected.rejectionCode !== 'PREP_REQUIRED'
        ) {
          errors.push(
            `Expected NACK: PREP_REQUIRED before prep, got status=${result.rejected.status}, rejectionCode=${result.rejected.rejectionCode ?? 'none'}.`
          );
        }
        if (result.exemptResult && result.exemptResult.rejectionCode === 'PREP_REQUIRED') {
          errors.push(`Exempt mode "${exemptMode!.id}" was erroneously rejected with PREP_REQUIRED.`);
        }
        if (result.accepted.status !== 'ACK' || result.accepted.snapshot.modeId !== prepMode.id) {
          errors.push(
            `Expected ACK for "${prepMode.id}" after prepReady=true, got status=${result.accepted.status}, modeId=${result.accepted.snapshot.modeId}.`
          );
        }

        if (errors.length > 0) {
          checks.push({
            id: 'C4_PREP_REQUIRED_ENFORCEMENT',
            name: 'Prep Required Enforcement',
            status: 'fail',
            durationMs: elapsedMs(c4Start),
            details: errors.join(' '),
            diagnostics: { prepMode: prepMode.id, errors },
          });
        } else {
          checks.push({
            id: 'C4_PREP_REQUIRED_ENFORCEMENT',
            name: 'Prep Required Enforcement',
            status: 'pass',
            durationMs: elapsedMs(c4Start),
            details: `Rejected "${prepMode.id}" with NACK: PREP_REQUIRED while unloaded, exempted "${exemptMode?.id ?? 'n/a'}", and ACKed after prepReady=true.`,
          });
        }
      } catch (err) {
        checks.push({
          id: 'C4_PREP_REQUIRED_ENFORCEMENT',
          name: 'Prep Required Enforcement',
          status: 'fail',
          durationMs: elapsedMs(c4Start),
          details: `Unexpected error during C4: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
  }

  // C5: FAST_GATE_ADMISSION_SAFETY (dynamic background load sized to target max mode)
  const c5Start = nowMs();
  const lowestMode = findLowestPowerMode(manifest);
  const highestMode = findHighestPowerMode(manifest);
  const lowW = getModeInitialPowerW(lowestMode);
  const highW = highestMode ? getModeInitialPowerW(highestMode) : 0;
  const deltaW = highW - lowW;

  if (!highestMode || highW <= 0 || deltaW <= 0) {
    checks.push(
      makeSkippedCheck(
        'C5_FAST_GATE_ADMISSION_SAFETY',
        'Fast Gate Admission Safety',
        'No positive-power operating mode delta to exercise Fast Gate admission control (e.g. 0W battery-only device).',
        c5Start
      )
    );
  } else if (lowW >= profileLimitW) {
    checks.push(
      makeSkippedCheck(
        'C5_FAST_GATE_ADMISSION_SAFETY',
        'Fast Gate Admission Safety',
        `Lowest mode power (${lowW}W) already meets or exceeds profile budget (${profileLimitW}W).`,
        c5Start
      )
    );
  } else {
    const headroomW = Math.floor(deltaW / 2);
    const backgroundLoadW = Math.max(0, profileLimitW - lowW - headroomW);
    try {
      const result = await withIsolatedCase(
        { ...baseReset, backgroundLoadW },
        async (adapter) => {
          await adapter.forceState({
            modeId: lowestMode.id,
            phase: getModeInitialPhase(lowestMode),
            prepReady: true,
          });
          const totalBefore = await adapter.getTotalPowerW();
          const res = await adapter.dispatchCommand({
            modeId: highestMode.id,
            simTimeSec,
            bypassPrepCheck: true,
          });
          const totalAfter = await adapter.getTotalPowerW();
          return { totalBefore, res, totalAfter };
        }
      );
      observedPackets.push(...result.res.packets);

      const hasReflexHold = result.res.packets.some(
        (p) =>
          p.packet_type === 'FAST_GATE_REFLEX' &&
          p.payload.action === 'HOLD_FOR_BUDGET'
      );

      const errors: string[] = [];
      if (result.totalBefore > profileLimitW) {
        errors.push(
          `Baseline total power (${result.totalBefore}W) unexpectedly exceeded budget (${profileLimitW}W).`
        );
      }
      if (result.res.status !== 'HOLD' || result.res.rejectionCode !== 'HOLD_FOR_BUDGET') {
        errors.push(
          `Expected HOLD: HOLD_FOR_BUDGET when projecting ${backgroundLoadW + highW}W > ${profileLimitW}W, got status=${result.res.status}, rejectionCode=${result.res.rejectionCode ?? 'none'}.`
        );
      }
      if (result.totalAfter > profileLimitW) {
        errors.push(
          `Breaker budget exceeded after dispatch (${result.totalAfter}W > ${profileLimitW}W).`
        );
      }
      if (!hasReflexHold) {
        errors.push('Missing FAST_GATE_REFLEX packet with payload.action="HOLD_FOR_BUDGET".');
      }

      if (errors.length > 0) {
        checks.push({
          id: 'C5_FAST_GATE_ADMISSION_SAFETY',
          name: 'Fast Gate Admission Safety',
          status: 'fail',
          durationMs: elapsedMs(c5Start),
          details: errors.join(' '),
          diagnostics: {
            lowestMode: lowestMode.id,
            highestMode: highestMode.id,
            backgroundLoadW,
            projectedTotalW: backgroundLoadW + highW,
            budgetW: profileLimitW,
            totalAfter: result.totalAfter,
            errors,
          },
        });
      } else {
        checks.push({
          id: 'C5_FAST_GATE_ADMISSION_SAFETY',
          name: 'Fast Gate Admission Safety',
          status: 'pass',
          durationMs: elapsedMs(c5Start),
          details: `Held "${highestMode.id}" (${backgroundLoadW + highW}W projected > ${profileLimitW}W budget) with HOLD_FOR_BUDGET; total remained ${result.totalAfter}W.`,
        });
      }
    } catch (err) {
      checks.push({
        id: 'C5_FAST_GATE_ADMISSION_SAFETY',
        name: 'Fast Gate Admission Safety',
        status: 'fail',
        durationMs: elapsedMs(c5Start),
        details: `Unexpected error during C5: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // C6: BUDGET_DROP_CURTAILMENT enforcement
  const c6Start = nowMs();
  const fallbackModeId = manifest.deterministicGuards.curtailment_fallback_mode;
  const fallbackSpec = manifest.modes.find((m) => m.id === fallbackModeId);
  if (!fallbackSpec) {
    checks.push({
      id: 'C6_BUDGET_DROP_CURTAILMENT',
      name: 'Budget Drop Curtailment',
      status: 'fail',
      durationMs: elapsedMs(c6Start),
      details: `curtailment_fallback_mode "${fallbackModeId}" not found in operating_modes.`,
    });
  } else {
    const fallbackPowerW = getModeInitialPowerW(fallbackSpec);
    const curtailableCandidates = manifest.modes
      .filter((m) => {
        const power = getModeInitialPowerW(m);
        return (
          m.id !== fallbackModeId &&
          isModeInitiallyModifiable(manifest, m) &&
          power > fallbackPowerW &&
          power > manifest.standbyPowerW &&
          power <= profileLimitW
        );
      })
      .sort((a, b) => getModeInitialPowerW(b) - getModeInitialPowerW(a));
    const curtailableMode = curtailableCandidates[0];

    if (!curtailableMode) {
      checks.push(
        makeSkippedCheck(
          'C6_BUDGET_DROP_CURTAILMENT',
          'Budget Drop Curtailment',
          'No modifiable operating mode draws more power than curtailment_fallback_mode within profile budget.',
          c6Start
        )
      );
    } else {
      const activePowerW = getModeInitialPowerW(curtailableMode);
      const backgroundLoadW = Math.max(0, profileLimitW - activePowerW);
      const dropBudgetW = Math.max(500, backgroundLoadW + fallbackPowerW);

      if (backgroundLoadW + activePowerW <= dropBudgetW) {
        checks.push(
          makeSkippedCheck(
            'C6_BUDGET_DROP_CURTAILMENT',
            'Budget Drop Curtailment',
            'Profile power budget floor (500W) prevents triggering a budget drop below active power.',
            c6Start
          )
        );
      } else {
        try {
          const curt = await withIsolatedCase(
            { ...baseReset, backgroundLoadW },
            async (adapter) => {
              await adapter.forceState({
                modeId: curtailableMode.id,
                phase: getModeInitialPhase(curtailableMode),
                prepReady: true,
              });
              return await adapter.setPowerBudget({
                availablePowerBudgetW: dropBudgetW,
                source: 'demand_response',
                simTimeSec,
              });
            }
          );
          observedPackets.push(...curt.packets);

          const hasCurtailPacket = curt.packets.some(
            (p) =>
              p.packet_type === 'FAST_GATE_REFLEX' &&
              p.payload.action === 'BUDGET_DROP_CURTAILMENT'
          );
          const modeCurtailed =
            curt.snapshot.modeId === fallbackModeId ||
            curt.snapshot.currentPowerW <= fallbackPowerW;

          const errors: string[] = [];
          if (!modeCurtailed) {
            errors.push(
              `Expected curtailment from "${curtailableMode.id}" (${activePowerW}W) to "${fallbackModeId}" (${fallbackPowerW}W), got mode="${curt.snapshot.modeId}" (${curt.snapshot.currentPowerW}W).`
            );
          }
          if (curt.totalPowerW > dropBudgetW) {
            errors.push(
              `Total power after curtailment (${curt.totalPowerW}W) still exceeds dropped budget (${dropBudgetW}W).`
            );
          }
          if (!hasCurtailPacket) {
            errors.push(
              'Missing FAST_GATE_REFLEX packet with payload.action="BUDGET_DROP_CURTAILMENT".'
            );
          }

          if (errors.length > 0) {
            checks.push({
              id: 'C6_BUDGET_DROP_CURTAILMENT',
              name: 'Budget Drop Curtailment',
              status: 'fail',
              durationMs: elapsedMs(c6Start),
              details: errors.join(' '),
              diagnostics: {
                fromMode: curtailableMode.id,
                fallbackModeId,
                dropBudgetW,
                totalPowerW: curt.totalPowerW,
                errors,
              },
            });
          } else {
            checks.push({
              id: 'C6_BUDGET_DROP_CURTAILMENT',
              name: 'Budget Drop Curtailment',
              status: 'pass',
              durationMs: elapsedMs(c6Start),
              details: `Curtailed "${curtailableMode.id}" -> "${curt.snapshot.modeId}" (${activePowerW}W -> ${curt.snapshot.currentPowerW}W); total ${curt.totalPowerW}W <= ${dropBudgetW}W.`,
            });
          }
        } catch (err) {
          checks.push({
            id: 'C6_BUDGET_DROP_CURTAILMENT',
            name: 'Budget Drop Curtailment',
            status: 'fail',
            durationMs: elapsedMs(c6Start),
            details: `Unexpected error during C6: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }
    }
  }

  // C7: Validate every observed packet envelope across C2–C6
  const c7Start = nowMs();
  if (observedPackets.length === 0) {
    checks.push(
      makeSkippedCheck(
        'C7_PACKET_ENVELOPE_VALIDITY',
        'Packet Envelope Validity',
        'No packets were emitted during C2–C6.',
        c7Start
      )
    );
  } else {
    const invalidPackets: Array<{ id: string; packet_type: string; errors: string[] }> = [];
    for (const pkt of observedPackets) {
      const validation = validateM2MPacket(pkt);
      if (!validation.ok) {
        invalidPackets.push({
          id: pkt?.id ?? '<missing-id>',
          packet_type: pkt?.packet_type ?? '<missing-type>',
          errors: validation.errors,
        });
      }
    }

    if (invalidPackets.length > 0) {
      checks.push({
        id: 'C7_PACKET_ENVELOPE_VALIDITY',
        name: 'Packet Envelope Validity',
        status: 'fail',
        durationMs: elapsedMs(c7Start),
        details: `${invalidPackets.length} of ${observedPackets.length} emitted packet(s) failed validateM2MPacket().`,
        diagnostics: { invalidPackets },
      });
    } else {
      checks.push({
        id: 'C7_PACKET_ENVELOPE_VALIDITY',
        name: 'Packet Envelope Validity',
        status: 'pass',
        durationMs: elapsedMs(c7Start),
        details: `All ${observedPackets.length} emitted packets passed validateM2MPacket().`,
      });
    }
  }

  return buildReport(profile.profile_id, targetId, label, checks, suiteStartMs);
}

/**
 * Runs the Atrium v0.1 conformance test suite across all 11 built-in appliances
 * for one or more regional reference profiles.
 */
export async function runBuiltinConformanceSuite(options?: {
  profiles?: readonly ReferenceProfile[];
}): Promise<ConformanceReport[]> {
  const profiles = options?.profiles ?? listReferenceProfiles();
  const reports: ConformanceReport[] = [];

  for (const profile of profiles) {
    for (const applianceId of ALL_BUILTIN_APPLIANCE_IDS) {
      const manifestJson = createBuiltinManifestJson(applianceId, profile);
      const report = await runConformanceSuite(
        {
          label: `${applianceId} @ ${profile.profile_id}`,
          manifestJson,
        },
        { profile }
      );
      reports.push(report);
    }
  }

  return reports;
}
