// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import {
  Globe,
  KeyRound,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  RotateCcw,
  Zap,
} from 'lucide-react';
import {
  BUILTIN_REFERENCE_PROFILES,
  SimSpeedMultiplier,
  getProfilePowerSliderMinW,
} from '../core';
import { createTranslator } from '../i18n/useLocale';
import { useLivingStudioStore } from '../store/useLivingStudioStore';

const SPEED_OPTIONS: SimSpeedMultiplier[] = [0.25, 1, 5, 15, 60];

export const TopBar: React.FC = () => {
  const snapshot = useLivingStudioStore((s) => s.snapshot);
  const locale = useLivingStudioStore((s) => s.locale);
  const isPlaying = useLivingStudioStore((s) => s.isPlaying);
  const leftPaneOpen = useLivingStudioStore((s) => s.leftPaneOpen);
  const rightPaneOpen = useLivingStudioStore((s) => s.rightPaneOpen);
  const llmMode = useLivingStudioStore((s) => s.llmMode);
  const llmProvider = useLivingStudioStore((s) => s.llmProvider);
  const apiKeyMemory = useLivingStudioStore((s) => s.apiKeyMemory);

  const setLocale = useLivingStudioStore((s) => s.setLocale);
  const togglePlay = useLivingStudioStore((s) => s.togglePlay);
  const setSpeed = useLivingStudioStore((s) => s.setSpeed);
  const toggleLeftPane = useLivingStudioStore((s) => s.toggleLeftPane);
  const toggleRightPane = useLivingStudioStore((s) => s.toggleRightPane);
  const setReferenceProfile = useLivingStudioStore((s) => s.setReferenceProfile);
  const setPowerBudget = useLivingStudioStore((s) => s.setPowerBudget);
  const requestLlmMode = useLivingStudioStore((s) => s.requestLlmMode);
  const setByokModalOpen = useLivingStudioStore((s) => s.setByokModalOpen);
  const resetSimulation = useLivingStudioStore((s) => s.resetSimulation);

  const t = createTranslator(locale);
  const { availablePowerBudgetW, breakerHardLimitW, cautionThresholdRatio } = snapshot.powerBudget;
  const sliderMinW = getProfilePowerSliderMinW(snapshot.profile);
  const usageRatio = availablePowerBudgetW > 0 ? snapshot.totalPowerW / availablePowerBudgetW : 0;
  const powerColor =
    usageRatio >= 0.98
      ? 'text-[var(--status-vermilion)]'
      : usageRatio >= cautionThresholdRatio
        ? 'text-[var(--status-amber)]'
        : 'text-[var(--accent-teal)]';

  const hasKey = apiKeyMemory.trim().length > 0;
  const isLiveReady = hasKey || llmProvider === 'ollama';

  return (
    <header className="h-[52px] shrink-0 w-full bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-3 flex items-center justify-between gap-2 overflow-x-auto m2m-scroll">
      {/* Left: Brand & Left Pane Toggle */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={toggleLeftPane}
          aria-pressed={leftPaneOpen}
          aria-label={t('topbar.toggleLeft')}
          title={t('topbar.toggleLeft')}
          className={`p-1.5 rounded text-xs transition-colors cursor-pointer ${
            leftPaneOpen
              ? 'bg-[var(--accent-teal-soft)] text-[var(--accent-teal)]'
              : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-alt)] hover:text-[var(--ink-primary)]'
          }`}
        >
          <PanelLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2.5">
          <span className="text-sm font-bold tracking-tight text-[var(--ink-primary)] whitespace-nowrap">
            {t('app.title')}
          </span>
          <span className="hidden sm:inline-block w-px h-3.5 bg-[var(--border-subtle)]" aria-hidden="true" />
          <select
            id="profile-select"
            name="referenceProfile"
            aria-label={t('topbar.profileSelect')}
            title={snapshot.profile.name}
            value={snapshot.profile.profile_id}
            onChange={(e) => setReferenceProfile(e.target.value)}
            className="hidden sm:inline-block font-mono text-[11px] font-semibold bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded px-1.5 py-0.5 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            {BUILTIN_REFERENCE_PROFILES.map((prof) => (
              <option key={prof.profile_id} value={prof.profile_id}>
                {prof.profile_id} ({prof.grid.nominal_voltage_v}V/{prof.grid.main_breaker_amperes}A · {prof.billing.currency})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Center: Sim Clock + Live Power Budget Slider (borderless high-contrast mono) */}
      <div className="flex items-center gap-3 shrink-0">
        <div className="flex items-center gap-1.5 pr-3 border-r border-[var(--border-subtle)]">
          <span className="font-mono text-xs font-bold tabular-nums text-[var(--ink-primary)] min-w-[40px]">
            {snapshot.simTime}
          </span>
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? t('topbar.pause') : t('topbar.play')}
            title={isPlaying ? t('topbar.pause') : t('topbar.play')}
            className="p-1 rounded hover:bg-[var(--bg-surface-alt)] text-[var(--ink-primary)] cursor-pointer"
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
          <select
            id="sim-speed-select"
            name="simSpeed"
            aria-label={t('topbar.speed')}
            value={snapshot.speedMultiplier}
            onChange={(e) => setSpeed(Number(e.target.value) as SimSpeedMultiplier)}
            className="font-mono text-[11px] font-semibold bg-transparent hover:bg-[var(--bg-surface-alt)] rounded px-1 py-0.5 text-[var(--ink-secondary)] cursor-pointer"
          >
            {SPEED_OPTIONS.map((sp) => (
              <option key={sp} value={sp}>
                {sp}x
              </option>
            ))}
          </select>
        </div>

        {/* Dynamic Power Budget Slider */}
        <div className="flex items-center gap-2">
          <Zap className={`w-3.5 h-3.5 shrink-0 ${powerColor}`} aria-hidden="true" />
          <label
            htmlFor="power-budget-slider"
            className="text-[11px] font-medium text-[var(--ink-secondary)] whitespace-nowrap hidden md:inline"
          >
            {t('topbar.budgetLabel')}
          </label>
          <input
            id="power-budget-slider"
            name="powerBudgetSlider"
            type="range"
            min={sliderMinW}
            max={breakerHardLimitW}
            step={20}
            value={availablePowerBudgetW}
            onChange={(e) => setPowerBudget(Number(e.target.value), 'demand_response')}
            className="w-[88px] lg:w-[112px] accent-[var(--accent-teal)] cursor-pointer"
          />
          <span className={`font-mono text-xs font-bold tabular-nums whitespace-nowrap ${powerColor}`}>
            {snapshot.totalPowerW}W
            <span className="text-[var(--ink-muted)] font-medium"> / {availablePowerBudgetW}W</span>
          </span>
        </div>
      </div>

      {/* Right: Segmented Toggles (LOCAL|LIVE, JA|EN) + Ghost Icon Controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div
          role="group"
          aria-label="System 2 mode"
          className="inline-flex rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-0.5"
        >
          <button
            type="button"
            aria-pressed={llmMode === 'local'}
            onClick={() => requestLlmMode('local')}
            className={`px-2 py-0.5 rounded-sm font-mono text-[11px] font-semibold cursor-pointer transition-colors ${
              llmMode === 'local'
                ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            {t('topbar.modeLocal')}
          </button>
          <button
            type="button"
            aria-pressed={llmMode === 'live'}
            onClick={() => requestLlmMode('live')}
            className={`px-2 py-0.5 rounded-sm font-mono text-[11px] font-semibold cursor-pointer transition-colors ${
              llmMode === 'live'
                ? 'bg-[var(--accent-teal)] text-[var(--iso-badge-text)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            {t('topbar.modeLive')}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setByokModalOpen(true)}
          aria-label={t('topbar.apiKey')}
          title={
            hasKey
              ? `${t('topbar.apiKeyLoaded')} (${llmProvider})`
              : llmProvider === 'ollama'
                ? t('topbar.localLlmReady')
                : t('topbar.apiKey')
          }
          className="relative p-1.5 rounded hover:bg-[var(--bg-surface-alt)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
        >
          <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
          {isLiveReady && (
            <span
              aria-hidden="true"
              className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-[var(--accent-teal)]"
            />
          )}
        </button>

        <div className="flex items-center gap-1">
          <Globe className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
          <div
            role="group"
            aria-label="Language toggle"
            className="inline-flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-0.5"
          >
            {(['ja', 'en'] as const).map((lang) => {
              const active = locale === lang;
              return (
                <button
                  key={lang}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setLocale(lang)}
                  className={`px-1.5 py-0.5 rounded-sm font-mono text-[10.5px] font-bold uppercase cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--accent-teal)] text-[var(--iso-badge-text)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {lang}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={resetSimulation}
          aria-label={t('topbar.reset')}
          title={t('topbar.reset')}
          className="p-1.5 rounded hover:bg-[var(--bg-surface-alt)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        <span className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" aria-hidden="true" />

        <button
          type="button"
          onClick={toggleRightPane}
          aria-pressed={rightPaneOpen}
          aria-label={t('topbar.toggleRight')}
          title={t('topbar.toggleRight')}
          className={`p-1.5 rounded text-xs transition-colors cursor-pointer ${
            rightPaneOpen
              ? 'bg-[var(--accent-teal-soft)] text-[var(--accent-teal)]'
              : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-alt)] hover:text-[var(--ink-primary)]'
          }`}
        >
          <PanelRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
};
