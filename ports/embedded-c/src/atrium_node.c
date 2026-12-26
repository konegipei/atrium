// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

#include "atrium_node.h"

#include <string.h>

const char *atrium_status_str(atrium_status_t status) {
  switch (status) {
    case ATRIUM_STATUS_ACK:
      return "ACK";
    case ATRIUM_STATUS_NACK:
      return "NACK";
    case ATRIUM_STATUS_HOLD:
      return "HOLD";
  }
  return "NACK";
}

const char *atrium_reject_code_str(atrium_reject_code_t code) {
  switch (code) {
    case ATRIUM_REJECT_NONE:
      return "NONE";
    case ATRIUM_REJECT_INVALID_MODE:
      return "INVALID_MODE";
    case ATRIUM_REJECT_PHYSICAL_LOCK:
      return "PHYSICAL_LOCK";
    case ATRIUM_REJECT_PREP_REQUIRED:
      return "PREP_REQUIRED";
    case ATRIUM_REJECT_HOLD_FOR_BUDGET:
      return "HOLD_FOR_BUDGET";
    case ATRIUM_REJECT_BUDGET_DROP_CURTAILMENT:
      return "BUDGET_DROP_CURTAILMENT";
  }
  return "NONE";
}

const char *atrium_budget_source_str(atrium_budget_source_t source) {
  switch (source) {
    case ATRIUM_BUDGET_STATIC_CONTRACT:
      return "static_contract";
    case ATRIUM_BUDGET_DYNAMIC_SOLAR_BATTERY:
      return "dynamic_solar_battery";
    case ATRIUM_BUDGET_DEMAND_RESPONSE:
      return "demand_response";
    case ATRIUM_BUDGET_TARIFF_CAP:
      return "tariff_cap";
  }
  return "static_contract";
}

static bool str_eq(const char *a, const char *b) {
  if (a == NULL || b == NULL) {
    return false;
  }
  return strcmp(a, b) == 0;
}

static const atrium_mode_spec_t *get_current_mode(const atrium_node_t *node) {
  if (node == NULL || node->manifest == NULL || node->manifest->mode_count == 0U) {
    return NULL;
  }
  uint8_t idx = node->mode_index < node->manifest->mode_count ? node->mode_index : 0U;
  return &node->manifest->modes[idx];
}

static const atrium_phase_spec_t *get_current_phase_spec(const atrium_node_t *node) {
  const atrium_mode_spec_t *mode = get_current_mode(node);
  if (mode == NULL || mode->phases == NULL || mode->phase_count == 0U) {
    return NULL;
  }
  uint8_t idx = node->phase_index < mode->phase_count ? node->phase_index : (uint8_t)(mode->phase_count - 1U);
  return &mode->phases[idx];
}

static bool phase_in_lock_rule(const atrium_lock_rule_t *rule, const char *phase_name) {
  if (rule->when_phase_count == 0U || rule->when_phase_in == NULL) {
    return true;
  }
  for (uint8_t i = 0U; i < rule->when_phase_count; ++i) {
    if (str_eq(rule->when_phase_in[i], phase_name)) {
      return true;
    }
  }
  return false;
}

static uint32_t sum_remaining_phases_sec(const atrium_mode_spec_t *mode, uint8_t start_phase) {
  if (mode->phases == NULL || mode->phase_count == 0U) {
    return mode->duration_min * 60U;
  }
  uint32_t sum = 0U;
  for (uint8_t i = start_phase; i < mode->phase_count; ++i) {
    sum += mode->phases[i].duration_min * 60U;
  }
  return sum;
}

static bool is_idle_or_off(const char *mode_id) {
  return str_eq(mode_id, "idle") || str_eq(mode_id, "off");
}

