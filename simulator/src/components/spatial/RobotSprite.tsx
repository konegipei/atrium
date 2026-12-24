// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { FloorObstacle, RobotState, VacuumState, getDockChargeLogicalPos } from '../../core';
import { TranslationKey } from '../../i18n/dict';
import { getDockChargeScreenAnchor, projectIso } from './isoProjection';

interface RobotSpriteProps {
  robot: RobotState;
  vacuum: VacuumState;
  obstacles: FloorObstacle[];
  isThinking: boolean;
  t: (key: TranslationKey) => string;
}

export const RobotSprite: React.FC<RobotSpriteProps> = ({
  robot,
  vacuum,
  obstacles,
  isThinking,
  t,
}) => {
  const activeObstacles = obstacles.filter((o) => !o.cleared);
  const robotGround =
    robot.isDocked && robot.handsState !== 'moving'
      ? getDockChargeScreenAnchor(getDockChargeLogicalPos())
      : projectIso(robot.pos.x, robot.pos.y, 0);
  const vacGround = projectIso(vacuum.pos.x, vacuum.pos.y, 0);
  const vacMoving = vacuum.waypoints.length > 0 || vacuum.currentRoom !== 'dock';
  const vacDetour = vacuum.uncleanedRooms.length > 0;

  const robotPathPoints =
    robot.waypoints.length > 0
      ? [robot.pos, ...robot.waypoints]
          .map((wp) => {
            const p = projectIso(wp.x, wp.y, 0.5);
            return `${p.sx.toFixed(1)},${p.sy.toFixed(1)}`;
          })
          .join(' ')
      : null;

  const vacPathPoints =
    vacuum.waypoints.length > 0
      ? [vacuum.pos, ...vacuum.waypoints]
          .map((wp) => {
            const p = projectIso(wp.x, wp.y, 0.4);
            return `${p.sx.toFixed(1)},${p.sy.toFixed(1)}`;
          })
          .join(' ')
      : null;

  const handsLabel = t(`stage.robotHands.${robot.handsState}` as TranslationKey);

  return (
    <g pointerEvents="none">
      {/* Floor obstacles */}
      {activeObstacles.map((obs) => {
        const pt = projectIso(obs.pos.x, obs.pos.y, 0);
        return (
          <g key={obs.id} transform={`translate(${pt.sx}, ${pt.sy})`}>
            <ellipse rx="10" ry="5.5" fill="var(--iso-obstacle-soft)" stroke="var(--iso-obstacle)" strokeWidth="1.5" />
            <path
              d="M -6 -1 Q -2 -5 2 0 T 7 -2"
              fill="none"
              stroke="var(--iso-obstacle)"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </g>
        );
      })}

      {/* Planned Vacuum path */}
      {vacPathPoints && (
        <polyline
          points={vacPathPoints}
          fill="none"
          stroke={vacDetour ? 'var(--status-amber-stroke)' : 'var(--chart-vac)'}
          strokeWidth="1.6"
          strokeDasharray="3 3"
          opacity="0.75"
          className="iso-flow-active"
        />
      )}

      {/* Planned Butler Robot path */}
      {robotPathPoints && (
        <polyline
          points={robotPathPoints}
          fill="none"
          stroke="var(--iso-robot-trim)"
          strokeWidth="2"
          strokeDasharray="4 4"
          opacity="0.75"
          className="iso-flow-active"
        />
      )}

      {/* Autonomous Robot Vacuum Disc (matches docked silhouette) */}
      {vacMoving && (
        <g transform={`translate(${vacGround.sx}, ${vacGround.sy})`}>
          {vacDetour && (
            <ellipse
              rx="14"
              ry="7.5"
              fill="none"
              stroke="var(--status-amber-stroke)"
              strokeWidth="1.4"
              className="iso-pulse-ring"
            />
          )}
          <ellipse rx="9.5" ry="5.1" fill="var(--iso-robot-shadow)" cy="1.2" opacity="0.6" />
          <path
            d="M -9.2 -2.2 L -9.2 0.2 A 9.2 5.0 0 0 0 9.2 0.2 L 9.2 -2.2 Z"
            fill="var(--iso-appliance-right)"
            stroke={vacDetour ? 'var(--status-amber-stroke)' : 'var(--chart-vac)'}
            strokeWidth="1.3"
          />
          <ellipse
            cy="-2.2"
            rx="9.2"
            ry="5.0"
            fill="var(--iso-appliance-top)"
            stroke={vacDetour ? 'var(--status-amber-stroke)' : 'var(--chart-vac)'}
            strokeWidth="1.3"
          />
          <path
            d="M -7.0 -0.4 A 8.0 4.2 0 0 0 7.0 -0.4"
            fill="none"
            stroke="var(--iso-metal-dark)"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          <ellipse cx="0" cy="-4.0" rx="2.7" ry="1.5" fill="var(--iso-metal-dark)" />
          <circle cx="0" cy="-4.0" r="1.0" fill={vacDetour ? 'var(--status-amber-stroke)' : 'var(--accent-teal)'} />
          <g transform="translate(-26, -21)">
            <rect
              width="52"
              height="12.5"
              rx="6.25"
              fill="var(--iso-pill-bg)"
              stroke={vacDetour ? 'var(--status-amber-stroke)' : 'var(--chart-vac)'}
              strokeWidth="0.95"
            />
            <text
              x="26"
              y="8.7"
              textAnchor="middle"
              fontSize="6.8"
              fontWeight="700"
              fontFamily="var(--font-mono)"
              fill={vacDetour ? 'var(--status-amber)' : 'var(--ink-primary)'}
            >
              {vacDetour ? t('stage.vacuumDetour') : t('stage.vacuum')}
            </text>
          </g>
        </g>
      )}

      {/* Butler Robot Character (shadow centered strictly at (0,0) for 0px dock alignment) */}
      <g transform={`translate(${robotGround.sx}, ${robotGround.sy})`}>
        <ellipse cx="0" cy="0" rx="9.6" ry="5.0" fill="var(--iso-robot-shadow)" />

        {isThinking && (
          <ellipse
            cy="-20"
            rx="15"
            ry="9.5"
            fill="none"
            stroke="var(--status-indigo)"
            strokeWidth="1.6"
            className="iso-pulse-ring"
          />
        )}

        {robot.handsState === 'manipulating' && (
          <ellipse
            rx="15.5"
            ry="8.2"
            fill="none"
            stroke="var(--status-amber-stroke)"
            strokeWidth="1.7"
            strokeDasharray="5 3"
            className="iso-flow-fast"
          />
        )}

        <path
          d="M -6.5 -1.5 L -7.6 -16.5 Q 0 -21 7.6 -16.5 L 6.5 -1.5 Q 0 1.8 -6.5 -1.5 Z"
          fill="var(--iso-robot-body)"
          stroke="var(--iso-robot-trim)"
          strokeWidth="1.4"
        />
        <circle
          cx="0"
          cy="-23"
          r="6.2"
          fill="var(--iso-robot-body)"
          stroke="var(--iso-robot-trim)"
          strokeWidth="1.4"
        />
        <line
          x1="-3.8"
          y1="-23.4"
          x2="3.8"
          y2="-23.4"
          stroke={
            robot.handsState === 'charging'
              ? 'var(--accent-teal)'
              : isThinking
                ? 'var(--status-indigo)'
                : 'var(--iso-robot-trim)'
          }
          strokeWidth="2.1"
          strokeLinecap="round"
        />

        <g transform="translate(-33, -47)">
          <rect
            width="66"
            height="15.5"
            rx="7.75"
            fill="var(--iso-pill-bg)"
            stroke={
              robot.batterySocPct <= 25 ? 'var(--status-vermilion)' : 'var(--iso-robot-trim)'
            }
            strokeWidth="1.05"
          />
          <text
            x="33"
            y="10.4"
            textAnchor="middle"
            fontSize="7.4"
            fontWeight="700"
            fontFamily="var(--font-mono)"
            fill={robot.batterySocPct <= 25 ? 'var(--status-vermilion)' : 'var(--ink-primary)'}
          >
            {handsLabel} · {Math.round(robot.batterySocPct)}%
          </text>
        </g>
      </g>
    </g>
  );
};
