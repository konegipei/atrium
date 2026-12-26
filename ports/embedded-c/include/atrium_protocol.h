// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

#ifndef ATRIUM_PROTOCOL_H
#define ATRIUM_PROTOCOL_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define ATRIUM_PROTOCOL_VERSION "atrium/v0.1"
#define ATRIUM_SDK_VERSION "0.3.0-embedded-c"

#define ATRIUM_MAX_BUS_NODES 16U
#define ATRIUM_MIN_POWER_BUDGET_W 500U
#define ATRIUM_MAX_PHASES_PER_MODE 8U
#define ATRIUM_MAX_LOCK_PHASES 8U

typedef enum {
  ATRIUM_STATUS_ACK = 0,
  ATRIUM_STATUS_NACK = 1,
  ATRIUM_STATUS_HOLD = 2
} atrium_status_t;

typedef enum {
  ATRIUM_REJECT_NONE = 0,
  ATRIUM_REJECT_INVALID_MODE = 1,
  ATRIUM_REJECT_PHYSICAL_LOCK = 2,
  ATRIUM_REJECT_PREP_REQUIRED = 3,
  ATRIUM_REJECT_HOLD_FOR_BUDGET = 4,
  ATRIUM_REJECT_BUDGET_DROP_CURTAILMENT = 5
} atrium_reject_code_t;

typedef enum {
  ATRIUM_BUDGET_STATIC_CONTRACT = 0,
  ATRIUM_BUDGET_DYNAMIC_SOLAR_BATTERY = 1,
  ATRIUM_BUDGET_DEMAND_RESPONSE = 2,
  ATRIUM_BUDGET_TARIFF_CAP = 3
} atrium_budget_source_t;

typedef enum {
  ATRIUM_TICK_EVENT_NONE = 0,
  ATRIUM_TICK_EVENT_PHASE_CHANGED = 1,
  ATRIUM_TICK_EVENT_PHASE_HELD = 2,
  ATRIUM_TICK_EVENT_CYCLE_COMPLETED = 3
} atrium_tick_event_type_t;

typedef struct {
  const char *phase;
  uint32_t duration_min;
  uint32_t power_w;
  bool modifiable;
  bool cancellable;
  const char *lock_code;
} atrium_phase_spec_t;

typedef struct {
  const char *id;
  const char *label;
  uint32_t power_w;
  uint32_t duration_min;
  const atrium_phase_spec_t *phases;
  uint8_t phase_count;
  const char *post_transition_mode;
  bool exempt_from_prep;
} atrium_mode_spec_t;

typedef struct {
  const char *when_mode_is;
  const char *const *when_phase_in;
  uint8_t when_phase_count;
  const char *reason;
} atrium_lock_rule_t;

typedef struct {
  const char *id;
  const char *uri;
  const char *short_name;
  const char *category;
  uint32_t standby_power_w;
  uint32_t max_rated_power_w;
  uint32_t edge_reflex_latency_ms;
  bool requires_prep;
  bool fast_gate_enabled;
  uint8_t curtailment_priority;
  const char *curtailment_fallback_mode;
  const char *default_mode_id;
  const atrium_mode_spec_t *modes;
  uint8_t mode_count;
  const atrium_lock_rule_t *physical_locks;
  uint8_t physical_lock_count;
} atrium_manifest_t;

const char *atrium_status_str(atrium_status_t status);
const char *atrium_reject_code_str(atrium_reject_code_t code);
const char *atrium_budget_source_str(atrium_budget_source_t source);

#ifdef __cplusplus
}
#endif

#endif /* ATRIUM_PROTOCOL_H */
