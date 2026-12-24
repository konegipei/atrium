// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import React, { useState } from 'react';
import { ApplianceId, ApplianceSnapshot, getApplianceSlot } from '../../core';
import { TranslationKey } from '../../i18n/dict';
import {
  DOCK_PAD_SURFACE_Z,
  ISO_VIEWBOX_HEIGHT,
  ISO_VIEWBOX_WIDTH,
  getDockChargeScreenAnchor,
  isoPolygon,
  isoPrismPaths,
  projectIso,
} from './isoProjection';

interface ApplianceSpritesProps {
  appliances: Record<string, ApplianceSnapshot>;
  selectedApplianceId: ApplianceId | null;
  onSelectAppliance: (id: ApplianceId) => void;
  vacuumAway?: boolean;
  t: (key: TranslationKey) => string;
}

interface PillOffset {
  dx: number;
  dy: number;
}

const MICRO_PILL_OFFSETS: Record<string, PillOffset> = {
  'ac-01': { dx: 0, dy: -16 },
  'tv-01': { dx: 0, dy: -14 },
  'lighting-all': { dx: 0, dy: -14 },
  'robo-vac-01': { dx: 0, dy: -15 },
  'fridge-01': { dx: 0, dy: -13 },
  'rice-cooker-01': { dx: 0, dy: -19 },
  'oven-01': { dx: 0, dy: -13 },
  'kettle-01': { dx: 0, dy: -18 },
  'washer-01': { dx: 0, dy: -13 },
  'water-heater-01': { dx: 0, dy: -13 },
  'butler-dock-01': { dx: 0, dy: 20 },
};

function getFocusFootprint(id: string): { rx: number; ry: number; z?: number } {
  switch (id) {
    case 'ac-01':
      return { rx: 28, ry: 11, z: 12.5 };
    case 'tv-01':
      return { rx: 32, ry: 14 };
    case 'lighting-all':
      return { rx: 18, ry: 9.5, z: 20 };
    case 'robo-vac-01':
      return { rx: 15, ry: 8.5 };
    case 'fridge-01':
      return { rx: 23, ry: 12.5 };
    case 'rice-cooker-01':
      return { rx: 16, ry: 9 };
    case 'oven-01':
      return { rx: 22, ry: 11.5 };
    case 'kettle-01':
      return { rx: 14, ry: 8 };
    case 'washer-01':
      return { rx: 20, ry: 11 };
    case 'water-heater-01':
      return { rx: 17, ry: 9.5 };
    case 'butler-dock-01':
      return { rx: 25, ry: 13.5 };
    default:
      return { rx: 18, ry: 10 };
  }
}

function getTooltipAnchor(id: string, x: number, y: number): { sx: number; sy: number; preferBelow?: boolean; preferLeft?: boolean } {
  switch (id) {
    case 'ac-01': {
      const p = projectIso(x, y, 12);
      return { sx: p.sx, sy: p.sy + 14, preferBelow: true };
    }
    case 'tv-01': {
      const p = projectIso(x, y, 18.0);
      return { sx: p.sx, sy: p.sy };
    }
    case 'washer-01': {
      const p = projectIso(x, y, 15.0);
      return { sx: p.sx, sy: p.sy };
    }
    case 'fridge-01': {
      const p = projectIso(x, y, 18.5);
      return { sx: p.sx, sy: p.sy };
    }
    case 'lighting-all': {
      const p = projectIso(x, y, 22);
      return { sx: p.sx, sy: p.sy };
    }
    case 'water-heater-01': {
      const p = projectIso(x, y, 15.5);
      return { sx: p.sx, sy: p.sy };
    }
    case 'oven-01': {
      const p = projectIso(x, y, 7.5);
      return { sx: p.sx - 12, sy: p.sy, preferLeft: true };
    }
    case 'kettle-01': {
      const p = projectIso(x, y, 7.0);
      return { sx: p.sx - 12, sy: p.sy, preferLeft: true };
    }
    case 'butler-dock-01': {
      const p = projectIso(x, y, 0.8);
      return { sx: p.sx, sy: p.sy + 18, preferBelow: true };
    }
    default: {
      const p = projectIso(x, y, 9.5);
      return { sx: p.sx, sy: p.sy };
    }
  }
}

interface SpriteGeometryArgs {
  snap: ApplianceSnapshot;
  x: number;
  y: number;
  topFill: string;
  strokeColor: string;
  strokeW: number;
  isLocked: boolean;
  isCurtailed: boolean;
  vacuumAway: boolean;
}

function isoRightFaceCircle(
  xFace: number,
  cy: number,
  cz: number,
  rY: number,
  rZ: number,
  segments = 24
): string {
  const pts: Array<[number, number, number]> = [];
  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    pts.push([xFace, cy + Math.cos(theta) * rY, cz + Math.sin(theta) * rZ]);
  }
  return isoPolygon(pts);
}

