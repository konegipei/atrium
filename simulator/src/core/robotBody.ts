// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import {
  APPLIANCE_SLOTS,
  computeWalkPath,
  distance2D,
  getDockChargeLogicalPos,
  getRoomAtPoint,
  getStandPosForAppliance,
  pathLength,
} from './floorplan';
import {
  ApplianceId,
  HomeM2MPacket,
  PROTOCOL_VERSION,
  Point2D,
  RobotAvailabilitySummary,
  RobotHandsState,
  RobotState,
  RobotTask,
  RobotTaskType,
  RoomId,
  formatSimTime,
  nextCoreId,
} from './protocol';

export interface EnqueueRobotTaskInput {
  type: RobotTaskType;
  targetRoom: RoomId;
  targetPos?: Point2D;
  targetApplianceId?: ApplianceId;
  targetObstacleId?: string;
  durationMin: number;
  priority?: 'normal' | 'high';
  description: string;
}

export interface RobotTickResult {
  events: HomeM2MPacket[];
  completedPrepApplianceIds: ApplianceId[];
  clearedObstacleIds: string[];
  completedTasks: RobotTask[];
}

const WALK_SPEED_UNITS_PER_SEC = 0.65; // ~39 units/min -> crosses rooms in ~1-1.5 sim-min
const IDLE_DRAIN_PCT_PER_MIN = 0.05;
const WALK_DRAIN_PCT_PER_MIN = 0.35;
const WORK_DRAIN_PCT_PER_MIN = 0.55;
const LOW_BATTERY_THRESHOLD_PCT = 25;
const CHARGED_THRESHOLD_PCT = 90;

const CHARGE_RATE_PCT_PER_MIN: Record<string, number> = {
  idle: 0,
  trickle_charge: 0.4,
  fast_charge: 1.8,
  wireless_boost: 2.6,
};

/**
 * Embodied Domestic AI Robot Physical Body Model.
 * - Real 2D coordinates and doorway-aware waypoint walking.
 * - Exclusive dual-hand locking: cannot run two manipulation tasks concurrently.
 * - Realistic battery drain and charging tied to `butler-dock-01` power mode.
 */
export class RobotBody {
  private pos: Point2D;
  private waypoints: Point2D[] = [];
  private handsState: RobotHandsState = 'free';
  private batterySocPct: number;
  private activeTask: RobotTask | null = null;
  private taskQueue: RobotTask[] = [];
  private completedTasksCount = 0;
  private lowBatteryAlerted = false;

  constructor(initial: { pos?: Point2D; batterySocPct?: number } = {}) {
    this.pos = initial.pos ? { ...initial.pos } : { x: 24, y: 29 };
    this.batterySocPct = initial.batterySocPct ?? 86;
  }

  public getState(): RobotState {
    return {
      pos: { ...this.pos },
      currentRoom: getRoomAtPoint(this.pos),
      waypoints: this.waypoints.map((w) => ({ ...w })),
      handsState: this.handsState,
      batterySocPct: Math.round(this.batterySocPct * 10) / 10,
      isDocked: this.isAtDock(),
      activeTask: this.activeTask ? { ...this.activeTask } : null,
      taskQueue: this.taskQueue.map((t) => ({ ...t })),
      completedTasksCount: this.completedTasksCount,
    };
  }

  public isAtDock(): boolean {
    const dockPos = getDockChargeLogicalPos();
    return distance2D(this.pos, dockPos) <= 2.5;
  }

  public setBatterySoc(socPct: number, simTimeSec: number): HomeM2MPacket[] {
    this.batterySocPct = Math.max(0, Math.min(100, socPct));
    const events: HomeM2MPacket[] = [];
    if (this.batterySocPct <= LOW_BATTERY_THRESHOLD_PCT) {
      this.lowBatteryAlerted = true;
      events.push(
        this.makeBroadcast(
          simTimeSec,
          `Butler Robot: Low battery alert (${Math.round(this.batterySocPct)}% SoC)`,
          { event: 'ROBOT_LOW_BATTERY', battery_soc_pct: Math.round(this.batterySocPct) },
          'warning'
        )
      );
    } else if (this.batterySocPct >= CHARGED_THRESHOLD_PCT) {
      this.lowBatteryAlerted = false;
    }
    return events;
  }

  public getAvailabilitySummary(): RobotAvailabilitySummary {
    const remainingActiveMin = this.activeTask
      ? (this.activeTask.remainingSec + pathLength(this.pos, this.waypoints) / WALK_SPEED_UNITS_PER_SEC) / 60
      : 0;
    const queuedMin = this.taskQueue.reduce((acc, t) => acc + t.durationSec / 60 + 1.0, 0);

    return {
      isBusy: this.handsState === 'moving' || this.handsState === 'manipulating',
      handsState: this.handsState,
      currentRoom: getRoomAtPoint(this.pos),
      batterySocPct: Math.round(this.batterySocPct),
      isDocked: this.isAtDock(),
      estimatedFreeInMin: Math.round((remainingActiveMin + queuedMin) * 10) / 10,
      activeTask: this.activeTask ? { ...this.activeTask } : null,
      queueLength: this.taskQueue.length,
    };
  }

