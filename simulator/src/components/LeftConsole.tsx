// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import React, { useState } from 'react';
import {
  BatteryLow,
  Bot,
  Check,
  Flame,
  Lock,
  PlugZap,
  Send,
  ThermometerSun,
  WashingMachine,
  Zap,
} from 'lucide-react';
import { getProfileChaosDropTargetW } from '../core';
import { createTranslator } from '../i18n/useLocale';
import { ChaosActionKind, useLivingStudioStore } from '../store/useLivingStudioStore';

function formatKw(watts: number): string {
  const kw = watts / 1000;
  return Number.isInteger(kw * 10) ? `${kw.toFixed(1)}kW` : `${kw.toFixed(2)}kW`;
}

export const LeftConsole: React.FC = () => {
  const locale = useLivingStudioStore((s) => s.locale);
  const profile = useLivingStudioStore((s) => s.snapshot.profile);
  const chatLog = useLivingStudioStore((s) => s.chatLog);
  const isThinking = useLivingStudioStore((s) => s.snapshot.isThinking);
  const sendOwnerMessage = useLivingStudioStore((s) => s.sendOwnerMessage);
  const triggerChaos = useLivingStudioStore((s) => s.triggerChaos);

  const [input, setInput] = useState('');
  const t = createTranslator(locale);
  const chaosDropTargetW = getProfileChaosDropTargetW(profile);
  const budgetDropLabel = `${t('left.chaos.budgetDropPrefix')} ${formatKw(
    profile.power_budget.available_power_budget_w
  )} → ${formatKw(chaosDropTargetW)}`;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    void sendOwnerMessage(input);
    setInput('');
  };

  const quickPrompts = [
    t('left.quick.composite'),
    t('left.quick.prep'),
    t('left.quick.cancelDinner'),
    t('left.quick.queryPower'),
  ];

  const chaosButtons: Array<{
    kind: ChaosActionKind;
    label: string;
    desc: string;
    icon: React.ReactNode;
    tone: 'amber' | 'vermilion' | 'teal';
  }> = [
    {
      kind: 'budget_drop_1800',
      label: budgetDropLabel,
      desc: t('left.chaos.budgetDropDesc'),
      icon: <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      tone: 'amber',
    },
    {
      kind: 'rice_boiling_lock',
      label: t('left.chaos.riceLock'),
      desc: t('left.chaos.riceLockDesc'),
      icon: <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      tone: 'vermilion',
    },
    {
      kind: 'robot_low_battery',
      label: t('left.chaos.lowBattery'),
      desc: t('left.chaos.lowBatteryDesc'),
      icon: <BatteryLow className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      tone: 'amber',
    },
    {
      kind: 'heatwave_38c',
      label: t('left.chaos.heatwave'),
      desc: t('left.chaos.heatwaveDesc'),
      icon: <ThermometerSun className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      tone: 'vermilion',
    },
    {
      kind: 'drop_cable_living',
      label: t('left.chaos.dropCable'),
      desc: t('left.chaos.dropCableDesc'),
      icon: <PlugZap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      tone: 'teal',
    },
    {
      kind: 'vac_stigmergy_demo',
      label: t('left.chaos.vacStigmergy'),
      desc: t('left.chaos.vacStigmergyDesc'),
      icon: <Bot className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      tone: 'teal',
    },
    {
      kind: 'heavy_dirt_wash',
      label: t('left.chaos.heavyDirt'),
      desc: t('left.chaos.heavyDirtDesc'),
      icon: <WashingMachine className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      tone: 'amber',
    },
  ];

  return (
    <aside
      aria-label={t('left.title')}
      className="w-[244px] xl:w-[272px] shrink-0 h-full bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-3 py-2.5 border-b border-[var(--border-subtle)]">
        <h2 className="text-xs font-bold text-[var(--ink-primary)] tracking-tight">
          {t('left.title')}
        </h2>
        <p className="text-[11px] text-[var(--ink-muted)]">{t('left.subtitle')}</p>
      </div>

      {/* Silent Butler Message Feed (flex-1 scrollable so Chaos section is never pushed off-screen) */}
      <div className="flex-1 min-h-0 overflow-y-auto m2m-scroll px-3 py-2">
        {chatLog.length === 0 ? (
          <div>
            <div className="text-[10px] font-semibold tracking-wider text-[var(--ink-muted)] pb-1">
              {t('left.quickLabel')}
            </div>
            <div className="divide-y divide-[var(--border-subtle)]">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendOwnerMessage(prompt)}
                  className="w-full text-left py-1.5 px-1 text-[11px] leading-snug text-[var(--ink-primary)] hover:bg-[var(--bg-surface-alt)] hover:text-[var(--accent-teal)] transition-colors cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {chatLog.map((entry) => (
              <div
                key={entry.id}
                className={`text-xs border-l-2 pl-2.5 py-0.5 ${
                  entry.sender === 'butler'
                    ? 'border-[var(--accent-teal)] text-[var(--ink-primary)]'
                    : 'border-[var(--border-strong)] text-[var(--ink-primary)]'
                }`}
              >
                <div className="leading-snug break-words">{entry.text}</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10px] font-mono text-[var(--ink-muted)]">
                  <span>{entry.simTime}</span>
                  {entry.sender === 'owner' && (
                    <span className="inline-flex items-center gap-0.5 font-sans text-[var(--accent-teal)]">
                      <Check className="w-3 h-3" aria-hidden="true" />
                      {t('left.silentAck')}
                    </span>
                  )}
                </div>
              </div>
            ))}
            <div className="pt-1 border-t border-[var(--border-subtle)] flex flex-wrap gap-x-2.5 gap-y-1">
              {quickPrompts.slice(0, 2).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendOwnerMessage(prompt)}
                  className="text-[10px] text-[var(--ink-secondary)] hover:text-[var(--accent-teal)] underline decoration-[var(--border-strong)] underline-offset-2 cursor-pointer truncate max-w-full"
                  title={prompt}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 px-3 py-1.5 border-t border-[var(--border-subtle)] flex items-center gap-1.5"
      >
        <input
          id="owner-utterance-input"
          name="ownerUtterance"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.nativeEvent.isComposing) {
              e.preventDefault();
            }
          }}
          placeholder={t('left.inputPlaceholder')}
          className="flex-1 min-w-0 px-2.5 py-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-teal)]"
        />
        <button
          type="submit"
          disabled={!input.trim() || isThinking}
          aria-label={t('left.send')}
          className="p-1.5 rounded bg-[var(--accent-teal)] hover:bg-[var(--accent-teal-hover)] disabled:opacity-40 text-[var(--iso-badge-text)] cursor-pointer disabled:cursor-not-allowed shrink-0"
        >
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </form>

      {/* Chaos Injection Section (flat 1-line list; all 7 items visible without scroll at 1280x800) */}
      <section
        aria-label={t('left.chaosTitle')}
        className="px-3 pt-1.5 pb-2.5 border-t border-[var(--border-subtle)] shrink-0"
      >
        <div className="flex items-center gap-1.5 text-[10.5px] font-bold text-[var(--ink-secondary)] pb-0.5">
          <Flame className="w-3 h-3 text-[var(--status-amber)]" aria-hidden="true" />
          <span>{t('left.chaosTitle')}</span>
        </div>
        <div className="divide-y divide-[var(--border-subtle)]">
          {chaosButtons.map((btn) => {
            const iconColor =
              btn.tone === 'vermilion'
                ? 'text-[var(--status-vermilion)]'
                : btn.tone === 'amber'
                  ? 'text-[var(--status-amber)]'
                  : 'text-[var(--accent-teal)]';
            return (
              <button
                key={btn.kind}
                type="button"
                title={btn.desc}
                onClick={() => triggerChaos(btn.kind)}
                className="w-full flex items-center gap-2 py-[4px] px-1 text-left hover:bg-[var(--bg-surface-alt)] transition-colors cursor-pointer"
              >
                <span className={iconColor}>{btn.icon}</span>
                <span className="text-[11px] font-medium text-[var(--ink-primary)] truncate flex-1">
                  {btn.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </aside>
  );
};
