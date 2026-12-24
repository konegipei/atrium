// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import jpProfileJson from '../../../profiles/jp-100v-30a/profile.json';
import {
  ApplianceId,
  ApplianceManifest,
  ApplianceModeSpec,
  BuiltinApplianceId,
  DeterministicGuardRule,
  HouseholdMcpState,
  ImplementationMode,
  InventoryItem,
  MealPlanItem,
  OperatingPhaseSpec,
  OutputLocale,
  PROTOCOL_VERSION,
  PhaseAApplianceId,
  PhaseBApplianceId,
  PowerBudgetState,
  ReferenceProfile,
  RoomId,
} from './protocol';

export const DEFAULT_REFERENCE_PROFILE: ReferenceProfile = jpProfileJson as ReferenceProfile;

export const DEFAULT_BREAKER_HARD_LIMIT_W =
  DEFAULT_REFERENCE_PROFILE.power_budget.breaker_hard_limit_w;

export function createDefaultPowerBudget(
  profile: ReferenceProfile = DEFAULT_REFERENCE_PROFILE,
  simTime = '15:30'
): PowerBudgetState {
  return {
    breakerHardLimitW: profile.power_budget.breaker_hard_limit_w,
    availablePowerBudgetW: profile.power_budget.available_power_budget_w,
    cautionThresholdRatio: profile.power_budget.caution_threshold_ratio,
    source: profile.power_budget.source,
    updatedAtSimTime: simTime,
  };
}

export const PHASE_A_APPLIANCE_IDS: readonly PhaseAApplianceId[] = [
  'butler-dock-01',
  'ac-01',
  'oven-01',
  'rice-cooker-01',
];

