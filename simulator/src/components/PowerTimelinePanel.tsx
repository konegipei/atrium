// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { GanttSegment } from '../core';
import { TranslationKey } from '../i18n/dict';
import { createTranslator } from '../i18n/useLocale';
import { useLivingStudioStore } from '../store/useLivingStudioStore';

const CHART_COLOR_MAP: Record<string, string> = {
  'rice-cooker-01': 'var(--chart-rice)',
  'oven-01': 'var(--chart-oven)',
  'ac-01': 'var(--chart-ac)',
  'butler-dock-01': 'var(--chart-dock)',
  'washer-01': 'var(--chart-washer)',
  'fridge-01': 'var(--chart-fridge)',
  'robo-vac-01': 'var(--chart-vac)',
  'kettle-01': 'var(--chart-kettle)',
  'water-heater-01': 'var(--chart-heater)',
  'tv-01': 'var(--chart-tv)',
  'lighting-all': 'var(--chart-light)',
};

function getSeriesColor(id: string): string {
  return CHART_COLOR_MAP[id] ?? 'var(--chart-custom)';
}

function getGanttFill(seg: GanttSegment): string {
  switch (seg.kind) {
    case 'locked':
      return 'var(--status-vermilion)';
    case 'curtailed':
      return 'var(--status-amber-stroke)';
    case 'robot_move':
      return 'var(--gantt-move)';
    case 'robot_work':
      return 'var(--gantt-work)';
    case 'robot_charge':
      return 'var(--gantt-charge)';
    case 'active':
      return seg.powerW < 50 ? 'var(--gantt-baseline)' : 'var(--accent-teal)';
  }
}

