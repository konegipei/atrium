// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import {
  APPLIANCE_SLOTS,
  ROOM_BOUNDS,
  computeWalkPath,
  distance2D,
  getRoomAtPoint,
} from './floorplan';
import {
  FloorObstacle,
  HomeM2MPacket,
  PROTOCOL_VERSION,
  Point2D,
  RoomId,
  VacuumState,
  formatSimTime,
  nextCoreId,
} from './protocol';

const VACUUM_SPEED_UNITS_PER_SEC = 0.42;
const OBSTACLE_COLLISION_RADIUS = 7.0;
const CLEANING_MODES = new Set(['vacuum_quiet', 'vacuum_max', 'mop_silent']);
const DEFAULT_PATROL_ORDER: RoomId[] = ['living', 'hallway', 'kitchen', 'laundry'];

/**
 * Real-coordinate autonomous SLAM robot vacuum body model.
 * Implements Stigmergy coordination:
 * - Hits floor obstacle -> emits OBSTACLE_FOUND -> records room as uncleaned -> detours non-blocking.
 * - Receives OBSTACLE_CLEARED -> emits RESUMING_UNCLEANED_AREA -> revisits room autonomously.
 */
export class VacuumBody {
  private pos: Point2D;
  private waypoints: Point2D[] = [];
  private patrolQueue: RoomId[] = [];
  private activeRoomTarget: RoomId | null = null;
  private uncleanedRooms: RoomId[] = [];
  private avoidedObstacleIds: string[] = [];
  private batterySocPct = 94;
  private lastModeId = 'dock_charge_only';
  private lastPhase = 'charging';

  constructor(initialPos?: Point2D) {
    this.pos = initialPos ? { ...initialPos } : { ...APPLIANCE_SLOTS['robo-vac-01'].pos };
  }

  public getState(): VacuumState {
    const dockPos = APPLIANCE_SLOTS['robo-vac-01'].pos;
    const isAtDock = distance2D(this.pos, dockPos) <= 2.5 && !CLEANING_MODES.has(this.lastModeId);
    return {
      pos: { ...this.pos },
      currentRoom: isAtDock ? 'dock' : getRoomAtPoint(this.pos),
      waypoints: this.waypoints.map((w) => ({ ...w })),
      uncleanedRooms: [...this.uncleanedRooms],
      avoidedObstacleIds: [...this.avoidedObstacleIds],
      modeId: this.lastModeId,
      phase: this.lastPhase,
      batterySocPct: Math.round(this.batterySocPct * 10) / 10,
      activeRoomTarget: this.activeRoomTarget,
    };
  }

