// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

export const ISO_VIEWBOX_WIDTH = 800;
export const ISO_VIEWBOX_HEIGHT = 465;

export const ISO_ORIGIN_X = 350;
export const ISO_ORIGIN_Y = 78;
export const TILE_X = 3.8;
export const TILE_Y = 2.0;
export const Z_SCALE = 1.9;

export const DOCK_PAD_SURFACE_Z = 0.8;

export interface IsoScreenPoint {
  sx: number;
  sy: number;
}

/**
 * Shared screen-space anchor for the butler charging dock pad coil center
 * and the docked robot's ground-shadow center (guarantees 0px visual drift).
 */
export function getDockChargeScreenAnchor(dockPos: { x: number; y: number }): IsoScreenPoint {
  return projectIso(dockPos.x, dockPos.y, DOCK_PAD_SURFACE_Z);
}

/**
 * Projects 2D logical floorplan coordinates (0..100, 0..70) + elevation z into 2.5D SVG space.
 */
export function projectIso(x: number, y: number, z = 0): IsoScreenPoint {
  return {
    sx: ISO_ORIGIN_X + (x - y) * TILE_X,
    sy: ISO_ORIGIN_Y + (x + y) * TILE_Y - z * Z_SCALE,
  };
}

/**
 * Exact inverse of `projectIso(x, y, 0)` for accurate click-to-floor obstacle placement.
 */
export function unprojectIso(sx: number, sy: number): { x: number; y: number } {
  const dx = (sx - ISO_ORIGIN_X) / TILE_X;
  const dy = (sy - ISO_ORIGIN_Y) / TILE_Y;
  return {
    x: (dx + dy) / 2,
    y: (dy - dx) / 2,
  };
}

export function isoPolygon(points: Array<[number, number, number?]>): string {
  return points
    .map(([x, y, z = 0]) => {
      const p = projectIso(x, y, z);
      return `${p.sx.toFixed(1)},${p.sy.toFixed(1)}`;
    })
    .join(' ');
}

export interface IsoPrismPaths {
  top: string;
  left: string;
  right: string;
}

/**
 * Computes top, front-left, and front-right face polygons for an isometric prism
 * centered around `(cx, cy)` with logical footprint `(w, h)`, base `z0`, and height `dz`.
 */
export function isoPrismPaths(
  cx: number,
  cy: number,
  w: number,
  h: number,
  dz: number,
  z0 = 0
): IsoPrismPaths {
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const y0 = cy - h / 2;
  const y1 = cy + h / 2;
  const z1 = z0 + dz;

  return {
    top: isoPolygon([
      [x0, y0, z1],
      [x1, y0, z1],
      [x1, y1, z1],
      [x0, y1, z1],
    ]),
    // Front-left face (y = y1)
    left: isoPolygon([
      [x0, y1, z1],
      [x1, y1, z1],
      [x1, y1, z0],
      [x0, y1, z0],
    ]),
    // Front-right face (x = x1)
    right: isoPolygon([
      [x1, y0, z1],
      [x1, y1, z1],
      [x1, y1, z0],
      [x1, y0, z0],
    ]),
  };
}