bool atrium_node_find_mode(
    const atrium_node_t *node,
    const char *mode_id,
    uint8_t *out_index) {
  if (node == NULL || node->manifest == NULL || mode_id == NULL) {
    return false;
  }
  for (uint8_t i = 0U; i < node->manifest->mode_count; ++i) {
    if (str_eq(node->manifest->modes[i].id, mode_id)) {
      if (out_index != NULL) {
        *out_index = i;
      }
      return true;
    }
  }
  return false;
}

bool atrium_node_init(atrium_node_t *node, const atrium_manifest_t *manifest) {
  if (node == NULL || manifest == NULL || manifest->modes == NULL || manifest->mode_count == 0U) {
    return false;
  }
  memset(node, 0, sizeof(*node));
  node->manifest = manifest;

  uint8_t default_idx = 0U;
  if (manifest->default_mode_id != NULL) {
    (void)atrium_node_find_mode(node, manifest->default_mode_id, &default_idx);
  }
  node->mode_index = default_idx;
  node->phase_index = 0U;
  node->phase_elapsed_sec = 0U;
  node->total_remaining_sec = sum_remaining_phases_sec(&manifest->modes[default_idx], 0U);
  node->prep_ready = !manifest->requires_prep;
  return true;
}

const char *atrium_node_current_mode_id(const atrium_node_t *node) {
  const atrium_mode_spec_t *mode = get_current_mode(node);
  return mode != NULL ? mode->id : "idle";
}

const char *atrium_node_current_phase(const atrium_node_t *node) {
  const atrium_phase_spec_t *phase = get_current_phase_spec(node);
  if (phase != NULL && phase->phase != NULL) {
    return phase->phase;
  }
  const char *mode_id = atrium_node_current_mode_id(node);
  if (is_idle_or_off(mode_id)) {
    return "idle";
  }
  return "active";
}

uint32_t atrium_node_mode_initial_power_w(const atrium_mode_spec_t *mode) {
  if (mode == NULL) {
    return 0U;
  }
  if (mode->phases != NULL && mode->phase_count > 0U) {
    return mode->phases[0].power_w;
  }
  return mode->power_w;
}

uint32_t atrium_node_current_power_w(const atrium_node_t *node) {
  if (node == NULL || node->manifest == NULL) {
    return 0U;
  }
  if (node->held_for_budget && !node->has_held_transition) {
    return node->manifest->standby_power_w;
  }
  const atrium_phase_spec_t *phase = get_current_phase_spec(node);
  if (phase != NULL) {
    return phase->power_w;
  }
  const atrium_mode_spec_t *mode = get_current_mode(node);
  return mode != NULL ? mode->power_w : 0U;
}

uint32_t atrium_node_remaining_min(const atrium_node_t *node) {
  if (node == NULL || node->total_remaining_sec == 0U) {
    return 0U;
  }
  return (node->total_remaining_sec + 59U) / 60U;
}

atrium_lock_eval_t atrium_node_evaluate_lock(const atrium_node_t *node) {
  atrium_lock_eval_t eval = {true, true, NULL, NULL};
  if (node == NULL || node->manifest == NULL) {
    return eval;
  }

  const atrium_mode_spec_t *mode = get_current_mode(node);
  const atrium_phase_spec_t *phase = get_current_phase_spec(node);
  const char *mode_id = mode != NULL ? mode->id : "idle";
  const char *phase_name = atrium_node_current_phase(node);

  if (phase != NULL && !phase->modifiable) {
    eval.modifiable = false;
    eval.cancellable = phase->cancellable;
    eval.lock_code = phase->lock_code != NULL ? phase->lock_code : "PHYSICAL_LOCK";
    for (uint8_t i = 0U; i < node->manifest->physical_lock_count; ++i) {
      const atrium_lock_rule_t *rule = &node->manifest->physical_locks[i];
      bool mode_match = rule->when_mode_is == NULL || str_eq(rule->when_mode_is, mode_id);
      if (mode_match && phase_in_lock_rule(rule, phase_name)) {
        eval.reason = rule->reason;
        break;
      }
    }
    if (eval.reason == NULL) {
      eval.reason = "Active phase is physically locked.";
    }
    return eval;
  }

  for (uint8_t i = 0U; i < node->manifest->physical_lock_count; ++i) {
    const atrium_lock_rule_t *rule = &node->manifest->physical_locks[i];
    bool mode_match = rule->when_mode_is == NULL || str_eq(rule->when_mode_is, mode_id);
    if (mode_match && phase_in_lock_rule(rule, phase_name)) {
      eval.modifiable = false;
      eval.cancellable = false;
      eval.lock_code = "PHYSICAL_LOCK";
      eval.reason = rule->reason != NULL ? rule->reason : "Active phase is physically locked.";
      return eval;
    }
  }

  return eval;
}

