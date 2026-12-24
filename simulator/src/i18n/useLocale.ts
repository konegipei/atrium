// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { EN_DICT, JA_DICT, Locale, TranslationKey } from './dict';

export function detectInitialLocale(): Locale {
  if (typeof navigator === 'undefined') return 'en';
  const lang = navigator.language?.toLowerCase() ?? '';
  return lang.startsWith('ja') ? 'ja' : 'en';
}

export function translate(locale: Locale, key: TranslationKey): string {
  const dict = locale === 'ja' ? JA_DICT : EN_DICT;
  return dict[key];
}

export function createTranslator(locale: Locale) {
  return (key: TranslationKey): string => translate(locale, key);
}