  public enqueueTask(input: EnqueueRobotTaskInput): RobotTask {
    const targetPos =
      input.targetPos ??
      (input.type === 'charge_at_dock' || input.targetApplianceId === 'butler-dock-01'
        ? getDockChargeLogicalPos()
        : input.targetApplianceId
          ? getStandPosForAppliance(input.targetApplianceId)
          : { ...APPLIANCE_SLOTS['ac-01'].standPos });

    const task: RobotTask = {
      id: nextCoreId('rtask'),
      type: input.type,
      targetRoom: input.targetRoom,
      targetPos: { ...targetPos },
      targetApplianceId: input.targetApplianceId,
      targetObstacleId: input.targetObstacleId,
      durationSec: Math.max(0, Math.round(input.durationMin * 60)),
      remainingSec: Math.max(0, Math.round(input.durationMin * 60)),
      priority: input.priority ?? 'normal',
      description: input.description,
      status: 'queued',
    };

    if (task.priority === 'high') {
      const insertIdx = this.taskQueue.findIndex((t) => t.priority !== 'high');
      if (insertIdx === -1) this.taskQueue.push(task);
      else this.taskQueue.splice(insertIdx, 0, task);
    } else {
      this.taskQueue.push(task);
    }

    // Start immediately if hands are free or just charging
    if (!this.activeTask || (this.activeTask.type === 'charge_at_dock' && task.priority === 'high' && task.type !== 'charge_at_dock')) {
      this.startNextTaskIfAvailable(0);
    }

    return { ...task };
  }

  private startNextTaskIfAvailable(simTimeSec: number): HomeM2MPacket[] {
    if (this.taskQueue.length === 0) return [];
    const next = this.taskQueue.shift()!;
    this.activeTask = next;
    this.activeTask.startedAtSec = simTimeSec;

    const path = computeWalkPath(this.pos, next.targetPos);
    if (path.length > 0) {
      this.waypoints = path;
      this.activeTask.status = 'walking';
      this.handsState = 'moving';
    } else {
      this.waypoints = [];
      this.activeTask.status = 'executing';
      this.handsState = next.type === 'charge_at_dock' ? 'charging' : 'manipulating';
    }

    return [];
  }