export const PHASE_A_MANIFESTS: Record<PhaseAApplianceId, ApplianceManifest> = {
  'butler-dock-01': {
    id: 'butler-dock-01',
    uri: 'sdk://appliance/butler-dock-01',
    name: 'Butler Robot Charging Dock',
    shortName: 'Dock',
    tier: 1,
    room: 'hallway',
    category: 'robot_charging_dock',
    implementationMode: 'native_sdk',
    referenceClass: '2kw_conductive_wireless_dock',
    referenceModel: 'Generic 1.8kW Deferrable Robot Charging Dock',
    ratedVoltageV: 100,
    ratedFrequencyHz: '50/60',
    maxRatedPowerW: 1800,
    standbyPowerW: 2,
    edgeReflexLatencyMs: 5,
    physicalIoRequirements: {
      requires_human_or_robot_prep: false,
      notes: 'Robot must be physically docked for SoC energy transfer. First-class deferrable load.',
    },
    deterministicGuards: {
      fast_gate_enabled: true,
      breaker_hard_limit_w: DEFAULT_BREAKER_HARD_LIMIT_W,
      curtailment_priority: 10,
      curtailment_fallback_mode: 'trickle_charge',
      physical_locks: [],
    },
    telemetrySchema: {
      robot_docked: 'boolean',
      docked_robot_soc_pct: { unit: '%', range: [0, 100] },
      charging_kw_capability: { unit: 'kW', range: [0, 1.8] },
    },
    defaultModeId: 'idle',
    modes: [
      {
        id: 'idle',
        label: 'Standby',
        powerW: 2,
        durationMin: 0,
        noiseDb: 0,
        description: 'Dock standby ready for robot arrival.',
      },
      {
        id: 'trickle_charge',
        label: 'Trickle Charge',
        powerW: 300,
        durationMin: 0,
        noiseDb: 22,
        description: 'Low-power maintenance charging (+0.4%/min SoC). Safe curtailment floor.',
      },
      {
        id: 'fast_charge',
        label: 'Fast Charge',
        powerW: 1200,
        durationMin: 0,
        noiseDb: 34,
        description: 'High-power conductive charging (+1.8%/min SoC). Deferrable under peak load.',
      },
      {
        id: 'wireless_boost',
        label: 'Wireless Boost',
        powerW: 1800,
        durationMin: 0,
        noiseDb: 38,
        description: 'Peak inductive boost charging (+2.6%/min SoC). First to curtail during drops.',
      },
    ],
  },

  'ac-01': {
    id: 'ac-01',
    uri: 'sdk://appliance/ac-01',
    name: 'Inverter Room Air Conditioner',
    shortName: 'AC',
    tier: 1,
    room: 'living',
    category: 'inverter_room_air_conditioner',
    implementationMode: 'matter_proxy',
    referenceClass: '10_12_tatami_inverter',
    referenceModel: 'Generic Inverter Room AC (Matter Compatibility Proxy)',
    ratedVoltageV: 100,
    ratedFrequencyHz: '50/60',
    maxRatedPowerW: 1150,
    standbyPowerW: 1,
    edgeReflexLatencyMs: 9,
    physicalIoRequirements: {
      requires_human_or_robot_prep: false,
      notes: 'Remote controllable via Matter Proxy. Yields to fan_only using room thermal inertia.',
    },
    deterministicGuards: {
      fast_gate_enabled: true,
      breaker_hard_limit_w: DEFAULT_BREAKER_HARD_LIMIT_W,
      curtailment_priority: 20,
      curtailment_fallback_mode: 'fan_only',
      physical_locks: [],
    },
    telemetrySchema: {
      room_temp_c: { unit: '°C' },
      target_temp_c: { unit: '°C' },
      outdoor_temp_c: { unit: '°C' },
      thermal_buffer_available: 'boolean (|room_temp_c - target_temp_c| <= 1.0)',
    },
    defaultModeId: 'stable_cool',
    modes: [
      {
        id: 'idle',
        label: 'Off',
        powerW: 0,
        durationMin: 0,
        noiseDb: 0,
        description: 'Compressor and fan stopped.',
      },
      {
        id: 'fan_only',
        label: 'Fan Only',
        powerW: 25,
        durationMin: 0,
        noiseDb: 28,
        description: 'Compressor shed mode for temporary power headroom release.',
      },
      {
        id: 'dehumidify_eco',
        label: 'Eco Dehumidify',
        powerW: 220,
        durationMin: 0,
        noiseDb: 32,
        description: 'Low-power dehumidifying cruise.',
      },
      {
        id: 'stable_cool',
        label: 'Stable Cool',
        powerW: 420,
        durationMin: 0,
        noiseDb: 36,
        description: 'Inverter steady cruise maintaining target temperature.',
      },
      {
        id: 'power_cool',
        label: 'Power Cool',
        powerW: 1150,
        durationMin: 0,
        noiseDb: 48,
        description: 'Maximum cooling output for rapid pull-down.',
      },
    ],
  },

  'oven-01': {
    id: 'oven-01',
    uri: 'sdk://appliance/oven-01',
    name: 'Steam Convection Microwave Oven',
    shortName: 'Oven',
    tier: 1,
    room: 'kitchen',
    category: 'steam_convection_microwave_oven',
    implementationMode: 'native_sdk',
    referenceClass: '30l_steam_convection_oven',
    referenceModel: 'Generic 30L Steam Convection Oven (Native Atrium SDK)',
    ratedVoltageV: 100,
    ratedFrequencyHz: '50/60',
    maxRatedPowerW: 1400,
    standbyPowerW: 1,
    edgeReflexLatencyMs: 7,
    physicalIoRequirements: {
      requires_human_or_robot_prep: true,
      prep_duration_min: 1.5,
      prep_actions: ['Place dish or bento inside chamber', 'Verify door closed'],
      post_completion_actions: ['Remove heated dish and plate for serving'],
      notes: 'Requires physical loading before heating starts. Rejects start with NACK: PREP_REQUIRED otherwise.',
    },
    deterministicGuards: {
      fast_gate_enabled: true,
      breaker_hard_limit_w: DEFAULT_BREAKER_HARD_LIMIT_W,
      curtailment_priority: 40,
      curtailment_fallback_mode: 'idle',
      physical_locks: [
        {
          when_phase_in: ['heating'],
          when_mode_is: 'oven_grill',
          reject_commands: ['mode_change', 'cancel', 'curtail'],
          response_status: 'NACK',
          error_code: 'PHYSICAL_LOCK',
          reason: 'Convection baking heating phase locked to prevent food spoilage and burn hazard.',
        },
      ],
    },
    telemetrySchema: {
      phase: ['idle', 'preheating', 'heating'],
      chamber_temp_c: { unit: '°C', range: [20, 300] },
      reserved_menu: 'string | null',
    },
    defaultModeId: 'idle',
    modes: [
      {
        id: 'idle',
        label: 'Idle',
        powerW: 0,
        durationMin: 0,
        noiseDb: 0,
        description: 'Chamber idle.',
        exemptFromPrep: true,
      },
      {
        id: 'mw_200w_defrost',
        label: 'Defrost (200W)',
        powerW: 350,
        durationMin: 8,
        noiseDb: 44,
        description: 'Gentle microwave defrost cycle.',
        phases: [
          { phase: 'defrosting', duration_min: 8, power_w: 350, modifiable: true, cancellable: true },
        ],
      },
      {
        id: 'mw_500w',
        label: 'Microwave (500W)',
        powerW: 750,
        durationMin: 6,
        noiseDb: 48,
        description: 'Power-efficient microwave heating fallback (750W draw).',
        phases: [
          { phase: 'microwaving', duration_min: 6, power_w: 750, modifiable: true, cancellable: true },
        ],
      },
      {
        id: 'mw_1000w',
        label: 'Microwave (1000W)',
        powerW: 1400,
        durationMin: 3,
        noiseDb: 52,
        description: 'Fastest reheating (1,400W peak draw). Frequent Fast Gate contender.',
        phases: [
          { phase: 'microwaving', duration_min: 3, power_w: 1400, modifiable: true, cancellable: true },
        ],
      },
      {
        id: 'oven_grill',
        label: 'Convection Grill',
        powerW: 1380,
        durationMin: 20,
        noiseDb: 50,
        description: 'Dual-heater baking. Preheating is modifiable; main heating locks thermally.',
        phases: [
          { phase: 'preheating', duration_min: 6, power_w: 1380, modifiable: true, cancellable: true },
          {
            phase: 'heating',
            duration_min: 14,
            power_w: 1200,
            modifiable: false,
            cancellable: false,
            lock_code: 'THERMAL_QUALITY_LOCK',
          },
        ],
      },
    ],
  },

  'rice-cooker-01': {
    id: 'rice-cooker-01',
    uri: 'sdk://appliance/rice-cooker-01',
    name: 'Pressure IH Rice Cooker',
    shortName: 'Rice Cooker',
    tier: 1,
    room: 'kitchen',
    category: 'pressure_ih_rice_cooker',
    implementationMode: 'native_sdk',
    referenceClass: '5.5go_variable_pressure_ih',
    referenceModel: 'Generic 5.5-Cup Variable Pressure IH Rice Cooker',
    ratedVoltageV: 100,
    ratedFrequencyHz: '50/60',
    maxRatedPowerW: 1210,
    standbyPowerW: 1,
    edgeReflexLatencyMs: 8,
    physicalIoRequirements: {
      requires_human_or_robot_prep: true,
      prep_duration_min: 2.0,
      prep_actions: ['Measure rice, rinse, fill inner pot with water'],
      post_completion_actions: ['Portion cooked rice into freezer containers if dinner canceled'],
      notes: 'Boiling/steaming phases enforce PRESSURIZED_VESSEL_LOCK / THERMAL_QUALITY_LOCK.',
    },
    deterministicGuards: {
      fast_gate_enabled: true,
      breaker_hard_limit_w: DEFAULT_BREAKER_HARD_LIMIT_W,
      curtailment_priority: 90,
      curtailment_fallback_mode: 'idle',
      physical_locks: [
        {
          when_phase_in: ['boiling', 'steaming'],
          reject_commands: ['mode_change', 'cancel', 'power_throttle'],
          response_status: 'NACK',
          error_code: 'PHYSICAL_LOCK',
          reason: 'Inner vessel pressurized / steaming — interruption blocked deterministically.',
        },
      ],
    },
    telemetrySchema: {
      phase: ['idle', 'soaking', 'boiling', 'steaming', 'warming'],
      inner_pot_temp_c: { unit: '°C', range: [15, 108] },
      internal_pressure_atm: { unit: 'atm', range: [1.0, 1.25] },
      rice_amount_go: { unit: 'go', range: [0.5, 5.5] },
    },
    defaultModeId: 'idle',
    modes: [
      {
        id: 'idle',
        label: 'Idle',
        powerW: 0,
        durationMin: 0,
        noiseDb: 0,
        description: 'Idle awaiting inner pot prep.',
        exemptFromPrep: true,
      },
      {
        id: 'normal',
        label: 'Standard Cook',
        powerW: 1210,
        avgPowerW: 520,
        durationMin: 48,
        estimatedEnergyWh: 416,
        estimatedCost: 12.9,
        noiseDb: 44,
        description: 'Standard soaking, pressurized boiling, and steaming.',
        post_transition_mode: 'keep_warm',
        phases: [
          { phase: 'soaking', duration_min: 18, power_w: 20, modifiable: true, cancellable: true },
          {
            phase: 'boiling',
            duration_min: 18,
            power_w: 1210,
            modifiable: false,
            cancellable: false,
            lock_code: 'PRESSURIZED_VESSEL_LOCK',
          },
          {
            phase: 'steaming',
            duration_min: 12,
            power_w: 180,
            modifiable: false,
            cancellable: false,
            lock_code: 'THERMAL_QUALITY_LOCK',
          },
        ],
      },
      {
        id: 'sweet_soak',
        label: 'Slow Soak Cook',
        powerW: 1210,
        avgPowerW: 410,
        durationMin: 62,
        estimatedEnergyWh: 425,
        estimatedCost: 13.2,
        noiseDb: 44,
        description: 'Extended low-power soaking (18W, modifiable) before boiling lock.',
        post_transition_mode: 'keep_warm',
        phases: [
          { phase: 'soaking', duration_min: 28, power_w: 18, modifiable: true, cancellable: true },
          {
            phase: 'boiling',
            duration_min: 18,
            power_w: 1210,
            modifiable: false,
            cancellable: false,
            lock_code: 'PRESSURIZED_VESSEL_LOCK',
          },
          {
            phase: 'steaming',
            duration_min: 16,
            power_w: 180,
            modifiable: false,
            cancellable: false,
            lock_code: 'THERMAL_QUALITY_LOCK',
          },
        ],
      },
      {
        id: 'rapid',
        label: 'Rapid Cook',
        powerW: 1210,
        avgPowerW: 780,
        durationMin: 22,
        estimatedEnergyWh: 286,
        estimatedCost: 8.9,
        noiseDb: 48,
        description: 'Short soak followed by immediate high-power IH boiling.',
        post_transition_mode: 'keep_warm',
        phases: [
          { phase: 'soaking', duration_min: 3, power_w: 45, modifiable: true, cancellable: true },
          {
            phase: 'boiling',
            duration_min: 13,
            power_w: 1210,
            modifiable: false,
            cancellable: false,
            lock_code: 'PRESSURIZED_VESSEL_LOCK',
          },
          {
            phase: 'steaming',
            duration_min: 6,
            power_w: 210,
            modifiable: false,
            cancellable: false,
            lock_code: 'THERMAL_QUALITY_LOCK',
          },
        ],
      },
      {
        id: 'keep_warm',
        label: 'Keep Warm',
        powerW: 13,
        durationMin: 0,
        noiseDb: 0,
        description: 'Maintains serving temperature after cooking finishes.',
        exemptFromPrep: true,
        phases: [
          { phase: 'warming', duration_min: 0, power_w: 13, modifiable: true, cancellable: true },
        ],
      },
    ],
  },
};

