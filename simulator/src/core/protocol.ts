// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

export const PROTOCOL_VERSION = 'atrium/v0.1' as const;
export const SDK_VERSION = '2.2.0-edge' as const;

export type RoomId = 'living' | 'kitchen' | 'laundry' | 'hallway';

export type PhaseAApplianceId =
  | 'butler-dock-01'
  | 'rice-cooker-01'
  | 'oven-01'
  | 'ac-01';

export type PhaseBApplianceId =
  | 'washer-01'
  | 'fridge-01'
  | 'robo-vac-01'
  | 'kettle-01'
  | 'water-heater-01'
  | 'tv-01'
  | 'lighting-all';

export type BuiltinApplianceId = PhaseAApplianceId | PhaseBApplianceId;

export type ApplianceId = BuiltinApplianceId | (string & {});

export type OutputLocale = 'en' | 'ja';

export type ImplementationMode = 'native_sdk' | 'matter_proxy';

export type PowerBudgetSource =
  | 'static_contract'
  | 'dynamic_solar_battery'
  | 'demand_response'
  | 'tariff_cap';

export type SensingSource =
  | 'vision_camera'
  | 'weight_sensor'
  | 'rfid'
  | 'purchase_history'
  | 'multimodal';

export function normalizeSensingSource(raw: string): SensingSource {
  const key = raw.trim().toLowerCase();
  if (key === 'vision_ai' || key === 'vision_camera' || key === 'camera') return 'vision_camera';
  if (key === 'weight' || key === 'weight_sensor' || key === 'load_cell') return 'weight_sensor';
  if (key === 'rfid' || key === 'smart_tag') return 'rfid';
  if (key === 'purchase_sync' || key === 'purchase_history' || key === 'receipt') return 'purchase_history';
  return 'multimodal';
}

