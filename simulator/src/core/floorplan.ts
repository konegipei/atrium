// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { ApplianceId, BuiltinApplianceId, Point2D, RoomId } from './protocol';

export interface RoomBounds {
  id: RoomId;
  x: number;
  y: number;
  w: number;
  h: number;
  center: Point2D;
}

export interface Doorway {
  id: string;
  from: RoomId;
  to: RoomId;
  pos: Point2D;
}

export interface ApplianceSlot {
  id: ApplianceId;
  room: RoomId;
  pos: Point2D;
  /** Where the robot stands when interacting with this appliance */
  standPos: Point2D;
  phase: 'A' | 'B';
  elevation?: number;
}

export const FLOORPLAN_WIDTH = 100;
export const FLOORPLAN_HEIGHT = 70;

/**
 * 1LDK Japandi Floorplan (pure 2D logical coordinates: 0..100 x 0..70)
 *
 *  +---------------------------+------------------+
 *  |        living             |     kitchen      |
 *  |      (0..58, 0..44)       |   (58..100,0..44)|
 *  |                           |                  |
 *  +-------------+----+--------+--------+---------+
 *  |   laundry   |    |    hallway      |
 *  | (0..38,     |    |  (38..100,      |
 *  |  44..70)    |    |   44..70)       |
 *  +-------------+----+-----------------+
 */
export const ROOM_BOUNDS: Record<RoomId, RoomBounds> = {
  living: {
    id: 'living',
    x: 0,
    y: 0,
    w: 58,
    h: 44,
    center: { x: 29, y: 24 },
  },
  kitchen: {
    id: 'kitchen',
    x: 58,
    y: 0,
    w: 42,
    h: 44,
    center: { x: 78, y: 24 },
  },
  laundry: {
    id: 'laundry',
    x: 0,
    y: 44,
    w: 38,
    h: 26,
    center: { x: 20, y: 57 },
  },
  hallway: {
    id: 'hallway',
    x: 38,
    y: 44,
    w: 62,
    h: 26,
    center: { x: 64, y: 56 },
  },
};

export const DOORWAYS: Doorway[] = [
  { id: 'd-liv-kit', from: 'living', to: 'kitchen', pos: { x: 58, y: 26 } },
  { id: 'd-liv-hal', from: 'living', to: 'hallway', pos: { x: 48, y: 44 } },
  { id: 'd-kit-hal', from: 'kitchen', to: 'hallway', pos: { x: 74, y: 44 } },
  { id: 'd-lau-hal', from: 'laundry', to: 'hallway', pos: { x: 38, y: 57 } },
];

/** Main residential breaker panel (wall-mounted on hallway/laundry north partition wall) */
export const BREAKER_PANEL_POS: Point2D = { x: 38.4, y: 47.5 };

/** Single shared logical anchor for the butler charging dock pad center */
export const BUTLER_DOCK_POS: Point2D = { x: 80, y: 58 };

export function getDockChargeLogicalPos(): Point2D {
  return { ...BUTLER_DOCK_POS };
}

/**
 * Pre-allocated spatial slots for ALL 11 Atrium appliances.
 * Phase A activates 4 core contending nodes; Phase B slots are reserved with zero rework needed.
 */
export const APPLIANCE_SLOTS: Record<BuiltinApplianceId, ApplianceSlot> = {
  // === Phase A Active Slots ===
  'ac-01': {
    id: 'ac-01',
    room: 'living',
    pos: { x: 16, y: 4 },
    standPos: { x: 20, y: 16 },
    phase: 'A',
    elevation: 18,
  },
  'rice-cooker-01': {
    id: 'rice-cooker-01',
    room: 'kitchen',
    pos: { x: 78, y: 8 },
    standPos: { x: 78, y: 19 },
    phase: 'A',
    elevation: 6,
  },
  'oven-01': {
    id: 'oven-01',
    room: 'kitchen',
    pos: { x: 93, y: 13 },
    standPos: { x: 83, y: 20 },
    phase: 'A',
    elevation: 8,
  },
  'butler-dock-01': {
    id: 'butler-dock-01',
    room: 'hallway',
    pos: { ...BUTLER_DOCK_POS },
    standPos: { ...BUTLER_DOCK_POS },
    phase: 'A',
    elevation: 0,
  },

  // === Phase B Reserved Slots (pre-allocated) ===
  'tv-01': {
    id: 'tv-01',
    room: 'living',
    pos: { x: 4, y: 24 },
    standPos: { x: 16, y: 24 },
    phase: 'B',
    elevation: 8,
  },
  'lighting-all': {
    id: 'lighting-all',
    room: 'living',
    pos: { x: 32, y: 18 },
    standPos: { x: 32, y: 24 },
    phase: 'B',
    elevation: 22,
  },
  'robo-vac-01': {
    id: 'robo-vac-01',
    room: 'living',
    pos: { x: 44, y: 8 },
    standPos: { x: 44, y: 16 },
    phase: 'B',
    elevation: 0,
  },
  'fridge-01': {
    id: 'fridge-01',
    room: 'kitchen',
    pos: { x: 63, y: 8 },
    standPos: { x: 65, y: 20 },
    phase: 'B',
    elevation: 12,
  },
  'kettle-01': {
    id: 'kettle-01',
    room: 'kitchen',
    pos: { x: 92, y: 31 },
    standPos: { x: 82, y: 31 },
    phase: 'B',
    elevation: 6,
  },
  'washer-01': {
    id: 'washer-01',
    room: 'laundry',
    pos: { x: 10, y: 50 },
    standPos: { x: 21, y: 52 },
    phase: 'B',
    elevation: 6,
  },
  'water-heater-01': {
    id: 'water-heater-01',
    room: 'laundry',
    pos: { x: 4.2, y: 62 },
    standPos: { x: 18, y: 61 },
    phase: 'B',
    elevation: 12,
  },
};