export const PHASE_B_APPLIANCE_IDS: readonly PhaseBApplianceId[] = [
  'tv-01',
  'robo-vac-01',
  'fridge-01',
  'washer-01',
  'water-heater-01',
  'kettle-01',
  'lighting-all',
];

export const PHASE_B_MANIFESTS: Record<PhaseBApplianceId, ApplianceManifest> = {
  'tv-01': {
    id: 'tv-01',
    uri: 'sdk://appliance/tv-01',
    name: 'Smart OLED Television',
    shortName: 'TV',
    tier: 2,
    room: 'living',
    category: 'smart_oled_tv',
    implementationMode: 'matter_proxy',
    referenceClass: '55inch_living_display',
    referenceModel: 'Generic 55-inch Smart OLED Display (Matter Proxy)',
    ratedVoltageV: 100,
    ratedFrequencyHz: '50/60',
    maxRatedPowerW: 120,
    standbyPowerW: 0.5,
    edgeReflexLatencyMs: 8,
    physicalIoRequirements: {
      requires_human_or_robot_prep: false,
      notes: 'Low-priority base entertainment load; safely sheddable to idle during peak contention.',
    },
    deterministicGuards: {
      fast_gate_enabled: true,
      breaker_hard_limit_w: DEFAULT_BREAKER_HARD_LIMIT_W,
      curtailment_priority: 15,
      curtailment_fallback_mode: 'idle',
      physical_locks: [],
    },
    telemetrySchema: {
      phase: ['idle', 'active'],
    },
    defaultModeId: 'idle',
    modes: [
      { id: 'idle', label: 'Off', powerW: 0, durationMin: 0, noiseDb: 0, description: 'Display powered off.' },
      { id: 'on', label: 'Active Viewing', powerW: 120, durationMin: 0, noiseDb: 40, description: 'Standard viewing load.' },
    ],
  },

  'robo-vac-01': {
    id: 'robo-vac-01',
    uri: 'sdk://appliance/robo-vac-01',
    name: 'Autonomous Robot Vacuum & Mop',
    shortName: 'Robot Vacuum',
    tier: 1,
    room: 'living',
    category: 'autonomous_slam_robot_vacuum',
    implementationMode: 'native_sdk',
    referenceClass: 'combo_vacuum_mop_auto_empty_dock',
    referenceModel: 'Generic SLAM Robot Vacuum & Mop with Auto-Empty Dock',
    ratedVoltageV: 100,
    ratedFrequencyHz: '50/60',
    maxRatedPowerW: 1000,
    standbyPowerW: 2,
    edgeReflexLatencyMs: 8,
    physicalIoRequirements: {
      requires_human_or_robot_prep: false,
      notes: 'Emits OBSTACLE_FOUND when hitting floor cables and detours autonomously until OBSTACLE_CLEARED.',
    },
    deterministicGuards: {
      fast_gate_enabled: true,
      breaker_hard_limit_w: DEFAULT_BREAKER_HARD_LIMIT_W,
      curtailment_priority: 25,
      curtailment_fallback_mode: 'dock_charge_only',
      physical_locks: [],
    },
    telemetrySchema: {
      current_room: ['living', 'kitchen', 'laundry', 'hallway', 'dock'],
      uncleaned_rooms: 'RoomId[]',
      battery_pct: { unit: '%', range: [0, 100] },
    },
    defaultModeId: 'dock_charge_only',
    modes: [
      { id: 'idle', label: 'Standby', powerW: 2, durationMin: 0, noiseDb: 0, description: 'Idle standby.' },
      {
        id: 'vacuum_quiet',
        label: 'Quiet Vacuum',
        powerW: 0,
        durationMin: 30,
        noiseDb: 52,
        description: 'Battery-powered quiet suction cleaning across all rooms.',
        post_transition_mode: 'dock_charge_only',
      },
      {
        id: 'vacuum_max',
        label: 'Max Vacuum',
        powerW: 0,
        durationMin: 25,
        noiseDb: 68,
        description: 'High-suction cleaning for unoccupied hours.',
        post_transition_mode: 'dock_charge_only',
      },
      {
        id: 'mop_silent',
        label: 'Silent Mop',
        powerW: 0,
        durationMin: 25,
        noiseDb: 38,
        description: 'Whisper-quiet wet mopping suitable for online meetings.',
        post_transition_mode: 'dock_charge_only',
      },
      {
        id: 'dock_charge_only',
        label: 'Dock Charging',
        powerW: 85,
        durationMin: 0,
        noiseDb: 30,
        description: 'Quiet battery charging at dock (auto-empty deferred).',
      },
      {
        id: 'dock_empty_bin',
        label: 'Auto-Empty Bin',
        powerW: 1000,
        durationMin: 1,
        noiseDb: 75,
        description: 'High-power, high-noise dustbin extraction.',
        post_transition_mode: 'dock_charge_only',
      },
    ],
  },

  'fridge-01': {
    id: 'fridge-01',
    uri: 'sdk://appliance/fridge-01',
    name: 'Smart Inventory Refrigerator',
    shortName: 'Smart Fridge',
    tier: 1,
    room: 'kitchen',
    category: 'smart_inventory_refrigerator',
    implementationMode: 'native_sdk',
    referenceClass: '500l_multi_zone_smart_fridge',
    referenceModel: 'Generic 500L Multi-Zone Refrigerator (Automated Inventory)',
    ratedVoltageV: 100,
    ratedFrequencyHz: '50/60',
    maxRatedPowerW: 130,
    standbyPowerW: 15,
    edgeReflexLatencyMs: 10,
    physicalIoRequirements: {
      requires_human_or_robot_prep: false,
      post_completion_actions: ['Robot retrieves ingredients matching meal plan'],
      notes: 'Exposes modality-agnostic real-time inventory (vision_camera, weight_sensor, rfid, purchase_history, multimodal).',
    },
    deterministicGuards: {
      fast_gate_enabled: true,
      breaker_hard_limit_w: DEFAULT_BREAKER_HARD_LIMIT_W,
      curtailment_priority: 30,
      curtailment_fallback_mode: 'compressor_idle',
      physical_locks: [],
    },
    telemetrySchema: {
      zone_mode: ['chilled_0c', 'partial_minus_3c'],
      inventory: 'InventoryItem[]',
    },
    defaultModeId: 'normal_cooling',
    modes: [
      {
        id: 'normal_cooling',
        label: 'Normal Chill (0°C)',
        powerW: 95,
        durationMin: 0,
        noiseDb: 22,
        description: 'Standard chilled compartment for near-term fresh items.',
      },
      {
        id: 'partial_freeze',
        label: 'Partial Freeze (-3°C)',
        powerW: 130,
        durationMin: 0,
        noiseDb: 25,
        description: 'Extends fresh protein shelf life in switch_room zone.',
      },
      {
        id: 'compressor_idle',
        label: 'Eco Insulated Hold (15W DR)',
        powerW: 15,
        durationMin: 0,
        noiseDb: 18,
        description:
          'Demand-response standby: pauses compressor temporarily while maintaining cabinet cold via insulation (never powers off).',
      },
    ],
  },

  'washer-01': {
    id: 'washer-01',
    uri: 'sdk://appliance/washer-01',
    name: 'Heat-Pump Drum Washer-Dryer',
    shortName: 'Washer',
    tier: 1,
    room: 'laundry',
    category: 'heat_pump_drum_washer_dryer',
    implementationMode: 'native_sdk',
    referenceClass: '12kg_heat_pump_drum_washer',
    referenceModel: 'Generic 12kg Heat-Pump Drum Washer-Dryer (Native SDK)',
    ratedVoltageV: 100,
    ratedFrequencyHz: '50/60',
    maxRatedPowerW: 1190,
    standbyPowerW: 0.6,
    edgeReflexLatencyMs: 9,
    physicalIoRequirements: {
      requires_human_or_robot_prep: true,
      prep_duration_min: 2.0,
      prep_actions: ['Load laundry drum and verify detergent level'],
      post_completion_actions: ['Robot hangs wet laundry unless wash_and_dry completed'],
      notes: 'Spinning/drying/heating phases enforce physical door & thermal locks.',
    },
    deterministicGuards: {
      fast_gate_enabled: true,
      breaker_hard_limit_w: DEFAULT_BREAKER_HARD_LIMIT_W,
      curtailment_priority: 45,
      curtailment_fallback_mode: 'idle',
      physical_locks: [
        {
          when_phase_in: ['spinning', 'heating_wash', 'drying'],
          reject_commands: ['mode_change', 'cancel', 'curtail'],
          response_status: 'NACK',
          error_code: 'PHYSICAL_LOCK',
          reason: 'Drum door locked for water/high-temperature safety during active spin, heated wash, or drying.',
        },
      ],
    },
    telemetrySchema: {
      phase: ['idle', 'soaking', 'washing', 'heating_wash', 'rinsing', 'spinning', 'drying'],
      turbidity: ['normal', 'heavy_mud_sebum'],
      load_kg: { unit: 'kg', range: [0.5, 12.0] },
    },
    defaultModeId: 'idle',
    modes: [
      {
        id: 'idle',
        label: 'Idle',
        powerW: 0,
        durationMin: 0,
        noiseDb: 0,
        description: 'Standing by for laundry load.',
        exemptFromPrep: true,
      },
      {
        id: 'standard_wash',
        label: 'Standard Wash',
        powerW: 270,
        avgPowerW: 240,
        durationMin: 32,
        estimatedEnergyWh: 128,
        estimatedCost: 20,
        noiseDb: 42,
        description: 'Cold-water everyday cycle; robot hangs clothes afterwards.',
        phases: [
          { phase: 'washing', duration_min: 16, power_w: 270, modifiable: true, cancellable: true },
          { phase: 'rinsing', duration_min: 10, power_w: 220, modifiable: true, cancellable: true },
          { phase: 'spinning', duration_min: 6, power_w: 270, modifiable: false, cancellable: false, lock_code: 'DOOR_WATER_LOCK' },
        ],
      },
      {
        id: 'soak_wash',
        label: 'Soak Wash (Eco)',
        powerW: 270,
        avgPowerW: 160,
        durationMin: 60,
        estimatedEnergyWh: 160,
        estimatedCost: 25,
        noiseDb: 40,
        description: 'Low-power soaking detergent cycle for heavy soil when robot can hang dry.',
        phases: [
          { phase: 'soaking', duration_min: 28, power_w: 80, modifiable: true, cancellable: true },
          { phase: 'washing', duration_min: 16, power_w: 270, modifiable: true, cancellable: true },
          { phase: 'rinsing', duration_min: 10, power_w: 220, modifiable: true, cancellable: true },
          { phase: 'spinning', duration_min: 6, power_w: 270, modifiable: false, cancellable: false, lock_code: 'DOOR_WATER_LOCK' },
        ],
      },
      {
        id: 'warm_40c_wash',
        label: 'Warm 40°C Wash',
        powerW: 1190,
        avgPowerW: 720,
        durationMin: 52,
        estimatedEnergyWh: 624,
        estimatedCost: 55,
        noiseDb: 44,
        description: 'Heated 40°C deep cleaning; locks thermally during heating wash.',
        phases: [
          { phase: 'heating_wash', duration_min: 24, power_w: 1190, modifiable: false, cancellable: false, lock_code: 'THERMAL_DOOR_LOCK' },
          { phase: 'rinsing', duration_min: 16, power_w: 220, modifiable: true, cancellable: true },
          { phase: 'spinning', duration_min: 12, power_w: 270, modifiable: false, cancellable: false, lock_code: 'DOOR_WATER_LOCK' },
        ],
      },
      {
        id: 'wash_and_dry',
        label: 'Wash & Heat-Pump Dry',
        powerW: 850,
        avgPowerW: 610,
        durationMin: 98,
        estimatedEnergyWh: 882,
        estimatedCost: 65,
        noiseDb: 48,
        description: 'Full automated wash-to-dry cycle when robot hands are occupied.',
        phases: [
          { phase: 'washing', duration_min: 28, power_w: 270, modifiable: true, cancellable: true },
          { phase: 'spinning', duration_min: 10, power_w: 270, modifiable: false, cancellable: false, lock_code: 'DOOR_WATER_LOCK' },
          { phase: 'drying', duration_min: 60, power_w: 850, modifiable: false, cancellable: false, lock_code: 'HIGH_TEMP_DOOR_LOCK' },
        ],
      },
    ],
  },

  'water-heater-01': {
    id: 'water-heater-01',
    uri: 'sdk://appliance/water-heater-01',
    name: 'Hybrid Bath Water Heater',
    shortName: 'Water Heater',
    tier: 2,
    room: 'laundry',
    category: 'hybrid_bath_water_heater',
    implementationMode: 'matter_proxy',
    referenceClass: 'auto_bath_fill_controller',
    referenceModel: 'Generic Hybrid Bath Water Heater (Matter Proxy)',
    ratedVoltageV: 100,
    ratedFrequencyHz: '50/60',
    maxRatedPowerW: 220,
    standbyPowerW: 2,
    edgeReflexLatencyMs: 10,
    physicalIoRequirements: {
      requires_human_or_robot_prep: false,
      notes: 'Remote bath filling and reheating control via Matter Compatibility Proxy.',
    },
    deterministicGuards: {
      fast_gate_enabled: true,
      breaker_hard_limit_w: DEFAULT_BREAKER_HARD_LIMIT_W,
      curtailment_priority: 55,
      curtailment_fallback_mode: 'idle',
      physical_locks: [],
    },
    telemetrySchema: {
      bath_target_time: 'HH:MM',
      bath_temp_c: { unit: '°C', range: [37, 45] },
    },
    defaultModeId: 'idle',
    modes: [
      { id: 'idle', label: 'Standby', powerW: 2, durationMin: 0, noiseDb: 0, description: 'Standby.' },
      {
        id: 'fill_bath',
        label: 'Auto Bath Fill',
        powerW: 150,
        durationMin: 15,
        noiseDb: 35,
        description: 'Fills bath automatically to target temperature.',
        phases: [{ phase: 'filling', duration_min: 15, power_w: 150, modifiable: true, cancellable: true }],
      },
      {
        id: 'reheat',
        label: 'Reheat Bath',
        powerW: 220,
        durationMin: 10,
        noiseDb: 36,
        description: 'Reheats existing bath water to target temperature.',
        phases: [{ phase: 'reheating', duration_min: 10, power_w: 220, modifiable: true, cancellable: true }],
      },
    ],
  },

  'kettle-01': {
    id: 'kettle-01',
    uri: 'sdk://appliance/kettle-01',
    name: 'Precision Electric Kettle',
    shortName: 'Kettle',
    tier: 2,
    room: 'kitchen',
    category: 'precision_electric_kettle',
    implementationMode: 'native_sdk',
    referenceClass: 'temp_controlled_1200w_kettle',
    referenceModel: 'Generic 1.2kW Temperature-Controlled Kettle (Native SDK)',
    ratedVoltageV: 100,
    ratedFrequencyHz: '50/60',
    maxRatedPowerW: 1200,
    standbyPowerW: 0.4,
    edgeReflexLatencyMs: 6,
    physicalIoRequirements: {
      requires_human_or_robot_prep: true,
      prep_duration_min: 0.8,
      prep_actions: ['Fill kettle with fresh water and seat on power base'],
      post_completion_actions: ['Pour hot water for tea or coffee'],
      notes: 'Short high-power boiling load; locks during active boiling phase.',
    },
    deterministicGuards: {
      fast_gate_enabled: true,
      breaker_hard_limit_w: DEFAULT_BREAKER_HARD_LIMIT_W,
      curtailment_priority: 70,
      curtailment_fallback_mode: 'idle',
      physical_locks: [
        {
          when_phase_in: ['boiling'],
          reject_commands: ['mode_change', 'curtail'],
          response_status: 'NACK',
          error_code: 'PHYSICAL_LOCK',
          reason: 'Boiling water thermal safety lock active until cycle finishes.',
        },
      ],
    },
    telemetrySchema: {
      water_temp_c: { unit: '°C', range: [10, 100] },
      target_water_temp_c: { unit: '°C', range: [60, 100] },
    },
    defaultModeId: 'idle',
    modes: [
      {
        id: 'idle',
        label: 'Idle',
        powerW: 0,
        durationMin: 0,
        noiseDb: 0,
        description: 'Standing by.',
        exemptFromPrep: true,
      },
      {
        id: 'boil',
        label: 'Precision Boil',
        powerW: 1200,
        durationMin: 3,
        noiseDb: 46,
        description: 'Rapid 1.2kW boil with BOILING_WATER_LOCK during peak boil.',
        phases: [
          { phase: 'heating', duration_min: 1, power_w: 1200, modifiable: true, cancellable: true },
          { phase: 'boiling', duration_min: 2, power_w: 1200, modifiable: false, cancellable: false, lock_code: 'BOILING_WATER_LOCK' },
        ],
      },
    ],
  },

  'lighting-all': {
    id: 'lighting-all',
    uri: 'sdk://appliance/lighting-all',
    name: 'Multi-Room LED Lighting',
    shortName: 'Lighting',
    tier: 2,
    room: 'living',
    category: 'multi_room_led_lighting',
    implementationMode: 'matter_proxy',
    referenceClass: 'dimmable_ceiling_array',
    referenceModel: 'Generic Dimmable Multi-Room LED Array (Matter Proxy)',
    ratedVoltageV: 100,
    ratedFrequencyHz: '50/60',
    maxRatedPowerW: 80,
    standbyPowerW: 0.3,
    edgeReflexLatencyMs: 5,
    physicalIoRequirements: {
      requires_human_or_robot_prep: false,
      notes: 'Always-available low-power lighting array; curtails from bright to eco.',
    },
    deterministicGuards: {
      fast_gate_enabled: true,
      breaker_hard_limit_w: DEFAULT_BREAKER_HARD_LIMIT_W,
      curtailment_priority: 80,
      curtailment_fallback_mode: 'eco',
      physical_locks: [],
    },
    telemetrySchema: {
      phase: ['idle', 'active'],
    },
    defaultModeId: 'eco',
    modes: [
      { id: 'off', label: 'Off', powerW: 0, durationMin: 0, noiseDb: 0, description: 'All rooms off.' },
      { id: 'eco', label: 'Eco (50%)', powerW: 40, durationMin: 0, noiseDb: 0, description: 'Ambient low-power task lighting.' },
      { id: 'bright', label: 'Bright (100%)', powerW: 80, durationMin: 0, noiseDb: 0, description: 'Full brightness for occupied evenings.' },
    ],
  },
};