  public tick(simTimeSec: number, deltaSec: number, dockModeId: string): RobotTickResult {
    const events: HomeM2MPacket[] = [];
    const completedPrepApplianceIds: ApplianceId[] = [];
    const clearedObstacleIds: string[] = [];
    const completedTasks: RobotTask[] = [];
    const deltaMin = deltaSec / 60;

    if (!this.activeTask && this.taskQueue.length > 0) {
      events.push(...this.startNextTaskIfAvailable(simTimeSec));
    }

    // Battery dynamics
    if (this.isAtDock() && dockModeId !== 'idle') {
      const rate = CHARGE_RATE_PCT_PER_MIN[dockModeId] ?? 0;
      this.batterySocPct = Math.min(100, this.batterySocPct + rate * deltaMin);
      if (this.batterySocPct >= CHARGED_THRESHOLD_PCT && this.lowBatteryAlerted) {
        this.lowBatteryAlerted = false;
        events.push(
          this.makeBroadcast(
            simTimeSec,
            `Butler Robot: Recharged to ${Math.round(this.batterySocPct)}% SoC`,
            { event: 'ROBOT_CHARGED', battery_soc_pct: Math.round(this.batterySocPct) },
            'success'
          )
        );
      }
    } else {
      const drainRate =
        this.handsState === 'manipulating'
          ? WORK_DRAIN_PCT_PER_MIN
          : this.handsState === 'moving'
            ? WALK_DRAIN_PCT_PER_MIN
            : IDLE_DRAIN_PCT_PER_MIN;
      this.batterySocPct = Math.max(0, this.batterySocPct - drainRate * deltaMin);
      if (this.batterySocPct <= LOW_BATTERY_THRESHOLD_PCT && !this.lowBatteryAlerted) {
        this.lowBatteryAlerted = true;
        events.push(
          this.makeBroadcast(
            simTimeSec,
            `Butler Robot: Low battery alert (${Math.round(this.batterySocPct)}% SoC)`,
            { event: 'ROBOT_LOW_BATTERY', battery_soc_pct: Math.round(this.batterySocPct) },
            'warning'
          )
        );
      }
    }

    if (!this.activeTask) {
      this.handsState = this.isAtDock() && dockModeId !== 'idle' ? 'charging' : 'free';
      return { events, completedPrepApplianceIds, clearedObstacleIds, completedTasks };
    }

    // Walking phase
    if (this.activeTask.status === 'walking') {
      let moveBudget = WALK_SPEED_UNITS_PER_SEC * deltaSec;
      while (moveBudget > 0 && this.waypoints.length > 0) {
        const nextWp = this.waypoints[0];
        const dist = distance2D(this.pos, nextWp);
        if (dist <= moveBudget) {
          this.pos = { ...nextWp };
          moveBudget -= dist;
          this.waypoints.shift();
        } else {
          const ratio = moveBudget / dist;
          this.pos = {
            x: this.pos.x + (nextWp.x - this.pos.x) * ratio,
            y: this.pos.y + (nextWp.y - this.pos.y) * ratio,
          };
          moveBudget = 0;
        }
      }

      if (this.waypoints.length === 0) {
        if (this.activeTask.type === 'charge_at_dock') {
          this.pos = getDockChargeLogicalPos();
        }
        this.activeTask.status = 'executing';
        this.handsState = this.activeTask.type === 'charge_at_dock' ? 'charging' : 'manipulating';
        events.push(
          this.makeBroadcast(
            simTimeSec,
            `Butler Robot: Arrived in ${getRoomAtPoint(this.pos)} for "${this.activeTask.description}"`,
            { event: 'ROBOT_ARRIVED', room: getRoomAtPoint(this.pos), task_id: this.activeTask.id },
            'info'
          )
        );
      }
      return { events, completedPrepApplianceIds, clearedObstacleIds, completedTasks };
    }

    // Executing phase
    if (this.activeTask.status === 'executing') {
      if (this.activeTask.type === 'charge_at_dock') {
        this.handsState = 'charging';
        if (this.batterySocPct >= CHARGED_THRESHOLD_PCT) {
          const done = { ...this.activeTask, status: 'completed' as const, completedAtSec: simTimeSec, remainingSec: 0 };
          completedTasks.push(done);
          this.completedTasksCount += 1;
          this.activeTask = null;
          this.handsState = 'free';
          events.push(
            this.makeBroadcast(
              simTimeSec,
              `Butler Robot: Charging task complete (${Math.round(this.batterySocPct)}% SoC)`,
              { event: 'ROBOT_TASK_COMPLETED', task_id: done.id, task_type: done.type },
              'success'
            )
          );
        }
        return { events, completedPrepApplianceIds, clearedObstacleIds, completedTasks };
      }

      this.activeTask.remainingSec = Math.max(0, this.activeTask.remainingSec - deltaSec);
      if (this.activeTask.remainingSec === 0) {
        const done = { ...this.activeTask, status: 'completed' as const, completedAtSec: simTimeSec };
        completedTasks.push(done);
        this.completedTasksCount += 1;
        this.activeTask = null;
        this.handsState = 'free';

        if (done.type === 'prep_appliance' && done.targetApplianceId) {
          completedPrepApplianceIds.push(done.targetApplianceId);
          events.push(
            this.makeBroadcast(
              simTimeSec,
              `Butler Robot: Physical prep completed for ${done.targetApplianceId}`,
              {
                event: 'ROBOT_PREP_COMPLETED',
                appliance_id: done.targetApplianceId,
                task_id: done.id,
              },
              'success'
            )
          );
        } else if (done.type === 'clear_obstacle' && done.targetObstacleId) {
          clearedObstacleIds.push(done.targetObstacleId);
          events.push(
            this.makeBroadcast(
              simTimeSec,
              `Butler Robot: Cleared obstacle (${done.targetObstacleId}) in ${done.targetRoom}`,
              {
                event: 'OBSTACLE_CLEARED',
                obstacle_id: done.targetObstacleId,
                room: done.targetRoom,
              },
              'success'
            )
          );
        } else {
          events.push(
            this.makeBroadcast(
              simTimeSec,
              `Butler Robot: Completed "${done.description}"`,
              { event: 'ROBOT_TASK_COMPLETED', task_id: done.id, task_type: done.type },
              'success'
            )
          );
        }

        if (this.taskQueue.length > 0) {
          events.push(...this.startNextTaskIfAvailable(simTimeSec));
        }
      }
    }

    return { events, completedPrepApplianceIds, clearedObstacleIds, completedTasks };
  }

  private makeBroadcast(
    simTimeSec: number,
    summary: string,
    extra: Record<string, unknown>,
    severity: HomeM2MPacket['severity']
  ): HomeM2MPacket {
    return {
      id: nextCoreId('pkt'),
      tier: 'system1',
      latencyMs: 12,
      protocol: PROTOCOL_VERSION,
      simTimeSec,
      simTime: formatSimTime(simTimeSec),
      timestamp: Date.now(),
      packet_type: 'STATE_BROADCAST',
      sender: 'agent://host/butler-robot',
      receiver: 'bus://atrium/broadcast',
      severity,
      summary,
      payload: extra,
    };
  }
}
