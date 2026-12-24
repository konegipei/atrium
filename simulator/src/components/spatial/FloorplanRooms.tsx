// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import {
  FLOORPLAN_HEIGHT,
  FLOORPLAN_WIDTH,
  ROOM_BOUNDS,
  RoomId,
} from '../../core';
import { TranslationKey } from '../../i18n/dict';
import { isoPolygon, projectIso } from './isoProjection';

interface FloorplanRoomsProps {
  t: (key: TranslationKey) => string;
  obstacleDropMode: boolean;
}

const ROOM_FILL_TOKEN: Record<RoomId, string> = {
  living: 'var(--iso-floor-living)',
  kitchen: 'var(--iso-floor-kitchen)',
  laundry: 'var(--iso-floor-laundry)',
  hallway: 'var(--iso-floor-hallway)',
};

const ROOM_ORDER: RoomId[] = ['living', 'kitchen', 'laundry', 'hallway'];

export const FloorplanRooms: React.FC<FloorplanRoomsProps> = ({ t, obstacleDropMode }) => {
  const wallHeight = 20;
  const gridLinesX = [10, 20, 30, 40, 50, 60, 70, 80, 90];
  const gridLinesY = [10, 20, 30, 40, 50, 60];

  return (
    <g>
      {/* Thick architectural plinth base */}
      <polygon
        points={isoPolygon([
          [0, FLOORPLAN_HEIGHT, 0],
          [FLOORPLAN_WIDTH, FLOORPLAN_HEIGHT, 0],
          [FLOORPLAN_WIDTH, FLOORPLAN_HEIGHT, -4.5],
          [0, FLOORPLAN_HEIGHT, -4.5],
        ])}
        fill="var(--iso-wall-left)"
        stroke="var(--iso-wall-stroke)"
        strokeWidth="1"
      />
      <polygon
        points={isoPolygon([
          [FLOORPLAN_WIDTH, 0, 0],
          [FLOORPLAN_WIDTH, FLOORPLAN_HEIGHT, 0],
          [FLOORPLAN_WIDTH, FLOORPLAN_HEIGHT, -4.5],
          [FLOORPLAN_WIDTH, 0, -4.5],
        ])}
        fill="var(--iso-wall-right)"
        stroke="var(--iso-wall-stroke)"
        strokeWidth="1"
      />

      {/* Back exterior walls (y=0 and x=0) */}
      <polygon
        points={isoPolygon([
          [0, 0, 0],
          [FLOORPLAN_WIDTH, 0, 0],
          [FLOORPLAN_WIDTH, 0, wallHeight],
          [0, 0, wallHeight],
        ])}
        fill="var(--iso-wall-top)"
        stroke="var(--iso-wall-stroke)"
        strokeWidth="1.2"
      />
      <polygon
        points={isoPolygon([
          [0, 0, 0],
          [0, FLOORPLAN_HEIGHT, 0],
          [0, FLOORPLAN_HEIGHT, wallHeight],
          [0, 0, wallHeight],
        ])}
        fill="var(--iso-wall-left)"
        stroke="var(--iso-wall-stroke)"
        strokeWidth="1.2"
      />
      {/* Subtle architectural window on living back wall */}
      <polygon
        points={isoPolygon([
          [26, 0.2, 6],
          [48, 0.2, 6],
          [48, 0.2, 16],
          [26, 0.2, 16],
        ])}
        fill="var(--iso-floor-laundry)"
        stroke="var(--iso-wall-stroke)"
        strokeWidth="0.9"
        opacity="0.85"
      />

      {/* 4 room floor polygons */}
      {ROOM_ORDER.map((roomId) => {
        const b = ROOM_BOUNDS[roomId];
        return (
          <polygon
            key={roomId}
            points={isoPolygon([
              [b.x, b.y, 0],
              [b.x + b.w, b.y, 0],
              [b.x + b.w, b.y + b.h, 0],
              [b.x, b.y + b.h, 0],
            ])}
            fill={ROOM_FILL_TOKEN[roomId]}
            stroke="var(--iso-wall-stroke)"
            strokeWidth={obstacleDropMode ? '1.6' : '1'}
            strokeDasharray={obstacleDropMode ? '4 3' : undefined}
          />
        );
      })}

      {/* Subtle architectural floor grid */}
      <g opacity="0.32" pointerEvents="none">
        {gridLinesX.map((gx) => {
          const p0 = projectIso(gx, 0, 0);
          const p1 = projectIso(gx, FLOORPLAN_HEIGHT, 0);
          return (
            <line
              key={`gx-${gx}`}
              x1={p0.sx}
              y1={p0.sy}
              x2={p1.sx}
              y2={p1.sy}
              stroke="var(--iso-grid-line)"
              strokeWidth="0.7"
            />
          );
        })}
        {gridLinesY.map((gy) => {
          const p0 = projectIso(0, gy, 0);
          const p1 = projectIso(FLOORPLAN_WIDTH, gy, 0);
          return (
            <line
              key={`gy-${gy}`}
              x1={p0.sx}
              y1={p0.sy}
              x2={p1.sx}
              y2={p1.sy}
              stroke="var(--iso-grid-line)"
              strokeWidth="0.7"
            />
          );
        })}
      </g>

      {/* Low interior partition walls with open doorway thresholds */}
      <g pointerEvents="none">
        {/* Living / Kitchen north partition */}
        <polygon
          points={isoPolygon([
            [58, 0, 0],
            [58, 19, 0],
            [58, 19, 9],
            [58, 0, 9],
          ])}
          fill="var(--iso-wall-right)"
          stroke="var(--iso-wall-stroke)"
          strokeWidth="0.9"
        />
        {/* Hallway / Laundry north partition wall (mounts breaker panel on hallway side) */}
        <polygon
          points={isoPolygon([
            [37.2, 44, 15.5],
            [38.2, 44, 15.5],
            [38.2, 50.6, 15.5],
            [37.2, 50.6, 15.5],
          ])}
          fill="var(--iso-wall-top)"
          stroke="var(--iso-wall-stroke)"
          strokeWidth="0.9"
        />
        <polygon
          points={isoPolygon([
            [37.2, 50.6, 15.5],
            [38.2, 50.6, 15.5],
            [38.2, 50.6, 0],
            [37.2, 50.6, 0],
          ])}
          fill="var(--iso-wall-left)"
          stroke="var(--iso-wall-stroke)"
          strokeWidth="0.9"
        />
        <polygon
          points={isoPolygon([
            [38.2, 44, 15.5],
            [38.2, 50.6, 15.5],
            [38.2, 50.6, 0],
            [38.2, 44, 0],
          ])}
          fill="var(--iso-wall-right)"
          stroke="var(--iso-wall-stroke)"
          strokeWidth="0.9"
        />
        <line
          x1={projectIso(41, 44, 0).sx}
          y1={projectIso(41, 44, 0).sy}
          x2={projectIso(55, 44, 0).sx}
          y2={projectIso(55, 44, 0).sy}
          stroke="var(--iso-door-fill)"
          strokeWidth="3.5"
        />
        <line
          x1={projectIso(68, 44, 0).sx}
          y1={projectIso(68, 44, 0).sy}
          x2={projectIso(80, 44, 0).sx}
          y2={projectIso(80, 44, 0).sy}
          stroke="var(--iso-door-fill)"
          strokeWidth="3.5"
        />
        <line
          x1={projectIso(38, 51, 0).sx}
          y1={projectIso(38, 51, 0).sy}
          x2={projectIso(38, 63, 0).sx}
          y2={projectIso(38, 63, 0).sy}
          stroke="var(--iso-door-fill)"
          strokeWidth="3.5"
        />
      </g>

      {/* Room Labels placed cleanly clear of appliances, breaker panel, and dock */}
      <g pointerEvents="none">
        {ROOM_ORDER.map((roomId) => {
          const b = ROOM_BOUNDS[roomId];
          const labelPos =
            roomId === 'living'
              ? projectIso(19, 34, 0)
              : roomId === 'kitchen'
                ? projectIso(68, 39, 0)
                : roomId === 'laundry'
                  ? projectIso(26, 61, 0)
                  : projectIso(54, 65, 0);
          return (
            <text
              key={`lbl-${roomId}`}
              x={labelPos.sx}
              y={labelPos.sy}
              textAnchor="middle"
              fontSize="9.5"
              fontWeight="600"
              letterSpacing="0.06em"
              fontFamily="var(--font-sans)"
              fill="var(--ink-secondary)"
              opacity="0.72"
            >
              {t(`room.${b.id}` as TranslationKey)}
            </text>
          );
        })}
      </g>
    </g>
  );
};