export const ALL_BUILTIN_APPLIANCE_IDS: readonly BuiltinApplianceId[] = [
  ...PHASE_A_APPLIANCE_IDS,
  ...PHASE_B_APPLIANCE_IDS,
];

export const ALL_BUILTIN_MANIFESTS: Record<BuiltinApplianceId, ApplianceManifest> = {
  ...PHASE_A_MANIFESTS,
  ...PHASE_B_MANIFESTS,
};

const VALID_ROOMS = new Set<RoomId>(['living', 'kitchen', 'laundry', 'hallway']);
const DEVICE_URI_RE = /^sdk:\/\/appliance\/([a-z0-9-]+)$/;

/**
 * Validates and normalizes either a `spec/v0.1/manifest.schema.json` wire-format SDK_MANIFEST
 * OR an internal `ApplianceManifest` object for dynamic runtime plugin registration.
 */
export function validateAndNormalizeManifest(
  raw: unknown
): { ok: true; manifest: ApplianceManifest } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { ok: false, errors: ['Manifest must be a JSON object.'] };
  }
  const obj = raw as Record<string, unknown>;

  // Detect spec/v0.1 wire format (SDK_MANIFEST)
  if (obj.packet_type === 'SDK_MANIFEST' || obj.identity) {
    if (obj.protocol !== PROTOCOL_VERSION) {
      errors.push(`Expected protocol "${PROTOCOL_VERSION}".`);
    }
    if (obj.packet_type !== 'SDK_MANIFEST') {
      errors.push('Expected packet_type "SDK_MANIFEST".');
    }
    const uri = typeof obj.device_uri === 'string' ? obj.device_uri : '';
    const uriMatch = uri.match(DEVICE_URI_RE);
    if (!uriMatch) {
      errors.push('device_uri must match ^sdk://appliance/[a-z0-9-]+$.');
    }
    const identity = (obj.identity ?? {}) as Record<string, unknown>;
    const category = typeof identity.category === 'string' ? identity.category : '';
    if (!category) errors.push('identity.category is required.');

    const loc = typeof identity.location === 'string' && VALID_ROOMS.has(identity.location as RoomId)
      ? (identity.location as RoomId)
      : 'kitchen';
    const maxRatedPowerW = Number(identity.max_rated_power_w);
    if (!Number.isFinite(maxRatedPowerW) || maxRatedPowerW < 0) {
      errors.push('identity.max_rated_power_w must be a non-negative number.');
    }

    const rawModes = Array.isArray(obj.operating_modes) ? obj.operating_modes : [];
    if (rawModes.length === 0) {
      errors.push('operating_modes must contain at least one mode.');
    }
    const modes: ApplianceModeSpec[] = rawModes.map((m, idx) => {
      const mo = (m ?? {}) as Record<string, unknown>;
      const modeId = typeof mo.mode_id === 'string' ? mo.mode_id.trim() : '';
      if (!modeId) errors.push(`operating_modes[${idx}].mode_id is required.`);
      const phases = Array.isArray(mo.phases)
        ? (mo.phases as OperatingPhaseSpec[])
        : undefined;
      return {
        id: modeId || `mode-${idx}`,
        label: typeof mo.label === 'string' ? mo.label : modeId,
        powerW: Number.isFinite(Number(mo.peak_power_w)) ? Number(mo.peak_power_w) : 0,
        avgPowerW: Number.isFinite(Number(mo.avg_power_w)) ? Number(mo.avg_power_w) : undefined,
        durationMin: Number.isFinite(Number(mo.total_duration_min)) ? Number(mo.total_duration_min) : 0,
        noiseDb: Number.isFinite(Number(mo.acoustic_db)) ? Number(mo.acoustic_db) : 0,
        description: typeof mo.label === 'string' ? mo.label : modeId,
        phases,
        post_transition_mode:
          typeof mo.post_transition_mode === 'string' ? mo.post_transition_mode : undefined,
        exemptFromPrep: modeId === 'idle' || modeId === 'off',
      };
    });

    const guards = (obj.deterministic_guards ?? {}) as Record<string, unknown>;
    const rawLocks = Array.isArray(guards.physical_locks)
      ? (guards.physical_locks as DeterministicGuardRule[])
      : [];
    const hardLimit = Number(guards.breaker_hard_limit_w ?? guards.main_breaker_limit_w ?? DEFAULT_BREAKER_HARD_LIMIT_W);
    if (!Number.isFinite(hardLimit) || hardLimit <= 0) {
      errors.push('deterministic_guards.breaker_hard_limit_w must be positive.');
    }
    const priority = Number.isFinite(Number(guards.curtailment_priority))
      ? Math.max(1, Math.min(100, Math.round(Number(guards.curtailment_priority))))
      : 50;
    const fallbackMode =
      typeof guards.curtailment_fallback_mode === 'string' && guards.curtailment_fallback_mode.trim()
        ? guards.curtailment_fallback_mode.trim()
        : modes[0]?.id ?? 'idle';

    const physIo = (obj.physical_io_requirements ?? {}) as Record<string, unknown>;
    if (typeof physIo.requires_human_or_robot_prep !== 'boolean') {
      errors.push('physical_io_requirements.requires_human_or_robot_prep must be boolean.');
    }

    if (errors.length > 0) return { ok: false, errors };

    const id = uriMatch![1];
    const implMode: ImplementationMode =
      obj.implementation_mode === 'matter_proxy' ? 'matter_proxy' : 'native_sdk';

    return {
      ok: true,
      manifest: {
        id,
        uri: `sdk://appliance/${id}`,
        name: typeof identity.reference_model === 'string' ? identity.reference_model : id,
        shortName: id,
        tier: identity.tier === 2 ? 2 : 1,
        room: loc,
        category,
        implementationMode: implMode,
        referenceClass:
          typeof identity.reference_class === 'string' ? identity.reference_class : category,
        referenceModel:
          typeof identity.reference_model === 'string' ? identity.reference_model : category,
        ratedVoltageV: Number(identity.rated_voltage_v) || 100,
        ratedFrequencyHz:
          typeof identity.rated_frequency_hz === 'string' ? identity.rated_frequency_hz : '50/60',
        maxRatedPowerW,
        standbyPowerW: Number(identity.standby_power_w) || 0,
        edgeReflexLatencyMs: Number(identity.edge_reflex_latency_ms) || 8,
        physicalIoRequirements: {
          requires_human_or_robot_prep: Boolean(physIo.requires_human_or_robot_prep),
          prep_duration_min: Number.isFinite(Number(physIo.prep_duration_min))
            ? Number(physIo.prep_duration_min)
            : undefined,
          prep_actions: Array.isArray(physIo.prep_actions)
            ? physIo.prep_actions.map(String)
            : undefined,
          post_completion_actions: Array.isArray(physIo.post_completion_actions)
            ? physIo.post_completion_actions.map(String)
            : undefined,
          notes: typeof physIo.notes === 'string' ? physIo.notes : '',
        },
        deterministicGuards: {
          fast_gate_enabled: guards.fast_gate_enabled !== false,
          breaker_hard_limit_w: hardLimit,
          curtailment_priority: priority,
          curtailment_fallback_mode: fallbackMode,
          physical_locks: rawLocks,
        },
        telemetrySchema:
          obj.telemetry_schema && typeof obj.telemetry_schema === 'object'
            ? (obj.telemetry_schema as Record<string, unknown>)
            : {},
        modes,
        defaultModeId: modes.some((m) => m.id === 'idle') ? 'idle' : modes[0].id,
      },
    };
  }

  return {
    ok: false,
    errors: ['Manifest must follow spec/v0.1 SDK_MANIFEST format (packet_type: "SDK_MANIFEST").'],
  };
}