void atrium_node_mark_prep_ready(atrium_node_t *node, bool ready) {
  if (node == NULL) {
    return;
  }
  node->prep_ready = ready;
}

bool atrium_node_force_state(
    atrium_node_t *node,
    const char *mode_id,
    const char *phase_name,
    bool set_prep_ready,
    bool prep_ready) {
  if (node == NULL || node->manifest == NULL) {
    return false;
  }

  if (mode_id != NULL) {
    uint8_t idx = 0U;
    if (!atrium_node_find_mode(node, mode_id, &idx)) {
      return false;
    }
    node->mode_index = idx;
    node->phase_index = 0U;
    node->phase_elapsed_sec = 0U;
    const atrium_mode_spec_t *mode = &node->manifest->modes[idx];
    if (phase_name != NULL && mode->phases != NULL) {
      for (uint8_t p = 0U; p < mode->phase_count; ++p) {
        if (str_eq(mode->phases[p].phase, phase_name)) {
          node->phase_index = p;
          break;
        }
      }
    }
    node->total_remaining_sec = sum_remaining_phases_sec(mode, node->phase_index);
  } else if (phase_name != NULL) {
    const atrium_mode_spec_t *mode = get_current_mode(node);
    if (mode != NULL && mode->phases != NULL) {
      for (uint8_t p = 0U; p < mode->phase_count; ++p) {
        if (str_eq(mode->phases[p].phase, phase_name)) {
          node->phase_index = p;
          node->phase_elapsed_sec = 0U;
          node->total_remaining_sec = sum_remaining_phases_sec(mode, p);
          break;
        }
      }
    }
  }

  if (set_prep_ready) {
    node->prep_ready = prep_ready;
  }
  node->held_for_budget = false;
  node->has_held_transition = false;
  node->has_curtailed_from = false;
  return true;
}