  public tick(
    simTimeSec: number,
    deltaSec: number,
    modeId: string,
    phase: string,
    obstacles: FloorObstacle[]
  ): HomeM2MPacket[] {
    const events: HomeM2MPacket[] = [];
    const deltaMin = deltaSec / 60;
    const wasCleaning = CLEANING_MODES.has(this.lastModeId);
    const isCleaning = CLEANING_MODES.has(modeId);
    this.lastModeId = modeId;
    this.lastPhase = phase;

    if (isCleaning) {
      this.batterySocPct = Math.max(5, this.batterySocPct - 0.6 * deltaMin);
      if (!wasCleaning || (!this.activeRoomTarget && this.patrolQueue.length === 0)) {
        this.patrolQueue = [...DEFAULT_PATROL_ORDER];
        this.selectNextRoomTarget();
      }
      if (!this.activeRoomTarget && this.patrolQueue.length > 0) {
        this.selectNextRoomTarget();
      }

      // Move along waypoints
      let moveBudget = VACUUM_SPEED_UNITS_PER_SEC * deltaSec;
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

      // Check real-coordinate obstacle collision or uncleaned room encounter
      const currentRoom = getRoomAtPoint(this.pos);
      for (const obs of obstacles) {
        if (obs.cleared || this.avoidedObstacleIds.includes(obs.id)) continue;
        const nearObstacle = distance2D(this.pos, obs.pos) <= OBSTACLE_COLLISION_RADIUS;
        const reachedBlockedRoom =
          this.activeRoomTarget === obs.room && currentRoom === obs.room && this.waypoints.length === 0;
        if (nearObstacle || reachedBlockedRoom) {
          this.avoidedObstacleIds.push(obs.id);
          if (!this.uncleanedRooms.includes(obs.room)) {
            this.uncleanedRooms.push(obs.room);
          }
          events.push(
            this.makeBroadcast(
              simTimeSec,
              `Robot Vacuum: OBSTACLE_FOUND (${obs.kind}) in ${obs.room} — detouring non-blocking`,
              {
                event: 'OBSTACLE_FOUND',
                obstacle_id: obs.id,
                room: obs.room,
                kind: obs.kind,
                pos: { ...obs.pos },
              },
              'warning'
            )
          );
          // Detour immediately to the next room not equal to obs.room
          this.patrolQueue = this.patrolQueue.filter((r) => r !== obs.room);
          this.activeRoomTarget = null;
          this.waypoints = [];
          this.selectNextRoomTarget();
          return events;
        }
      }

      // Arrived at target room center cleanly
      if (this.waypoints.length === 0 && this.activeRoomTarget) {
        this.activeRoomTarget = null;
        if (this.patrolQueue.length > 0) {
          this.selectNextRoomTarget();
        }
      }
      return events;
    }

    // Returning / docking / charging
    const dockPos = APPLIANCE_SLOTS['robo-vac-01'].pos;
    if (distance2D(this.pos, dockPos) > 1.5) {
      if (this.waypoints.length === 0) {
        this.waypoints = computeWalkPath(this.pos, dockPos);
      }
      let moveBudget = VACUUM_SPEED_UNITS_PER_SEC * deltaSec;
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
    } else {
      this.activeRoomTarget = null;
      this.waypoints = [];
      if (modeId === 'dock_charge_only') {
        this.batterySocPct = Math.min(100, this.batterySocPct + 1.2 * deltaMin);
      }
    }
    return events;
  }

  public onObstacleCleared(
    simTimeSec: number,
    room: RoomId,
    obstacleId?: string
  ): HomeM2MPacket[] {
    if (obstacleId) {
      this.avoidedObstacleIds = this.avoidedObstacleIds.filter((id) => id !== obstacleId);
    }
    if (!this.uncleanedRooms.includes(room)) {
      return [];
    }
    this.uncleanedRooms = this.uncleanedRooms.filter((r) => r !== room);
    this.patrolQueue = [room, ...this.patrolQueue.filter((r) => r !== room)];
    this.selectNextRoomTarget();

    return [
      this.makeBroadcast(
        simTimeSec,
        `Robot Vacuum: OBSTACLE_CLEARED in ${room} — RESUMING_UNCLEANED_AREA`,
        {
          event: 'RESUMING_UNCLEANED_AREA',
          room,
          obstacle_id: obstacleId,
        },
        'success'
      ),
    ];
  }

  private selectNextRoomTarget(): void {
    const nextRoom = this.patrolQueue.shift();
    if (!nextRoom) {
      this.activeRoomTarget = null;
      this.waypoints = [];
      return;
    }
    this.activeRoomTarget = nextRoom;
    const target = ROOM_BOUNDS[nextRoom].center;
    this.waypoints = computeWalkPath(this.pos, target);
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
      latencyMs: 8,
      protocol: PROTOCOL_VERSION,
      simTimeSec,
      simTime: formatSimTime(simTimeSec),
      timestamp: Date.now(),
      packet_type: 'STATE_BROADCAST',
      sender: 'sdk://appliance/robo-vac-01',
      receiver: 'bus://atrium/broadcast',
      applianceId: 'robo-vac-01',
      severity,
      summary,
      payload: {
        current_room: getRoomAtPoint(this.pos),
        uncleaned_rooms: [...this.uncleanedRooms],
        battery_pct: Math.round(this.batterySocPct),
        ...extra,
      },
    };
  }
}