export class ApplianceManifestRegistry {
  private readonly manifests = new Map<ApplianceId, ApplianceManifest>();

  constructor(initial: ApplianceManifest[] = Object.values(ALL_BUILTIN_MANIFESTS)) {
    for (const manifest of initial) {
      this.register(manifest);
    }
  }

  public register(manifest: ApplianceManifest): void {
    this.manifests.set(manifest.id, manifest);
  }

  public get(id: ApplianceId): ApplianceManifest | undefined {
    return this.manifests.get(id);
  }

  public getAll(): ApplianceManifest[] {
    return Array.from(this.manifests.values());
  }

  public has(id: ApplianceId): boolean {
    return this.manifests.has(id);
  }
}

interface LocalizedInventoryPreset {
  item_id: string;
  zone: InventoryItem['zone'];
  expiry_days: number;
  sensing_source: InventoryItem['sensing_source'];
  en: { name: string; amount: string };
  ja: { name: string; amount: string };
}

const DEFAULT_INVENTORY_PRESETS: readonly LocalizedInventoryPreset[] = [
  // switch_room (Chilled, 7 items — partial_freeze -3C shelf-life extension targets)
  {
    item_id: 'inv-001',
    zone: 'switch_room',
    expiry_days: 1,
    sensing_source: 'vision_camera',
    en: { name: 'Chicken Thigh', amount: '350g' },
    ja: { name: '鶏もも肉', amount: '350g' },
  },
  {
    item_id: 'inv-002',
    zone: 'switch_room',
    expiry_days: 2,
    sensing_source: 'rfid',
    en: { name: 'Salmon Fillets', amount: '2 cuts' },
    ja: { name: '生鮭切り身', amount: '2切れ' },
  },
  {
    item_id: 'inv-003',
    zone: 'switch_room',
    expiry_days: 2,
    sensing_source: 'purchase_history',
    en: { name: 'Thinly Sliced Pork', amount: '300g' },
    ja: { name: '豚こま切れ肉', amount: '300g' },
  },
  {
    item_id: 'inv-004',
    zone: 'switch_room',
    expiry_days: 2,
    sensing_source: 'vision_camera',
    en: { name: 'Minced Beef & Pork', amount: '250g' },
    ja: { name: '合挽き肉', amount: '250g' },
  },
  {
    item_id: 'inv-005',
    zone: 'switch_room',
    expiry_days: 3,
    sensing_source: 'purchase_history',
    en: { name: 'Chicken Breast', amount: '300g' },
    ja: { name: '鶏むね肉', amount: '300g' },
  },
  {
    item_id: 'inv-006',
    zone: 'switch_room',
    expiry_days: 3,
    sensing_source: 'rfid',
    en: { name: 'Mackerel Fillets', amount: '2 cuts' },
    ja: { name: 'サバ切り身', amount: '2切れ' },
  },
  {
    item_id: 'inv-007',
    zone: 'switch_room',
    expiry_days: 7,
    sensing_source: 'rfid',
    en: { name: 'Sliced Bacon', amount: '1 pack' },
    ja: { name: 'ベーコン', amount: '1パック' },
  },

  // veg_room (11 items)
  {
    item_id: 'inv-008',
    zone: 'veg_room',
    expiry_days: 1,
    sensing_source: 'purchase_history',
    en: { name: 'Bean Sprouts', amount: '1 bag' },
    ja: { name: 'もやし', amount: '1袋' },
  },
  {
    item_id: 'inv-009',
    zone: 'veg_room',
    expiry_days: 2,
    sensing_source: 'vision_camera',
    en: { name: 'Spinach', amount: '1 bunch' },
    ja: { name: 'ほうれん草', amount: '1束' },
  },
  {
    item_id: 'inv-010',
    zone: 'veg_room',
    expiry_days: 3,
    sensing_source: 'vision_camera',
    en: { name: 'Shimeji Mushrooms', amount: '1 pack' },
    ja: { name: 'しめじ', amount: '1パック' },
  },
  {
    item_id: 'inv-011',
    zone: 'veg_room',
    expiry_days: 4,
    sensing_source: 'weight_sensor',
    en: { name: 'Cabbage', amount: '0.5 head' },
    ja: { name: 'キャベツ', amount: '1/2玉' },
  },
  {
    item_id: 'inv-012',
    zone: 'veg_room',
    expiry_days: 4,
    sensing_source: 'vision_camera',
    en: { name: 'Tomatoes', amount: '3 pcs' },
    ja: { name: 'トマト', amount: '3個' },
  },
  {
    item_id: 'inv-013',
    zone: 'veg_room',
    expiry_days: 4,
    sensing_source: 'vision_camera',
    en: { name: 'Cucumbers', amount: '2 pcs' },
    ja: { name: 'きゅうり', amount: '2本' },
  },
  {
    item_id: 'inv-014',
    zone: 'veg_room',
    expiry_days: 5,
    sensing_source: 'vision_camera',
    en: { name: 'Green Peppers', amount: '4 pcs' },
    ja: { name: 'ピーマン', amount: '4個' },
  },
  {
    item_id: 'inv-015',
    zone: 'veg_room',
    expiry_days: 5,
    sensing_source: 'vision_camera',
    en: { name: 'Green Onion', amount: '1 stalk' },
    ja: { name: '長ねぎ', amount: '1本' },
  },
  {
    item_id: 'inv-016',
    zone: 'veg_room',
    expiry_days: 8,
    sensing_source: 'weight_sensor',
    en: { name: 'Carrots', amount: '2 pcs' },
    ja: { name: 'にんじん', amount: '2本' },
  },
  {
    item_id: 'inv-017',
    zone: 'veg_room',
    expiry_days: 12,
    sensing_source: 'weight_sensor',
    en: { name: 'Onions', amount: '3 pcs' },
    ja: { name: '玉ねぎ', amount: '3個' },
  },
  {
    item_id: 'inv-018',
    zone: 'veg_room',
    expiry_days: 14,
    sensing_source: 'weight_sensor',
    en: { name: 'Potatoes', amount: '4 pcs' },
    ja: { name: 'じゃがいも', amount: '4個' },
  },

  // main_room (10 items)
  {
    item_id: 'inv-019',
    zone: 'main_room',
    expiry_days: 2,
    sensing_source: 'multimodal',
    en: { name: 'Milk', amount: '500ml' },
    ja: { name: '牛乳', amount: '500ml' },
  },
  {
    item_id: 'inv-020',
    zone: 'main_room',
    expiry_days: 3,
    sensing_source: 'purchase_history',
    en: { name: 'Firm Tofu', amount: '1 block' },
    ja: { name: '木綿豆腐', amount: '1丁' },
  },
  {
    item_id: 'inv-021',
    zone: 'main_room',
    expiry_days: 4,
    sensing_source: 'multimodal',
    en: { name: 'Plain Yogurt', amount: '400g' },
    ja: { name: 'プレーンヨーグルト', amount: '400g' },
  },
  {
    item_id: 'inv-022',
    zone: 'main_room',
    expiry_days: 5,
    sensing_source: 'rfid',
    en: { name: 'Natto', amount: '3 packs' },
    ja: { name: '納豆', amount: '3パック' },
  },
  {
    item_id: 'inv-023',
    zone: 'main_room',
    expiry_days: 6,
    sensing_source: 'vision_camera',
    en: { name: 'Eggs', amount: '8 pcs' },
    ja: { name: '卵', amount: '8個' },
  },
  {
    item_id: 'inv-024',
    zone: 'main_room',
    expiry_days: 10,
    sensing_source: 'rfid',
    en: { name: 'Sliced Cheese', amount: '5 slices' },
    ja: { name: 'スライスチーズ', amount: '5枚' },
  },
  {
    item_id: 'inv-025',
    zone: 'main_room',
    expiry_days: 20,
    sensing_source: 'weight_sensor',
    en: { name: 'Unsalted Butter', amount: '150g' },
    ja: { name: 'バター', amount: '150g' },
  },
  {
    item_id: 'inv-026',
    zone: 'main_room',
    expiry_days: 30,
    sensing_source: 'weight_sensor',
    en: { name: 'Miso Paste', amount: '400g' },
    ja: { name: '味噌', amount: '400g' },
  },
  {
    item_id: 'inv-027',
    zone: 'main_room',
    expiry_days: 60,
    sensing_source: 'multimodal',
    en: { name: 'Soy Sauce', amount: '350ml' },
    ja: { name: '醤油', amount: '350ml' },
  },
  {
    item_id: 'inv-028',
    zone: 'main_room',
    expiry_days: 45,
    sensing_source: 'multimodal',
    en: { name: 'Noodle Soup Base', amount: '300ml' },
    ja: { name: 'めんつゆ', amount: '300ml' },
  },

  // freezer (6 items)
  {
    item_id: 'inv-029',
    zone: 'freezer',
    expiry_days: 21,
    sensing_source: 'weight_sensor',
    en: { name: 'Frozen Broccoli', amount: '250g' },
    ja: { name: '冷凍ブロッコリー', amount: '250g' },
  },
  {
    item_id: 'inv-030',
    zone: 'freezer',
    expiry_days: 25,
    sensing_source: 'rfid',
    en: { name: 'Frozen Gyoza', amount: '12 pcs' },
    ja: { name: '冷凍餃子', amount: '12個' },
  },
  {
    item_id: 'inv-031',
    zone: 'freezer',
    expiry_days: 30,
    sensing_source: 'purchase_history',
    en: { name: 'Frozen Udon', amount: '3 packs' },
    ja: { name: '冷凍うどん', amount: '3玉' },
  },
  {
    item_id: 'inv-032',
    zone: 'freezer',
    expiry_days: 30,
    sensing_source: 'rfid',
    en: { name: 'Frozen Peeled Shrimp', amount: '200g' },
    ja: { name: 'むきえび（冷凍）', amount: '200g' },
  },
  {
    item_id: 'inv-033',
    zone: 'freezer',
    expiry_days: 35,
    sensing_source: 'weight_sensor',
    en: { name: 'Frozen Edamame', amount: '250g' },
    ja: { name: '冷凍枝豆', amount: '250g' },
  },
  {
    item_id: 'inv-034',
    zone: 'freezer',
    expiry_days: 40,
    sensing_source: 'weight_sensor',
    en: { name: 'Frozen Corn', amount: '200g' },
    ja: { name: '冷凍コーン', amount: '200g' },
  },
];

