// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { create } from 'zustand';
import {
  ApplianceId,
  ApplianceManifest,
  DEFAULT_GEMINI_MODEL,
  EngineSnapshot,
  HOST_AI_PROVIDER_PRESETS,
  HostAiProviderId,
  HouseholdMcpState,
  InventoryItem,
  LocalConstraintPlanner,
  Point2D,
  PowerBudgetSource,
  SimSpeedMultiplier,
  SimulationEngine,
  ThinkingLevel,
  createHybridOrchestrator,
  createMultiProviderOrchestrator,
  getProfileChaosDropTargetW,
  getReferenceProfile,
} from '../core';
import { Locale } from '../i18n/dict';
import { detectInitialLocale } from '../i18n/useLocale';

export type ChaosActionKind =
  | 'budget_drop_1800'
  | 'rice_boiling_lock'
  | 'robot_low_battery'
  | 'heatwave_38c'
  | 'drop_cable_living'
  | 'vac_stigmergy_demo'
  | 'heavy_dirt_wash';

export type StageViewMode = 'spatial' | 'topology';
export type RightInspectorTab = 'system2' | 'bus' | 'mcp';

export interface StudioChatEntry {
  id: string;
  sender: 'owner' | 'butler';
  text: string;
  simTime: string;
}

export interface FallbackNotice {
  provider?: HostAiProviderId;
  code: string;
  message: string;
  simTime: string;
}

export interface ApplianceInspectorMeta {
  manifest: ApplianceManifest;
  manifestJson: Record<string, unknown>;
}

interface LivingStudioStore {
  snapshot: EngineSnapshot;
  locale: Locale;
  activeStageView: StageViewMode;
  isPlaying: boolean;
  leftPaneOpen: boolean;
  rightPaneOpen: boolean;
  rightInspectorTab: RightInspectorTab;
  inventoryFocusNonce: number;
  timelineOpen: boolean;
  selectedApplianceId: ApplianceId | null;
  selectedPacketId: string | null;
  obstacleDropMode: boolean;
  chatLog: StudioChatEntry[];

  // BYOK memory-only LLM configuration (never persisted to localStorage / sessionStorage / cookies)
  llmMode: 'local' | 'live';
  llmProvider: HostAiProviderId;
  apiKeyMemory: string;
  geminiModel: string;
  llmBaseUrl: string;
  thinkingLevel: ThinkingLevel;
  byokModalOpen: boolean;
  fallbackNotice: FallbackNotice | null;

  // Read-only manifest accessor for UI inspector
  getApplianceInspectorMeta: (id: ApplianceId) => ApplianceInspectorMeta | null;

  // UI & layout actions
  toggleLocale: () => void;
  setLocale: (locale: Locale) => void;
  setStageView: (view: StageViewMode) => void;
  togglePlay: () => void;
  setSpeed: (speed: SimSpeedMultiplier) => void;
  toggleLeftPane: () => void;
  toggleRightPane: () => void;
  setRightInspectorTab: (tab: RightInspectorTab) => void;
  openInventoryEditor: () => void;
  toggleTimeline: () => void;
  selectAppliance: (id: ApplianceId | null) => void;
  selectPacket: (id: string | null) => void;
  toggleObstacleDropMode: () => void;

  // Simulation public API wrappers (unidirectional flow)
  tickRealtime: (realDeltaMs: number) => void;
  setReferenceProfile: (profileId: string) => void;
  setPowerBudget: (watts: number, source?: PowerBudgetSource) => void;
  dispatchManualMode: (id: ApplianceId, modeId: string) => void;
  sendOwnerMessage: (text: string) => Promise<void>;
  triggerChaos: (kind: ChaosActionKind) => void;
  dropObstacleAt: (pos: Point2D) => void;
  addInventoryItem: (item: Omit<InventoryItem, 'item_id'>) => void;
  updateInventoryItem: (itemId: string, patch: Partial<Omit<InventoryItem, 'item_id'>>) => void;
  removeInventoryItem: (itemId: string) => void;
  advanceInventoryExpiry: (days?: number) => void;
  updateBudget: (patch: Partial<HouseholdMcpState['budget']>) => void;
  updateSchedule: (patch: Partial<HouseholdMcpState['schedule']>) => void;
  replanMeals: () => void;
  registerCustomApplianceJson: (rawJson: string) => { ok: true; applianceId: string } | { ok: false; errors: string[] };
  resetSimulation: () => void;

