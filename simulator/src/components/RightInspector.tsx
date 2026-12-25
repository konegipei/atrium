// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  ChevronDown,
  ChevronRight,
  Database,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { HomeM2MPacket, InventoryItem, ReferenceProfile, SensingSource } from '../core';
import { TranslationKey } from '../i18n/dict';
import { createTranslator } from '../i18n/useLocale';
import { useLivingStudioStore } from '../store/useLivingStudioStore';
import { RichTraceText } from './RichTraceText';

type PacketFilter = 'all' | 'reflex' | 'commands';
type ZoneFilter = 'all' | InventoryItem['zone'];

const SENSING_SOURCES: SensingSource[] = [
  'vision_camera',
  'weight_sensor',
  'rfid',
  'purchase_history',
  'multimodal',
];

const ZONE_KEY_MAP: Record<InventoryItem['zone'], TranslationKey> = {
  switch_room: 'right.mcp.zoneSwitch',
  veg_room: 'right.mcp.zoneVeg',
  main_room: 'right.mcp.zoneMain',
  freezer: 'right.mcp.zoneFreezer',
};

function buildSamplePluginManifest(profile: ReferenceProfile): string {
  return JSON.stringify(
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
        rated_voltage_v: profile.grid.nominal_voltage_v,
        rated_frequency_hz: profile.grid.frequency_hz,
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
        breaker_hard_limit_w: profile.power_budget.breaker_hard_limit_w,
        curtailment_priority: 35,
        curtailment_fallback_mode: 'idle',
        physical_locks: [],
      },
      telemetry_schema: {},
    },
    null,
    2
  );
}

function formatCurrencyAmount(amount: number, currency: string): string {
  const formatted =
    currency === 'JPY'
      ? Math.round(amount).toLocaleString('en-US')
      : Number.isInteger(amount)
        ? amount.toLocaleString('en-US')
        : amount.toFixed(2);
  return `${formatted} ${currency}`;
}

