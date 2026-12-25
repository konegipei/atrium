// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { ApplianceNode } from './applianceNode';
import { getRoomAtPoint, getStandPosForAppliance, registerCustomApplianceSlot } from './floorplan';
import { InventoryMutationOp, LocalConstraintPlanner, System2Orchestrator } from './localPlanner';
import { M2MBus } from './m2mBus';
import {
  ALL_BUILTIN_APPLIANCE_IDS,
  DEFAULT_REFERENCE_PROFILE,
  createBuiltinManifests,
  createDefaultPowerBudget,
  createInitialHouseholdMcp,
  localizeDefaultHouseholdMcp,
  validateAndNormalizeManifest,
} from './manifests';
import {
  ApplianceId,
  ApplianceSnapshot,
  EventWatchRule,
  FloorObstacle,
  GanttSegment,
  HomeM2MPacket,
  HouseholdMcpState,
  InventoryItem,
  MealPlanItem,
  OutputLocale,
  Point2D,
  PowerBudgetSource,
  PowerBudgetState,
  ReferenceProfile,
  RobotState,
  RoomId,
  SimSpeedMultiplier,
  System2Trace,
  System2TriggerContext,
  TimelineEventMarker,
  TimelineSample,
  VacuumState,
  formatSimTime,
  nextCoreId,
  normalizeSensingSource,
} from './protocol';
import { RobotBody } from './robotBody';
import { VacuumBody } from './vacuumBody';

export interface EngineSnapshot {
  simTimeSec: number;
  simTime: string;
  locale: OutputLocale;
  profile: ReferenceProfile;
  speedMultiplier: SimSpeedMultiplier;
  reflexSlowMoActive: boolean;
  powerBudget: PowerBudgetState;
  totalPowerW: number;
  appliances: Record<string, ApplianceSnapshot>;
  robot: RobotState;
  vacuum: VacuumState;
  obstacles: FloorObstacle[];
  mcp: HouseholdMcpState;
  packets: HomeM2MPacket[];
  timeline: TimelineSample[];
  ganttSegments: GanttSegment[];
  traces: System2Trace[];
  isThinking: boolean;
}

export interface SimulationEngineOptions {
  initialSimTimeSec?: number;
  orchestrator?: System2Orchestrator;
  initialBudgetW?: number;
  locale?: OutputLocale;
  profile?: ReferenceProfile;
}

const DEFAULT_START_SEC = 15 * 3600 + 30 * 60; // 15:30:00
const MAX_PACKETS = 120;
const MAX_TIMELINE_SAMPLES = 180;
const MAX_GANTT_SEGMENTS = 120;
const MAX_TRACES = 40;

const AUTONOMOUS_WAKE_EVENTS = new Set([
  'ROBOT_LOW_BATTERY',
  'OBSTACLE_FOUND',
  'POWER_YIELD_COMPLETE',
  'COOKING_COMPLETED',
  'HEATING_COMPLETED',
  'WASH_COMPLETED',
  'TARGET_TEMP_REACHED',
  'INVENTORY_CHANGED',
  'MEAL_PLAN_REQUESTED',
  'HEAVY_DIRT_DETECTED',
  'BUDGET_CURTAILED',
  'HOLD_FOR_BUDGET',
]);

/**
 * Headless Atrium Simulation Engine (UI-independent, pure TypeScript).
 * Coordinates System 1 (`M2MBus`, 11+ `ApplianceNode`s, `RobotBody`, `VacuumBody`),
 * Timeline/Gantt tracking, EventWatchRules, Inventory/MCP CRUD, Custom Plugins,
 * Chaos Injection, and serialized System 2 execution.
 */
export class SimulationEngine {
  public readonly bus: M2MBus;
  public readonly robot: RobotBody;
  public readonly vacuum: VacuumBody;
  private orchestrator: System2Orchestrator;
  private simTimeSec: number;
  private locale: OutputLocale;
  private profile: ReferenceProfile;
  private speedMultiplier: SimSpeedMultiplier = 1;
  private reflexSlowMoTicksRemaining = 0;
  private mcp: HouseholdMcpState;
  private obstacles: FloorObstacle[] = [];
  private packets: HomeM2MPacket[] = [];
  private timeline: TimelineSample[] = [];
  private ganttSegments: GanttSegment[] = [];
  private openGanttIds = new Map<string, string>();
  private traces: System2Trace[] = [];
  private isThinking = false;
  private suppressAutonomousBudgetWake = false;
  private pendingMarker: TimelineEventMarker | undefined;
  private lastSampleSec = -999;
  private readonly subscribers = new Set<(snap: EngineSnapshot) => void>();
  private orchestrationChain: Promise<void> = Promise.resolve();