const DEFAULT_INVENTORY_PRESET_MAP = new Map<string, LocalizedInventoryPreset>(
  DEFAULT_INVENTORY_PRESETS.map((p) => [p.item_id, p])
);

const DEFAULT_MEAL_PLANS: Record<OutputLocale, readonly MealPlanItem[]> = {
  en: [
    {
      day: 'Today (Dinner)',
      menu: 'Herb Grilled Chicken, Spinach & Bean Sprout Soup',
      ingredients: ['Chicken Thigh 350g', 'Bean Sprouts 1 bag', 'Spinach 1 bunch', 'Miso Paste'],
      status: 'scheduled',
    },
    {
      day: 'Tomorrow (Dinner)',
      menu: 'Foil-Baked Salmon with Shimeji & Cabbage Salad',
      ingredients: ['Salmon Fillets 2 cuts', 'Shimeji Mushrooms 1 pack', 'Cabbage 0.25 head', 'Unsalted Butter'],
      status: 'scheduled',
    },
    {
      day: 'Day 3 (Dinner)',
      menu: 'Ginger Pork Stir-Fry with Cabbage & Chilled Tofu',
      ingredients: ['Thinly Sliced Pork 300g', 'Cabbage 0.25 head', 'Onions 1 pc', 'Firm Tofu 0.5 block'],
      status: 'scheduled',
    },
  ],
  ja: [
    {
      day: '今日（夕食）',
      menu: '鶏もも肉のハーブグリル・もやしとほうれん草の味噌汁',
      ingredients: ['鶏もも肉 350g', 'もやし 1袋', 'ほうれん草 1束', '味噌'],
      status: 'scheduled',
    },
    {
      day: '明日（夕食）',
      menu: '鮭としめじのバター醤油ホイル焼き・キャベツサラダ',
      ingredients: ['生鮭切り身 2切れ', 'しめじ 1パック', 'キャベツ 1/4玉', 'バター'],
      status: 'scheduled',
    },
    {
      day: '明後日（夕食）',
      menu: '豚こまの生姜焼き・キャベツ千切り・冷奴',
      ingredients: ['豚こま切れ肉 300g', 'キャベツ 1/4玉', '玉ねぎ 1個', '木綿豆腐 1/2丁'],
      status: 'scheduled',
    },
  ],
};

