// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import React, { useMemo } from 'react';
import {
  Background,
  Controls,
  Edge,
  FitViewOptions,
  Handle,
  Node,
  NodeProps,
  Position,
  ReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ApplianceId } from '../../core';
import { TranslationKey } from '../../i18n/dict';
import { createTranslator } from '../../i18n/useLocale';
import { useLivingStudioStore } from '../../store/useLivingStudioStore';

interface HubData extends Record<string, unknown> {
  title: string;
  subtitle: string;
  detail: string;
  tone: 'system2' | 'mcp' | 'bus';
}

interface ApplianceNodeData extends Record<string, unknown> {
  applianceId: ApplianceId;
  label: string;
  powerW: number;
  phase: string;
  implBadge: string;
  statusTag: string | null;
  locked: boolean;
  held: boolean;
  selected: boolean;
}

const HubNode: React.FC<NodeProps<Node<HubData>>> = ({ data }) => {
  const borderColor =
    data.tone === 'system2'
      ? 'var(--status-indigo)'
      : data.tone === 'bus'
        ? 'var(--accent-teal)'
        : 'var(--flow-node-border)';
  const headerBg =
    data.tone === 'system2'
      ? 'var(--status-indigo-soft)'
      : data.tone === 'bus'
        ? 'var(--accent-teal-soft)'
        : 'var(--flow-node-header)';

  return (
    <div
      style={{
        backgroundColor: 'var(--flow-node-bg)',
        borderColor,
      }}
      className="min-w-[178px] rounded-md border-2 overflow-hidden text-[var(--ink-primary)]"
    >
      <Handle type="target" position={Position.Top} style={{ background: borderColor }} />
      <div
        style={{ backgroundColor: headerBg }}
        className="px-2.5 py-1 text-[10px] font-mono font-bold border-b border-[var(--border-subtle)]"
      >
        {data.title}
      </div>
      <div className="px-2.5 py-1.5 space-y-0.5">
        <div className="text-[11px] font-semibold">{data.subtitle}</div>
        <div className="font-mono text-[9.5px] text-[var(--ink-secondary)]">{data.detail}</div>
      </div>
      <Handle type="source" position={Position.Bottom} style={{ background: borderColor }} />
    </div>
  );
};

const System1Node: React.FC<NodeProps<Node<ApplianceNodeData>>> = ({ data }) => {
  const borderColor = data.selected
    ? 'var(--accent-teal)'
    : data.locked
      ? 'var(--status-vermilion)'
      : data.held
        ? 'var(--status-amber-stroke)'
        : data.powerW > 5
          ? 'var(--accent-teal)'
          : 'var(--flow-node-border)';

  return (
    <div
      style={{
        backgroundColor: 'var(--flow-node-bg)',
        borderColor,
      }}
      className="w-[144px] rounded-md border-[1.5px] px-2 py-1.5 text-[var(--ink-primary)] cursor-pointer"
    >
      <Handle type="target" position={Position.Top} style={{ background: borderColor }} />
      <div className="flex items-center justify-between gap-1 mb-0.5">
        <span className="font-mono text-[8.5px] px-1 rounded bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] text-[var(--ink-secondary)] truncate">
          {data.implBadge}
        </span>
        {data.statusTag && (
          <span
            style={{
              color: 'var(--iso-badge-text)',
              backgroundColor: data.locked
                ? 'var(--status-vermilion)'
                : data.held
                  ? 'var(--status-amber)'
                  : 'var(--status-indigo)',
            }}
            className="font-mono text-[8px] font-bold px-1 rounded"
          >
            {data.statusTag}
          </span>
        )}
      </div>
      <div className="text-[11px] font-bold truncate">{data.label}</div>
      <div className="flex items-center justify-between font-mono text-[9.5px] mt-0.5">
        <span
          style={{
            color: data.powerW > 5 ? 'var(--accent-teal)' : 'var(--ink-muted)',
          }}
          className="font-bold"
        >
          {data.powerW}W
        </span>
        <span className="text-[var(--ink-muted)] truncate">{data.phase}</span>
      </div>
    </div>
  );
};

const NODE_TYPES = {
  hub: HubNode,
  system1: System1Node,
};

const FIT_VIEW_OPTIONS: FitViewOptions = {
  padding: { top: '56px', right: '24px', bottom: '44px', left: '60px' },
  minZoom: 0.45,
};

