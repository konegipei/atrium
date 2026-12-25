// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useId, useRef, useState } from 'react';
import { Eye, EyeOff, Info, KeyRound, ShieldCheck, X } from 'lucide-react';
import {
  GEMINI_MODEL_PRESETS,
  HOST_AI_PROVIDER_PRESETS,
  HostAiProviderId,
  ThinkingLevel,
} from '../core';
import { TranslationKey } from '../i18n/dict';
import { createTranslator } from '../i18n/useLocale';
import { useLivingStudioStore } from '../store/useLivingStudioStore';

const THINKING_OPTIONS: ThinkingLevel[] = ['minimal', 'low', 'medium', 'high'];

const PROVIDER_ORDER: readonly HostAiProviderId[] = [
  'gemini',
  'openai-compatible',
  'anthropic',
  'ollama',
];

const PROVIDER_LABEL_KEYS: Record<HostAiProviderId, TranslationKey> = {
  gemini: 'byok.provider.gemini',
  'openai-compatible': 'byok.provider.openai',
  anthropic: 'byok.provider.anthropic',
  ollama: 'byok.provider.ollama',
};

export const ByokModal: React.FC = () => {
  const open = useLivingStudioStore((s) => s.byokModalOpen);
  const locale = useLivingStudioStore((s) => s.locale);
  const llmProvider = useLivingStudioStore((s) => s.llmProvider);
  const apiKeyMemory = useLivingStudioStore((s) => s.apiKeyMemory);
  const geminiModel = useLivingStudioStore((s) => s.geminiModel);
  const llmBaseUrl = useLivingStudioStore((s) => s.llmBaseUrl);
  const thinkingLevel = useLivingStudioStore((s) => s.thinkingLevel);

  const saveByokConfig = useLivingStudioStore((s) => s.saveByokConfig);
  const clearByokKey = useLivingStudioStore((s) => s.clearByokKey);
  const setByokModalOpen = useLivingStudioStore((s) => s.setByokModalOpen);
  const requestLlmMode = useLivingStudioStore((s) => s.requestLlmMode);

  const [draftProvider, setDraftProvider] = useState<HostAiProviderId>(llmProvider);
  const [draftKey, setDraftKey] = useState(apiKeyMemory);
  const [draftModel, setDraftModel] = useState(geminiModel);
  const [draftBaseUrl, setDraftBaseUrl] = useState(llmBaseUrl);
  const [draftThinking, setDraftThinking] = useState<ThinkingLevel>(thinkingLevel);
  const [showKey, setShowKey] = useState(false);

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const providerSelectId = useId();
  const baseUrlInputId = useId();
  const keyInputId = useId();
  const modelId = useId();
  const thinkingId = useId();
  const t = createTranslator(locale);

  useEffect(() => {
    if (open) {
      const preset = HOST_AI_PROVIDER_PRESETS[llmProvider];
      setDraftProvider(llmProvider);
      setDraftKey(apiKeyMemory);
      setDraftModel(geminiModel || preset.defaultModel);
      setDraftBaseUrl(llmBaseUrl || preset.defaultBaseUrl);
      setDraftThinking(thinkingLevel);
    }
  }, [open, llmProvider, apiKeyMemory, geminiModel, llmBaseUrl, thinkingLevel]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleProviderChange = (nextProvider: HostAiProviderId) => {
    const nextPreset = HOST_AI_PROVIDER_PRESETS[nextProvider];
    setDraftProvider(nextProvider);
    setDraftModel(nextPreset.defaultModel);
    setDraftBaseUrl(nextPreset.defaultBaseUrl);
  };

  const handleClose = () => {
    setByokModalOpen(false);
  };

  const activePreset = HOST_AI_PROVIDER_PRESETS[draftProvider];
  const canSaveLive =
    draftModel.trim().length > 0 &&
    (!activePreset.requiresApiKey || draftKey.trim().length > 0) &&
    (!activePreset.editableBaseUrl || draftBaseUrl.trim().length > 0);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) handleClose();
      }}
      className="m2m-dialog w-full max-w-md"
    >
      <div className="bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg overflow-hidden text-[var(--ink-primary)]">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <KeyRound className="w-4 h-4 text-[var(--accent-teal)] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id={titleId} className="text-sm font-bold truncate">
                {t('byok.title')}
              </h2>
              <p className="text-[11px] text-[var(--ink-muted)] truncate">{t('byok.subtitle')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t('byok.close')}
            className="p-1 rounded hover:bg-[var(--bg-canvas)] text-[var(--ink-secondary)] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveByokConfig({
              provider: draftProvider,
              apiKey: draftKey,
              model: draftModel,
              baseUrl: draftBaseUrl,
              thinkingLevel: draftThinking,
              enableLive: canSaveLive,
            });
          }}
          className="p-4 space-y-3.5 text-xs"
        >
          {/* Memory-only Security Notice */}
          <div className="flex items-start gap-2 p-2.5 rounded border border-[var(--accent-teal-border)] bg-[var(--accent-teal-soft)] text-[11px] leading-snug">
            <ShieldCheck className="w-4 h-4 text-[var(--accent-teal)] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-medium text-[var(--ink-primary)]">{t('byok.memoryNotice')}</p>
              <p className="text-[var(--ink-secondary)]">{t('byok.fallbackNotice')}</p>
            </div>
          </div>

          {/* Provider Selector */}
          <div className="space-y-1">
            <label htmlFor={providerSelectId} className="block font-semibold text-[var(--ink-primary)]">
              {t('byok.providerLabel')}
            </label>
            <select
              id={providerSelectId}
              value={draftProvider}
              onChange={(e) => handleProviderChange(e.target.value as HostAiProviderId)}
              className="w-full px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--ink-primary)] cursor-pointer"
            >
              {PROVIDER_ORDER.map((pid) => (
                <option key={pid} value={pid}>
                  {t(PROVIDER_LABEL_KEYS[pid])}
                </option>
              ))}
            </select>
          </div>

          {/* Provider-specific guidance (Ollama CORS / Anthropic direct browser header) */}
          {draftProvider === 'ollama' && (
            <div className="flex items-start gap-2 p-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[11px] leading-snug text-[var(--ink-secondary)]">
              <Info className="w-3.5 h-3.5 text-[var(--accent-teal)] shrink-0 mt-0.5" aria-hidden="true" />
              <p>{t('byok.ollamaNoKeyNotice')}</p>
            </div>
          )}

          {draftProvider === 'anthropic' && (
            <div className="flex items-start gap-2 p-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[11px] leading-snug text-[var(--ink-secondary)]">
              <Info className="w-3.5 h-3.5 text-[var(--status-amber)] shrink-0 mt-0.5" aria-hidden="true" />
              <p>{t('byok.anthropicCorsNotice')}</p>
            </div>
          )}

          {/* Base URL (for OpenAI-compatible, Anthropic, Ollama) */}
          {activePreset.editableBaseUrl && (
            <div className="space-y-1">
              <label htmlFor={baseUrlInputId} className="block font-semibold text-[var(--ink-primary)]">
                {t('byok.baseUrlLabel')}
              </label>
              <input
                id={baseUrlInputId}
                type="url"
                autoComplete="off"
                spellCheck={false}
                value={draftBaseUrl}
                onChange={(e) => setDraftBaseUrl(e.target.value)}
                placeholder={activePreset.defaultBaseUrl || t('byok.baseUrlPlaceholder')}
                className="w-full px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-[11px] text-[var(--ink-primary)]"
              />
            </div>
          )}

          {/* API Key Input (optional for Local LLM Ollama) */}
          <div className="space-y-1">
            <label htmlFor={keyInputId} className="block font-semibold text-[var(--ink-primary)]">
              {activePreset.requiresApiKey ? t('byok.keyLabel') : t('byok.keyOptionalLabel')}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id={keyInputId}
                type={showKey ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                value={draftKey}
                onChange={(e) => setDraftKey(e.target.value)}
                placeholder={activePreset.keyPlaceholder}
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs text-[var(--ink-primary)]"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? t('byok.hideKey') : t('byok.showKey')}
                className="p-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[var(--ink-secondary)] cursor-pointer"
              >
                {showKey ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Model & Optional Thinking Level */}
          <div className={activePreset.supportsThinkingLevel ? 'grid grid-cols-2 gap-2.5' : 'space-y-1'}>
            <div className="space-y-1">
              <label htmlFor={modelId} className="block font-semibold text-[var(--ink-primary)]">
                {t('byok.modelLabel')}
              </label>
              <input
                id={modelId}
                list={draftProvider === 'gemini' ? 'gemini-model-presets' : undefined}
                value={draftModel}
                onChange={(e) => setDraftModel(e.target.value)}
                placeholder={activePreset.defaultModel}
                className="w-full px-2 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-[11px]"
              />
              {draftProvider === 'gemini' && (
                <datalist id="gemini-model-presets">
                  {Array.from(
                    new Set([...GEMINI_MODEL_PRESETS, draftModel.trim()].filter(Boolean))
                  ).map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              )}
            </div>

            {activePreset.supportsThinkingLevel && (
              <div className="space-y-1">
                <label htmlFor={thinkingId} className="block font-semibold text-[var(--ink-primary)]">
                  {t('byok.thinkingLabel')}
                </label>
                <select
                  id={thinkingId}
                  value={draftThinking}
                  onChange={(e) => setDraftThinking(e.target.value as ThinkingLevel)}
                  className="w-full px-2 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-[11px]"
                >
                  {THINKING_OPTIONS.map((lv) => (
                    <option key={lv} value={lv}>
                      {lv}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                clearByokKey();
                setDraftKey('');
              }}
              className="px-2.5 py-1.5 rounded border border-[var(--border-subtle)] hover:border-[var(--status-vermilion)] text-[var(--status-vermilion)] text-[11px] font-medium cursor-pointer"
            >
              {t('byok.clearKey')}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  requestLlmMode('local');
                  handleClose();
                }}
                className="px-2.5 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-[11px] font-semibold cursor-pointer"
              >
                {t('byok.useLocal')}
              </button>
              <button
                type="submit"
                disabled={!canSaveLive}
                className="px-3 py-1.5 rounded bg-[var(--accent-teal)] hover:bg-[var(--accent-teal-hover)] disabled:opacity-40 text-[var(--iso-badge-text)] text-[11px] font-semibold cursor-pointer disabled:cursor-not-allowed"
              >
                {t('byok.saveLive')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </dialog>
  );
};
