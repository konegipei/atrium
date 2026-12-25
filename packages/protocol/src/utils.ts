// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import type { SensingSource } from './types.js';

export function normalizeSensingSource(raw: string): SensingSource {
  const key = raw.trim().toLowerCase();
  if (key === 'vision_ai' || key === 'vision_camera' || key === 'camera') return 'vision_camera';
  if (key === 'weight' || key === 'weight_sensor' || key === 'load_cell') return 'weight_sensor';
  if (key === 'rfid' || key === 'smart_tag') return 'rfid';
  if (key === 'purchase_sync' || key === 'purchase_history' || key === 'receipt') {
    return 'purchase_history';
  }
  return 'multimodal';
}

export function formatSimTime(totalSeconds: number): string {
  const normalized = ((Math.floor(totalSeconds) % 86400) + 86400) % 86400;
  const hours = Math.floor(normalized / 3600);
  const minutes = Math.floor((normalized % 3600) / 60);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function formatSimClockWithSeconds(totalSeconds: number): string {
  const normalized = ((Math.floor(totalSeconds) % 86400) + 86400) % 86400;
  const hours = Math.floor(normalized / 3600);
  const minutes = Math.floor((normalized % 3600) / 60);
  const seconds = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

let idCounter = 0;

export function nextCoreId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}
