// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

#ifndef ATRIUM_FAST_GATE_H
#define ATRIUM_FAST_GATE_H

#include "atrium_node.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
  atrium_node_t *nodes[ATRIUM_MAX_BUS_NODES];
  uint8_t node_count;
  uint32_t breaker_hard_limit_w;
  uint32_t available_power_budget_w;
  atrium_budget_source_t budget_source;
} atrium_bus_t;

typedef struct {
  atrium_status_t status;
  atrium_reject_code_t rejection_code;
  const char *lock_code;
  uint32_t excess_w;
  uint32_t current_total_w;
  uint32_t projected_total_w;
  uint32_t available_power_budget_w;
  atrium_node_cmd_result_t node_result;
} atrium_dispatch_result_t;

typedef struct {
  const char *appliance_id;
  const char *appliance_uri;
  uint8_t priority;
  const char *from_mode;
  const char *to_mode;
  uint32_t freed_w;
  uint32_t latency_ms;
} atrium_curtailment_entry_t;

typedef struct {
  atrium_curtailment_entry_t curtailed[ATRIUM_MAX_BUS_NODES];
  uint8_t curtailed_count;
  const char *skipped_locked[ATRIUM_MAX_BUS_NODES];
  uint8_t skipped_locked_count;
  uint32_t previous_budget_w;
  uint32_t available_power_budget_w;
  uint32_t new_total_w;
  uint32_t remaining_over_budget_w;
  uint32_t unreducible_locked_load_w;
} atrium_curtailment_report_t;

typedef struct {
  const char *appliance_id;
  atrium_tick_event_t event;
  uint8_t curtailed_count;
  atrium_curtailment_entry_t curtailed[ATRIUM_MAX_BUS_NODES];
} atrium_bus_tick_result_t;

bool atrium_bus_init(
    atrium_bus_t *bus,
    uint32_t breaker_hard_limit_w,
    uint32_t available_power_budget_w,
    atrium_budget_source_t source);

bool atrium_bus_register_node(atrium_bus_t *bus, atrium_node_t *node);
atrium_node_t *atrium_bus_find_node(const atrium_bus_t *bus, const char *appliance_id);
uint32_t atrium_bus_total_power_w(const atrium_bus_t *bus);

atrium_dispatch_result_t atrium_bus_dispatch(
    atrium_bus_t *bus,
    const char *appliance_id,
    const char *mode_id,
    bool bypass_prep_check);

atrium_curtailment_report_t atrium_bus_set_power_budget(
    atrium_bus_t *bus,
    uint32_t next_available_w,
    atrium_budget_source_t source);

uint8_t atrium_bus_tick_all(
    atrium_bus_t *bus,
    uint32_t delta_sec,
    atrium_bus_tick_result_t *out_events,
    uint8_t max_events);

#ifdef __cplusplus
}
#endif

#endif /* ATRIUM_FAST_GATE_H */