function cloneMealPlan(items: readonly MealPlanItem[]): MealPlanItem[] {
  return items.map((m) => ({
    ...m,
    ingredients: [...m.ingredients],
  }));
}

export function createInitialHouseholdMcp(locale: OutputLocale = 'en'): HouseholdMcpState {
  return {
    budget: {
      monthlyLimit: 12000,
      currentSpent: 10950,
      dailyTarget: 150,
      todaySpent: 92,
      savingPriority: true,
      currency: DEFAULT_REFERENCE_PROFILE.billing.currency,
    },
    schedule: {
      expectedReturnTime: '20:00',
      presenceStatus: 'out',
      bathPreferredTime: '20:30',
      hasGuests: false,
    },
    inventory: DEFAULT_INVENTORY_PRESETS.map((preset) => ({
      item_id: preset.item_id,
      name: preset[locale].name,
      amount: preset[locale].amount,
      expiry_days: preset.expiry_days,
      zone: preset.zone,
      sensing_source: preset.sensing_source,
    })),
    mealPlan: cloneMealPlan(DEFAULT_MEAL_PLANS[locale]),
    eventWatches: [],
  };
}

/**
 * Localizes only untouched default inventory items and the untouched default meal plan
 * when switching UI locale (`JA | EN`), preserving user edits, custom items, and AI plans.
 */