export const TopologyView: React.FC = () => {
  const snapshot = useLivingStudioStore((s) => s.snapshot);
  const locale = useLivingStudioStore((s) => s.locale);
  const selectedApplianceId = useLivingStudioStore((s) => s.selectedApplianceId);
  const selectAppliance = useLivingStudioStore((s) => s.selectAppliance);
  const t = createTranslator(locale);

  const { nodes, edges } = useMemo(() => {
    const appList = Object.values(snapshot.appliances);

    const builtNodes: Node[] = [
      {
        id: 'system2-host',
        type: 'hub',
        position: { x: 250, y: 12 },
        data: {
          title: t('topology.system2'),
          subtitle: `${t('stage.robot')} (${Math.round(snapshot.robot.batterySocPct)}%)`,
          detail: snapshot.isThinking ? 'LLM Reasoning...' : `hands: ${snapshot.robot.handsState}`,
          tone: 'system2',
        } satisfies HubData,
      },
      {
        id: 'mcp-context',
        type: 'hub',
        position: { x: 470, y: 12 },
        data: {
          title: t('topology.mcpNode'),
          subtitle: `${snapshot.mcp.inventory.length} items · ${snapshot.mcp.mealPlan.length} meals`,
          detail: `saving=${snapshot.mcp.budget.savingPriority} · ret=${snapshot.mcp.schedule.expectedReturnTime}`,
          tone: 'mcp',
        } satisfies HubData,
      },
      {
        id: 'm2m-bus',
        type: 'hub',
        position: { x: 350, y: 112 },
        data: {
          title: t('topology.bus'),
          subtitle: `${snapshot.totalPowerW}W / ${snapshot.powerBudget.availablePowerBudgetW}W`,
          detail: `hard=${snapshot.powerBudget.breakerHardLimitW}W · ${snapshot.powerBudget.source}`,
          tone: 'bus',
        } satisfies HubData,
      },
    ];

    const builtEdges: Edge[] = [
      {
        id: 'e-s2-mcp',
        source: 'system2-host',
        target: 'm2m-bus',
        animated: snapshot.isThinking,
        style: { stroke: 'var(--status-indigo)', strokeWidth: 2 },
      },
      {
        id: 'e-mcp-bus',
        source: 'mcp-context',
        target: 'm2m-bus',
        style: { stroke: 'var(--flow-node-border)', strokeWidth: 1.5, strokeDasharray: '4 3' },
      },
    ];

    const cols = 4;
    const xSpacing = 166;
    const yStart = 228;
    const ySpacing = 90;
    const startX = 110;

    appList.forEach((snap, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const isLocked = !snap.modifiable;
      const isHold = Boolean(snap.holdReason);
      const implBadge =
        snap.category === 'robot_charging_dock'
          ? t('topology.chargingDock')
          : snap.implementationMode === 'native_sdk'
            ? t('topology.nativeSdk')
            : t('topology.matterProxy');
      const statusTag = isHold
        ? t('stage.holdTag')
        : isLocked
          ? t('stage.lockTag')
          : snap.requiresPrep && !snap.prepReady
            ? t('stage.prepRequiredTag')
            : snap.curtailedFromMode
              ? t('stage.yieldTag')
              : null;

      const key = `appliance.${snap.id}` as TranslationKey;
      const label = t(key) ?? snap.shortName;

      builtNodes.push({
        id: `app-${snap.id}`,
        type: 'system1',
        position: { x: startX + col * xSpacing, y: yStart + row * ySpacing },
        data: {
          applianceId: snap.id,
          label,
          powerW: snap.currentPowerW,
          phase: snap.phase,
          implBadge,
          statusTag,
          locked: isLocked,
          held: isHold,
          selected: selectedApplianceId === snap.id,
        } satisfies ApplianceNodeData,
      });

      builtEdges.push({
        id: `e-bus-${snap.id}`,
        source: 'm2m-bus',
        target: `app-${snap.id}`,
        animated: snap.currentPowerW > 5,
        style: {
          stroke: isLocked
            ? 'var(--flow-edge-lock)'
            : isHold
              ? 'var(--flow-edge-alert)'
              : snap.currentPowerW > 5
                ? 'var(--flow-edge-active)'
                : 'var(--flow-edge-idle)',
          strokeWidth: snap.currentPowerW >= 1000 ? 2.4 : snap.currentPowerW > 5 ? 1.8 : 1,
        },
      });
    });

    return { nodes: builtNodes, edges: builtEdges };
  }, [snapshot, locale, selectedApplianceId, t]);

  return (
    <div
      style={{ backgroundColor: 'var(--flow-bg)' }}
      className="w-full h-full relative"
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        fitView
        fitViewOptions={FIT_VIEW_OPTIONS}
        onNodeClick={(_, node) => {
          if (node.type === 'system1') {
            const d = node.data as ApplianceNodeData;
            selectAppliance(d.applianceId);
          }
        }}
      >
        <Background color="var(--flow-grid)" gap={20} size={1} />
        <Controls
          showInteractive={false}
          position="bottom-left"
          fitViewOptions={FIT_VIEW_OPTIONS}
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        />
      </ReactFlow>
      <div className="pointer-events-none absolute bottom-2 left-14 text-[10.5px] text-[var(--ink-secondary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-2 py-0.5">
        {t('topology.legendHint')}
      </div>
    </div>
  );
};