function renderApplianceGeometry({
  snap,
  x,
  y,
  topFill,
  strokeColor,
  strokeW,
  isLocked,
  isCurtailed,
  vacuumAway,
}: SpriteGeometryArgs): { node: React.ReactNode; pillAnchor: { sx: number; sy: number } } {
  switch (snap.id) {
    case 'ac-01': {
      // Wall-mounted slim horizontal unit with louver slits & delicate airflow curves
      const z0 = 12.5;
      const dz = 4.0;
      const w = 13.5;
      const h = 3.6;
      const prism = isoPrismPaths(x, y, w, h, dz, z0);
      const y1 = y + h / 2;
      const l1a = projectIso(x - w / 2 + 1.2, y1 + 0.05, z0 + 1.3);
      const l1b = projectIso(x + w / 2 - 1.2, y1 + 0.05, z0 + 1.3);
      const l2a = projectIso(x - w / 2 + 1.2, y1 + 0.05, z0 + 0.65);
      const l2b = projectIso(x + w / 2 - 1.2, y1 + 0.05, z0 + 0.65);
      const led = projectIso(x + w / 2 - 1.4, y1 + 0.05, z0 + 2.8);
      const topCenter = projectIso(x, y, z0 + dz);
      const airStart = [
        projectIso(x - 4.0, y1, z0 + 0.3),
        projectIso(x, y1, z0 + 0.3),
        projectIso(x + 4.0, y1, z0 + 0.3),
      ];
      return {
        pillAnchor: topCenter,
        node: (
          <g>
            <polygon points={prism.top} fill={topFill} stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={prism.left} fill="var(--iso-appliance-left)" stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={prism.right} fill="var(--iso-appliance-right)" stroke={strokeColor} strokeWidth={strokeW} />
            <line x1={l1a.sx} y1={l1a.sy} x2={l1b.sx} y2={l1b.sy} stroke="var(--iso-detail-stroke)" strokeWidth="0.95" />
            <line x1={l2a.sx} y1={l2a.sy} x2={l2b.sx} y2={l2b.sy} stroke="var(--iso-metal-dark)" strokeWidth="1.05" />
            <circle
              cx={led.sx}
              cy={led.sy}
              r="1.4"
              fill={snap.isOn ? 'var(--accent-teal)' : 'var(--iso-detail-stroke)'}
              pointerEvents="none"
            />
            {snap.isOn && snap.modeId !== 'fan_only' && (
              <g pointerEvents="none" opacity="0.72">
                {airStart.map((p, idx) => (
                  <path
                    key={idx}
                    d={`M ${p.sx.toFixed(1)} ${p.sy.toFixed(1)} q -3 6 -6 12`}
                    fill="none"
                    stroke="var(--iso-cool-air)"
                    strokeWidth="1.15"
                    strokeLinecap="round"
                    strokeDasharray="2.5 3"
                    className="iso-flow-active"
                  />
                ))}
              </g>
            )}
          </g>
        ),
      };
    }

    case 'tv-01': {
      // White-oak lowboard + center stand + 16:9-proportioned dark screen panel
      const boardW = 4.6;
      const boardH = 16.4;
      const boardDz = 2.8;
      const boardPrism = isoPrismPaths(x, y, boardW, boardH, boardDz, 0);
      const bx1 = x + boardW / 2;
      const shelfA = projectIso(bx1 + 0.05, y - boardH / 2 + 0.5, 1.4);
      const shelfB = projectIso(bx1 + 0.05, y + boardH / 2 - 0.5, 1.4);
      const centerSeamTop = projectIso(bx1 + 0.05, y, 2.4);
      const centerSeamBot = projectIso(bx1 + 0.05, y, 0.4);

      const standBase = isoPrismPaths(x - 0.3, y, 2.0, 4.2, 0.35, boardDz);
      const neckBot = projectIso(x - 0.4, y, 3.0);
      const neckTop = projectIso(x - 0.4, y, 4.7);

      const scrX = x - 0.4;
      const scrW = 1.1;
      const scrH = 12.6;
      const scrZ0 = 4.5;
      const scrDz = 12.9; // top at z = 17.4 (< wallHeight 20)
      const scrPrism = isoPrismPaths(scrX, y, scrW, scrH, scrDz, scrZ0);
      const sx1 = scrX + scrW / 2;
      const screenInset = isoPolygon([
        [sx1 + 0.05, y - scrH / 2 + 0.65, scrZ0 + scrDz - 0.85],
        [sx1 + 0.05, y + scrH / 2 - 0.65, scrZ0 + scrDz - 0.85],
        [sx1 + 0.05, y + scrH / 2 - 0.65, scrZ0 + 0.85],
        [sx1 + 0.05, y - scrH / 2 + 0.65, scrZ0 + 0.85],
      ]);
      const g0 = projectIso(sx1 + 0.08, y - 3.6, scrZ0 + scrDz - 2.2);
      const g1 = projectIso(sx1 + 0.08, y + 1.8, scrZ0 + 2.4);
      const led = projectIso(sx1 + 0.08, y + scrH / 2 - 1.2, scrZ0 + 0.45);
      const topCenter = projectIso(scrX, y, scrZ0 + scrDz);
      return {
        pillAnchor: topCenter,
        node: (
          <g>
            {/* White-oak lowboard */}
            <polygon points={boardPrism.top} fill="var(--iso-oak-top)" stroke="var(--iso-oak-stroke)" strokeWidth={strokeW * 0.9} />
            <polygon points={boardPrism.left} fill="var(--iso-oak-left)" stroke="var(--iso-oak-stroke)" strokeWidth={strokeW * 0.9} />
            <polygon points={boardPrism.right} fill="var(--iso-oak-right)" stroke="var(--iso-oak-stroke)" strokeWidth={strokeW * 0.9} />
            <line x1={shelfA.sx} y1={shelfA.sy} x2={shelfB.sx} y2={shelfB.sy} stroke="var(--iso-oak-stroke)" strokeWidth="0.75" pointerEvents="none" />
            <line x1={centerSeamTop.sx} y1={centerSeamTop.sy} x2={centerSeamBot.sx} y2={centerSeamBot.sy} stroke="var(--iso-oak-stroke)" strokeWidth="0.75" pointerEvents="none" />
            {/* Center stand base & neck */}
            <polygon points={standBase.top} fill="var(--iso-metal-dark)" stroke="var(--iso-screen-dark)" strokeWidth="0.7" />
            <polygon points={standBase.left} fill="var(--iso-screen-dark)" stroke="var(--iso-screen-dark)" strokeWidth="0.6" />
            <polygon points={standBase.right} fill="var(--iso-screen-dark)" stroke="var(--iso-screen-dark)" strokeWidth="0.6" />
            <line x1={neckBot.sx} y1={neckBot.sy} x2={neckTop.sx} y2={neckTop.sy} stroke="var(--iso-metal-dark)" strokeWidth="2.4" strokeLinecap="round" />
            {/* 16:9-proportioned dark screen panel */}
            <polygon points={scrPrism.top} fill="var(--iso-metal-dark)" stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={scrPrism.left} fill="var(--iso-metal-dark)" stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={scrPrism.right} fill="var(--iso-screen-dark)" stroke={strokeColor} strokeWidth={strokeW} />
            <polygon
              points={screenInset}
              fill={snap.isOn ? 'var(--accent-teal-soft)' : 'var(--iso-screen-dark)'}
              opacity={snap.isOn ? '0.28' : '1'}
              stroke="var(--iso-screen-glint)"
              strokeWidth="0.6"
              pointerEvents="none"
            />
            <line
              x1={g0.sx}
              y1={g0.sy}
              x2={g1.sx}
              y2={g1.sy}
              stroke={snap.isOn ? 'var(--iso-glass-highlight)' : 'var(--iso-screen-glint)'}
              strokeWidth="1.1"
              strokeLinecap="round"
              opacity={snap.isOn ? '0.55' : '0.68'}
              pointerEvents="none"
            />
            <circle
              cx={led.sx}
              cy={led.sy}
              r="1.0"
              fill={snap.isOn ? 'var(--accent-teal)' : 'var(--iso-screen-glint)'}
              pointerEvents="none"
            />
          </g>
        ),
      };
    }

    case 'lighting-all': {
      // Floating thin ceiling disc + subtle circular floor glow when on
      const ground = projectIso(x, y, 0);
      const disc = projectIso(x, y, 20);
      const isLit = snap.modeId !== 'off';
      const isBright = snap.modeId === 'bright';
      return {
        pillAnchor: disc,
        node: (
          <g>
            {isLit && (
              <ellipse
                cx={ground.sx}
                cy={ground.sy}
                rx={isBright ? 30 : 20}
                ry={isBright ? 15 : 10}
                fill="var(--iso-light-glow)"
                opacity={isBright ? '0.32' : '0.18'}
                pointerEvents="none"
              />
            )}
            {/* Subtle ceiling suspension stem */}
            <line
              x1={disc.sx}
              y1={disc.sy - 6}
              x2={disc.sx}
              y2={disc.sy - 1.5}
              stroke="var(--iso-detail-stroke)"
              strokeWidth="0.9"
              opacity="0.55"
            />
            {/* Thin floating disc rim */}
            <ellipse
              cx={disc.sx}
              cy={disc.sy + 1.8}
              rx="12"
              ry="6"
              fill={isLit ? 'var(--iso-light-glow)' : 'var(--iso-appliance-right)'}
              stroke={strokeColor}
              strokeWidth={strokeW}
            />
            <ellipse
              cx={disc.sx}
              cy={disc.sy}
              rx="12"
              ry="6"
              fill={topFill}
              stroke={strokeColor}
              strokeWidth={strokeW}
            />
            <ellipse
              cx={disc.sx}
              cy={disc.sy}
              rx="4.2"
              ry="2.1"
              fill={isLit ? 'var(--iso-light-glow)' : 'var(--iso-slot-fill)'}
              opacity={isLit ? '0.75' : '0.8'}
              pointerEvents="none"
            />
          </g>
        ),
      };
    }

    case 'washer-01': {
      // Tall upright drum washer (between oven 6.8 and fridge 17.6) with double-ring porthole glass & top control bar
      const w = 6.8;
      const h = 7.0;
      const dz = 14.4;
      const prism = isoPrismPaths(x, y, w, h, dz, 0);
      const x1 = x + w / 2;
      const xFace = x1 + 0.06;
      const ctrlA = projectIso(xFace, y - h / 2 + 0.35, 11.6);
      const ctrlB = projectIso(xFace, y + h / 2 - 0.35, 11.6);
      const detTop = projectIso(xFace, y + 1.1, 14.05);
      const detBot = projectIso(xFace, y + 1.1, 11.6);
      const dial = projectIso(xFace, y - 0.5, 12.9);
      const statusLed = projectIso(xFace, y - 2.1, 12.9);
      const outerRing = isoRightFaceCircle(xFace, y, 7.1, 2.55, 3.55);
      const innerRing = isoRightFaceCircle(xFace + 0.02, y, 7.1, 2.22, 3.08);
      const darkGlass = isoRightFaceCircle(xFace + 0.03, y, 7.1, 1.92, 2.66);
      const glint1a = projectIso(x1 + 0.09, y - 0.95, 8.95);
      const glint1b = projectIso(x1 + 0.09, y + 0.85, 5.55);
      const glint2a = projectIso(x1 + 0.09, y - 0.1, 9.2);
      const glint2b = projectIso(x1 + 0.09, y + 1.25, 6.7);
      const topCenter = projectIso(x, y, dz);
      return {
        pillAnchor: topCenter,
        node: (
          <g>
            <polygon points={prism.top} fill={topFill} stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={prism.left} fill="var(--iso-appliance-left)" stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={prism.right} fill="var(--iso-appliance-right)" stroke={strokeColor} strokeWidth={strokeW} />
            {/* Top control bar & detergent dispenser seam */}
            <line x1={ctrlA.sx} y1={ctrlA.sy} x2={ctrlB.sx} y2={ctrlB.sy} stroke="var(--iso-detail-stroke)" strokeWidth="0.9" pointerEvents="none" />
            <line x1={detTop.sx} y1={detTop.sy} x2={detBot.sx} y2={detBot.sy} stroke="var(--iso-detail-stroke)" strokeWidth="0.8" pointerEvents="none" />
            <circle cx={dial.sx} cy={dial.sy} r="1.6" fill="var(--iso-metal-dark)" pointerEvents="none" />
            <circle cx={statusLed.sx} cy={statusLed.sy} r="1.15" fill={snap.isOn ? 'var(--accent-teal)' : 'var(--iso-detail-stroke)'} pointerEvents="none" />
            {/* Large circular double-ring dark glass porthole */}
            <polygon
              points={outerRing}
              fill="var(--iso-metal-dark)"
              stroke={isLocked ? 'var(--status-vermilion)' : 'var(--iso-appliance-stroke)'}
              strokeWidth="0.95"
              pointerEvents="none"
            />
            <polygon
              points={innerRing}
              fill="none"
              stroke="var(--iso-appliance-top)"
              strokeWidth="0.75"
              opacity="0.85"
              pointerEvents="none"
            />
            <polygon
              points={darkGlass}
              fill={snap.isOn ? 'var(--accent-teal)' : 'var(--iso-screen-dark)'}
              opacity={snap.isOn ? '0.78' : '0.94'}
              pointerEvents="none"
            />
            <line x1={glint1a.sx} y1={glint1a.sy} x2={glint1b.sx} y2={glint1b.sy} stroke="var(--iso-glass-highlight)" strokeWidth="1.25" strokeLinecap="round" opacity="0.78" pointerEvents="none" />
            <line x1={glint2a.sx} y1={glint2a.sy} x2={glint2b.sx} y2={glint2b.sy} stroke="var(--iso-glass-highlight)" strokeWidth="0.8" strokeLinecap="round" opacity="0.55" pointerEvents="none" />
          </g>
        ),
      };
    }

    case 'water-heater-01': {
      // Wall-mounted slim vertical box + 2 lower pipes + status LED
      const w = 3.0;
      const h = 6.2;
      const z0 = 5.6;
      const dz = 9.4;
      const prism = isoPrismPaths(x, y, w, h, dz, z0);
      const p1Top = projectIso(x + 0.4, y - 1.3, z0);
      const p1Bot = projectIso(x + 0.4, y - 1.3, 0);
      const p2Top = projectIso(x + 0.4, y + 1.3, z0);
      const p2Bot = projectIso(x + 0.4, y + 1.3, 0);
      const led = projectIso(x + w / 2 + 0.06, y + 1.2, z0 + 2.4);
      const panelLineA = projectIso(x + w / 2 + 0.06, y - 1.8, z0 + 7.2);
      const panelLineB = projectIso(x + w / 2 + 0.06, y + 1.8, z0 + 7.2);
      const topCenter = projectIso(x, y, z0 + dz);
      return {
        pillAnchor: topCenter,
        node: (
          <g>
            {/* Twin lower vertical pipes */}
            <line x1={p1Top.sx} y1={p1Top.sy} x2={p1Bot.sx} y2={p1Bot.sy} stroke="var(--iso-metal-dark)" strokeWidth="1.6" strokeLinecap="round" />
            <line x1={p2Top.sx} y1={p2Top.sy} x2={p2Bot.sx} y2={p2Bot.sy} stroke="var(--iso-metal-dark)" strokeWidth="1.6" strokeLinecap="round" />
            {/* Slim wall-mounted cabinet */}
            <polygon points={prism.top} fill={topFill} stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={prism.left} fill="var(--iso-appliance-left)" stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={prism.right} fill="var(--iso-appliance-right)" stroke={strokeColor} strokeWidth={strokeW} />
            <line x1={panelLineA.sx} y1={panelLineA.sy} x2={panelLineB.sx} y2={panelLineB.sy} stroke="var(--iso-detail-stroke)" strokeWidth="0.8" />
            <circle
              cx={led.sx}
              cy={led.sy}
              r="1.4"
              fill={snap.isOn ? 'var(--status-amber-stroke)' : 'var(--iso-detail-stroke)'}
              pointerEvents="none"
            />
          </g>
        ),
      };
    }

    case 'fridge-01': {
      // Tallest vertical two-door unit: upper French-door seam + 2 lower drawer slits
      const w = 8.4;
      const h = 7.8;
      const dz = 17.6;
      const prism = isoPrismPaths(x, y, w, h, dz, 0);
      const y1 = y + h / 2;
      const doorSeamTop = projectIso(x, y1 + 0.05, dz - 0.5);
      const doorSeamMid = projectIso(x, y1 + 0.05, 8.6);
      const hLTop = projectIso(x - 0.7, y1 + 0.08, 13.5);
      const hLBot = projectIso(x - 0.7, y1 + 0.08, 10.2);
      const hRTop = projectIso(x + 0.7, y1 + 0.08, 13.5);
      const hRBot = projectIso(x + 0.7, y1 + 0.08, 10.2);
      const d1a = projectIso(x - w / 2 + 0.4, y1 + 0.05, 8.4);
      const d1b = projectIso(x + w / 2 - 0.4, y1 + 0.05, 8.4);
      const d2a = projectIso(x - w / 2 + 0.4, y1 + 0.05, 4.3);
      const d2b = projectIso(x + w / 2 - 0.4, y1 + 0.05, 4.3);
      const topCenter = projectIso(x, y, dz);
      return {
        pillAnchor: topCenter,
        node: (
          <g>
            <polygon points={prism.top} fill={topFill} stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={prism.left} fill="var(--iso-appliance-left)" stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={prism.right} fill="var(--iso-appliance-right)" stroke={strokeColor} strokeWidth={strokeW} />
            {/* Upper French-door vertical seam + slim handles */}
            <line
              x1={doorSeamTop.sx}
              y1={doorSeamTop.sy}
              x2={doorSeamMid.sx}
              y2={doorSeamMid.sy}
              stroke={snap.modeId === 'partial_freeze' ? 'var(--iso-cool-air)' : 'var(--iso-detail-stroke)'}
              strokeWidth="1.05"
              pointerEvents="none"
            />
            <line x1={hLTop.sx} y1={hLTop.sy} x2={hLBot.sx} y2={hLBot.sy} stroke="var(--iso-metal-dark)" strokeWidth="1.1" strokeLinecap="round" pointerEvents="none" />
            <line x1={hRTop.sx} y1={hRTop.sy} x2={hRBot.sx} y2={hRBot.sy} stroke="var(--iso-metal-dark)" strokeWidth="1.1" strokeLinecap="round" pointerEvents="none" />
            {/* Two lower drawer slits */}
            <line x1={d1a.sx} y1={d1a.sy} x2={d1b.sx} y2={d1b.sy} stroke="var(--iso-detail-stroke)" strokeWidth="1.0" pointerEvents="none" />
            <line x1={d2a.sx} y1={d2a.sy} x2={d2b.sx} y2={d2b.sy} stroke="var(--iso-detail-stroke)" strokeWidth="1.0" pointerEvents="none" />
          </g>
        ),
      };
    }

    case 'rice-cooker-01': {
      // Low rounded cylindrical dome body + lid seam + circular steam vent
      const g = projectIso(x, y, 0);
      const topCenter = projectIso(x, y, 6.0);
      return {
        pillAnchor: topCenter,
        node: (
          <g>
            <ellipse cx={g.sx} cy={g.sy + 0.8} rx="11.2" ry="6.1" fill="var(--iso-robot-shadow)" opacity="0.55" pointerEvents="none" />
            {/* Rounded body */}
            <path
              d={`M ${(g.sx - 10.5).toFixed(1)} ${(g.sy - 0.5).toFixed(1)} L ${(g.sx - 10.5).toFixed(1)} ${(g.sy - 7.5).toFixed(1)} A 10.5 5.8 0 0 1 ${(g.sx + 10.5).toFixed(1)} ${(g.sy - 7.5).toFixed(1)} L ${(g.sx + 10.5).toFixed(1)} ${(g.sy - 0.5).toFixed(1)} A 10.5 5.6 0 0 1 ${(g.sx - 10.5).toFixed(1)} ${(g.sy - 0.5).toFixed(1)} Z`}
              fill="var(--iso-appliance-left)"
              stroke={strokeColor}
              strokeWidth={strokeW}
            />
            {/* Domed top lid */}
            <ellipse
              cx={g.sx}
              cy={g.sy - 7.5}
              rx="10.5"
              ry="5.8"
              fill={topFill}
              stroke={strokeColor}
              strokeWidth={strokeW}
            />
            {/* Lid seam */}
            <path
              d={`M ${(g.sx - 10.1).toFixed(1)} ${(g.sy - 6.0).toFixed(1)} A 10.5 5.2 0 0 0 ${(g.sx + 10.1).toFixed(1)} ${(g.sy - 6.0).toFixed(1)}`}
              fill="none"
              stroke="var(--iso-detail-stroke)"
              strokeWidth="0.9"
              pointerEvents="none"
            />
            {/* Steam vent ring */}
            <ellipse
              cx={g.sx - 1.5}
              cy={g.sy - 8.2}
              rx="2.6"
              ry="1.5"
              fill="var(--iso-metal-dark)"
              stroke="var(--iso-detail-stroke)"
              strokeWidth="0.7"
              pointerEvents="none"
            />
            {/* Small front status indicator */}
            <circle
              cx={g.sx + 4.2}
              cy={g.sy - 1.6}
              r="1.3"
              fill={
                isLocked
                  ? 'var(--status-vermilion)'
                  : snap.isOn
                    ? 'var(--accent-teal)'
                    : 'var(--iso-detail-stroke)'
              }
              pointerEvents="none"
            />
            {(snap.phase === 'boiling' || snap.phase === 'steaming') && (
              <g pointerEvents="none">
                <path
                  d={`M ${(g.sx - 3.2).toFixed(1)} ${(g.sy - 11.5).toFixed(1)} q -2.5 -5 1.5 -10`}
                  fill="none"
                  stroke="var(--iso-steam)"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  className="iso-steam-line"
                />
                <path
                  d={`M ${(g.sx + 0.8).toFixed(1)} ${(g.sy - 12.0).toFixed(1)} q 2.5 -5 -1 -9.5`}
                  fill="none"
                  stroke="var(--iso-steam)"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  className="iso-steam-line"
                />
              </g>
            )}
          </g>
        ),
      };
    }

    case 'oven-01': {
      // Wide horizontal body + dark viewing window + slim handle bar
      const w = 8.8;
      const h = 6.8;
      const dz = 6.8;
      const prism = isoPrismPaths(x, y, w, h, dz, 0);
      const y1 = y + h / 2;
      const winPoly = isoPolygon([
        [x - w / 2 + 1.1, y1 + 0.05, 5.4],
        [x + w / 2 - 1.1, y1 + 0.05, 5.4],
        [x + w / 2 - 1.1, y1 + 0.05, 2.3],
        [x - w / 2 + 1.1, y1 + 0.05, 2.3],
      ]);
      const hndA = projectIso(x - w / 2 + 1.4, y1 + 0.14, 1.35);
      const hndB = projectIso(x + w / 2 - 1.4, y1 + 0.14, 1.35);
      const topCenter = projectIso(x, y, dz);
      return {
        pillAnchor: topCenter,
        node: (
          <g>
            <polygon points={prism.top} fill={topFill} stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={prism.left} fill="var(--iso-appliance-left)" stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={prism.right} fill="var(--iso-appliance-right)" stroke={strokeColor} strokeWidth={strokeW} />
            {/* Wide dark window (warm interior glow when operating) */}
            <polygon
              points={winPoly}
              fill={snap.isOn ? 'var(--status-amber-stroke)' : 'var(--iso-screen-dark)'}
              opacity={snap.isOn ? '0.82' : '0.96'}
              stroke="var(--iso-metal-dark)"
              strokeWidth="0.7"
              pointerEvents="none"
            />
            {/* Lower handle bar */}
            <line
              x1={hndA.sx}
              y1={hndA.sy}
              x2={hndB.sx}
              y2={hndB.sy}
              stroke="var(--iso-metal-dark)"
              strokeWidth="1.4"
              strokeLinecap="round"
              pointerEvents="none"
            />
          </g>
        ),
      };
    }

    case 'kettle-01': {
      // Thin circular base + tapered trapezoid body + spout + C-handle
      const g = projectIso(x, y, 0);
      const topCenter = projectIso(x, y, 6.2);
      return {
        pillAnchor: topCenter,
        node: (
          <g>
            {/* Slim dark power base */}
            <ellipse
              cx={g.sx}
              cy={g.sy}
              rx="8.2"
              ry="4.5"
              fill="var(--iso-metal-dark)"
              stroke={strokeColor}
              strokeWidth={strokeW * 0.85}
            />
            {/* C-handle on right */}
            <path
              d={`M ${(g.sx + 5.2).toFixed(1)} ${(g.sy - 10.5).toFixed(1)} C ${(g.sx + 10.5).toFixed(1)} ${(g.sy - 10.5).toFixed(1)} ${(g.sx + 10.5).toFixed(1)} ${(g.sy - 3.5).toFixed(1)} ${(g.sx + 6.2).toFixed(1)} ${(g.sy - 3.0).toFixed(1)}`}
              fill="none"
              stroke="var(--iso-metal-dark)"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            {/* Triangular spout on left */}
            <polygon
              points={`${(g.sx - 5.2).toFixed(1)},${(g.sy - 9.5).toFixed(1)} ${(g.sx - 10.8).toFixed(1)},${(g.sy - 11.2).toFixed(1)} ${(g.sx - 6.4).toFixed(1)},${(g.sy - 6.2).toFixed(1)}`}
              fill="var(--iso-appliance-left)"
              stroke={strokeColor}
              strokeWidth={strokeW * 0.9}
              strokeLinejoin="round"
            />
            {/* Tapered trapezoidal kettle body */}
            <path
              d={`M ${(g.sx - 6.8).toFixed(1)} ${(g.sy - 1.2).toFixed(1)} L ${(g.sx - 4.8).toFixed(1)} ${(g.sy - 11.2).toFixed(1)} L ${(g.sx + 4.8).toFixed(1)} ${(g.sy - 11.2).toFixed(1)} L ${(g.sx + 6.8).toFixed(1)} ${(g.sy - 1.2).toFixed(1)} A 6.8 3.2 0 0 1 ${(g.sx - 6.8).toFixed(1)} ${(g.sy - 1.2).toFixed(1)} Z`}
              fill={topFill}
              stroke={strokeColor}
              strokeWidth={strokeW}
            />
            {/* Lid ellipse + knob */}
            <ellipse
              cx={g.sx}
              cy={g.sy - 11.2}
              rx="4.8"
              ry="2.3"
              fill="var(--iso-appliance-right)"
              stroke={strokeColor}
              strokeWidth={strokeW * 0.85}
            />
            <circle cx={g.sx} cy={g.sy - 12.2} r="1.2" fill="var(--iso-metal-dark)" />
            {(snap.phase === 'boiling' || snap.phase === 'steaming') && (
              <path
                d={`M ${(g.sx - 11).toFixed(1)} ${(g.sy - 12.8).toFixed(1)} q -2.5 -4.5 1.5 -8.5`}
                fill="none"
                stroke="var(--iso-steam)"
                strokeWidth="1.3"
                strokeLinecap="round"
                className="iso-steam-line"
                pointerEvents="none"
              />
            )}
          </g>
        ),
      };
    }

    case 'robo-vac-01': {
      // Thin disc + top LiDAR turret + front bumper arc (slim dock base only when vacuumAway)
      const g = projectIso(x, y, 0);
      const dockStrip = isoPrismPaths(x, y - 2.6, 6.2, 2.2, 2.6, 0);
      if (vacuumAway) {
        return {
          pillAnchor: projectIso(x, y, 4.0),
          node: (
            <g opacity="0.88">
              <ellipse cx={g.sx} cy={g.sy} rx="9.5" ry="5.0" fill="var(--iso-slot-fill)" stroke="var(--iso-slot-stroke)" strokeWidth="0.9" strokeDasharray="3 2" />
              <polygon points={dockStrip.top} fill={topFill} stroke={strokeColor} strokeWidth={strokeW * 0.9} />
              <polygon points={dockStrip.left} fill="var(--iso-appliance-left)" stroke={strokeColor} strokeWidth={strokeW * 0.9} />
              <polygon points={dockStrip.right} fill="var(--iso-appliance-right)" stroke={strokeColor} strokeWidth={strokeW * 0.9} />
            </g>
          ),
        };
      }
      return {
        pillAnchor: projectIso(x, y, 4.2),
        node: (
          <g>
            {/* Slim charging base strip behind vacuum */}
            <polygon points={dockStrip.top} fill="var(--iso-appliance-right)" stroke="var(--iso-detail-stroke)" strokeWidth="0.8" />
            <ellipse cx={g.sx} cy={g.sy + 1.1} rx="10.2" ry="5.4" fill="var(--iso-robot-shadow)" opacity="0.6" pointerEvents="none" />
            {/* Thin disc side */}
            <path
              d={`M ${(g.sx - 10).toFixed(1)} ${(g.sy - 2.4).toFixed(1)} L ${(g.sx - 10).toFixed(1)} ${(g.sy + 0.2).toFixed(1)} A 10 5.4 0 0 0 ${(g.sx + 10).toFixed(1)} ${(g.sy + 0.2).toFixed(1)} L ${(g.sx + 10).toFixed(1)} ${(g.sy - 2.4).toFixed(1)} Z`}
              fill="var(--iso-appliance-right)"
              stroke={strokeColor}
              strokeWidth={strokeW}
            />
            {/* Top disc face */}
            <ellipse cx={g.sx} cy={g.sy - 2.4} rx="10" ry="5.4" fill={topFill} stroke={strokeColor} strokeWidth={strokeW} />
            {/* Front bumper arc */}
            <path
              d={`M ${(g.sx - 7.8).toFixed(1)} ${(g.sy - 0.5).toFixed(1)} A 8.8 4.6 0 0 0 ${(g.sx + 7.8).toFixed(1)} ${(g.sy - 0.5).toFixed(1)}`}
              fill="none"
              stroke="var(--iso-metal-dark)"
              strokeWidth="1.2"
              strokeLinecap="round"
              pointerEvents="none"
            />
            {/* Top LiDAR turret */}
            <ellipse cx={g.sx} cy={g.sy - 4.4} rx="2.9" ry="1.6" fill="var(--iso-metal-dark)" />
            <circle cx={g.sx} cy={g.sy - 4.4} r="1.0" fill={snap.isOn ? 'var(--accent-teal)' : 'var(--iso-detail-stroke)'} pointerEvents="none" />
          </g>
        ),
      };
    }

    case 'butler-dock-01': {
      // Flat floor charging pad with concentric coils centered at shared screen anchor + low rear charging pole
      const padPrism = isoPrismPaths(x, y, 9.6, 9.6, DOCK_PAD_SURFACE_Z, 0);
      const coilCenter = getDockChargeScreenAnchor({ x, y });
      const polePrism = isoPrismPaths(x, y - 4.1, 4.6, 1.3, 5.2, DOCK_PAD_SURFACE_Z);
      const poleLed = projectIso(x, y - 3.4, DOCK_PAD_SURFACE_Z + 3.8);
      const isCharging = snap.modeId !== 'idle';
      const coilStroke = !isCharging
        ? 'var(--iso-detail-stroke)'
        : isCurtailed
          ? 'var(--status-amber-stroke)'
          : 'var(--accent-teal)';
      const coilFill = !isCharging
        ? 'var(--iso-slot-fill)'
        : isCurtailed
          ? 'var(--status-amber-soft)'
          : 'var(--accent-teal-soft)';
      return {
        pillAnchor: projectIso(x, y, 0.2),
        node: (
          <g>
            {/* Low rear charging pole (renders behind docked robot) */}
            <polygon points={polePrism.top} fill={topFill} stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={polePrism.left} fill="var(--iso-appliance-left)" stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={polePrism.right} fill="var(--iso-appliance-right)" stroke={strokeColor} strokeWidth={strokeW} />
            <circle cx={poleLed.sx} cy={poleLed.sy} r="1.4" fill={coilStroke} pointerEvents="none" />

            {/* Flat floor charging pad */}
            <polygon points={padPrism.top} fill={topFill} stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={padPrism.left} fill="var(--iso-appliance-left)" stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={padPrism.right} fill="var(--iso-appliance-right)" stroke={strokeColor} strokeWidth={strokeW} />

            {/* Concentric coil markings strictly centered at shared dock charge anchor */}
            <ellipse
              cx={coilCenter.sx}
              cy={coilCenter.sy}
              rx="10.8"
              ry="5.7"
              fill={coilFill}
              stroke={coilStroke}
              strokeWidth="1.2"
              pointerEvents="none"
            />
            <ellipse
              cx={coilCenter.sx}
              cy={coilCenter.sy}
              rx="6.2"
              ry="3.2"
              fill="none"
              stroke={coilStroke}
              strokeWidth="1.0"
              strokeDasharray="2.5 1.8"
              pointerEvents="none"
            />
            <circle cx={coilCenter.sx} cy={coilCenter.sy} r="1.4" fill={coilStroke} pointerEvents="none" />
          </g>
        ),
      };
    }

    default: {
      // Custom plugin appliance fallback
      const prism = isoPrismPaths(x, y, 6.4, 6.4, 6.8, 0);
      return {
        pillAnchor: projectIso(x, y, 6.8),
        node: (
          <g>
            <polygon points={prism.top} fill={topFill} stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={prism.left} fill="var(--iso-appliance-left)" stroke={strokeColor} strokeWidth={strokeW} />
            <polygon points={prism.right} fill="var(--iso-appliance-right)" stroke={strokeColor} strokeWidth={strokeW} />
          </g>
        ),
      };
    }
  }
}

