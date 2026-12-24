// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import {
  ApplianceSnapshot,
  BREAKER_PANEL_POS,
  HomeM2MPacket,
  PowerBudgetState,
  RobotState,
  getApplianceSlot,
} from '../../core';
import { TranslationKey } from '../../i18n/dict';
import { isoPolygon, isoPrismPaths, projectIso } from './isoProjection';

interface PowerFlowLayerProps {
  appliances: Record<string, ApplianceSnapshot>;
  powerBudget: PowerBudgetState;
  totalPowerW: number;
  packets: HomeM2MPacket[];
  robot: RobotState;
  simTimeSec: number;
  t: (key: TranslationKey) => string;
}

function getCableStroke(powerW: number, ratio: number, isAlert: boolean): string {
  if (isAlert || ratio >= 0.95) return 'var(--iso-power-alert)';
  if (powerW >= 1000) return 'var(--iso-power-high)';
  if (powerW >= 50) return 'var(--iso-power-active)';
  return 'var(--iso-power-idle)';
}

function getCableWidth(powerW: number, isAlert: boolean): number {
  if (powerW < 50) return isAlert ? 1.5 : 1.0;
  return Math.min(3.8, 1.3 + powerW / 580);
}

function getPacketStroke(pkt: HomeM2MPacket): string {
  if (pkt.packet_type === 'FAST_GATE_REFLEX') return 'var(--iso-packet-s1)';
  if (pkt.payload?.reason === 'PHYSICAL_LOCK' || pkt.payload?.reason === 'PREP_REQUIRED') {
    return 'var(--iso-packet-nack)';
  }
  if (pkt.packet_type === 'ORCHESTRATION_COMMAND') return 'var(--iso-packet-s2)';
  return 'var(--iso-packet-ack)';
}