atrium_node_cmd_result_t atrium_node_receive_command(
    atrium_node_t *node,
    const char *requested_mode_id,
    bool bypass_prep_check,
    bool is_curtailment) {
  atrium_node_cmd_result_t res;
  memset(&res, 0, sizeof(res));

  uint8_t target_idx = 0U;
  if (node == NULL || !atrium_node_find_mode(node, requested_mode_id, &target_idx)) {
    res.status = ATRIUM_STATUS_NACK;
    res.reason = ATRIUM_REJECT_INVALID_MODE;
    if (node != NULL) {
      res.current_phase = atrium_node_current_phase(node);
      res.current_power_w = atrium_node_current_power_w(node);
      res.remaining_min = atrium_node_remaining_min(node);
    }
    return res;
  }

  /* 1. PHYSICAL_LOCK guard */
  atrium_lock_eval_t lock = atrium_node_evaluate_lock(node);
  if (!lock.modifiable && target_idx != node->mode_index) {
    res.status = ATRIUM_STATUS_NACK;
    res.reason = ATRIUM_REJECT_PHYSICAL_LOCK;
    res.lock_code = lock.lock_code != NULL ? lock.lock_code : "PHYSICAL_LOCK";
    res.current_phase = atrium_node_current_phase(node);
    res.current_power_w = atrium_node_current_power_w(node);
    res.remaining_min = atrium_node_remaining_min(node);
    return res;
  }

  /* 2. PREP_REQUIRED guard (idle/off and exempt_from_prep bypass prep check) */
  const atrium_mode_spec_t *target_mode = &node->manifest->modes[target_idx];
  bool needs_prep =
      node->manifest->requires_prep &&
      !target_mode->exempt_from_prep &&
      !is_idle_or_off(target_mode->id);
  if (needs_prep && !node->prep_ready && !bypass_prep_check) {
    res.status = ATRIUM_STATUS_NACK;
    res.reason = ATRIUM_REJECT_PREP_REQUIRED;
    res.current_phase = atrium_node_current_phase(node);
    res.current_power_w = atrium_node_current_power_w(node);
    res.remaining_min = atrium_node_remaining_min(node);
    return res;
  }

  uint8_t prev_mode_idx = node->mode_index;
  if (is_curtailment) {
    if (!node->has_curtailed_from) {
      node->has_curtailed_from = true;
      node->curtailed_from_mode_index = prev_mode_idx;
    }
  } else {
    node->has_curtailed_from = false;
  }

  node->held_for_budget = false;
  node->has_held_transition = false;
  node->mode_index = target_idx;
  node->phase_index = 0U;
  node->phase_elapsed_sec = 0U;
  node->total_remaining_sec = sum_remaining_phases_sec(target_mode, 0U);

  res.status = ATRIUM_STATUS_ACK;
  res.reason = ATRIUM_REJECT_NONE;
  res.applied_mode = target_mode->id;
  res.current_phase = atrium_node_current_phase(node);
  res.current_power_w = atrium_node_current_power_w(node);
  res.remaining_min = atrium_node_remaining_min(node);
  return res;
}

atrium_phase_preview_t atrium_node_peek_phase_transition(
    const atrium_node_t *node,
    uint32_t delta_sec) {
  atrium_phase_preview_t preview;
  memset(&preview, 0, sizeof(preview));
  if (node == NULL || node->manifest == NULL) {
    return preview;
  }

  const atrium_mode_spec_t *mode = get_current_mode(node);
  uint32_t cur_w = atrium_node_current_power_w(node);
  preview.from_phase = atrium_node_current_phase(node);
  preview.from_power_w = cur_w;
  preview.to_power_w = cur_w;

  if (mode == NULL || mode->phases == NULL || mode->phase_count == 0U) {
    return preview;
  }

  if (node->has_held_transition && node->held_transition_phase_index < mode->phase_count) {
    const atrium_phase_spec_t *next = &mode->phases[node->held_transition_phase_index];
    preview.will_transition = true;
    preview.to_phase = next->phase;
    preview.to_power_w = next->power_w;
    preview.delta_w = (int32_t)next->power_w - (int32_t)cur_w;
    return preview;
  }

  const atrium_phase_spec_t *cur = &mode->phases[node->phase_index];
  if (cur->duration_min == 0U) {
    return preview;
  }
  uint32_t dur_sec = cur->duration_min * 60U;
  if (node->phase_elapsed_sec + delta_sec >= dur_sec &&
      (uint8_t)(node->phase_index + 1U) < mode->phase_count) {
    const atrium_phase_spec_t *next = &mode->phases[node->phase_index + 1U];
    preview.will_transition = true;
    preview.to_phase = next->phase;
    preview.to_power_w = next->power_w;
    preview.delta_w = (int32_t)next->power_w - (int32_t)cur_w;
  }
  return preview;
}