export const ApplianceSprites: React.FC<ApplianceSpritesProps> = ({
  appliances,
  selectedApplianceId,
  onSelectAppliance,
  vacuumAway = false,
  t,
}) => {
  const [hoveredId, setHoveredId] = useState<ApplianceId | null>(null);
  const list = Object.values(appliances);

  // Depth-sort by isometric (x + y) so overlapping objects render naturally back-to-front
  const sortedList = [...list].sort((a, b) => {
    const sa = getApplianceSlot(a.id);
    const sb = getApplianceSlot(b.id);
    const da = sa ? sa.pos.x + sa.pos.y : 0;
    const db = sb ? sb.pos.x + sb.pos.y : 0;
    return da - db;
  });

  // Compute top-most hover detailed tooltip (skip redundant tooltip on already-selected node when inspector is open)
  const tooltipTargetId = hoveredId ?? null;
  const tooltipSnap = tooltipTargetId ? appliances[tooltipTargetId] : null;
  const tooltipSlot = tooltipTargetId ? getApplianceSlot(tooltipTargetId) : null;

  return (
    <g>
      {sortedList.map((snap) => {
        const slot = getApplianceSlot(snap.id);
        if (!slot) return null;

        const isSelected = selectedApplianceId === snap.id;
        const isHovered = hoveredId === snap.id;
        const isLocked = !snap.modifiable;
        const isHold = Boolean(snap.holdReason);
        const isCurtailed = Boolean(snap.curtailedFromMode);
        const isCharging = snap.phase === 'charging';
        const isNotable = snap.currentPowerW >= 50 || isLocked || isHold || isCurtailed || isCharging;

        const topFill = isLocked
          ? 'var(--iso-appliance-lock-top)'
          : isHold
            ? 'var(--iso-appliance-hold-top)'
            : snap.isOn
              ? 'var(--iso-appliance-active-top)'
              : 'var(--iso-appliance-top)';

        const strokeColor = isSelected || isHovered
          ? 'var(--accent-teal)'
          : isLocked
            ? 'var(--status-vermilion)'
            : isHold
              ? 'var(--status-amber-stroke)'
              : snap.isOn
                ? 'var(--accent-teal)'
                : 'var(--iso-appliance-stroke)';

        const strokeW = isSelected || isHovered ? 1.55 : isLocked || isHold ? 1.4 : 1.0;
        const focusFoot = getFocusFootprint(snap.id);
        const focusCenter = projectIso(slot.pos.x, slot.pos.y, focusFoot.z ?? 0);

        let statusTag: string | null = null;
        let statusColor = 'var(--accent-teal)';
        if (isHold) {
          statusTag = t('stage.holdTag');
          statusColor = 'var(--status-amber)';
        } else if (isLocked) {
          statusTag = t('stage.lockTag');
          statusColor = 'var(--status-vermilion)';
        } else if (
          isCurtailed ||
          (snap.id === 'ac-01' && snap.modeId === 'fan_only') ||
          (snap.id === 'fridge-01' && snap.modeId === 'compressor_idle')
        ) {
          statusTag = t('stage.yieldTag');
          statusColor = 'var(--status-amber)';
        }

        const key = `appliance.${snap.id}` as TranslationKey;
        const labelText = t(key) ?? snap.shortName;

        const { node, pillAnchor } = renderApplianceGeometry({
          snap,
          x: slot.pos.x,
          y: slot.pos.y,
          topFill,
          strokeColor,
          strokeW,
          isLocked,
          isCurtailed,
          vacuumAway,
        });

        // Show compact micro-pill ONLY for active/notable appliances when tooltip isn't already expanded
        const showMicroPill = isNotable && tooltipTargetId !== snap.id;
        const pillOffset = MICRO_PILL_OFFSETS[snap.id] ?? { dx: 0, dy: -15 };
        const wattageText = `${snap.currentPowerW}W`;
        const microW = statusTag ? wattageText.length * 4.8 + 44 : wattageText.length * 5.0 + 18;
        const dotColor = isLocked
          ? 'var(--status-vermilion)'
          : isHold || isCurtailed
            ? 'var(--status-amber-stroke)'
            : 'var(--accent-teal)';

        return (
          <g
            key={snap.id}
            role="button"
            tabIndex={0}
            data-selected={isSelected ? 'true' : 'false'}
            aria-label={`${labelText} ${snap.currentPowerW}W ${snap.phase}`}
            className="iso-appliance-node"
            onMouseEnter={() => setHoveredId(snap.id)}
            onMouseLeave={() => setHoveredId((prev) => (prev === snap.id ? null : prev))}
            onFocus={() => setHoveredId(snap.id)}
            onBlur={() => setHoveredId((prev) => (prev === snap.id ? null : prev))}
            onClick={(e) => {
              e.stopPropagation();
              onSelectAppliance(snap.id);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectAppliance(snap.id);
              }
            }}
            style={{ cursor: 'pointer' }}
          >
            {/* Isometric selection / keyboard focus ring (replaces default browser rectangle) */}
            <ellipse
              cx={focusCenter.sx}
              cy={focusCenter.sy}
              rx={focusFoot.rx}
              ry={focusFoot.ry}
              fill="none"
              stroke="var(--iso-focus-ring)"
              strokeWidth="1.6"
              strokeDasharray="4 2.5"
              className="iso-focus-ring"
              pointerEvents="none"
            />

            {/* Alert / Lock pulse ring */}
            {(isLocked || isHold) && (
              <ellipse
                cx={focusCenter.sx}
                cy={focusCenter.sy}
                rx={focusFoot.rx + 2}
                ry={focusFoot.ry + 1.5}
                fill="none"
                stroke={isLocked ? 'var(--status-vermilion)' : 'var(--status-amber-stroke)'}
                strokeWidth="1.5"
                className="iso-pulse-ring"
                pointerEvents="none"
              />
            )}

            {/* Architectural Appliance Geometry */}
            {node}

            {/* Progressive Disclosure: Minimal micro-pill for active/attention appliances only */}
            {showMicroPill && (
              <g
                transform={`translate(${(pillAnchor.sx + pillOffset.dx - microW / 2).toFixed(1)}, ${(pillAnchor.sy + pillOffset.dy).toFixed(1)})`}
                pointerEvents="none"
              >
                <rect
                  width={microW}
                  height="15"
                  rx="7.5"
                  fill="var(--iso-pill-bg)"
                  stroke={isLocked ? 'var(--status-vermilion)' : isHold || isCurtailed ? 'var(--status-amber-stroke)' : 'var(--iso-pill-stroke)'}
                  strokeWidth="0.95"
                  opacity="0.96"
                />
                <circle cx="7" cy="7.5" r="2.3" fill={dotColor} />
                <text
                  x="12.5"
                  y="10.2"
                  fontSize="7.4"
                  fontWeight="700"
                  fontFamily="var(--font-mono)"
                  fill={isLocked ? 'var(--status-vermilion)' : 'var(--ink-primary)'}
                >
                  {wattageText}
                </text>
                {statusTag && (
                  <g transform={`translate(${microW - 28}, 2)`}>
                    <rect width="26" height="11" rx="5.5" fill={statusColor} />
                    <text
                      x="13"
                      y="7.9"
                      textAnchor="middle"
                      fontSize="6.1"
                      fontWeight="700"
                      fontFamily="var(--font-mono)"
                      fill="var(--iso-badge-text)"
                    >
                      {statusTag}
                    </text>
                  </g>
                )}
              </g>
            )}
          </g>
        );
      })}

      {/* Top-most clamped detail tooltip on hover or click selection */}
      {tooltipSnap && tooltipSlot && (() => {
        const key = `appliance.${tooltipSnap.id}` as TranslationKey;
        const labelText = t(key) ?? tooltipSnap.shortName;
        const subText = `${tooltipSnap.currentPowerW}W · ${tooltipSnap.phase}`;
        const isLocked = !tooltipSnap.modifiable;
        const isHold = Boolean(tooltipSnap.holdReason);
        const needsPrep = tooltipSnap.requiresPrep && !tooltipSnap.prepReady;
        const badgeText = isHold
          ? t('stage.holdTag')
          : isLocked
            ? t('stage.lockTag')
            : needsPrep
              ? t('stage.prepRequiredTag')
              : null;
        const badgeBg = isHold
          ? 'var(--status-amber)'
          : isLocked
            ? 'var(--status-vermilion)'
            : 'var(--status-indigo)';

        const isCjk = /[^\x00-\x7f]/.test(labelText);
        const labelEstW = labelText.length * (isCjk ? 9.6 : 5.4);
        const subEstW = subText.length * 5.0;
        const tw = Math.max(88, Math.max(labelEstW, subEstW) + (badgeText ? 42 : 18));
        const th = 30;
        const anchor = getTooltipAnchor(tooltipSnap.id, tooltipSlot.pos.x, tooltipSlot.pos.y);

        const rawX = anchor.preferLeft ? anchor.sx - tw - 6 : anchor.sx - tw / 2;
        const rawY = anchor.preferBelow ? anchor.sy + 6 : anchor.sy - th - 10;

        // Strictly clamp inside SVG viewBox bounds so edge appliances never clip
        const tx = Math.max(8, Math.min(ISO_VIEWBOX_WIDTH - tw - 8, rawX));
        const ty = Math.max(8, Math.min(ISO_VIEWBOX_HEIGHT - th - 8, rawY));

        return (
          <g transform={`translate(${tx.toFixed(1)}, ${ty.toFixed(1)})`} pointerEvents="none">
            <rect
              width={tw}
              height={th}
              rx="6"
              fill="var(--iso-pill-bg)"
              stroke={isLocked ? 'var(--status-vermilion)' : isHold ? 'var(--status-amber-stroke)' : 'var(--accent-teal)'}
              strokeWidth="1.2"
            />
            <text
              x="9"
              y="12.5"
              fontSize="9"
              fontWeight="700"
              fontFamily="var(--font-sans)"
              fill="var(--ink-primary)"
            >
              {labelText}
            </text>
            <text
              x="9"
              y="23.5"
              fontSize="8"
              fontWeight="600"
              fontFamily="var(--font-mono)"
              fill={tooltipSnap.isOn ? 'var(--accent-teal)' : 'var(--ink-muted)'}
            >
              {subText}
            </text>
            {badgeText && (
              <g transform={`translate(${tw - 34}, 5)`}>
                <rect width="27" height="12" rx="4" fill={badgeBg} />
                <text
                  x="13.5"
                  y="8.4"
                  textAnchor="middle"
                  fontSize="6.4"
                  fontWeight="700"
                  fontFamily="var(--font-mono)"
                  fill="var(--iso-badge-text)"
                >
                  {badgeText}
                </text>
              </g>
            )}
          </g>
        );
      })()}
    </g>
  );
};
