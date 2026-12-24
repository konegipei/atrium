// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Brain,
  Database,
  Plus,
  Puzzle,
  Radio,
  Trash2,
  X,
} from 'lucide-react';
import { HomeM2MPacket, InventoryItem, SensingSource } from '../core';
import { createTranslator } from '../i18n/useLocale';
import { useLivingStudioStore } from '../store/useLivingStudioStore';
import { RichTraceText } from './RichTraceText';

type PacketFilter = 'all' | 'reflex' | 'commands';

const SENSING_SOURCES: SensingSource[] = [
  'vision_camera',
  'weight_sensor',
  'rfid',
  'purchase_history',
  'multimodal',
];

const SAMPLE_PLUGIN_MANIFEST = JSON.stringify(
  {
    protocol: 'atrium/v0.1',
    packet_type: 'SDK_MANIFEST',
    sdk_version: '2.2.0-edge',
    device_uri: 'sdk://appliance/dishwasher-01',
    implementation_mode: 'native_sdk',
    identity: {
      category: 'heat_pump_drum_washer_dryer',
      reference_class: 'built_in_dishwasher',
      reference_model: 'Generic Built-in Dishwasher',
      tier: 1,
      location: 'kitchen',
      rated_voltage_v: 100,
      rated_frequency_hz: '50/60',
      max_rated_power_w: 1100,
      standby_power_w: 1,
      edge_reflex_latency_ms: 8,
    },
    physical_io_requirements: {
      requires_human_or_robot_prep: true,
      prep_duration_min: 1.5,
      prep_actions: ['Load dishes and detergent'],
      notes: 'Custom plugin node.',
    },
    operating_modes: [
      { mode_id: 'idle', label: 'Idle', total_duration_min: 0, peak_power_w: 0 },
      { mode_id: 'eco_wash', label: 'Eco Wash', total_duration_min: 45, peak_power_w: 900 },
    ],
    deterministic_guards: {
      fast_gate_enabled: true,
      breaker_hard_limit_w: 3000,
      curtailment_priority: 35,
      curtailment_fallback_mode: 'idle',
      physical_locks: [],
    },
    telemetry_schema: {},
  },
  null,
  2
);

function getPacketToneClass(pkt: HomeM2MPacket): string {
  if (pkt.packet_type === 'FAST_GATE_REFLEX') {
    return 'text-[var(--status-amber)] border-[var(--status-amber-stroke)] bg-[var(--status-amber-soft)]';
  }
  if (pkt.payload?.reason === 'PHYSICAL_LOCK' || pkt.payload?.reason === 'PREP_REQUIRED') {
    return 'text-[var(--status-vermilion)] border-[var(--status-vermilion)] bg-[var(--status-vermilion-soft)]';
  }
  if (pkt.packet_type === 'ORCHESTRATION_COMMAND') {
    return 'text-[var(--status-indigo)] border-[var(--status-indigo-border)] bg-[var(--status-indigo-soft)]';
  }
  return 'text-[var(--accent-teal)] border-[var(--accent-teal-border)] bg-[var(--accent-teal-soft)]';
}