export function distance2D(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function getRoomAtPoint(pos: Point2D): RoomId {
  if (pos.y < 44) {
    return pos.x < 58 ? 'living' : 'kitchen';
  }
  return pos.x < 38 ? 'laundry' : 'hallway';
}

export function getDoorway(a: RoomId, b: RoomId): Point2D | null {
  const found = DOORWAYS.find(
    (d) => (d.from === a && d.to === b) || (d.from === b && d.to === a)
  );
  return found ? { ...found.pos } : null;
}

/**
 * Deterministic doorway-aware waypoint pathfinder between any two points on the 1LDK plan.
 */
export function computeWalkPath(from: Point2D, to: Point2D): Point2D[] {
  const fromRoom = getRoomAtPoint(from);
  const toRoom = getRoomAtPoint(to);

  if (fromRoom === toRoom) {
    return distance2D(from, to) < 0.5 ? [] : [{ x: to.x, y: to.y }];
  }

  const directDoor = getDoorway(fromRoom, toRoom);
  if (directDoor) {
    return [directDoor, { x: to.x, y: to.y }];
  }

  // All non-adjacent room pairs connect cleanly via hallway
  const toHall = getDoorway(fromRoom, 'hallway');
  const fromHall = getDoorway('hallway', toRoom);
  const waypoints: Point2D[] = [];
  if (toHall) waypoints.push(toHall);
  if (fromHall) waypoints.push(fromHall);
  waypoints.push({ x: to.x, y: to.y });
  return waypoints;
}

export function pathLength(from: Point2D, waypoints: Point2D[]): number {
  let total = 0;
  let curr = from;
  for (const wp of waypoints) {
    total += distance2D(curr, wp);
    curr = wp;
  }
  return total;
}

const CUSTOM_APPLIANCE_SLOTS = new Map<string, ApplianceSlot>();

export function registerCustomApplianceSlot(
  id: string,
  room: RoomId,
  pos?: Point2D,
  elevation = 6
): ApplianceSlot {
  const bounds = ROOM_BOUNDS[room] ?? ROOM_BOUNDS.kitchen;
  const resolvedPos: Point2D = pos ? { x: pos.x, y: pos.y } : { ...bounds.center };
  const standPos: Point2D = {
    x: Math.max(bounds.x + 4, Math.min(bounds.x + bounds.w - 4, resolvedPos.x)),
    y: Math.max(bounds.y + 4, Math.min(bounds.y + bounds.h - 4, resolvedPos.y + 8)),
  };
  const slot: ApplianceSlot = {
    id,
    room,
    pos: resolvedPos,
    standPos,
    phase: 'B',
    elevation,
  };
  CUSTOM_APPLIANCE_SLOTS.set(id, slot);
  return slot;
}

export function getApplianceSlot(id: ApplianceId): ApplianceSlot | undefined {
  if (id in APPLIANCE_SLOTS) {
    return APPLIANCE_SLOTS[id as BuiltinApplianceId];
  }
  return CUSTOM_APPLIANCE_SLOTS.get(id);
}

export function getStandPosForAppliance(id: ApplianceId): Point2D {
  const slot = getApplianceSlot(id);
  if (slot) return { ...slot.standPos };
  return { ...ROOM_BOUNDS.kitchen.center };
}