  // BYOK actions
  requestLlmMode: (mode: 'local' | 'live') => void;
  saveByokConfig: (cfg: {
    provider: HostAiProviderId;
    apiKey: string;
    model: string;
    baseUrl: string;
    thinkingLevel: ThinkingLevel;
    enableLive: boolean;
  }) => void;
  clearByokKey: () => void;
  setByokModalOpen: (open: boolean) => void;
  dismissFallbackNotice: () => void;
}

const localPlanner = new LocalConstraintPlanner();

let storeGetter: (() => LivingStudioStore) | null = null;
let storeSetter: ((partial: Partial<LivingStudioStore>) => void) | null = null;

const liveOrchestrator = createMultiProviderOrchestrator(() => {
  const s = storeGetter?.();
  const provider = s?.llmProvider ?? 'gemini';
  const preset = HOST_AI_PROVIDER_PRESETS[provider];
  return {
    provider,
    apiKey: s?.apiKeyMemory ?? '',
    model: s?.geminiModel || preset.defaultModel,
    baseUrl: s?.llmBaseUrl || preset.defaultBaseUrl,
    thinkingLevel: s?.thinkingLevel ?? 'low',
    maxSteps: 6,
  };
});

const hybridOrchestrator = createHybridOrchestrator({
  localPlanner,
  liveOrchestrator,
  isLiveEnabled: () => {
    const s = storeGetter?.();
    if (!s || s.llmMode !== 'live') return false;
    const preset = HOST_AI_PROVIDER_PRESETS[s.llmProvider];
    return !preset.requiresApiKey || s.apiKeyMemory.trim().length > 0;
  },
  onFallback: (err) => {
    const s = storeGetter?.();
    storeSetter?.({
      llmMode: 'local',
      fallbackNotice: {
        provider: err.providerId ?? s?.llmProvider,
        code: err.code,
        message: err.message,
        simTime: s?.snapshot.simTime ?? '00:00',
      },
    });
  },
});

const initialLocale = detectInitialLocale();
const engine = new SimulationEngine({ orchestrator: hybridOrchestrator, locale: initialLocale });

let chatSeq = 0;
function nextChatId(): string {
  chatSeq += 1;
  return `chat-${chatSeq}`;
}

