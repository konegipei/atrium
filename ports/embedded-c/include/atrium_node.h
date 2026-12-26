// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

#ifndef ATRIUM_NODE_H
#define ATRIUM_NODE_H

#include "atrium_protocol.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
  bool modifiable;
  bool cancellable;
  const char *lock_code;
  const char *reason;
} atrium_lock_eval_t;

typedef struct {
  bool will_transition;
  const char *from_phase;
  const char *to_phase;
  uint32_t from_power_w;
  uint32_t to_power_w;
  int32_t delta_w;
} atrium_phase_preview_t;

typedef struct {
  atrium_status_t status;
  atrium_reject_code_t reason;
  const char *lock_code;
  const char *applied_mode;
  const char *current_phase;
  uint32_t current_power_w;
  uint32_t remaining_min;
} atrium_node_cmd_result_t;

typedef struct {
  atrium_tick_event_type_t type;
  const char *phase;
  const char *lock_code;
  bool modifiable;
  const char *completed_mode;
  const char *next_mode;
} atrium_tick_event_t;

typedef struct {
  const atrium_manifest_t *manifest;
  uint8_t mode_index;
  uint8_t phase_index;
  uint32_t phase_elapsed_sec;
  uint32_t total_remaining_sec;
  bool prep_ready;
  bool held_for_budget;
  bool has_held_transition;
  uint8_t held_transition_phase_index;
  bool has_curtailed_from;
  uint8_t curtailed_from_mode_index;
} atrium_node_t;

bool atrium_node_init(atrium_node_t *node, const atrium_manifest_t *manifest);

bool atrium_node_find_mode(
    const atrium_node_t *node,
    const char *mode_id,
    uint8_t *out_index);

const char *atrium_node_current_mode_id(const atrium_node_t *node);
const char *atrium_node_current_phase(const atrium_node_t *node);
uint32_t atrium_node_current_power_w(const atrium_node_t *node);
uint32_t atrium_node_mode_initial_power_w(const atrium_mode_spec_t *mode);
uint32_t atrium_node_remaining_min(const atrium_node_t *node);

atrium_lock_eval_t atrium_node_evaluate_lock(const atrium_node_t *node);
void atrium_node_mark_prep_ready(atrium_node_t *node, bool ready);

bool atrium_node_force_state(
    atrium_node_t *node,
    const char *mode_id,
    const char *phase_name,
    bool set_prep_ready,
    bool prep_ready);

atrium_node_cmd_result_t atrium_node_receive_command(
    atrium_node_t *node,
    const char *requested_mode_id,
    bool bypass_prep_check,
    bool is_curtailment);

atrium_phase_preview_t atrium_node_peek_phase_transition(
    const atrium_node_t *node,
    uint32_t delta_sec);

atrium_tick_event_t atrium_node_tick(
    atrium_node_t *node,
    uint32_t delta_sec,
    bool allow_phase_power_increase);

#ifdef __cplusplus
}
#endif

#endif /* ATRIUM_NODE_H */
