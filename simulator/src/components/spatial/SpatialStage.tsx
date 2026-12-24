// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import React, { useRef, useState } from 'react';
import { Code2, Database, Layers, Network, PlugZap, ShieldAlert, X } from 'lucide-react';
import { FLOORPLAN_HEIGHT, FLOORPLAN_WIDTH } from '../../core';
import { TranslationKey } from '../../i18n/dict';
import { createTranslator } from '../../i18n/useLocale';
import { useLivingStudioStore } from '../../store/useLivingStudioStore';
import { TopologyView } from '../topology/TopologyView';
import { ApplianceSprites } from './ApplianceSprites';
import { FloorplanRooms } from './FloorplanRooms';
import { ISO_VIEWBOX_HEIGHT, ISO_VIEWBOX_WIDTH, unprojectIso } from './isoProjection';
import { PowerFlowLayer } from './PowerFlowLayer';
import { RobotSprite } from './RobotSprite';

export const SpatialStage: React.FC = () => {
  const snapshot = useLivingStudioStore((s) => s.snapshot);
  const locale = useLivingStudioStore((s) => s.locale);
  const activeStageView = useLivingStudioStore((s) => s.activeStageView);
  const setStageView = useLivingStudioStore((s) => s.setStageView);
  const selectedApplianceId = useLivingStudioStore((s) => s.selectedApplianceId);
  const selectAppliance = useLivingStudioStore((s) => s.selectAppliance);
  const obstacleDropMode = useLivingStudioStore((s) => s.obstacleDropMode);
  const toggleObstacleDropMode = useLivingStudioStore((s) => s.toggleObstacleDropMode);
  const dropObstacleAt = useLivingStudioStore((s) => s.dropObstacleAt);
  const dispatchManualMode = useLivingStudioStore((s) => s.dispatchManualMode);
  const getApplianceInspectorMeta = useLivingStudioStore((s) => s.getApplianceInspectorMeta);
  const openInventoryEditor = useLivingStudioStore((s) => s.openInventoryEditor);

  const [showManifest, setShowManifest] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const t = createTranslator(locale);

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!obstacleDropMode) {
      selectAppliance(null);
      return;
    }
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const viewX = ((e.clientX - rect.left) / rect.width) * ISO_VIEWBOX_WIDTH;
    const viewY = ((e.clientY - rect.top) / rect.height) * ISO_VIEWBOX_HEIGHT;
    const logical = unprojectIso(viewX, viewY);
    const clampedX = Math.max(4, Math.min(FLOORPLAN_WIDTH - 4, logical.x));
    const clampedY = Math.max(4, Math.min(FLOORPLAN_HEIGHT - 4, logical.y));
    dropObstacleAt({ x: Math.round(clampedX), y: Math.round(clampedY) });
  };

  const selectedSnap = selectedApplianceId ? snapshot.appliances[selectedApplianceId] : null;
  const selectedMeta = selectedApplianceId ? getApplianceInspectorMeta(selectedApplianceId) : null;
  const selectedTitle = selectedSnap
    ? (t(`appliance.${selectedSnap.id}` as TranslationKey) ?? selectedSnap.shortName)
    : '';

  return (
    <section
      aria-label={t('app.title')}
      className="relative flex-1 min-h-0 w-full bg-[var(--bg-stage)] flex items-center justify-center overflow-hidden"
    >
      {/* Top-Left Flat Controls Strip */}
      <div className="absolute top-2.5 left-2.5 z-10 flex items-center gap-2 flex-wrap">
        <div
          role="group"
          aria-label="Stage view switcher"
          className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
        >
          <button
            type="button"
            aria-pressed={activeStageView === 'spatial'}
            onClick={() => setStageView('spatial')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-sm text-[11px] font-semibold cursor-pointer transition-colors ${
              activeStageView === 'spatial'
                ? 'bg-[var(--accent-teal)] text-[var(--iso-badge-text)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            {t('stage.viewSpatial')}
          </button>
          <button
            type="button"
            aria-pressed={activeStageView === 'topology'}
            onClick={() => setStageView('topology')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-sm text-[11px] font-semibold cursor-pointer transition-colors ${
              activeStageView === 'topology'
                ? 'bg-[var(--accent-teal)] text-[var(--iso-badge-text)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <Network className="w-3.5 h-3.5" aria-hidden="true" />
            {t('stage.viewTopology')}
          </button>
        </div>

        {activeStageView === 'spatial' && (
          <button
            type="button"
            onClick={toggleObstacleDropMode}
            aria-pressed={obstacleDropMode}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
              obstacleDropMode
                ? 'bg-[var(--status-amber-soft)] border-[var(--status-amber-stroke)] text-[var(--status-amber)]'
                : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--ink-primary)] hover:border-[var(--border-strong)]'
            }`}
          >
            <PlugZap className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{obstacleDropMode ? t('stage.obstacleDropHint') : t('stage.obstacleDrop')}</span>
          </button>
        )}

        {snapshot.reflexSlowMoActive && (
          <span
            role="status"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold bg-[var(--status-amber-soft)] border border-[var(--status-amber-stroke)] text-[var(--status-amber)]"
          >
            <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
            {t('stage.slowMo')} · FAST_GATE_REFLEX
          </span>
        )}
      </div>

      {/* Main View: 2.5D Isometric SVG OR @xyflow/react Topology View */}
      {activeStageView === 'spatial' ? (
        <svg
          ref={svgRef}
          viewBox={`0 0 ${ISO_VIEWBOX_WIDTH} ${ISO_VIEWBOX_HEIGHT}`}
          preserveAspectRatio="xMidYMid meet"
          onClick={handleSvgClick}
          className={`w-full h-full max-w-full max-h-full select-none ${
            obstacleDropMode ? 'cursor-crosshair' : 'cursor-default'
          }`}
        >
          <FloorplanRooms t={t} obstacleDropMode={obstacleDropMode} />
          <PowerFlowLayer
            appliances={snapshot.appliances}
            powerBudget={snapshot.powerBudget}
            totalPowerW={snapshot.totalPowerW}
            packets={snapshot.packets}
            robot={snapshot.robot}
            simTimeSec={snapshot.simTimeSec}
            t={t}
          />
          <ApplianceSprites
            appliances={snapshot.appliances}
            selectedApplianceId={selectedApplianceId}
            onSelectAppliance={(id) => {
              setShowManifest(false);
              selectAppliance(id);
            }}
            vacuumAway={snapshot.vacuum.currentRoom !== 'dock'}
            t={t}
          />
          <RobotSprite
            robot={snapshot.robot}
            vacuum={snapshot.vacuum}
            obstacles={snapshot.obstacles}
            isThinking={snapshot.isThinking}
            t={t}
          />
        </svg>
      ) : (
        <TopologyView />
      )}

      {/* Non-Blocking Slim Appliance Quick Inspector Overlay (anchored in open bottom-left canvas space) */}
      {selectedSnap && selectedMeta && (
        <aside
          aria-label={selectedTitle}
          className="absolute bottom-2.5 left-2.5 z-20 w-[224px] max-h-[calc(100%-3.5rem)] overflow-y-auto m2m-scroll bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg p-2.5 text-[11px] text-[var(--ink-primary)]"
        >
          <div className="flex items-start justify-between gap-2 pb-1.5 border-b border-[var(--border-subtle)]">
            <div className="min-w-0">
              <div className="font-bold text-xs truncate">{selectedTitle}</div>
              <div className="font-mono text-[9.5px] text-[var(--ink-muted)] truncate">
                {selectedSnap.uri}
              </div>
            </div>
            <button
              type="button"
              onClick={() => selectAppliance(null)}
              aria-label={t('stage.inspector.close')}
              className="p-0.5 rounded hover:bg-[var(--bg-surface-alt)] text-[var(--ink-secondary)] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <dl className="grid grid-cols-2 gap-x-2 gap-y-1 py-1.5 border-b border-[var(--border-subtle)] text-[10px]">
            <div>
              <dt className="text-[var(--ink-muted)] leading-tight">{t('stage.inspector.implMode')}</dt>
              <dd className="font-mono font-semibold truncate">{selectedMeta.manifest.implementationMode}</dd>
            </div>
            <div>
              <dt className="text-[var(--ink-muted)] leading-tight">{t('stage.inspector.priority')}</dt>
              <dd className="font-mono font-semibold">
                p={selectedMeta.manifest.deterministicGuards.curtailment_priority}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--ink-muted)] leading-tight">{t('stage.inspector.prepState')}</dt>
              <dd className="font-semibold">
                {selectedSnap.prepReady
                  ? t('stage.inspector.prepReady')
                  : t('stage.inspector.prepMissing')}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--ink-muted)] leading-tight">{t('stage.inspector.lockState')}</dt>
              <dd
                className={`font-semibold ${
                  selectedSnap.modifiable ? 'text-[var(--accent-teal)]' : 'text-[var(--status-vermilion)]'
                }`}
              >
                {selectedSnap.modifiable
                  ? t('stage.inspector.modifiable')
                  : t('stage.inspector.locked')}
              </dd>
            </div>
          </dl>

          <div className="pt-1.5">
            <div className="text-[10px] font-semibold text-[var(--ink-muted)] mb-1">
              {t('stage.inspector.modes')}
            </div>
            <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
              {selectedMeta.manifest.modes.map((m) => {
                const active = selectedSnap.modeId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    title={m.label || m.id}
                    onClick={() => dispatchManualMode(selectedSnap.id, m.id)}
                    className={`w-full flex items-center justify-between gap-2 px-1.5 py-1 text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-teal-soft)] text-[var(--accent-teal)] font-semibold'
                        : 'hover:bg-[var(--bg-surface-alt)] text-[var(--ink-primary)]'
                    }`}
                  >
                    <span className="truncate font-mono text-[10.5px]">{m.id}</span>
                    <span className="font-mono text-[10.5px] tabular-nums shrink-0">{m.powerW}W</span>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedSnap.id === 'fridge-01' && (
            <button
              type="button"
              onClick={openInventoryEditor}
              className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded bg-[var(--accent-teal)] hover:bg-[var(--accent-teal-hover)] text-[var(--iso-badge-text)] text-[10.5px] font-semibold cursor-pointer"
            >
              <Database className="w-3 h-3" aria-hidden="true" />
              {t('stage.inspector.editInventory')}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowManifest((v) => !v)}
            className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-[10.5px] font-medium cursor-pointer"
          >
            <Code2 className="w-3 h-3" aria-hidden="true" />
            {showManifest ? t('stage.inspector.hideManifest') : t('stage.inspector.showManifest')}
          </button>

          {showManifest && (
            <pre className="mt-1.5 p-2 rounded bg-[var(--bg-ink-panel)] text-[var(--ink-code)] font-mono text-[9.5px] overflow-x-auto max-h-[160px] m2m-scroll-dark">
              {JSON.stringify(selectedMeta.manifestJson, null, 2)}
            </pre>
          )}
        </aside>
      )}
    </section>
  );
};