export function localizeDefaultHouseholdMcp(
  mcp: HouseholdMcpState,
  prevLocale: OutputLocale,
  nextLocale: OutputLocale
): HouseholdMcpState {
  if (prevLocale === nextLocale) return mcp;

  const localizedInventory = mcp.inventory.map((item) => {
    const preset = DEFAULT_INVENTORY_PRESET_MAP.get(item.item_id);
    if (!preset) return item;
    if (item.name !== preset[prevLocale].name) return item;
    return {
      ...item,
      name: preset[nextLocale].name,
      amount: item.amount === preset[prevLocale].amount ? preset[nextLocale].amount : item.amount,
    };
  });

  const prevDefaultPlan = DEFAULT_MEAL_PLANS[prevLocale];
  const isUntouchedDefaultPlan =
    mcp.mealPlan.length === prevDefaultPlan.length &&
    mcp.mealPlan.every((entry, idx) => {
      const def = prevDefaultPlan[idx];
      return entry.status === 'scheduled' && entry.day === def.day && entry.menu === def.menu;
    });

  return {
    ...mcp,
    inventory: localizedInventory,
    mealPlan: isUntouchedDefaultPlan ? cloneMealPlan(DEFAULT_MEAL_PLANS[nextLocale]) : mcp.mealPlan,
  };
}