  constructor(options: SimulationEngineOptions = {}) {
    this.simTimeSec = options.initialSimTimeSec ?? DEFAULT_START_SEC;
    this.locale = options.locale ?? 'en';
    this.profile = structuredClone(options.profile ?? DEFAULT_REFERENCE_PROFILE);
    this.orchestrator = options.orchestrator ?? new LocalConstraintPlanner();
    this.mcp = createInitialHouseholdMcp(this.locale, this.profile);

    const budget = createDefaultPowerBudget(this.profile, formatSimTime(this.simTimeSec));
    if (options.initialBudgetW !== undefined) {
      budget.availablePowerBudgetW = Math.min(budget.breakerHardLimitW, Math.max(500, options.initialBudgetW));
    }

    const nodes = this.createInitialNodes();
    this.bus = new M2MBus(nodes, budget);
    this.robot = new RobotBody({
      pos: { x: 32, y: 24 },
      batterySocPct: 86,
    });
    this.vacuum = new VacuumBody();

    this.bus.subscribe((pkt) => this.handleBusPacket(pkt));

    // Publish initial SDK_MANIFESTs into packet log
    for (const node of this.bus.getAllNodes()) {
      this.bus.emit(node.publishManifest(this.simTimeSec));
    }

    this.recordTimelineSample(true);
    this.syncGanttSegments();
  }

  private createInitialNodes(): ApplianceNode[] {
    const manifests = createBuiltinManifests(this.profile);
    return ALL_BUILTIN_APPLIANCE_IDS.map((id) => {
      const manifest = manifests[id];
      switch (id) {
        case 'butler-dock-01':
          return new ApplianceNode(manifest, {
            modeId: 'idle',
            sensors: { robot_docked: false, docked_robot_soc_pct: 86 },
          });
        case 'tv-01':
          return new ApplianceNode(manifest, { modeId: 'idle' });
        case 'ac-01':
          return new ApplianceNode(manifest, {
            modeId: 'stable_cool',
            sensors: { room_temp_c: 25.2, target_temp_c: 25.0, outdoor_temp_c: 31.5 },
          });
        case 'robo-vac-01':
          return new ApplianceNode(manifest, {
            modeId: 'dock_charge_only',
            sensors: { current_room: 'dock', uncleaned_rooms: [], battery_pct: 94 },
          });
        case 'fridge-01':
          return new ApplianceNode(manifest, {
            modeId: 'normal_cooling',
            sensors: { zone_mode: 'chilled_0c', inventory: this.mcp.inventory },
          });
        case 'oven-01':
          return new ApplianceNode(manifest, {
            modeId: 'idle',
            prepReady: false,
            sensors: { chamber_temp_c: 24, reserved_menu: null },
          });
        case 'washer-01':
          return new ApplianceNode(manifest, {
            modeId: 'idle',
            prepReady: false,
            sensors: { turbidity: 'normal', load_kg: 4.5 },
          });
        case 'water-heater-01':
          return new ApplianceNode(manifest, {
            modeId: 'idle',
            sensors: { bath_target_time: '20:30', bath_temp_c: 41 },
          });
        case 'kettle-01':
          return new ApplianceNode(manifest, {
            modeId: 'idle',
            prepReady: false,
            sensors: { water_temp_c: 24, target_water_temp_c: 90 },
          });
        case 'lighting-all':
          return new ApplianceNode(manifest, { modeId: 'eco' });
        case 'rice-cooker-01':
          return new ApplianceNode(manifest, {
            modeId: 'sweet_soak',
            phase: 'soaking',
            remainingSec: 56 * 60,
            prepReady: true,
            sensors: { rice_amount_go: 3 },
          });
      }
    });
  }

  public setLocale(locale: OutputLocale): void {
    if (locale !== this.locale) {
      this.mcp = localizeDefaultHouseholdMcp(this.mcp, this.locale, locale);
      this.bus.getNode('fridge-01')?.updateSensors({ inventory: this.mcp.inventory });
      this.locale = locale;
    }
    this.notify();
  }

  public getLocale(): OutputLocale {
    return this.locale;
  }

  public getReferenceProfile(): ReferenceProfile {
    return structuredClone(this.profile);
  }

  public setReferenceProfile(profile: ReferenceProfile): void {
    this.profile = structuredClone(profile);
    this.reset();
  }

  public setOrchestrator(orchestrator: System2Orchestrator): void {
    this.orchestrator = orchestrator;
  }