function getPacketTone(pkt: HomeM2MPacket): { dot: string; text: string } {
  if (pkt.packet_type === 'FAST_GATE_REFLEX') {
    return { dot: 'bg-[var(--status-amber-stroke)]', text: 'text-[var(--status-amber)]' };
  }
  if (pkt.payload?.reason === 'PHYSICAL_LOCK' || pkt.payload?.reason === 'PREP_REQUIRED') {
    return { dot: 'bg-[var(--status-vermilion-stroke)]', text: 'text-[var(--status-vermilion)]' };
  }
  if (pkt.packet_type === 'ORCHESTRATION_COMMAND') {
    return { dot: 'bg-[var(--status-indigo)]', text: 'text-[var(--status-indigo)]' };
  }
  return { dot: 'bg-[var(--accent-teal)]', text: 'text-[var(--accent-teal)]' };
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
  const replanMeals = useLivingStudioStore((s) => s.replanMeals);
  const rightInspectorTab = useLivingStudioStore((s) => s.rightInspectorTab);
  const setRightInspectorTab = useLivingStudioStore((s) => s.setRightInspectorTab);
  const inventoryFocusNonce = useLivingStudioStore((s) => s.inventoryFocusNonce);
  const registerCustomApplianceJson = useLivingStudioStore((s) => s.registerCustomApplianceJson);

  const [filter, setFilter] = useState<PacketFilter>('all');
  const [zoneFilter, setZoneFilter] = useState<ZoneFilter>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [showPluginEditor, setShowPluginEditor] = useState(false);

  const inventorySectionRef = useRef<HTMLElement | null>(null);
  const invAddNameRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (inventoryFocusNonce > 0 && rightInspectorTab === 'mcp') {
      setShowAddForm(true);
      inventorySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const timer = window.setTimeout(() => {
        invAddNameRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [inventoryFocusNonce, rightInspectorTab]);

  // Collapsible flat inventory add form state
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

  const filteredInventory =
    zoneFilter === 'all'
      ? snapshot.mcp.inventory
      : snapshot.mcp.inventory.filter((item) => item.zone === zoneFilter);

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

  const zoneTabs: Array<{ id: ZoneFilter; label: string }> = [
    { id: 'all', label: t('right.mcp.zoneAll') },
    { id: 'switch_room', label: t('right.mcp.zoneSwitch') },
    { id: 'veg_room', label: t('right.mcp.zoneVeg') },
    { id: 'main_room', label: t('right.mcp.zoneMain') },
    { id: 'freezer', label: t('right.mcp.zoneFreezer') },
  ];

  return (
    <aside
      aria-label="System 2, M2M Bus, and MCP Inspector"
      className="w-[272px] xl:w-[312px] shrink-0 h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] flex flex-col overflow-hidden"
    >
      {/* Flat 3-Tab Header (uniform surface, hairline divider, unified accent underline) */}
      <div
        role="tablist"
        aria-label="Inspector Tabs"
        className="flex bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] shrink-0"
      >
        {(
          [
            {
              id: 'system2' as const,
              label: t('right.tabSystem2'),
              icon: <Brain className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
              grow: 'flex-1',
            },
            {
              id: 'bus' as const,
              label: t('right.tabBus'),
              icon: <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
              grow: 'flex-1',
            },
            {
              id: 'mcp' as const,
              label: t('right.tabMcp'),
              icon: <Database className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
              grow: 'flex-[1.2]',
            },
          ] as const
        ).map((tab) => {
          const selected = rightInspectorTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setRightInspectorTab(tab.id)}
              className={`${tab.grow} inline-flex items-center justify-center gap-1 px-1.5 py-2.5 text-[10.5px] border-b-2 transition-colors cursor-pointer bg-[var(--bg-surface)] ${
                selected
                  ? 'border-[var(--accent-teal)] text-[var(--ink-primary)] font-semibold'
                  : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-medium'
              }`}
            >
              {tab.icon}
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Flat Fallback Notice Strip */}
      {fallbackNotice && (
        <div
          role="alert"
          className="px-3 py-2 border-l-2 border-l-[var(--status-amber-stroke)] border-b border-b-[var(--border-subtle)] bg-[var(--status-amber-soft)] text-[11px] text-[var(--ink-primary)] space-y-1 shrink-0"
        >
          <div className="flex items-start justify-between gap-1.5">
            <div className="flex items-center gap-1 font-semibold text-[var(--status-amber)]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {t('right.fallbackTitle')} ({fallbackNotice.provider ? `${fallbackNotice.provider} · ` : ''}
                {fallbackNotice.code})
              </span>
            </div>
            <button
              type="button"
              onClick={dismissFallbackNotice}
              aria-label={t('right.dismiss')}
              className="p-0.5 rounded hover:bg-[var(--bg-surface)] text-[var(--ink-secondary)] cursor-pointer"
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
            className="text-[10.5px] font-semibold text-[var(--accent-teal)] underline underline-offset-2 cursor-pointer"
          >
            {t('right.fallbackAction')}
          </button>
        </div>
      )}

      {/* Tab Panel Body */}
      <div className="flex-1 min-h-0 overflow-y-auto m2m-scroll">
        {/* === Tab 1: System 2 Reasoning Trace (Flat Editorial Layout) === */}
        {rightInspectorTab === 'system2' && (
          <div className="p-3 space-y-3">
            {snapshot.isThinking && (
              <div
                role="status"
                className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--status-indigo)]"
              >
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full bg-[var(--status-indigo)] motion-safe:animate-pulse shrink-0"
                />
                <span>{t('right.thinking')}</span>
              </div>
            )}

            {!latestTrace ? (
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                {t('right.emptyTraces')}
              </p>
            ) : (
              <div className="space-y-3">
                {/* Summary Header */}
                <div className="pb-2.5 border-b border-[var(--border-subtle)] space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          latestTrace.engine !== 'local'
                            ? 'bg-[var(--accent-teal)]'
                            : 'bg-[var(--status-indigo)]'
                        }`}
                      />
                      <span
                        className={`font-semibold ${
                          latestTrace.engine !== 'local'
                            ? 'text-[var(--accent-teal)]'
                            : 'text-[var(--status-indigo)]'
                        }`}
                      >
                        {latestTrace.engine !== 'local'
                          ? `LIVE · ${latestTrace.providerId ?? latestTrace.engine}`
                          : 'LOCAL'}
                      </span>
                      <span className="text-[var(--ink-muted)]">
                        · {latestTrace.latencyMs}
                        {t('right.latencyUnit')}
                      </span>
                    </span>
                    <span className="text-[var(--ink-muted)] tabular-nums">
                      {latestTrace.simTime}
                    </span>
                  </div>
                  <div className="text-[11px] font-semibold text-[var(--ink-primary)] break-words">
                    {latestTrace.trigger}
                  </div>
                  <RichTraceText text={latestTrace.summary} />
                </div>

                {/* Thought Trace (flat left-border rule, matching LeftConsole) */}
                {latestTrace.thoughtText && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      {t('right.thoughtLabel')}
                    </div>
                    <div className="border-l-2 border-[var(--border-strong)] pl-2.5 py-0.5">
                      <RichTraceText text={latestTrace.thoughtText} />
                    </div>
                  </div>
                )}

                {/* Tool Calls (flat hairline rows, colored mono status text) */}
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    {t('right.toolCalls')} ({latestTrace.toolCalls.length})
                  </div>
                  <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                    {latestTrace.toolCalls.map((tc, i) => {
                      const resObj = tc.result as {
                        status?: string;
                        rejectionCode?: string;
                        rejection_code?: string;
                      } | null;
                      const statusStr = resObj?.status;
                      const rejStr = resObj?.rejectionCode ?? resObj?.rejection_code;
                      const statusColor =
                        statusStr === 'ACK'
                          ? 'text-[var(--accent-teal)]'
                          : statusStr === 'HOLD'
                            ? 'text-[var(--status-amber)]'
                            : 'text-[var(--status-vermilion)]';
                      return (
                        <div key={`${tc.toolName}-${i}`} className="py-1.5 text-[11px] space-y-0.5">
                          <div className="flex items-center justify-between gap-2 font-mono">
                            <span className="font-semibold text-[var(--ink-primary)] truncate">
                              {tc.toolName}
                            </span>
                            {statusStr && (
                              <span className={`text-[10px] font-semibold shrink-0 ${statusColor}`}>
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
              </div>
            )}
          </div>
        )}

        {/* === Tab 2: M2M Bus (Flat Filter Tabs + Dot/Text Packets) === */}
        {rightInspectorTab === 'bus' && (
          <div className="flex flex-col h-full">
            <div className="px-3 border-b border-[var(--border-subtle)] flex items-center gap-3 bg-[var(--bg-surface)] shrink-0">
              {(
                [
                  { id: 'all', label: t('right.filterAll') },
                  { id: 'reflex', label: t('right.filterReflex') },
                  { id: 'commands', label: t('right.filterCommands') },
                ] as const
              ).map((chip) => {
                const active = filter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(chip.id)}
                    className={`py-2 text-[10.5px] border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'border-[var(--accent-teal)] text-[var(--ink-primary)] font-semibold'
                        : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-medium'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            <div className="divide-y divide-[var(--border-subtle)]">
              {filteredPackets.length === 0 ? (
                <div className="p-3 text-xs text-[var(--ink-muted)]">{t('right.noPackets')}</div>
              ) : (
                filteredPackets.slice(0, 60).map((pkt) => {
                  const expanded = selectedPacketId === pkt.id;
                  const tone = getPacketTone(pkt);
                  return (
                    <div key={pkt.id} className="px-3 py-2 hover:bg-[var(--bg-surface-alt)] transition-colors">
                      <button
                        type="button"
                        onClick={() => selectPacket(pkt.id)}
                        aria-expanded={expanded}
                        className="w-full text-left space-y-0.5 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <span
                              aria-hidden="true"
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${tone.dot}`}
                            />
                            <span className={`font-semibold truncate ${tone.text}`}>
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
                        <div className="pl-3 text-[11px] text-[var(--ink-primary)] leading-snug break-words">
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

        {/* === Tab 3: Inventory / MCP (Flat, Progressive Disclosure, 34-Item Ergonomics) === */}
        {rightInspectorTab === 'mcp' && (
          <div className="divide-y divide-[var(--border-subtle)] text-[11px]">
            {/* 1. Modality-Agnostic Real-Time Inventory */}
            <section ref={inventorySectionRef} className="py-2.5">
              <div className="px-3 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold text-[var(--ink-primary)]">
                    {t('right.mcp.inventoryTitle')} ({snapshot.mcp.inventory.length})
                  </h3>
                  <p className="text-[10px] text-[var(--ink-muted)]">
                    {t('right.mcp.inventoryHint')}
                  </p>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => advanceInventoryExpiry(1)}
                    className="px-1.5 py-1 rounded-sm font-mono text-[10px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-alt)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
                  >
                    {t('right.mcp.advanceDay')}
                  </button>
                  <button
                    type="button"
                    aria-expanded={showAddForm}
                    onClick={() => setShowAddForm((v) => !v)}
                    className={`inline-flex items-center gap-0.5 px-1.5 py-1 rounded-sm text-[10.5px] font-semibold transition-colors cursor-pointer ${
                      showAddForm
                        ? 'text-[var(--ink-primary)] bg-[var(--bg-surface-alt)]'
                        : 'text-[var(--accent-teal)] hover:bg-[var(--accent-teal-soft)]'
                    }`}
                  >
                    {showAddForm ? (
                      <>
                        <X className="w-3 h-3" aria-hidden="true" />
                        <span>{t('right.mcp.cancelAdd')}</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        <span>{t('right.mcp.toggleAdd')}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Collapsible Flat Add Form (zero card-in-card wrapper) */}
              {showAddForm && (
                <form
                  onSubmit={handleAddInventory}
                  className="mt-2 px-3 pb-2.5 border-b border-[var(--border-subtle)] space-y-1.5"
                >
                  <div className="text-[10px] font-semibold text-[var(--ink-secondary)]">
                    {t('right.mcp.addFormTitle')}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      ref={invAddNameRef}
                      id="inv-add-name"
                      name="invName"
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder={t('right.mcp.itemName')}
                      className="col-span-2 px-2 py-1 rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-teal)]"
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
                      className="px-2 py-1 rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-mono text-[11px] text-[var(--ink-primary)] focus:border-[var(--accent-teal)]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      id="inv-add-amount"
                      name="invAmount"
                      type="text"
                      value={newAmount}
                      onChange={(e) => setNewAmount(e.target.value)}
                      placeholder={t('right.mcp.itemAmount')}
                      className="px-2 py-1 rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-teal)]"
                    />
                    <select
                      id="inv-add-zone"
                      name="invZone"
                      aria-label="Storage zone"
                      value={newZone}
                      onChange={(e) => setNewZone(e.target.value as InventoryItem['zone'])}
                      className="px-1.5 py-1 rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[10.5px] text-[var(--ink-primary)] focus:border-[var(--accent-teal)]"
                    >
                      <option value="switch_room">{t('right.mcp.zoneSwitch')}</option>
                      <option value="veg_room">{t('right.mcp.zoneVeg')}</option>
                      <option value="main_room">{t('right.mcp.zoneMain')}</option>
                      <option value="freezer">{t('right.mcp.zoneFreezer')}</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      id="inv-add-source"
                      name="invSource"
                      aria-label="Sensing source"
                      value={newSource}
                      onChange={(e) => setNewSource(e.target.value as SensingSource)}
                      className="flex-1 min-w-0 px-1.5 py-1 rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-mono text-[10px] text-[var(--ink-primary)] focus:border-[var(--accent-teal)]"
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
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-[var(--accent-teal)] hover:bg-[var(--accent-teal-hover)] disabled:opacity-40 text-[var(--iso-badge-text)] font-semibold text-[10.5px] cursor-pointer disabled:cursor-not-allowed shrink-0"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" />
                      {t('right.mcp.addItem')}
                    </button>
                  </div>
                </form>
              )}

              {/* Flat Zone Filter Strip */}
              <div
                role="tablist"
                aria-label="Inventory zone filter"
                className="mt-2 px-3 flex items-center gap-2.5 border-b border-[var(--border-subtle)] overflow-x-auto m2m-scroll"
              >
                {zoneTabs.map((zt) => {
                  const active = zoneFilter === zt.id;
                  return (
                    <button
                      key={zt.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setZoneFilter(zt.id)}
                      className={`pb-1.5 text-[10px] border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-[var(--accent-teal)] text-[var(--accent-teal)] font-semibold'
                          : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-medium'
                      }`}
                    >
                      {zt.label}
                    </button>
                  );
                })}
              </div>

              {/* Compact Scrollable Flat Inventory Rows */}
              <div className="max-h-[260px] overflow-y-auto m2m-scroll divide-y divide-[var(--border-subtle)]">
                {filteredInventory.length === 0 ? (
                  <p className="px-3 py-3 text-[11px] text-[var(--ink-muted)]">
                    {t('right.mcp.emptyZone')}
                  </p>
                ) : (
                  filteredInventory.map((item) => {
                    const expiryTone =
                      item.expiry_days <= 1
                        ? 'text-[var(--status-vermilion)] font-semibold'
                        : item.expiry_days <= 2
                          ? 'text-[var(--status-amber)] font-semibold'
                          : 'text-[var(--ink-secondary)] font-medium';
                    return (
                      <div
                        key={item.item_id}
                        className="px-3 py-1.5 hover:bg-[var(--bg-surface-alt)] transition-colors space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-baseline gap-1.5 min-w-0">
                            <span className="font-medium text-[var(--ink-primary)] truncate">
                              {item.name}
                            </span>
                            <span className="text-[10px] text-[var(--ink-secondary)] shrink-0">
                              {item.amount}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className={`font-mono text-[10px] tabular-nums ${expiryTone}`}>
                              {item.expiry_days}d
                            </span>
                            <button
                              type="button"
                              onClick={() => removeInventoryItem(item.item_id)}
                              aria-label={`Remove ${item.name}`}
                              className="p-0.5 rounded-sm text-[var(--ink-muted)] hover:text-[var(--status-vermilion)] cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 text-[10px] text-[var(--ink-muted)]">
                          <span className="shrink-0">{t(ZONE_KEY_MAP[item.zone])}</span>
                          <span aria-hidden="true">·</span>
                          <div className="relative inline-flex items-center min-w-0">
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
                              className="appearance-none bg-transparent pl-1 pr-4 -ml-1 py-0.5 rounded-sm font-mono text-[10px] text-[var(--ink-secondary)] hover:bg-[var(--bg-canvas)] hover:text-[var(--ink-primary)] focus-visible:bg-[var(--bg-surface)] cursor-pointer transition-colors"
                            >
                              {SENSING_SOURCES.map((src) => (
                                <option key={src} value={src}>
                                  {src}
                                </option>
                              ))}
                            </select>
                            <ChevronDown
                              className="w-3 h-3 text-[var(--ink-muted)] pointer-events-none -ml-3.5 shrink-0"
                              aria-hidden="true"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* 2. Household Context (Flat Key-Value Rows) & Meal Plan */}
            <section className="px-3 py-2.5 space-y-2.5">
              <div className="space-y-0.5">
                <h3 className="font-semibold text-[var(--ink-primary)] pb-1">
                  {t('right.mcp.contextTitle')}
                </h3>
                <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                  <div className="flex items-center justify-between gap-2 py-1.5 px-1 -mx-1">
                    <span className="text-[var(--ink-secondary)] shrink-0">
                      {t('right.mcp.gridSpec')}
                    </span>
                    <span className="font-mono text-[10px] font-semibold text-[var(--ink-primary)] truncate">
                      {snapshot.profile.profile_id} · {snapshot.profile.grid.nominal_voltage_v}V/{snapshot.profile.grid.main_breaker_amperes}A
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 py-1.5 px-1 -mx-1">
                    <span className="text-[var(--ink-secondary)] shrink-0">
                      {t('right.mcp.monthlyBudget')}
                    </span>
                    <span className="font-mono text-[10px] font-semibold tabular-nums text-[var(--ink-primary)]">
                      {formatCurrencyAmount(
                        snapshot.mcp.budget.currentSpent,
                        snapshot.mcp.budget.currency
                      )}{' '}
                      / {formatCurrencyAmount(
                        snapshot.mcp.budget.monthlyLimit,
                        snapshot.mcp.budget.currency
                      )}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 py-1.5 px-1 -mx-1">
                    <span className="text-[var(--ink-secondary)] shrink-0">
                      {t('right.mcp.tariff')}
                    </span>
                    <span className="font-mono text-[10px] font-semibold tabular-nums text-[var(--ink-secondary)]">
                      {snapshot.profile.billing.default_tariff_per_kwh}{' '}
                      {snapshot.profile.billing.currency}/kWh
                    </span>
                  </div>

                  <button
                    type="button"
                    aria-pressed={snapshot.mcp.budget.savingPriority}
                    onClick={() =>
                      updateBudget({ savingPriority: !snapshot.mcp.budget.savingPriority })
                    }
                    className="w-full flex items-center justify-between py-1.5 px-1 -mx-1 hover:bg-[var(--bg-surface-alt)] transition-colors cursor-pointer text-left"
                  >
                    <span className="text-[var(--ink-secondary)]">
                      {t('right.mcp.savingPriority')}
                    </span>
                    <span
                      className={`font-mono text-[10.5px] font-semibold ${
                        snapshot.mcp.budget.savingPriority
                          ? 'text-[var(--status-amber)]'
                          : 'text-[var(--ink-secondary)]'
                      }`}
                    >
                      {snapshot.mcp.budget.savingPriority ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={snapshot.mcp.schedule.hasGuests}
                    onClick={() =>
                      updateSchedule({ hasGuests: !snapshot.mcp.schedule.hasGuests })
                    }
                    className="w-full flex items-center justify-between py-1.5 px-1 -mx-1 hover:bg-[var(--bg-surface-alt)] transition-colors cursor-pointer text-left"
                  >
                    <span className="text-[var(--ink-secondary)]">{t('right.mcp.guests')}</span>
                    <span
                      className={`font-mono text-[10.5px] font-semibold ${
                        snapshot.mcp.schedule.hasGuests
                          ? 'text-[var(--status-vermilion)]'
                          : 'text-[var(--ink-secondary)]'
                      }`}
                    >
                      {snapshot.mcp.schedule.hasGuests ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <div className="flex items-center justify-between py-1 px-1 -mx-1">
                    <label htmlFor="mcp-return-time" className="text-[var(--ink-secondary)]">
                      {t('right.mcp.returnTime')}
                    </label>
                    <div className="relative inline-flex items-center">
                      <select
                        id="mcp-return-time"
                        name="mcpReturnTime"
                        aria-label={t('right.mcp.returnTime')}
                        value={snapshot.mcp.schedule.expectedReturnTime}
                        onChange={(e) => updateSchedule({ expectedReturnTime: e.target.value })}
                        className="appearance-none bg-transparent pl-1.5 pr-4 py-0.5 rounded-sm font-mono text-[10.5px] font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-surface-alt)] cursor-pointer transition-colors"
                      >
                        {['17:00', '18:00', '19:00', '20:00', '21:00', '22:00'].map((tm) => (
                          <option key={tm} value={tm}>
                            {tm}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="w-3 h-3 text-[var(--ink-muted)] pointer-events-none -ml-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Meal Plan Sub-section with explicit Replan trigger */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-semibold text-[var(--ink-primary)]">
                    {t('right.mcp.mealPlanTitle')}
                  </h4>
                  <button
                    type="button"
                    onClick={replanMeals}
                    disabled={snapshot.isThinking}
                    aria-busy={snapshot.isThinking}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm text-[10.5px] font-semibold text-[var(--accent-teal)] hover:bg-[var(--accent-teal-soft)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    {snapshot.isThinking ? (
                      <Loader2 className="w-3 h-3 motion-safe:animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>
                      {snapshot.isThinking ? t('right.mcp.replanning') : t('right.mcp.replan')}
                    </span>
                  </button>
                </div>

                <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                  {snapshot.mcp.mealPlan.map((m, idx) => (
                    <div key={`${m.day}-${idx}`} className="py-1.5 space-y-0.5">
                      <div className="text-[10px] font-semibold text-[var(--ink-secondary)]">
                        {m.day}
                      </div>
                      <div className="text-[11px] font-medium text-[var(--ink-primary)] leading-snug">
                        {m.menu}
                      </div>
                      {m.ingredients.length > 0 && (
                        <div className="text-[10px] text-[var(--ink-muted)] leading-snug">
                          {m.ingredients.join(' · ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* 3. Collapsible Custom Appliance Plugin (SDK_MANIFEST JSON) */}
            <section className="px-3 py-2.5">
              <button
                type="button"
                aria-expanded={showPluginEditor}
                onClick={() => setShowPluginEditor((v) => !v)}
                className="w-full flex items-center justify-between gap-2 text-left font-semibold text-[var(--ink-primary)] hover:text-[var(--accent-teal)] transition-colors cursor-pointer"
              >
                <span className="truncate">{t('right.mcp.pluginTitle')}</span>
                {showPluginEditor ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
                )}
              </button>

              {showPluginEditor && (
                <div className="mt-2 space-y-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPluginJson(buildSamplePluginManifest(snapshot.profile));
                        setPluginStatus(null);
                      }}
                      className="text-[10.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] underline decoration-[var(--border-strong)] underline-offset-2 cursor-pointer"
                    >
                      {t('right.mcp.loadSample')}
                    </button>
                    <button
                      type="button"
                      disabled={!pluginJson.trim()}
                      onClick={handleRegisterPlugin}
                      className="ml-auto px-2.5 py-1 rounded-sm bg-[var(--status-indigo)] disabled:opacity-40 text-[var(--iso-badge-text)] text-[10.5px] font-semibold cursor-pointer disabled:cursor-not-allowed"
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
                    className="w-full p-2 rounded-sm bg-[var(--bg-ink-panel)] text-[var(--ink-code)] font-mono text-[9.5px] border border-[var(--border-subtle)] m2m-scroll-dark"
                  />
                  {pluginStatus && (
                    <div
                      className={`text-[10px] font-mono break-words ${
                        pluginStatus.ok
                          ? 'text-[var(--accent-teal)]'
                          : 'text-[var(--status-vermilion)]'
                      }`}
                    >
                      {pluginStatus.text}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </aside>
  );
};