static atrium_tick_event_t complete_mode_cycle(
    atrium_node_t *node,
    const atrium_mode_spec_t *completed_mode) {
  atrium_tick_event_t evt;
  memset(&evt, 0, sizeof(evt));
  evt.type = ATRIUM_TICK_EVENT_CYCLE_COMPLETED;
  evt.completed_mode = completed_mode->id;

  const char *next_mode_id =
      completed_mode->post_transition_mode != NULL ? completed_mode->post_transition_mode : "idle";
  uint8_t next_idx = 0U;
  if (atrium_node_find_mode(node, next_mode_id, &next_idx)) {
    node->mode_index = next_idx;
  } else {
    node->mode_index = 0U;
  }
  node->phase_index = 0U;
  node->phase_elapsed_sec = 0U;
  node->total_remaining_sec = 0U;
  node->held_for_budget = false;
  node->has_held_transition = false;
  node->has_curtailed_from = false;

  if (node->manifest->requires_prep) {
    node->prep_ready = false;
  }

  evt.next_mode = atrium_node_current_mode_id(node);
  evt.phase = atrium_node_current_phase(node);
  evt.modifiable = atrium_node_evaluate_lock(node).modifiable;
  return evt;
}

atrium_tick_event_t atrium_node_tick(
    atrium_node_t *node,
    uint32_t delta_sec,
    bool allow_phase_power_increase) {
  atrium_tick_event_t evt;
  memset(&evt, 0, sizeof(evt));
  if (node == NULL || node->manifest == NULL) {
    return evt;
  }

  const atrium_mode_spec_t *mode = get_current_mode(node);
  if (mode == NULL) {
    return evt;
  }

  if (node->has_held_transition) {
    if (!allow_phase_power_increase) {
      evt.type = ATRIUM_TICK_EVENT_PHASE_HELD;
      evt.phase = atrium_node_current_phase(node);
      return evt;
    }
    uint8_t next_idx = node->held_transition_phase_index;
    node->held_for_budget = false;
    node->has_held_transition = false;
    if (mode->phases != NULL && next_idx < mode->phase_count) {
      const atrium_phase_spec_t *next = &mode->phases[next_idx];
      node->phase_index = next_idx;
      node->phase_elapsed_sec = 0U;
      evt.type = ATRIUM_TICK_EVENT_PHASE_CHANGED;
      evt.phase = next->phase;
      evt.modifiable = next->modifiable;
      evt.lock_code = next->lock_code;
      return evt;
    }
  }

  if (is_idle_or_off(mode->id) || mode->duration_min == 0U) {
    return evt;
  }

  if (mode->phases != NULL && mode->phase_count > 0U) {
    const atrium_phase_spec_t *cur = &mode->phases[node->phase_index];
    if (cur->duration_min == 0U) {
      return evt;
    }
    uint32_t dur_sec = cur->duration_min * 60U;
    node->phase_elapsed_sec += delta_sec;
    node->total_remaining_sec =
        node->total_remaining_sec > delta_sec ? (node->total_remaining_sec - delta_sec) : 0U;

    if (node->phase_elapsed_sec >= dur_sec) {
      if ((uint8_t)(node->phase_index + 1U) < mode->phase_count) {
        const atrium_phase_spec_t *next = &mode->phases[node->phase_index + 1U];
        if (next->power_w > cur->power_w && !allow_phase_power_increase) {
          node->phase_elapsed_sec = dur_sec;
          node->held_for_budget = true;
          node->has_held_transition = true;
          node->held_transition_phase_index = (uint8_t)(node->phase_index + 1U);
          evt.type = ATRIUM_TICK_EVENT_PHASE_HELD;
          evt.phase = cur->phase;
          return evt;
        }
        node->phase_index = (uint8_t)(node->phase_index + 1U);
        node->phase_elapsed_sec = 0U;
        evt.type = ATRIUM_TICK_EVENT_PHASE_CHANGED;
        evt.phase = next->phase;
        evt.modifiable = next->modifiable;
        evt.lock_code = next->lock_code;
        return evt;
      }
      return complete_mode_cycle(node, mode);
    }
  } else if (node->total_remaining_sec > 0U) {
    node->total_remaining_sec =
        node->total_remaining_sec > delta_sec ? (node->total_remaining_sec - delta_sec) : 0U;
    if (node->total_remaining_sec == 0U) {
      return complete_mode_cycle(node, mode);
    }
  }

  return evt;
}