  public subscribe(listener: (snap: EngineSnapshot) => void): () => void {
    this.subscribers.add(listener);
    return () => this.subscribers.delete(listener);
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const listener of this.subscribers) listener(snap);
  }

  public getSnapshot(): EngineSnapshot {
    return {
      simTimeSec: this.simTimeSec,
      simTime: formatSimTime(this.simTimeSec),
      locale: this.locale,
      profile: structuredClone(this.profile),
      speedMultiplier: this.speedMultiplier,
      reflexSlowMoActive: this.reflexSlowMoTicksRemaining > 0,
      powerBudget: this.bus.getPowerBudget(),
      totalPowerW: this.bus.getTotalPowerW(),
      appliances: this.bus.getSnapshots(),
      robot: this.robot.getState(),
      vacuum: this.vacuum.getState(),
      obstacles: this.obstacles.map((o) => ({ ...o, pos: { ...o.pos } })),
      mcp: structuredClone(this.mcp),
      packets: [...this.packets],
      timeline: [...this.timeline],
      ganttSegments: [...this.ganttSegments],
      traces: [...this.traces],
      isThinking: this.isThinking,
    };
  }

  public setSpeedMultiplier(speed: SimSpeedMultiplier): void {
    this.speedMultiplier = speed;
    this.notify();
  }

  /**
   * Advances simulation physics by `deltaSec` simulation seconds.
   */
  public step(deltaSec: number): void {
    if (deltaSec <= 0) return;
    if (this.reflexSlowMoTicksRemaining > 0) {
      this.reflexSlowMoTicksRemaining -= 1;
    }

    this.simTimeSec += deltaSec;

    // 1. Tick System 1 appliance nodes (with Fast Gate checks on phase power jumps!)
    this.bus.tickAll(this.simTimeSec, deltaSec);

    // 2. Tick robot body (movement, hands, battery drain/charging)
    const dockSnap = this.bus.getNode('butler-dock-01')?.getSnapshot();
    const dockMode = dockSnap?.modeId ?? 'idle';
    const robotRes = this.robot.tick(this.simTimeSec, deltaSec, dockMode);

    // 3. Tick autonomous robot vacuum body (real-coordinate cleaning + Stigmergy)
    const vacNode = this.bus.getNode('robo-vac-01');
    const vacSnap = vacNode?.getSnapshot();
    const vacEvents = this.vacuum.tick(
      this.simTimeSec,
      deltaSec,
      vacSnap?.modeId ?? 'dock_charge_only',
      vacSnap?.phase ?? 'charging',
      this.obstacles
    );
    if (vacNode) {
      const vState = this.vacuum.getState();
      vacNode.updateSensors({
        current_room: vState.currentRoom,
        uncleaned_rooms: vState.uncleanedRooms,
        battery_pct: Math.round(vState.batterySocPct),
      });
    }

    // Keep dock sensors synced with robot physical state
    const dockNode = this.bus.getNode('butler-dock-01');
    if (dockNode) {
      const rState = this.robot.getState();
      dockNode.updateSensors({
        robot_docked: rState.isDocked,
        docked_robot_soc_pct: Math.round(rState.batterySocPct),
      });
    }

    // Apply physical prep completions directly to target System 1 appliance nodes
    for (const appId of robotRes.completedPrepApplianceIds) {
      const node = this.bus.getNode(appId);
      if (node) node.markPrepReady(true);
    }

    // Mark cleared obstacles & notify vacuum Stigmergy loop
    const resumeEvents: HomeM2MPacket[] = [];
    if (robotRes.clearedObstacleIds.length > 0) {
      const clearedObstacles = this.obstacles.filter((o) =>
        robotRes.clearedObstacleIds.includes(o.id)
      );
      this.obstacles = this.obstacles.map((o) =>
        robotRes.clearedObstacleIds.includes(o.id) ? { ...o, cleared: true } : o
      );
      for (const obs of clearedObstacles) {
        resumeEvents.push(...this.vacuum.onObstacleCleared(this.simTimeSec, obs.room, obs.id));
      }
    }

    // Emit robot, vacuum, and Stigmergy resume events onto the M2M bus
    for (const evt of [...robotRes.events, ...vacEvents, ...resumeEvents]) {
      this.bus.emit(evt);
    }

    this.recordTimelineSample(false);
    this.syncGanttSegments();
    this.notify();
  }

  /**
   * Single-gate manual command API (ALWAYS passes through M2MBus Fast Gate & guards).
   */
  public dispatchManualCommand(targetId: ApplianceId, modeId: string) {
    const res = this.bus.dispatchCommand({
      targetId,
      modeId,
      simTimeSec: this.simTimeSec,
      sender: 'user://manual-ui',
      reason: 'Manual operator override',
    });
    this.recordTimelineSample(true);
    this.syncGanttSegments();
    this.notify();
    return res;
  }

  /**
   * Chaos: change available power budget mid-operation (`BUDGET_DROP_CURTAILMENT` runs automatically!).
   */
  public setAvailablePowerBudget(nextAvailableW: number, source: PowerBudgetSource = 'demand_response') {
    this.suppressAutonomousBudgetWake = true;
    let result: ReturnType<M2MBus['setPowerBudget']>;
    try {
      result = this.bus.setPowerBudget(nextAvailableW, source, this.simTimeSec);
    } finally {
      this.suppressAutonomousBudgetWake = false;
    }

    if (result.curtailment.curtailed.length > 0) {
      this.pendingMarker = 'CURTAILMENT';
      this.reflexSlowMoTicksRemaining = 4;
    }
    this.recordTimelineSample(true);
    this.syncGanttSegments();
    this.notify();

    if (result.curtailment.packets.length > 0) {
      const reflexPkt = result.curtailment.packets.find(
        (p) => p.packet_type === 'FAST_GATE_REFLEX' && p.payload.action === 'BUDGET_DROP_CURTAILMENT'
      );
      const triggerPkt = reflexPkt ?? result.curtailment.packets[0];
      const curtailedSummary = result.curtailment.curtailed
        .map((c) => `${c.applianceId}(p=${c.priority}: ${c.fromMode}->${c.toMode}, -${c.freedW}W)`)
        .join(', ');
      void this.enqueueSystem2({
        triggerType: 'chaos_event',
        description: curtailedSummary
          ? `${triggerPkt.summary} [${curtailedSummary}]`
          : triggerPkt.summary,
        sourceEvent: reflexPkt
          ? {
              ...reflexPkt,
              payload: {
                ...reflexPkt.payload,
                curtailed_summary: result.curtailment.curtailed,
              },
            }
          : triggerPkt,
        simTimeSec: this.simTimeSec,
        simTime: formatSimTime(this.simTimeSec),
      });
    }
    return result;
  }

  /**
   * Chaos: drop robot battery SoC to test low-battery return + dock power contention.
   */
  public setRobotBattery(socPct: number): Promise<void> {
    const events = this.robot.setBatterySoc(socPct, this.simTimeSec);
    for (const pkt of events) this.bus.emit(pkt);
    this.notify();
    return this.orchestrationChain;
  }

  /**
   * Chaos: change outdoor / room temp to eliminate AC thermal buffer.
   */
  public setOutdoorTemperature(outdoorTempC: number, roomTempC?: number): void {
    const acNode = this.bus.getNode('ac-01');
    if (!acNode) return;
    acNode.updateSensors({
      outdoor_temp_c: outdoorTempC,
      ...(roomTempC !== undefined ? { room_temp_c: roomTempC } : {}),
    });
    const pkt = acNode.broadcastState(
      this.simTimeSec,
      `AC Sensor: outdoor ${outdoorTempC}°C (thermal_buffer_available=${acNode.getSnapshot().sensors.thermal_buffer_available})`,
      { event: 'OUTDOOR_TEMP_CHANGED', outdoor_temp_c: outdoorTempC },
      outdoorTempC >= 35 ? 'warning' : 'info'
    );
    this.bus.emit(pkt);
    this.notify();
  }

  /**
   * Chaos: drop a floor obstacle at a 2D logical coordinate.
   */
  public dropObstacle(pos: Point2D, kind: FloorObstacle['kind'] = 'charging_cable'): FloorObstacle {
    const room: RoomId = getRoomAtPoint(pos);
    const obstacle: FloorObstacle = {
      id: nextCoreId('obs'),
      room,
      pos: { x: pos.x, y: pos.y },
      kind,
      cleared: false,
    };
    this.obstacles.push(obstacle);

    const pkt: HomeM2MPacket = {
      id: nextCoreId('pkt'),
      tier: 'system1',
      latencyMs: 10,
      protocol: 'atrium/v0.1',
      simTimeSec: this.simTimeSec,
      simTime: formatSimTime(this.simTimeSec),
      timestamp: Date.now(),
      packet_type: 'STATE_BROADCAST',
      sender: 'sensor://floor/vision',
      receiver: 'bus://atrium/broadcast',
      severity: 'warning',
      summaryKey: 'packet.obstacle',
      summary: `Floor Sensor: OBSTACLE_FOUND (${kind}) in ${room}`,
      payload: {
        event: 'OBSTACLE_FOUND',
        obstacle_id: obstacle.id,
        room,
        kind,
        pos: obstacle.pos,
      },
    };
    this.bus.emit(pkt);
    this.notify();
    return obstacle;
  }

  /**
   * Chaos / test setup: force a specific appliance physical phase/prep state.
   */
  public forceApplianceState(
    id: ApplianceId,
    params: { modeId?: string; phase?: string; remainingSec?: number; prepReady?: boolean }
  ): void {
    const node = this.bus.getNode(id);
    if (!node) return;
    node.forceState(params);
    this.bus.emit(
      node.broadcastState(
        this.simTimeSec,
        `${node.manifest.shortName}: state set to ${node.getSnapshot().modeId}/${node.getSnapshot().phase}`,
        { event: 'STATE_FORCED' },
        'info'
      )
    );
    this.recordTimelineSample(true);
    this.syncGanttSegments();
    this.notify();
  }

  /**
   * Sends a free-form owner utterance through System 2.
   */
  public async sendOwnerUtterance(text: string): Promise<System2Trace> {
    let resultTrace!: System2Trace;
    const ctx: System2TriggerContext = {
      triggerType: 'owner_utterance',
      description: text,
      ownerUtterance: text,
      simTimeSec: this.simTimeSec,
      simTime: formatSimTime(this.simTimeSec),
      locale: this.locale,
    };
    await this.enqueueSystem2(ctx, (t) => {
      resultTrace = t;
    });
    return resultTrace;
  }

  // === Modality-Agnostic Real-Time Inventory CRUD & Fridge Sync ===
  private syncInventoryToFridge(changeType: string, detail: Record<string, unknown>, wakeSystem2 = true): void {
    const fridge = this.bus.getNode('fridge-01');
    if (fridge) {
      fridge.updateSensors({ inventory: this.mcp.inventory });
      const pkt = fridge.broadcastState(
        this.simTimeSec,
        `Smart Fridge: INVENTORY_CHANGED (${changeType}, ${this.mcp.inventory.length} items)`,
        {
          event: wakeSystem2 ? 'INVENTORY_CHANGED' : 'INVENTORY_SYNCED',
          change_type: changeType,
          ...detail,
        },
        changeType === 'removed' || changeType === 'expiring' ? 'warning' : 'info'
      );
      this.bus.emit(pkt);
    }
    this.notify();
  }

  public addInventoryItem(item: Omit<InventoryItem, 'item_id'>): InventoryItem {
    const created: InventoryItem = {
      ...item,
      item_id: nextCoreId('inv'),
      sensing_source: normalizeSensingSource(item.sensing_source),
    };
    this.mcp.inventory = [...this.mcp.inventory, created];
    this.syncInventoryToFridge('added', { item_id: created.item_id, name: created.name }, false);
    return { ...created };
  }

  public updateInventoryItem(
    itemId: string,
    patch: Partial<Omit<InventoryItem, 'item_id'>>
  ): InventoryItem | null {
    let updated: InventoryItem | null = null;
    this.mcp.inventory = this.mcp.inventory.map((item) => {
      if (item.item_id !== itemId) return item;
      updated = {
        ...item,
        ...patch,
        sensing_source: patch.sensing_source
          ? normalizeSensingSource(patch.sensing_source)
          : item.sensing_source,
      };
      return updated;
    });
    if (updated) {
      const expiring = (updated as InventoryItem).expiry_days <= 1;
      this.syncInventoryToFridge(expiring ? 'expiring' : 'updated', { item_id: itemId }, expiring);
    }
    return updated;
  }

  public removeInventoryItem(itemId: string): boolean {
    const target = this.mcp.inventory.find((i) => i.item_id === itemId);
    if (!target) return false;
    this.mcp.inventory = this.mcp.inventory.filter((i) => i.item_id !== itemId);
    this.syncInventoryToFridge('removed', { item_id: itemId, name: target.name }, true);
    return true;
  }

  public advanceInventoryExpiry(days = 1): void {
    const fridgeMode = this.bus.getNode('fridge-01')?.getSnapshot().modeId;
    this.mcp.inventory = this.mcp.inventory.map((item) => {
      // Partial freeze (-3C) slows protein spoilage inside switch_room
      const effectiveDelta =
        fridgeMode === 'partial_freeze' && item.zone === 'switch_room' ? days * 0.25 : days;
      return {
        ...item,
        expiry_days: Math.max(0, Math.round((item.expiry_days - effectiveDelta) * 10) / 10),
      };
    });
    const anyUrgent = this.mcp.inventory.some((i) => i.expiry_days <= 1);
    this.syncInventoryToFridge(anyUrgent ? 'expiring' : 'aged', { days }, anyUrgent);
  }

  public updateBudget(patch: Partial<HouseholdMcpState['budget']>): void {
    this.mcp.budget = { ...this.mcp.budget, ...patch };
    this.notify();
  }

  public updateSchedule(patch: Partial<HouseholdMcpState['schedule']>): void {
    this.mcp.schedule = { ...this.mcp.schedule, ...patch };
    this.notify();
  }

  public setMealPlan(items: MealPlanItem[]): void {
    this.mcp.mealPlan = items.map((m) => ({ ...m, ingredients: [...m.ingredients] }));
    this.notify();
  }

  /**
   * Explicitly requests System 2 (Gemini LIVE when enabled, otherwise LocalConstraintPlanner)
   * to rebuild the 3-day meal plan from the live refrigerator inventory in the current UI locale.
   */
  public requestMealPlanUpdate(): Promise<void> {
    const fridge = this.bus.getNode('fridge-01');
    if (fridge) {
      const pkt = fridge.broadcastState(
        this.simTimeSec,
        `Smart Fridge: MEAL_PLAN_REQUESTED (${this.mcp.inventory.length} items)`,
        {
          event: 'MEAL_PLAN_REQUESTED',
          inventory_count: this.mcp.inventory.length,
        },
        'info'
      );
      this.bus.emit(pkt);
      this.notify();
      return this.orchestrationChain;
    }
    return this.enqueueSystem2({
      triggerType: 'owner_utterance',
      description: 'MEAL_PLAN_REQUESTED',
      ownerUtterance: this.locale === 'ja' ? '冷蔵庫の在庫で献立を作って' : 'Create a meal plan from the fridge',
      simTimeSec: this.simTimeSec,
      simTime: formatSimTime(this.simTimeSec),
      locale: this.locale,
    });
  }

  /**
   * Validates a wire-format `spec/v0.1` SDK_MANIFEST JSON and dynamically registers
   * the appliance as a live System 1 node on the single-gate M2M bus!
   */
  public registerCustomAppliance(
    rawManifest: unknown,
    customSlot?: { room?: RoomId; pos?: Point2D }
  ): { ok: true; applianceId: ApplianceId; snapshot: ApplianceSnapshot } | { ok: false; errors: string[] } {
    const parsed = validateAndNormalizeManifest(rawManifest);
    if (!parsed.ok) return parsed;
    const manifest = parsed.manifest;
    const room = customSlot?.room ?? manifest.room;
    registerCustomApplianceSlot(manifest.id, room, customSlot?.pos);

    const node = new ApplianceNode(manifest, {
      modeId: manifest.defaultModeId,
      prepReady: !manifest.physicalIoRequirements.requires_human_or_robot_prep,
    });
    this.bus.registerNode(node);
    this.bus.emit(node.publishManifest(this.simTimeSec));
    this.recordTimelineSample(true);
    this.syncGanttSegments();
    this.notify();
    return { ok: true, applianceId: manifest.id, snapshot: node.getSnapshot() };
  }

  private applyInventoryMutation(op: InventoryMutationOp): {
    ok: boolean;
    inventoryCount: number;
    message: string;
  } {
    if (op.action === 'add') {
      const created = this.addInventoryItem(op.item);
      return { ok: true, inventoryCount: this.mcp.inventory.length, message: `Added ${created.name}` };
    }
    if (op.action === 'update') {
      const updated = this.updateInventoryItem(op.itemId, op.patch);
      return {
        ok: Boolean(updated),
        inventoryCount: this.mcp.inventory.length,
        message: updated ? `Updated ${updated.name}` : `Item ${op.itemId} not found`,
      };
    }
    const removed = this.removeInventoryItem(op.itemId);
    return {
      ok: removed,
      inventoryCount: this.mcp.inventory.length,
      message: removed ? `Removed ${op.itemId}` : `Item ${op.itemId} not found`,
    };
  }

  public addEventWatch(rule: Omit<EventWatchRule, 'id' | 'createdAtSec'>): EventWatchRule {
    const full: EventWatchRule = {
      ...rule,
      id: nextCoreId('watch'),
      createdAtSec: this.simTimeSec,
    };
    this.mcp.eventWatches.push(full);
    return full;
  }

  public waitForIdle(): Promise<void> {
    return this.orchestrationChain;
  }

  public reset(initialBudgetW?: number): void {
    this.simTimeSec = DEFAULT_START_SEC;
    this.reflexSlowMoTicksRemaining = 0;
    this.obstacles = [];
    this.packets = [];
    this.timeline = [];
    this.ganttSegments = [];
    this.openGanttIds.clear();
    this.traces = [];
    this.pendingMarker = undefined;
    this.lastSampleSec = -999;
    this.mcp = createInitialHouseholdMcp(this.locale, this.profile);

    const budget = createDefaultPowerBudget(this.profile, formatSimTime(this.simTimeSec));
    if (initialBudgetW !== undefined) {
      budget.availablePowerBudgetW = Math.min(budget.breakerHardLimitW, Math.max(500, initialBudgetW));
    }

    for (const node of this.createInitialNodes()) {
      this.bus.registerNode(node);
    }
    this.suppressAutonomousBudgetWake = true;
    try {
      this.bus.setBreakerHardLimit(budget.breakerHardLimitW, this.simTimeSec);
      this.bus.setPowerBudget(budget.availablePowerBudgetW, budget.source, this.simTimeSec);
    } finally {
      this.suppressAutonomousBudgetWake = false;
    }

    const freshRobot = new RobotBody({ pos: { x: 32, y: 24 }, batterySocPct: 86 });
    Object.assign(this.robot, freshRobot);
    const freshVac = new VacuumBody();
    Object.assign(this.vacuum, freshVac);

    for (const node of this.bus.getAllNodes()) {
      this.bus.emit(node.publishManifest(this.simTimeSec));
    }

    this.recordTimelineSample(true);
    this.syncGanttSegments();
    this.notify();
  }

  private enqueueSystem2(
    ctx: System2TriggerContext,
    onDone?: (trace: System2Trace) => void
  ): Promise<void> {
    const run = async () => {
      this.isThinking = true;
      this.notify();
      try {
        const trace = await this.orchestrator.handleTrigger(
          {
            bus: this.bus,
            robot: this.robot,
            getMcp: () => structuredClone(this.mcp),
            updateMcp: (updater) => updater(this.mcp),
            addEventWatch: (rule) => this.addEventWatch(rule),
            manageInventory: (op) => this.applyInventoryMutation(op),
            simTimeSec: this.simTimeSec,
            simTime: formatSimTime(this.simTimeSec),
            locale: this.locale,
          },
          { ...ctx, locale: ctx.locale ?? this.locale }
        );
        this.traces = [trace, ...this.traces].slice(0, MAX_TRACES);
        this.recordTimelineSample(true);
        this.syncGanttSegments();
        onDone?.(trace);
      } finally {
        this.isThinking = false;
        this.notify();
      }
    };
    this.orchestrationChain = this.orchestrationChain.then(run, run);
    return this.orchestrationChain;
  }

  private handleBusPacket(pkt: HomeM2MPacket): void {
    this.packets = [pkt, ...this.packets].slice(0, MAX_PACKETS);

    // Trigger reflex slow-mo markers so users never miss arbitration moments
    if (pkt.packet_type === 'FAST_GATE_REFLEX') {
      this.pendingMarker =
        pkt.payload?.action === 'BUDGET_DROP_CURTAILMENT' ? 'CURTAILMENT' : 'FAST_GATE';
      this.reflexSlowMoTicksRemaining = 4;
    } else if (pkt.payload?.reason === 'PHYSICAL_LOCK') {
      this.pendingMarker = 'PHYSICAL_LOCK';
      this.reflexSlowMoTicksRemaining = 3;
    } else if (pkt.payload?.reason === 'PREP_REQUIRED') {
      this.pendingMarker = 'PREP_REQUIRED';
      this.reflexSlowMoTicksRemaining = 3;
    }

    // Extend fresh protein shelf life when fridge switches to partial_freeze (-3C)
    if (pkt.applianceId === 'fridge-01' && pkt.payload?.applied_mode === 'partial_freeze') {
      this.mcp.inventory = this.mcp.inventory.map((item) =>
        item.zone === 'switch_room' && item.expiry_days < 7
          ? { ...item, expiry_days: 7 }
          : item
      );
      this.bus.getNode('fridge-01')?.updateSensors({ inventory: this.mcp.inventory });
    }

    const evtName = pkt.payload?.event as string | undefined;
    if (!evtName) return;

    // 1. Fire matching EventWatchRules
    const remaining: EventWatchRule[] = [];
    for (const watch of this.mcp.eventWatches) {
      const senderMatches =
        watch.watchApplianceId === 'butler-robot'
          ? pkt.sender === 'agent://host/butler-robot'
          : watch.watchApplianceId === pkt.applianceId;
      const eventMatches = watch.conditionEvent === evtName;
      if (senderMatches && eventMatches) {
        if (watch.followUpCommand) {
          this.bus.dispatchCommand({
            targetId: watch.followUpCommand.targetId,
            modeId: watch.followUpCommand.mode,
            simTimeSec: this.simTimeSec,
            reason: watch.followUpCommand.reason,
            options: {
              durationMin: watch.followUpCommand.durationMin,
              revertToPreviousMode: watch.followUpCommand.revertToPreviousMode,
            },
          });
        }
        if (watch.followUpRobotTask) {
          this.robot.enqueueTask({
            type: watch.followUpRobotTask.type,
            targetRoom: watch.followUpRobotTask.targetRoom,
            targetPos: watch.followUpRobotTask.targetApplianceId
              ? getStandPosForAppliance(watch.followUpRobotTask.targetApplianceId)
              : undefined,
            targetApplianceId: watch.followUpRobotTask.targetApplianceId,
            durationMin: watch.followUpRobotTask.durationMin,
            priority: watch.followUpRobotTask.priority ?? 'high',
            description: watch.followUpRobotTask.description,
          });
        }
        if (!watch.oneShot) remaining.push(watch);
      } else {
        remaining.push(watch);
      }
    }
    this.mcp.eventWatches = remaining;

    // 2. Wake System 2 autonomously on high-value physical events
    if (
      AUTONOMOUS_WAKE_EVENTS.has(evtName) &&
      !(this.suppressAutonomousBudgetWake && (evtName === 'BUDGET_CURTAILED' || evtName === 'HOLD_FOR_BUDGET'))
    ) {
      void this.enqueueSystem2({
        triggerType: 'bus_event',
        description: pkt.summary,
        sourceEvent: pkt,
        simTimeSec: this.simTimeSec,
        simTime: formatSimTime(this.simTimeSec),
        locale: this.locale,
      });
    }
  }

  private recordTimelineSample(force: boolean): void {
    if (!force && this.simTimeSec - this.lastSampleSec < 10) return;
    this.lastSampleSec = this.simTimeSec;
    const sample: TimelineSample = {
      simTimeSec: this.simTimeSec,
      simTime: formatSimTime(this.simTimeSec),
      totalW: this.bus.getTotalPowerW(),
      limitW: this.bus.getPowerBudget().availablePowerBudgetW,
      byApplianceW: this.bus.getPowerByApplianceW(),
      eventMarker: this.pendingMarker,
    };
    this.pendingMarker = undefined;
    this.timeline = [...this.timeline.slice(-(MAX_TIMELINE_SAMPLES - 1)), sample];
  }

  private syncGanttSegments(): void {
    // Appliances
    for (const node of this.bus.getAllNodes()) {
      const snap = node.getSnapshot();
      const laneKey = node.id;
      const openId = this.openGanttIds.get(laneKey);
      const isIdle = snap.currentPowerW <= node.manifest.standbyPowerW;
      const kind: GanttSegment['kind'] = !snap.modifiable
        ? 'locked'
        : snap.curtailedFromMode
          ? 'curtailed'
          : 'active';

      const existing = openId ? this.ganttSegments.find((s) => s.id === openId) : undefined;
      if (isIdle) {
        if (existing) {
          existing.endSec = this.simTimeSec;
          this.openGanttIds.delete(laneKey);
        }
        continue;
      }

      if (existing && existing.phase === snap.phase && existing.kind === kind) {
        existing.endSec = this.simTimeSec;
        existing.powerW = snap.currentPowerW;
      } else {
        if (existing) existing.endSec = this.simTimeSec;
        const seg: GanttSegment = {
          id: nextCoreId('gantt'),
          laneId: node.id,
          startSec: this.simTimeSec,
          endSec: this.simTimeSec + 10,
          label: `${snap.modeLabel} (${snap.phase})`,
          phase: snap.phase,
          powerW: snap.currentPowerW,
          locked: !snap.modifiable,
          kind,
        };
        this.ganttSegments = [...this.ganttSegments.slice(-(MAX_GANTT_SEGMENTS - 1)), seg];
        this.openGanttIds.set(laneKey, seg.id);
      }
    }

    // Robot lane
    const rState = this.robot.getState();
    const robotKey = 'butler-robot';
    const openRobotId = this.openGanttIds.get(robotKey);
    const existingRobot = openRobotId ? this.ganttSegments.find((s) => s.id === openRobotId) : undefined;

    if (rState.handsState === 'free') {
      if (existingRobot) {
        existingRobot.endSec = this.simTimeSec;
        this.openGanttIds.delete(robotKey);
      }
    } else {
      const rKind: GanttSegment['kind'] =
        rState.handsState === 'moving'
          ? 'robot_move'
          : rState.handsState === 'charging'
            ? 'robot_charge'
            : 'robot_work';
      const rLabel = rState.activeTask?.description ?? rState.handsState;
      if (existingRobot && existingRobot.kind === rKind && existingRobot.label === rLabel) {
        existingRobot.endSec = this.simTimeSec;
      } else {
        if (existingRobot) existingRobot.endSec = this.simTimeSec;
        const seg: GanttSegment = {
          id: nextCoreId('gantt'),
          laneId: 'butler-robot',
          startSec: this.simTimeSec,
          endSec: this.simTimeSec + 10,
          label: rLabel,
          phase: rState.handsState,
          powerW: 0,
          locked: rState.handsState === 'manipulating',
          kind: rKind,
        };
        this.ganttSegments = [...this.ganttSegments.slice(-(MAX_GANTT_SEGMENTS - 1)), seg];
        this.openGanttIds.set(robotKey, seg.id);
      }
    }
  }
}
