// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import type {
  ApplianceId,
  ApplianceSnapshot,
  HomeM2MPacket,
  PROTOCOL_VERSION,
  PowerBudgetSource,
  ReferenceProfile,
  RejectionCode,
} from '@atrium-protocol/protocol';

export type ConformanceCheckId =
  | 'C1_MANIFEST_SCHEMA'
  | 'C2_INVALID_MODE_NACK'
  | 'C3_PHYSICAL_LOCK_ENFORCEMENT'
  | 'C4_PREP_REQUIRED_ENFORCEMENT'
  | 'C5_FAST_GATE_ADMISSION_SAFETY'
  | 'C6_BUDGET_DROP_CURTAILMENT'
  | 'C7_PACKET_ENVELOPE_VALIDITY';

export type ConformanceCheckStatus = 'pass' | 'fail' | 'skip';

export interface ConformanceCheckResult {
  id: ConformanceCheckId;
  name: string;
  status: ConformanceCheckStatus;
  durationMs: number;
  details: string;
  diagnostics?: Record<string, unknown>;
}

export interface ConformanceResetContext {
  profile: ReferenceProfile;
  availablePowerBudgetW: number;
  breakerHardLimitW: number;
  backgroundLoadW: number;
  simTimeSec: number;
}

export interface ConformanceCommandResult {
  status: 'ACK' | 'NACK' | 'HOLD';
  rejectionCode?: RejectionCode;
  lockCode?: string;
  requiredActions?: string[];
  excessW?: number;
  packets: HomeM2MPacket[];
  snapshot: ApplianceSnapshot;
}

export interface ConformanceCurtailmentResult {
  curtailed: Array<{
    applianceId: ApplianceId;
    priority: number;
    fromMode: string;
    toMode: string;
    freedW: number;
  }>;
  skippedLocked: ApplianceId[];
  remainingOverBudgetW: number;
  packets: HomeM2MPacket[];
  snapshot: ApplianceSnapshot;
  totalPowerW: number;
}

/**
 * Async-first black-box adapter interface for Atrium System 1 conformance testing.
 * Supports both in-process nodes and external-process bridges (e.g., embedded C harnesses).
 * Every method may return either a synchronous value or a Promise.
 */
export interface ConformanceNodeAdapter {
  getManifestJson(): Promise<unknown> | unknown;
  reset(context: ConformanceResetContext): Promise<void> | void;
  getSnapshot(): Promise<ApplianceSnapshot> | ApplianceSnapshot;
  getTotalPowerW(): Promise<number> | number;
  forceState(params: {
    modeId?: string;
    phase?: string;
    prepReady?: boolean;
  }): Promise<void> | void;
  markPrepReady(ready: boolean): Promise<void> | void;
  dispatchCommand(params: {
    modeId: string;
    simTimeSec: number;
    bypassPrepCheck?: boolean;
  }): Promise<ConformanceCommandResult> | ConformanceCommandResult;
  setPowerBudget(params: {
    availablePowerBudgetW: number;
    source: PowerBudgetSource;
    simTimeSec: number;
  }): Promise<ConformanceCurtailmentResult> | ConformanceCurtailmentResult;
  dispose?(): Promise<void> | void;
}

export type ConformanceTarget =
  | {
      label?: string;
      manifestJson: unknown;
      adapter?: never;
      createAdapter?: never;
    }
  | {
      label?: string;
      adapter: ConformanceNodeAdapter;
      manifestJson?: never;
      createAdapter?: never;
    }
  | {
      label?: string;
      createAdapter: () => Promise<ConformanceNodeAdapter> | ConformanceNodeAdapter;
      manifestJson?: never;
      adapter?: never;
    };

export interface ConformanceRunOptions {
  profile?: ReferenceProfile;
  profileId?: string;
  simTimeSec?: number;
}

export interface ConformanceReport {
  specVersion: typeof PROTOCOL_VERSION;
  profileId: string;
  targetId: string;
  label: string;
  passed: boolean;
  counts: {
    pass: number;
    fail: number;
    skip: number;
  };
  durationMs: number;
  checks: ConformanceCheckResult[];
}