export const useLivingStudioStore = create<LivingStudioStore>((set, get) => {
  storeGetter = get;
  storeSetter = set;

  // Subscribe UI store to pure SimulationEngine snapshot updates
  engine.subscribe((snapshot) => {
    set({ snapshot });
  });

  return {
    snapshot: engine.getSnapshot(),
    locale: initialLocale,
    activeStageView: 'spatial',
    isPlaying: true,
    leftPaneOpen: true,
    rightPaneOpen: true,
    rightInspectorTab: 'system2',
    inventoryFocusNonce: 0,
    timelineOpen: true,
    selectedApplianceId: null,
    selectedPacketId: null,
    obstacleDropMode: false,
    chatLog: [],

    llmMode: 'local',
    llmProvider: 'gemini',
    apiKeyMemory: '',
    geminiModel: DEFAULT_GEMINI_MODEL,
    llmBaseUrl: '',
    thinkingLevel: 'low',
    byokModalOpen: false,
    fallbackNotice: null,

    getApplianceInspectorMeta: (id) => {
      const node = engine.bus.getNode(id);
      if (!node) return null;
      return {
        manifest: node.manifest,
        manifestJson: node.buildManifestJson(),
      };
    },

    toggleLocale: () =>
      set((s) => {
        const nextLocale: Locale = s.locale === 'ja' ? 'en' : 'ja';
        engine.setLocale(nextLocale);
        return { locale: nextLocale };
      }),
    setLocale: (locale) => {
      engine.setLocale(locale);
      set({ locale });
    },
    setStageView: (activeStageView) => set({ activeStageView }),
    togglePlay: () => set((s) => ({ isPlaying: !s.isPlaying })),
    setSpeed: (speed) => engine.setSpeedMultiplier(speed),
    toggleLeftPane: () => set((s) => ({ leftPaneOpen: !s.leftPaneOpen })),
    toggleRightPane: () => set((s) => ({ rightPaneOpen: !s.rightPaneOpen })),
    setRightInspectorTab: (rightInspectorTab) => set({ rightInspectorTab }),
    openInventoryEditor: () =>
      set((s) => ({
        rightPaneOpen: true,
        rightInspectorTab: 'mcp',
        inventoryFocusNonce: s.inventoryFocusNonce + 1,
      })),
    toggleTimeline: () => set((s) => ({ timelineOpen: !s.timelineOpen })),
    selectAppliance: (id) => set({ selectedApplianceId: id }),
    selectPacket: (id) => set((s) => ({ selectedPacketId: s.selectedPacketId === id ? null : id })),
    toggleObstacleDropMode: () => set((s) => ({ obstacleDropMode: !s.obstacleDropMode })),

    tickRealtime: (realDeltaMs) => {
      const snap = get().snapshot;
      if (!get().isPlaying) return;
      const effectiveSpeed =
        snap.reflexSlowMoActive || snap.isThinking
          ? Math.min(snap.speedMultiplier, 0.25)
          : snap.speedMultiplier;
      const simDeltaSec = (realDeltaMs / 1000) * 10 * effectiveSpeed;
      engine.step(simDeltaSec);
    },

    setReferenceProfile: (profileId) => {
      const next = getReferenceProfile(profileId);
      if (!next) return;
      engine.setReferenceProfile(next);
      set({
        chatLog: [],
        selectedApplianceId: null,
        selectedPacketId: null,
        obstacleDropMode: false,
        fallbackNotice: null,
      });
    },

    setPowerBudget: (watts, source = 'demand_response') => {
      engine.setAvailablePowerBudget(watts, source);
    },

    dispatchManualMode: (id, modeId) => {
      engine.dispatchManualCommand(id, modeId);
    },

    sendOwnerMessage: async (rawText) => {
      const text = rawText.trim();
      if (!text) return;
      const simTime = get().snapshot.simTime;
      set((s) => ({
        chatLog: [...s.chatLog, { id: nextChatId(), sender: 'owner', text, simTime }],
      }));
      const trace = await engine.sendOwnerUtterance(text);
      if (trace.ownerReply) {
        set((s) => ({
          chatLog: [
            ...s.chatLog,
            { id: nextChatId(), sender: 'butler', text: trace.ownerReply!, simTime: trace.simTime },
          ],
        }));
      }
      if ((trace.fallbackFromLive || trace.fallbackFromGemini) && trace.errorCode) {
        set({
          llmMode: 'local',
          fallbackNotice: {
            provider: get().llmProvider,
            code: trace.errorCode,
            message: trace.errorMessage ?? 'Host AI fallback triggered',
            simTime: trace.simTime,
          },
        });
      }
    },

    triggerChaos: (kind) => {
      switch (kind) {
        case 'budget_drop_1800': {
          const dropTargetW = getProfileChaosDropTargetW(get().snapshot.profile);
          engine.setAvailablePowerBudget(dropTargetW, 'demand_response');
          break;
        }
        case 'rice_boiling_lock':
          engine.forceApplianceState('rice-cooker-01', {
            modeId: 'normal',
            phase: 'boiling',
            remainingSec: 15 * 60,
            prepReady: true,
          });
          break;
        case 'robot_low_battery':
          void engine.setRobotBattery(18);
          break;
        case 'heatwave_38c':
          engine.setOutdoorTemperature(38.0, 29.2);
          break;
        case 'drop_cable_living':
          engine.dropObstacle({ x: 30, y: 28 }, 'charging_cable');
          break;
        case 'vac_stigmergy_demo':
          engine.dropObstacle({ x: 31, y: 24 }, 'charging_cable');
          engine.dispatchManualCommand('robo-vac-01', 'vacuum_quiet');
          break;
        case 'heavy_dirt_wash':
          engine.forceApplianceState('washer-01', { modeId: 'idle', prepReady: true });
          void get().sendOwnerMessage(
            get().locale === 'ja' ? '泥汚れの洗濯をお願い' : 'Muddy laundry heavy dirt wash'
          );
          break;
      }
    },

    dropObstacleAt: (pos) => {
      engine.dropObstacle(pos, 'charging_cable');
      set({ obstacleDropMode: false });
    },

    addInventoryItem: (item) => {
      engine.addInventoryItem(item);
    },

    updateInventoryItem: (itemId, patch) => {
      engine.updateInventoryItem(itemId, patch);
    },

    removeInventoryItem: (itemId) => {
      engine.removeInventoryItem(itemId);
    },

    advanceInventoryExpiry: (days = 1) => {
      engine.advanceInventoryExpiry(days);
    },

    updateBudget: (patch) => {
      engine.updateBudget(patch);
    },

    updateSchedule: (patch) => {
      engine.updateSchedule(patch);
    },

    replanMeals: () => {
      if (get().snapshot.isThinking) return;
      void engine.requestMealPlanUpdate();
    },

    registerCustomApplianceJson: (rawJson) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawJson);
      } catch (err) {
        return { ok: false, errors: [err instanceof Error ? err.message : 'Invalid JSON'] };
      }
      const res = engine.registerCustomAppliance(parsed);
      if (!res.ok) return res;
      return { ok: true, applianceId: res.applianceId };
    },

    resetSimulation: () => {
      engine.reset();
      set({
        chatLog: [],
        selectedApplianceId: null,
        selectedPacketId: null,
        obstacleDropMode: false,
        fallbackNotice: null,
      });
    },

    requestLlmMode: (mode) => {
      if (mode === 'local') {
        set({ llmMode: 'local' });
        return;
      }
      const state = get();
      const preset = HOST_AI_PROVIDER_PRESETS[state.llmProvider];
      if (preset.requiresApiKey && !state.apiKeyMemory.trim()) {
        set({ byokModalOpen: true });
        return;
      }
      set({ llmMode: 'live', fallbackNotice: null });
    },

    saveByokConfig: (cfg) => {
      const preset = HOST_AI_PROVIDER_PRESETS[cfg.provider];
      const trimmedKey = cfg.apiKey.trim();
      const trimmedBaseUrl = cfg.baseUrl.trim() || preset.defaultBaseUrl;
      const trimmedModel = cfg.model.trim() || preset.defaultModel;
      const canEnableLive = cfg.enableLive && (!preset.requiresApiKey || trimmedKey.length > 0);
      set({
        llmProvider: cfg.provider,
        apiKeyMemory: trimmedKey,
        geminiModel: trimmedModel,
        llmBaseUrl: trimmedBaseUrl,
        thinkingLevel: cfg.thinkingLevel,
        llmMode: canEnableLive ? 'live' : 'local',
        byokModalOpen: false,
        fallbackNotice: null,
      });
    },

    clearByokKey: () => {
      const preset = HOST_AI_PROVIDER_PRESETS[get().llmProvider];
      set({
        apiKeyMemory: '',
        llmMode: preset.requiresApiKey ? 'local' : get().llmMode,
        fallbackNotice: null,
      });
    },

    setByokModalOpen: (open) => set({ byokModalOpen: open }),
    dismissFallbackNotice: () => set({ fallbackNotice: null }),
  };
});