export const PowerTimelinePanel: React.FC = () => {
  const snapshot = useLivingStudioStore((s) => s.snapshot);
  const locale = useLivingStudioStore((s) => s.locale);
  const timelineOpen = useLivingStudioStore((s) => s.timelineOpen);
  const toggleTimeline = useLivingStudioStore((s) => s.toggleTimeline);
  const t = createTranslator(locale);

  const applianceIds = Object.keys(snapshot.appliances);
  const samples = snapshot.timeline;
  const minSec = samples.length > 0 ? samples[0].simTimeSec : snapshot.simTimeSec - 600;
  const maxSec = Math.max(minSec + 60, snapshot.simTimeSec);
  const spanSec = maxSec - minSec;
  const maxW = Math.max(3200, snapshot.powerBudget.breakerHardLimitW + 200);

  const chartW = 700;
  const chartH = 44;
  const toX = (sec: number) => ((sec - minSec) / spanSec) * chartW;
  const toY = (w: number) => chartH - (Math.min(maxW, Math.max(0, w)) / maxW) * chartH;

  // Stacked area across ALL 11+ appliances
  const stackedPolys = applianceIds.map((id, sIdx) => {
    const prevIds = applianceIds.slice(0, sIdx);
    if (samples.length < 2) {
      return { id, colorVar: getSeriesColor(id), points: '' };
    }
    const topPts = samples.map((pt) => {
      const baseW = prevIds.reduce((sum, pid) => sum + (pt.byApplianceW[pid] ?? 0), 0);
      const valW = pt.byApplianceW[id] ?? 0;
      return `${toX(pt.simTimeSec).toFixed(1)},${toY(baseW + valW).toFixed(1)}`;
    });
    const botPts = [...samples].reverse().map((pt) => {
      const baseW = prevIds.reduce((sum, pid) => sum + (pt.byApplianceW[pid] ?? 0), 0);
      return `${toX(pt.simTimeSec).toFixed(1)},${toY(baseW).toFixed(1)}`;
    });
    return { id, colorVar: getSeriesColor(id), points: [...topPts, ...botPts].join(' ') };
  });

  const limitY = toY(snapshot.powerBudget.availablePowerBudgetW);

  // Sort Gantt lanes: Robot first, then active/high-draw appliances, then idle
  const sortedAppliances = [...applianceIds].sort((a, b) => {
    const pa = snapshot.appliances[a]?.currentPowerW ?? 0;
    const pb = snapshot.appliances[b]?.currentPowerW ?? 0;
    if (pa !== pb) return pb - pa;
    return a.localeCompare(b);
  });
  const ganttLanes = ['butler-robot', ...sortedAppliances];

  const getLaneLabel = (laneId: string): string => {
    if (laneId === 'butler-robot') return t('timeline.laneRobot');
    const key = `appliance.${laneId}` as TranslationKey;
    const translated = t(key);
    return translated ?? snapshot.appliances[laneId]?.shortName ?? laneId;
  };

  return (
    <section
      aria-label={t('timeline.title')}
      className={`shrink-0 w-full bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] flex flex-col transition-[height] duration-150 ${
        timelineOpen ? 'h-[186px]' : 'h-[34px]'
      }`}
    >
      {/* Header Bar */}
      <div className="h-[34px] shrink-0 px-3 flex items-center justify-between gap-2 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={toggleTimeline}
            aria-expanded={timelineOpen}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--ink-primary)] cursor-pointer whitespace-nowrap"
          >
            {timelineOpen ? (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {t('timeline.title')} ({applianceIds.length})
          </button>

          <span className="hidden sm:inline-flex items-center gap-1 text-[10px] text-[var(--chart-limit)] font-mono font-semibold whitespace-nowrap">
            -- {snapshot.powerBudget.availablePowerBudgetW}W
          </span>
        </div>

        <span className="font-mono text-[10px] text-[var(--ink-muted)] shrink-0">
          {samples.length > 0 ? `${samples[0].simTime} – ${snapshot.simTime}` : snapshot.simTime}
        </span>
      </div>

      {timelineOpen && (
        <div className="flex-1 min-h-0 px-3 pt-1.5 pb-2.5 flex flex-col gap-1.5 overflow-hidden">
          {/* Stacked Power Curve */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-[100px] shrink-0 text-[9.5px] font-mono font-bold text-[var(--ink-secondary)] text-right tabular-nums">
              {snapshot.totalPowerW}W
            </div>
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              preserveAspectRatio="none"
              className="flex-1 h-[44px] bg-[var(--gantt-bg)] border border-[var(--border-subtle)] rounded-sm"
            >
              {Array.from(
                { length: Math.max(3, Math.floor(maxW / 1000)) },
                (_, idx) => (idx + 1) * 1000
              ).map((w) => (
                <line
                  key={w}
                  x1="0"
                  y1={toY(w)}
                  x2={chartW}
                  y2={toY(w)}
                  stroke="var(--chart-grid)"
                  strokeWidth="1"
                />
              ))}

              {stackedPolys.map(
                (poly) =>
                  poly.points && (
                    <polygon
                      key={poly.id}
                      points={poly.points}
                      fill={poly.colorVar}
                      opacity="0.82"
                    />
                  )
              )}

              <line
                x1="0"
                y1={limitY}
                x2={chartW}
                y2={limitY}
                stroke="var(--chart-limit)"
                strokeWidth="1.6"
                strokeDasharray="5 3"
              />

              {samples
                .filter((pt) => pt.eventMarker)
                .map((pt, idx) => {
                  const mx = toX(pt.simTimeSec);
                  const markerColor =
                    pt.eventMarker === 'PHYSICAL_LOCK'
                      ? 'var(--status-vermilion)'
                      : 'var(--status-amber-stroke)';
                  return (
                    <g key={`mk-${pt.simTimeSec}-${idx}`}>
                      <line x1={mx} y1="0" x2={mx} y2={chartH} stroke={markerColor} strokeWidth="1.2" opacity="0.8" />
                      <circle cx={mx} cy="5" r="3" fill={markerColor} />
                    </g>
                  );
                })}
            </svg>
          </div>

          {/* Scrollable Gantt Lanes (Robot + Active Appliances First) */}
          <div className="flex-1 min-h-0 overflow-y-auto m2m-scroll pr-1 pb-1.5 space-y-[3px]">
            {ganttLanes.map((laneId) => {
              const laneSegs = snapshot.ganttSegments.filter(
                (seg) => seg.laneId === laneId && seg.endSec >= minSec
              );
              const isRobot = laneId === 'butler-robot';
              const snap = !isRobot ? snapshot.appliances[laneId] : undefined;
              const isHighlighted =
                isRobot ||
                (snap
                  ? snap.currentPowerW >= 50 ||
                    !snap.modifiable ||
                    Boolean(snap.holdReason) ||
                    Boolean(snap.curtailedFromMode)
                  : false);
              return (
                <div key={laneId} className="flex items-center gap-2 h-[13px]">
                  <span
                    className={`w-[100px] shrink-0 text-[9.5px] text-right truncate ${
                      isHighlighted
                        ? 'font-semibold text-[var(--ink-primary)]'
                        : 'font-normal text-[var(--ink-muted)]'
                    }`}
                  >
                    {getLaneLabel(laneId)}
                  </span>
                  <div className="relative flex-1 h-[8px] bg-[var(--gantt-track-idle)] rounded-xs overflow-hidden">
                    {laneSegs.map((seg) => {
                      const leftPct = Math.max(0, Math.min(100, ((seg.startSec - minSec) / spanSec) * 100));
                      const rightPct = Math.max(leftPct + 0.8, Math.min(100, ((seg.endSec - minSec) / spanSec) * 100));
                      const isLowBaseline = seg.kind === 'active' && seg.powerW < 50;
                      return (
                        <div
                          key={seg.id}
                          title={`${seg.label} (${seg.powerW}W)`}
                          style={{
                            left: `${leftPct}%`,
                            width: `${rightPct - leftPct}%`,
                            backgroundColor: getGanttFill(seg),
                            opacity: isLowBaseline ? 0.55 : 0.96,
                          }}
                          className="absolute top-0 bottom-0 rounded-xs"
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