export interface InventoryItem {
  item_id: string;
  name: string;
  amount: string;
  expiry_days: number;
  zone: 'switch_room' | 'veg_room' | 'main_room' | 'freezer';
  sensing_source: SensingSource;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface FloorObstacle {
  id: string;
  room: RoomId;
  pos: Point2D;
  kind: 'charging_cable' | 'clutter';
  cleared: boolean;
}

export interface PowerBudgetState {
  breakerHardLimitW: number;
  availablePowerBudgetW: number;
  cautionThresholdRatio: number;
  source: PowerBudgetSource;
  updatedAtSimTime: string;
}

export interface ReferenceProfile {
  schema_version: string;
  profile_id: string;
  name: string;
  description: string;
  region: string;
  locale: string;
  grid: {
    nominal_voltage_v: number;
    frequency_hz: string;
    main_breaker_amperes: number;
  };
  power_budget: {
    breaker_hard_limit_w: number;
    available_power_budget_w: number;
    caution_threshold_ratio: number;
    source: PowerBudgetSource;
  };
  billing: {
    currency: string;
    default_tariff_per_kwh: number;
  };
}

export type PacketType =
  | 'SDK_MANIFEST'
  | 'STATE_BROADCAST'
  | 'FAST_GATE_REFLEX'
  | 'ORCHESTRATION_COMMAND'
  | 'SDK_RESPONSE';

export type RejectionCode =
  | 'HOLD_FOR_BUDGET'
  | 'BUDGET_DROP_CURTAILMENT'
  | 'PHYSICAL_LOCK'
  | 'PREP_REQUIRED'
  | 'INVALID_MODE';

export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

export interface OperatingPhaseSpec {
  phase: string;
  duration_min: number;
  power_w: number;
  modifiable: boolean;
  cancellable: boolean;
  lock_code?: string;
}

export interface PhysicalIoRequirements {
  requires_human_or_robot_prep: boolean;
  prep_duration_min?: number;
  prep_actions?: string[];
  post_completion_actions?: string[];
  notes: string;
}

export interface DeterministicGuardRule {
  when_phase_in?: string[];
  when_mode_is?: string;
  reject_commands: string[];
  response_status: 'NACK';
  error_code: 'PHYSICAL_LOCK';
  reason: string;
}

export interface DeterministicGuards {
  fast_gate_enabled: boolean;
  breaker_hard_limit_w: number;
  curtailment_priority: number;
  curtailment_fallback_mode: string;
  physical_locks: DeterministicGuardRule[];
}

export interface ApplianceModeSpec {
  id: string;
  label: string;
  powerW: number;
  avgPowerW?: number;
  durationMin: number;
  estimatedEnergyWh?: number;
  estimatedCost?: number;
  noiseDb?: number;
  description: string;
  phases?: OperatingPhaseSpec[];
  post_transition_mode?: string;
  exemptFromPrep?: boolean;
}

export interface ApplianceManifest {
  id: ApplianceId;
  uri: `sdk://appliance/${ApplianceId}`;
  name: string;
  shortName: string;
  tier: 1 | 2;
  room: RoomId;
  category: string;
  implementationMode: ImplementationMode;
  referenceClass: string;
  referenceModel: string;
  ratedVoltageV: number;
  ratedFrequencyHz: string;
  maxRatedPowerW: number;
  standbyPowerW: number;
  edgeReflexLatencyMs: number;
  physicalIoRequirements: PhysicalIoRequirements;
  deterministicGuards: DeterministicGuards;
  telemetrySchema: Record<string, unknown>;
  modes: ApplianceModeSpec[];
  defaultModeId: string;
}

export interface ApplianceSensors {
  // Rice cooker
  rice_amount_go?: number;
  inner_pot_temp_c?: number;
  internal_pressure_atm?: number;
  // Oven
  chamber_temp_c?: number;
  reserved_menu?: string | null;
  // AC
  room_temp_c?: number;
  target_temp_c?: number;
  outdoor_temp_c?: number;
  thermal_buffer_available?: boolean;
  // Robot charging dock
  docked_robot_soc_pct?: number;
  charging_kw_capability?: number;
  robot_docked?: boolean;
  // Reserved Phase B sensors
  turbidity?: 'normal' | 'heavy_mud_sebum';
  load_kg?: number;
  zone_mode?: 'chilled_0c' | 'partial_minus_3c';
  inventory?: InventoryItem[];
  current_room?: RoomId | 'dock';
  uncleaned_rooms?: RoomId[];
  battery_pct?: number;
  water_temp_c?: number;
  target_water_temp_c?: number;
  bath_target_time?: string;
  bath_temp_c?: number;
}

export interface ApplianceSnapshot {
  id: ApplianceId;
  uri: `sdk://appliance/${ApplianceId}`;
  name: string;
  shortName: string;
  tier: 1 | 2;
  room: RoomId;
  category: string;
  implementationMode: ImplementationMode;
  modeId: string;
  modeLabel: string;
  phase: string;
  phaseIndex: number;
  phaseProgressPct: number;
  currentPowerW: number;
  noiseDb: number;
  remainingSec: number;
  remainingMin: number;
  totalDurationMin: number;
  modifiable: boolean;
  cancellable: boolean;
  prepReady: boolean;
  requiresPrep: boolean;
  lockedReason?: string;
  lockCode?: string;
  holdReason?: string;
  curtailedFromMode?: string;
  isOn: boolean;
  sensors: ApplianceSensors;
}

export interface HomeM2MPacket {
  id: string;
  tier: 'system1' | 'system2';
  latencyMs: number;
  protocol: typeof PROTOCOL_VERSION;
  simTimeSec: number;
  simTime: string;
  timestamp: number;
  packet_type: PacketType;
  sender: string;
  receiver: string;
  applianceId?: ApplianceId;
  severity: 'info' | 'success' | 'warning' | 'danger';
  summaryKey?: string;
  summary: string;
  payload: Record<string, unknown>;
}

export type RobotHandsState = 'free' | 'moving' | 'manipulating' | 'charging';

export type RobotTaskType =
  | 'prep_appliance'
  | 'post_appliance'
  | 'clear_obstacle'
  | 'charge_at_dock'
  | 'household_chore';

export interface RobotTask {
  id: string;
  type: RobotTaskType;
  targetRoom: RoomId;
  targetPos: Point2D;
  targetApplianceId?: ApplianceId;
  targetObstacleId?: string;
  durationSec: number;
  remainingSec: number;
  priority: 'normal' | 'high';
  description: string;
  status: 'queued' | 'walking' | 'executing' | 'completed';
  startedAtSec?: number;
  completedAtSec?: number;
}

export interface RobotAvailabilitySummary {
  isBusy: boolean;
  handsState: RobotHandsState;
  currentRoom: RoomId;
  batterySocPct: number;
  isDocked: boolean;
  estimatedFreeInMin: number;
  activeTask: RobotTask | null;
  queueLength: number;
}

export interface RobotState {
  pos: Point2D;
  currentRoom: RoomId;
  waypoints: Point2D[];
  handsState: RobotHandsState;
  batterySocPct: number;
  isDocked: boolean;
  activeTask: RobotTask | null;
  taskQueue: RobotTask[];
  completedTasksCount: number;
}

export interface VacuumState {
  pos: Point2D;
  currentRoom: RoomId | 'dock';
  waypoints: Point2D[];
  uncleanedRooms: RoomId[];
  avoidedObstacleIds: string[];
  modeId: string;
  phase: string;
  batterySocPct: number;
  activeRoomTarget: RoomId | null;
}

export interface EventWatchRule {
  id: string;
  watchApplianceId: ApplianceId | 'butler-robot';
  conditionEvent: string;
  goalDescription: string;
  followUpCommand?: {
    targetId: ApplianceId;
    mode: string;
    reason: string;
    durationMin?: number;
    revertToPreviousMode?: boolean;
  };
  followUpRobotTask?: {
    type: RobotTaskType;
    targetRoom: RoomId;
    targetApplianceId?: ApplianceId;
    durationMin: number;
    description: string;
    priority?: 'normal' | 'high';
  };
  createdAtSec: number;
  oneShot: boolean;
}

export interface MealPlanItem {
  day: string;
  menu: string;
  ingredients: string[];
  status: 'scheduled' | 'modified' | 'cancelled' | 'completed';
}

export interface HouseholdMcpState {
  budget: {
    monthlyLimit: number;
    currentSpent: number;
    dailyTarget: number;
    todaySpent: number;
    savingPriority: boolean;
    currency: string;
    note?: string;
  };
  schedule: {
    expectedReturnTime: string;
    presenceStatus: 'out' | 'home_relaxed' | 'online_meeting' | 'guests_coming';
    bathPreferredTime: string;
    hasGuests: boolean;
  };
  inventory: InventoryItem[];
  mealPlan: MealPlanItem[];
  eventWatches: EventWatchRule[];
}

export type TimelineEventMarker =
  | 'FAST_GATE'
  | 'CURTAILMENT'
  | 'PHYSICAL_LOCK'
  | 'PREP_REQUIRED';

export interface TimelineSample {
  simTimeSec: number;
  simTime: string;
  totalW: number;
  limitW: number;
  byApplianceW: Partial<Record<ApplianceId, number>>;
  eventMarker?: TimelineEventMarker;
}

export type GanttSegmentKind =
  | 'active'
  | 'locked'
  | 'curtailed'
  | 'robot_move'
  | 'robot_work'
  | 'robot_charge';

export interface GanttSegment {
  id: string;
  laneId: ApplianceId | 'butler-robot';
  startSec: number;
  endSec: number;
  label: string;
  phase: string;
  powerW: number;
  locked: boolean;
  kind: GanttSegmentKind;
}

export interface System2ToolCallLog {
  turn: number;
  toolName: string;
  args: Record<string, unknown>;
  result: unknown;
  latencyMs: number;
}

export interface System2TurnLog {
  turn: number;
  thoughtText: string;
  toolCalls: System2ToolCallLog[];
  latencyMs: number;
  thoughtsTokenCount?: number;
}

export interface System2Trace {
  id: string;
  trigger: string;
  simTimeSec: number;
  simTime: string;
  engine: 'local' | 'gemini';
  modelLabel?: string;
  summary: string;
  thoughtText: string;
  toolCalls: System2ToolCallLog[];
  turns: System2TurnLog[];
  latencyMs: number;
  thoughtsTokenCount?: number;
  ownerReply: string | null;
  fallbackFromGemini?: boolean;
  errorCode?: string;
  errorMessage?: string;
}

export interface System2TriggerContext {
  triggerType: 'owner_utterance' | 'bus_event' | 'chaos_event';
  description: string;
  ownerUtterance?: string;
  sourceEvent?: HomeM2MPacket;
  simTimeSec: number;
  simTime: string;
  locale?: OutputLocale;
}

export type SimSpeedMultiplier = 0.25 | 1 | 5 | 15 | 60;

export function formatSimTime(totalSeconds: number): string {
  const normalized = ((Math.floor(totalSeconds) % 86400) + 86400) % 86400;
  const hours = Math.floor(normalized / 3600);
  const minutes = Math.floor((normalized % 3600) / 60);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function formatSimClockWithSeconds(totalSeconds: number): string {
  const normalized = ((Math.floor(totalSeconds) % 86400) + 86400) % 86400;
  const hours = Math.floor(normalized / 3600);
  const minutes = Math.floor((normalized % 3600) / 60);
  const seconds = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

let idCounter = 0;
export function nextCoreId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}