export const PowerFlowLayer: React.FC<PowerFlowLayerProps> = ({
  appliances,
  powerBudget,
  totalPowerW,
  packets,
  robot,
  simTimeSec,
  t,
}) => {
  const ratio =
    powerBudget.availablePowerBudgetW > 0 ? totalPowerW / powerBudget.availablePowerBudgetW : 0;
  const breakerAccent =
    ratio >= 0.95
      ? 'var(--iso-power-alert)'
      : ratio >= powerBudget.cautionThresholdRatio
        ? 'var(--iso-power-high)'
        : 'var(--iso-power-active)';

  // Wall-mounted flat panel on hallway-side face of partition wall (x = 38.2..39.0)
  const panelX = BREAKER_PANEL_POS.x + 0.15;
  const panelY = BREAKER_PANEL_POS.y;
  const panelW = 0.7;
  const panelH = 4.8;
  const panelZ0 = 7.6;
  const panelDz = 6.2;
  const panelFaceX = panelX + panelW / 2;

  const breakerPrism = isoPrismPaths(panelX, panelY, panelW, panelH, panelDz, panelZ0);
  const feedBase = projectIso(panelFaceX, panelY, 2.5);
  const conduitTop = projectIso(panelFaceX, panelY, panelZ0);
  const panelTopAnchor = projectIso(panelFaceX, panelY, panelZ0 + panelDz);

  const recentPackets = packets
    .filter(
      (p) =>
        p.applianceId &&
        getApplianceSlot(p.applianceId) &&
        p.packet_type !== 'SDK_MANIFEST' &&
        Math.abs(simTimeSec - p.simTimeSec) <= 90
    )
    .slice(0, 4);

  const packetTargetIds = new Set(recentPackets.map((p) => p.applianceId!));
  const robotScreen = projectIso(robot.pos.x, robot.pos.y, 8);

  // Build 2x4 breaker slot polygons on the hallway-facing panel face
  const breakerSlots: string[] = [];
  for (let col = 0; col < 2; col++) {
    const sy0 = panelY - 1.7 + col * 1.9;
    const sy1 = sy0 + 1.4;
    for (let row = 0; row < 4; row++) {
      const sz0 = panelZ0 + 0.75 + row * 1.0;
      const sz1 = sz0 + 0.62;
      breakerSlots.push(
        isoPolygon([
          [panelFaceX + 0.04, sy0, sz1],
          [panelFaceX + 0.04, sy1, sz1],
          [panelFaceX + 0.04, sy1, sz0],
          [panelFaceX + 0.04, sy0, sz0],
        ])
      );
    }
  }

  // Main breaker bar at top of panel
  const mainBreakerPoly = isoPolygon([
    [panelFaceX + 0.04, panelY - 1.7, panelZ0 + 5.55],
    [panelFaceX + 0.04, panelY + 1.7, panelZ0 + 5.55],
    [panelFaceX + 0.04, panelY + 1.7, panelZ0 + 4.9],
    [panelFaceX + 0.04, panelY - 1.7, panelZ0 + 4.9],
  ]);

  return (
    <g pointerEvents="none">
      {/* Selective Power Flow lines: active (>= 50W), attention states, or recent M2M targets only */}
      {Object.values(appliances).map((snap) => {
        const slot = getApplianceSlot(snap.id);
        if (!slot) return null;

        const isLocked = !snap.modifiable;
        const isHold = Boolean(snap.holdReason);
        const isCurtailed = Boolean(snap.curtailedFromMode);
        const isCharging = snap.phase === 'charging';
        const isPacketTarget = packetTargetIds.has(snap.id);
        const shouldDraw =
          snap.currentPowerW >= 50 ||
          isLocked ||
          isHold ||
          isCurtailed ||
          isCharging ||
          isPacketTarget;

        if (!shouldDraw) return null;

        const targetZ = snap.id === 'lighting-all' ? 2.5 : snap.id === 'butler-dock-01' ? 0.8 : 1.2;
        const target = projectIso(slot.pos.x, slot.pos.y, targetZ);

        // Route gently along the floor corridor to keep labels and washer silhouette unobstructed
        const midX = (panelFaceX + slot.pos.x) / 2;
        const midY =
          slot.room === 'laundry'
            ? Math.min(54, (panelY + slot.pos.y) / 2)
            : slot.room === 'hallway'
              ? 51.5
              : Math.max(41, (panelY + slot.pos.y) / 2);
        const mid = projectIso(midX, midY, 0.3);

        const pathD = `M ${feedBase.sx.toFixed(1)} ${feedBase.sy.toFixed(1)} Q ${mid.sx.toFixed(1)} ${mid.sy.toFixed(1)} ${target.sx.toFixed(1)} ${target.sy.toFixed(1)}`;
        const isAlert = isLocked || isHold;
        const strokeColor = getCableStroke(snap.currentPowerW, ratio, isAlert);
        const width = getCableWidth(snap.currentPowerW, isAlert);
        const isFlowing = snap.currentPowerW >= 50;

        return (
          <g key={`wire-${snap.id}`} opacity={isFlowing || isAlert ? 0.88 : 0.55}>
            <path
              d={pathD}
              fill="none"
              stroke={strokeColor}
              strokeWidth={width}
              strokeLinecap="round"
              strokeDasharray={isFlowing ? '5 4' : '2 3'}
              className={
                isFlowing
                  ? snap.currentPowerW >= 1000
                    ? 'iso-flow-fast'
                    : 'iso-flow-active'
                  : undefined
              }
            />
          </g>
        );
      })}

      {/* Recent M2M packet arcs */}
      {recentPackets.map((pkt, idx) => {
        const slot = getApplianceSlot(pkt.applianceId!);
        if (!slot) return null;
        const appPt = projectIso(slot.pos.x, slot.pos.y, (slot.elevation ?? 4) + 3);
        const ctrlX = (robotScreen.sx + appPt.sx) / 2;
        const ctrlY = Math.min(robotScreen.sy, appPt.sy) - 24 - idx * 8;
        const arcD = `M ${robotScreen.sx.toFixed(1)} ${robotScreen.sy.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${appPt.sx.toFixed(1)} ${appPt.sy.toFixed(1)}`;
        const color = getPacketStroke(pkt);

        const midX = 0.25 * robotScreen.sx + 0.5 * ctrlX + 0.25 * appPt.sx;
        const midY = 0.25 * robotScreen.sy + 0.5 * ctrlY + 0.25 * appPt.sy;

        return (
          <g key={`arc-${pkt.id}`} opacity={Math.max(0.32, 1 - idx * 0.22)}>
            <path
              d={arcD}
              fill="none"
              stroke={color}
              strokeWidth={idx === 0 ? 1.8 : 1.2}
              strokeDasharray="4 4"
              className="iso-flow-fast"
            />
            <circle cx={midX} cy={midY} r={idx === 0 ? 3.2 : 2.3} fill={color} />
          </g>
        );
      })}

      {/* Wall-Mounted Flat Breaker Panel */}
      <g aria-label={t('stage.breakerPanel')}>
        {/* Subtle vertical conduit from floor feed to panel bottom */}
        <line
          x1={conduitTop.sx}
          y1={conduitTop.sy}
          x2={feedBase.sx}
          y2={feedBase.sy}
          stroke="var(--iso-detail-stroke)"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <circle cx={feedBase.sx} cy={feedBase.sy} r="2" fill={breakerAccent} />

        {/* Flat wall cabinet */}
        <polygon
          points={breakerPrism.top}
          fill="var(--iso-wall-top)"
          stroke="var(--iso-wall-stroke)"
          strokeWidth="0.9"
        />
        <polygon
          points={breakerPrism.left}
          fill="var(--iso-appliance-left)"
          stroke="var(--iso-wall-stroke)"
          strokeWidth="0.9"
        />
        <polygon
          points={breakerPrism.right}
          fill="var(--iso-breaker-panel)"
          stroke={breakerAccent}
          strokeWidth="1.25"
        />

        {/* Main breaker switch + 2x4 branch breaker grid */}
        <polygon points={mainBreakerPoly} fill={breakerAccent} opacity="0.88" />
        {breakerSlots.map((pts, idx) => (
          <polygon key={idx} points={pts} fill="var(--iso-breaker-slot)" opacity="0.82" />
        ))}

        {/* Restrained compact numeric readout above panel */}
        <g transform={`translate(${panelTopAnchor.sx - 35}, ${panelTopAnchor.sy - 20})`}>
          <rect
            width="70"
            height="14.5"
            rx="7.25"
            fill="var(--iso-pill-bg)"
            stroke={breakerAccent}
            strokeWidth="1"
            opacity="0.96"
          />
          <text
            x="35"
            y="9.9"
            textAnchor="middle"
            fontSize="6.9"
            fontWeight="700"
            fontFamily="var(--font-mono)"
            fill={breakerAccent}
          >
            {totalPowerW}/{powerBudget.availablePowerBudgetW}W
          </text>
        </g>
      </g>
    </g>
  );
};