export const RightInspector: React.FC = () => {
  const snapshot = useLivingStudioStore((s) => s.snapshot);
  const locale = useLivingStudioStore((s) => s.locale);
  const selectedPacketId = useLivingStudioStore((s) => s.selectedPacketId);
  const selectPacket = useLivingStudioStore((s) => s.selectPacket);
  const fallbackNotice = useLivingStudioStore((s) => s.fallbackNotice);
  const dismissFallbackNotice = useLivingStudioStore((s) => s.dismissFallbackNotice);
  const setByokModalOpen = useLivingStudioStore((s) => s.setByokModalOpen);
  const addInventoryItem = useLivingStudioStore((s) => s.addInventoryItem);
  const updateInventoryItem = useLivingStudioStore((s) => s.updateInventoryItem);
  const removeInventoryItem = useLivingStudioStore((s) => s.removeInventoryItem);
  const advanceInventoryExpiry = useLivingStudioStore((s) => s.advanceInventoryExpiry);
  const updateBudget = useLivingStudioStore((s) => s.updateBudget);
  const updateSchedule = useLivingStudioStore((s) => s.updateSchedule);
  const rightInspectorTab = useLivingStudioStore((s) => s.rightInspectorTab);
  const setRightInspectorTab = useLivingStudioStore((s) => s.setRightInspectorTab);
  const inventoryFocusNonce = useLivingStudioStore((s) => s.inventoryFocusNonce);
  const registerCustomApplianceJson = useLivingStudioStore((s) => s.registerCustomApplianceJson);

  const [filter, setFilter] = useState<PacketFilter>('all');
  const inventorySectionRef = useRef<HTMLElement | null>(null);
  const invAddNameRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (inventoryFocusNonce > 0 && rightInspectorTab === 'mcp') {
      inventorySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const timer = window.setTimeout(() => {
        invAddNameRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [inventoryFocusNonce, rightInspectorTab]);

  // Inline inventory add form state
  const [newName, setNewName] = useState('');
  const [newAmount, setNewAmount] = useState('1 pack');
  const [newDays, setNewDays] = useState(3);
  const [newSource, setNewSource] = useState<SensingSource>('vision_camera');
  const [newZone, setNewZone] = useState<InventoryItem['zone']>('switch_room');

  // Custom manifest plugin state
  const [pluginJson, setPluginJson] = useState('');
  const [pluginStatus, setPluginStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const t = createTranslator(locale);

  const filteredPackets = snapshot.packets.filter((p) => {
    if (filter === 'reflex') {
      return (
        p.packet_type === 'FAST_GATE_REFLEX' ||
        p.payload?.reason === 'PHYSICAL_LOCK' ||
        p.payload?.reason === 'PREP_REQUIRED' ||
        p.severity === 'warning' ||
        p.severity === 'danger'
      );
    }
    if (filter === 'commands') {
      return p.packet_type === 'ORCHESTRATION_COMMAND' || p.packet_type === 'SDK_RESPONSE';
    }
    return true;
  });

  const latestTrace = snapshot.traces[0] ?? null;

  const handleAddInventory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    addInventoryItem({
      name: newName.trim(),
      amount: newAmount.trim() || '1',
      expiry_days: Math.max(0, Number(newDays) || 1),
      zone: newZone,
      sensing_source: newSource,
    });
    setNewName('');
    setNewAmount('1 pack');
    setNewDays(3);
  };

  const handleRegisterPlugin = () => {
    const res = registerCustomApplianceJson(pluginJson);
    if (res.ok) {
      setPluginStatus({ ok: true, text: `${t('right.mcp.registerOk')} ${res.applianceId}` });
    } else {
      setPluginStatus({ ok: false, text: res.errors.join(' / ') });
    }
  };

  return (
    <aside
      aria-label="System 2, M2M Bus, and MCP Inspector"
      className="w-[272px] xl:w-[312px] shrink-0 h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] flex flex-col overflow-hidden"
    >
      {/* Flat 3-Tab Header */}
      <div
        role="tablist"
        aria-label="Inspector Tabs"
        className="flex border-b border-[var(--border-subtle)] shrink-0"
      >
        <button
          type="button"
          role="tab"
          aria-selected={rightInspectorTab === 'system2'}
          onClick={() => setRightInspectorTab('system2')}
          className={`flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-2.5 text-[10.5px] font-semibold border-b-2 transition-colors cursor-pointer ${
            rightInspectorTab === 'system2'
              ? 'border-[var(--status-indigo)] text-[var(--ink-primary)] bg-[var(--bg-surface)]'
              : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)] bg-[var(--bg-surface-alt)]'
          }`}
        >
          <Brain className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{t('right.tabSystem2')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={rightInspectorTab === 'bus'}
          onClick={() => setRightInspectorTab('bus')}
          className={`flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-2.5 text-[10.5px] font-semibold border-b-2 transition-colors cursor-pointer ${
            rightInspectorTab === 'bus'
              ? 'border-[var(--accent-teal)] text-[var(--ink-primary)] bg-[var(--bg-surface)]'
              : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)] bg-[var(--bg-surface-alt)]'
          }`}
        >
          <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{t('right.tabBus')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={rightInspectorTab === 'mcp'}
          onClick={() => setRightInspectorTab('mcp')}
          className={`flex-[1.25] inline-flex items-center justify-center gap-1 px-1.5 py-2.5 text-[10.5px] font-semibold border-b-2 transition-colors cursor-pointer ${
            rightInspectorTab === 'mcp'
              ? 'border-[var(--accent-teal)] text-[var(--ink-primary)] bg-[var(--bg-surface)]'
              : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)] bg-[var(--bg-surface-alt)]'
          }`}
        >
          <Database className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{t('right.tabMcp')}</span>
        </button>
      </div>

      {/* Recoverable Fallback Notice Banner */}
      {fallbackNotice && (
        <div
          role="alert"
          className="px-3 py-2 border-b border-[var(--status-amber-stroke)] bg-[var(--status-amber-soft)] text-[11px] text-[var(--ink-primary)] space-y-1 shrink-0"
        >
          <div className="flex items-start justify-between gap-1.5">
            <div className="flex items-center gap-1 font-bold text-[var(--status-amber)]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {t('right.fallbackTitle')} ({fallbackNotice.code})
              </span>
            </div>
            <button
              type="button"
              onClick={dismissFallbackNotice}
              aria-label={t('right.dismiss')}
              className="p-0.5 rounded hover:bg-[var(--bg-surface)] cursor-pointer"
            >
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
          <p className="text-[10.5px] text-[var(--ink-secondary)] break-words">
            {fallbackNotice.message.slice(0, 140)}
          </p>
          <button
            type="button"
            onClick={() => setByokModalOpen(true)}
            className="text-[10.5px] font-semibold text-[var(--accent-teal)] underline cursor-pointer"
          >
            {t('right.fallbackAction')}
          </button>
        </div>
      )}

      {/* Tab Panel Body */}
      <div className="flex-1 min-h-0 overflow-y-auto m2m-scroll">
        {rightInspectorTab === 'system2' && (
          <div className="p-3 space-y-3">
            {snapshot.isThinking && (
              <div className="px-2.5 py-1.5 rounded border border-[var(--status-indigo-border)] bg-[var(--status-indigo-soft)] text-[11px] font-medium text-[var(--status-indigo)]">
                {t('right.thinking')}
              </div>
            )}

            {!latestTrace ? (
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                {t('right.emptyTraces')}
              </p>
            ) : (
              <div className="space-y-3">
                <div className="pb-2.5 border-b border-[var(--border-subtle)] space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono">
                    <span
                      className={`px-1.5 py-0.5 rounded font-bold ${
                        latestTrace.engine === 'gemini'
                          ? 'bg-[var(--accent-teal)] text-[var(--iso-badge-text)]'
                          : 'bg-[var(--status-indigo-soft)] text-[var(--status-indigo)]'
                      }`}
                    >
                      {latestTrace.engine === 'gemini' ? 'LIVE' : 'LOCAL'} · {latestTrace.latencyMs}
                      {t('right.latencyUnit')}
                    </span>
                    <span className="text-[var(--ink-muted)]">{latestTrace.simTime}</span>
                  </div>
                  <div className="text-[11px] font-semibold text-[var(--ink-primary)] break-words">
                    {latestTrace.trigger}
                  </div>
                  <RichTraceText text={latestTrace.summary} />
                </div>

                {latestTrace.thoughtText && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      {t('right.thoughtLabel')}
                    </div>
                    <div className="p-2.5 rounded bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)]">
                      <RichTraceText text={latestTrace.thoughtText} />
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    {t('right.toolCalls')} ({latestTrace.toolCalls.length})
                  </div>
                  {latestTrace.toolCalls.map((tc, i) => {
                    const resObj = tc.result as {
                      status?: string;
                      rejectionCode?: string;
                      rejection_code?: string;
                    } | null;
                    const statusStr = resObj?.status;
                    const rejStr = resObj?.rejectionCode ?? resObj?.rejection_code;
                    return (
                      <div
                        key={`${tc.toolName}-${i}`}
                        className="pl-2.5 border-l-2 border-[var(--border-strong)] py-0.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-1 font-mono">
                          <span className="font-semibold text-[var(--ink-primary)] truncate">
                            {tc.toolName}
                          </span>
                          {statusStr && (
                            <span
                              className={`text-[9.5px] font-bold px-1 rounded ${
                                statusStr === 'ACK'
                                  ? 'text-[var(--accent-teal)] bg-[var(--accent-teal-soft)]'
                                  : statusStr === 'HOLD'
                                    ? 'text-[var(--status-amber)] bg-[var(--status-amber-soft)]'
                                    : 'text-[var(--status-vermilion)] bg-[var(--status-vermilion-soft)]'
                              }`}
                            >
                              {rejStr ? `${statusStr}: ${rejStr}` : statusStr}
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-[var(--ink-muted)] truncate">
                          {JSON.stringify(tc.args)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {rightInspectorTab === 'bus' && (
          <div className="flex flex-col h-full">
            <div className="px-3 py-2 border-b border-[var(--border-subtle)] flex items-center gap-1 bg-[var(--bg-surface-alt)] shrink-0">
              {(
                [
                  { id: 'all', label: t('right.filterAll') },
                  { id: 'reflex', label: t('right.filterReflex') },
                  { id: 'commands', label: t('right.filterCommands') },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  aria-pressed={filter === chip.id}
                  onClick={() => setFilter(chip.id)}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-semibold cursor-pointer transition-colors ${
                    filter === chip.id
                      ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-strong)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)] border border-transparent'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div className="divide-y divide-[var(--border-subtle)]">
              {filteredPackets.length === 0 ? (
                <div className="p-3 text-xs text-[var(--ink-muted)]">{t('right.noPackets')}</div>
              ) : (
                filteredPackets.slice(0, 60).map((pkt) => {
                  const expanded = selectedPacketId === pkt.id;
                  return (
                    <div key={pkt.id} className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => selectPacket(pkt.id)}
                        className="w-full text-left space-y-1 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-1 font-mono text-[10px]">
                          <span className="flex items-center gap-1 min-w-0">
                            <span
                              className={`px-1 rounded border text-[9px] font-bold shrink-0 ${getPacketToneClass(pkt)}`}
                            >
                              {pkt.packet_type}
                            </span>
                            <span className="text-[var(--ink-muted)] shrink-0">
                              {pkt.tier === 'system1' ? `S1 · ${pkt.latencyMs}ms` : 'S2 · LLM'}
                            </span>
                          </span>
                          <span className="text-[var(--ink-muted)] tabular-nums shrink-0">
                            {pkt.simTime}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--ink-primary)] leading-snug break-words">
                          {pkt.summary}
                        </div>
                      </button>
                      {expanded && (
                        <pre className="mt-1.5 p-2 rounded bg-[var(--bg-ink-panel)] text-[var(--ink-code)] font-mono text-[9.5px] overflow-x-auto max-h-[180px] m2m-scroll-dark">
                          {JSON.stringify(pkt.payload, null, 2)}
                        </pre>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {rightInspectorTab === 'mcp' && (
          <div className="divide-y divide-[var(--border-subtle)] text-[11px]">
            {/* 1. Modality-Agnostic Inventory */}
            <section ref={inventorySectionRef} className="p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-[var(--ink-primary)]">
                    {t('right.mcp.inventoryTitle')} ({snapshot.mcp.inventory.length})
                  </h3>
                  <p className="text-[10px] text-[var(--ink-muted)]">
                    {t('right.mcp.inventoryHint')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => advanceInventoryExpiry(1)}
                  className="px-2 py-0.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] font-mono text-[10px] font-semibold cursor-pointer hover:border-[var(--accent-teal)]"
                >
                  {t('right.mcp.advanceDay')}
                </button>
              </div>

              <div className="space-y-1.5">
                {snapshot.mcp.inventory.map((item) => (
                  <div
                    key={item.item_id}
                    className="py-1.5 border-b border-[var(--border-subtle)] last:border-b-0 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-semibold text-[var(--ink-primary)] truncate">
                        {item.name}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`font-mono text-[10px] font-bold px-1 rounded ${
                            item.expiry_days <= 1
                              ? 'bg-[var(--status-vermilion-soft)] text-[var(--status-vermilion)]'
                              : 'bg-[var(--accent-teal-soft)] text-[var(--accent-teal)]'
                          }`}
                        >
                          {item.expiry_days}d
                        </span>
                        <button
                          type="button"
                          onClick={() => removeInventoryItem(item.item_id)}
                          aria-label={`Remove ${item.name}`}
                          className="p-0.5 text-[var(--ink-muted)] hover:text-[var(--status-vermilion)] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-[var(--ink-secondary)] shrink-0">
                        {item.amount}
                      </span>
                      <select
                        id={`src-${item.item_id}`}
                        name={`src-${item.item_id}`}
                        aria-label={`Sensing source for ${item.name}`}
                        value={item.sensing_source}
                        onChange={(e) =>
                          updateInventoryItem(item.item_id, {
                            sensing_source: e.target.value as SensingSource,
                          })
                        }
                        className="flex-1 min-w-0 font-mono text-[9.5px] bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded px-1 py-0.5"
                      >
                        {SENSING_SOURCES.map((src) => (
                          <option key={src} value={src}>
                            {src}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleAddInventory}
                className="p-2 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] space-y-1.5"
              >
                <div className="text-[10.5px] font-bold text-[var(--ink-primary)]">
                  {t('right.mcp.addFormTitle')}
                </div>
                <div className="grid grid-cols-3 gap-1">
                  <input
                    ref={invAddNameRef}
                    id="inv-add-name"
                    name="invName"
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={t('right.mcp.itemName')}
                    className="col-span-2 px-1.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[10.5px]"
                  />
                  <input
                    id="inv-add-days"
                    name="invDays"
                    type="number"
                    min={0}
                    max={90}
                    value={newDays}
                    onChange={(e) => setNewDays(Number(e.target.value))}
                    aria-label={t('right.mcp.itemDays')}
                    className="px-1.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-[10.5px]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <input
                    id="inv-add-amount"
                    name="invAmount"
                    type="text"
                    value={newAmount}
                    onChange={(e) => setNewAmount(e.target.value)}
                    placeholder={t('right.mcp.itemAmount')}
                    className="px-1.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[10.5px]"
                  />
                  <select
                    id="inv-add-zone"
                    name="invZone"
                    value={newZone}
                    onChange={(e) => setNewZone(e.target.value as InventoryItem['zone'])}
                    className="px-1.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-[10px]"
                  >
                    <option value="switch_room">switch</option>
                    <option value="main_room">main</option>
                    <option value="veg_room">veg</option>
                    <option value="freezer">freezer</option>
                  </select>
                </div>
                <select
                  id="inv-add-source"
                  name="invSource"
                  value={newSource}
                  onChange={(e) => setNewSource(e.target.value as SensingSource)}
                  className="w-full px-1.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-[10px]"
                >
                  {SENSING_SOURCES.map((src) => (
                    <option key={src} value={src}>
                      {src}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={!newName.trim()}
                  className="w-full inline-flex items-center justify-center gap-1 py-1 rounded bg-[var(--accent-teal)] hover:bg-[var(--accent-teal-hover)] disabled:opacity-40 text-[var(--iso-badge-text)] font-semibold text-[10.5px] cursor-pointer"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  {t('right.mcp.addItem')}
                </button>
              </form>
            </section>

            {/* 2. Household Context & Meal Plan */}
            <section className="p-3 space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-[var(--ink-primary)]">
                <Bot className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
                {t('right.mcp.contextTitle')}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={snapshot.mcp.budget.savingPriority}
                  onClick={() =>
                    updateBudget({ savingPriority: !snapshot.mcp.budget.savingPriority })
                  }
                  className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                    snapshot.mcp.budget.savingPriority
                      ? 'bg-[var(--status-amber-soft)] border-[var(--status-amber-stroke)] text-[var(--status-amber)]'
                      : 'bg-[var(--bg-surface-alt)] border-[var(--border-subtle)] text-[var(--ink-secondary)]'
                  }`}
                >
                  {t('right.mcp.savingPriority')}: {snapshot.mcp.budget.savingPriority ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  aria-pressed={snapshot.mcp.schedule.hasGuests}
                  onClick={() =>
                    updateSchedule({ hasGuests: !snapshot.mcp.schedule.hasGuests })
                  }
                  className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                    snapshot.mcp.schedule.hasGuests
                      ? 'bg-[var(--status-vermilion-soft)] border-[var(--status-vermilion)] text-[var(--status-vermilion)]'
                      : 'bg-[var(--bg-surface-alt)] border-[var(--border-subtle)] text-[var(--ink-secondary)]'
                  }`}
                >
                  {t('right.mcp.guests')}: {snapshot.mcp.schedule.hasGuests ? 'ON' : 'OFF'}
                </button>
                <select
                  id="mcp-return-time"
                  name="mcpReturnTime"
                  aria-label={t('right.mcp.returnTime')}
                  value={snapshot.mcp.schedule.expectedReturnTime}
                  onChange={(e) => updateSchedule({ expectedReturnTime: e.target.value })}
                  className="font-mono text-[10px] bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded px-1.5 py-0.5"
                >
                  {['17:00', '18:00', '19:00', '20:00', '21:00', '22:00'].map((tm) => (
                    <option key={tm} value={tm}>
                      {tm}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1 pt-1">
                <div className="text-[10px] font-semibold text-[var(--ink-muted)]">
                  {t('right.mcp.mealPlanTitle')}
                </div>
                {snapshot.mcp.mealPlan.map((m, idx) => (
                  <div key={`${m.day}-${idx}`} className="text-[10.5px] leading-snug">
                    <span className="font-semibold text-[var(--ink-secondary)] mr-1">{m.day}:</span>
                    <span className="text-[var(--ink-primary)]">{m.menu}</span>
                  </div>
                ))}
              </div>
            </section>

            {/* 3. Custom Appliance Plugin (SDK_MANIFEST JSON) */}
            <section className="p-3 space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-[var(--ink-primary)]">
                <Puzzle className="w-3.5 h-3.5 text-[var(--status-indigo)]" aria-hidden="true" />
                {t('right.mcp.pluginTitle')}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPluginJson(SAMPLE_PLUGIN_MANIFEST);
                    setPluginStatus(null);
                  }}
                  className="px-2 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-[10px] font-semibold cursor-pointer hover:border-[var(--accent-teal)]"
                >
                  {t('right.mcp.loadSample')}
                </button>
                <button
                  type="button"
                  disabled={!pluginJson.trim()}
                  onClick={handleRegisterPlugin}
                  className="px-2.5 py-1 rounded bg-[var(--status-indigo)] disabled:opacity-40 text-[var(--iso-badge-text)] text-[10px] font-semibold cursor-pointer"
                >
                  {t('right.mcp.registerNode')}
                </button>
              </div>
              <textarea
                id="plugin-manifest-json"
                name="pluginManifestJson"
                rows={5}
                value={pluginJson}
                onChange={(e) => setPluginJson(e.target.value)}
                placeholder='{ "protocol": "atrium/v0.1", "packet_type": "SDK_MANIFEST", ... }'
                className="w-full p-1.5 rounded bg-[var(--bg-ink-panel)] text-[var(--ink-code)] font-mono text-[9.5px] border border-[var(--border-strong)] m2m-scroll-dark"
              />
              {pluginStatus && (
                <div
                  className={`px-2 py-1 rounded text-[10px] font-mono break-words ${
                    pluginStatus.ok
                      ? 'bg-[var(--accent-teal-soft)] text-[var(--accent-teal)]'
                      : 'bg-[var(--status-vermilion-soft)] text-[var(--status-vermilion)]'
                  }`}
                >
                  {pluginStatus.text}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </aside>
  );
};
