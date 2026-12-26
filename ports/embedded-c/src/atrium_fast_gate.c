// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

#include "atrium_fast_gate.h"

#include <string.h>

static bool id_eq(const char *a, const char *b) {
  if (a == NULL || b == NULL) {
    return false;
  }
  return strcmp(a, b) == 0;
}

static uint32_t clamp_budget_w(uint32_t value, uint32_t hard_limit_w) {
  uint32_t clamped = value < ATRIUM_MIN_POWER_BUDGET_W ? ATRIUM_MIN_POWER_BUDGET_W : value;
  if (clamped > hard_limit_w) {
    clamped = hard_limit_w;
  }
  return clamped;
}

static void sort_candidates_by_priority(atrium_node_t **list, uint8_t count) {
  for (uint8_t i = 1U; i < count; ++i) {
    atrium_node_t *key = list[i];
    uint8_t key_prio = key->manifest->curtailment_priority;
    int j = (int)i - 1;
    while (j >= 0 && list[j]->manifest->curtailment_priority > key_prio) {
      list[j + 1] = list[j];
      --j;
    }
    list[j + 1] = key;
  }
}

bool atrium_bus_init(
    atrium_bus_t *bus,
    uint32_t breaker_hard_limit_w,
    uint32_t available_power_budget_w,
    atrium_budget_source_t source) {
  if (bus == NULL || breaker_hard_limit_w < ATRIUM_MIN_POWER_BUDGET_W) {
    return false;
  }
  memset(bus, 0, sizeof(*bus));
  bus->breaker_hard_limit_w = breaker_hard_limit_w;
  bus->available_power_budget_w = clamp_budget_w(available_power_budget_w, breaker_hard_limit_w);
  bus->budget_source = source;
  return true;
}

bool atrium_bus_register_node(atrium_bus_t *bus, atrium_node_t *node) {
  if (bus == NULL || node == NULL || node->manifest == NULL) {
    return false;
  }
  for (uint8_t i = 0U; i < bus->node_count; ++i) {
    if (id_eq(bus->nodes[i]->manifest->id, node->manifest->id)) {
      bus->nodes[i] = node;
      return true;
    }
  }
  if (bus->node_count >= ATRIUM_MAX_BUS_NODES) {
    return false;
  }
  bus->nodes[bus->node_count++] = node;
  return true;
}

atrium_node_t *atrium_bus_find_node(const atrium_bus_t *bus, const char *appliance_id) {
  if (bus == NULL || appliance_id == NULL) {
    return NULL;
  }
  for (uint8_t i = 0U; i < bus->node_count; ++i) {
    if (id_eq(bus->nodes[i]->manifest->id, appliance_id)) {
      return bus->nodes[i];
    }
  }
  return NULL;
}

uint32_t atrium_bus_total_power_w(const atrium_bus_t *bus) {
  if (bus == NULL) {
    return 0U;
  }
  uint32_t total = 0U;
  for (uint8_t i = 0U; i < bus->node_count; ++i) {
    total += atrium_node_current_power_w(bus->nodes[i]);
  }
  return total;
}

atrium_dispatch_result_t atrium_bus_dispatch(
    atrium_bus_t *bus,
    const char *appliance_id,
    const char *mode_id,
    bool bypass_prep_check) {
  atrium_dispatch_result_t res;
  memset(&res, 0, sizeof(res));

  atrium_node_t *node = atrium_bus_find_node(bus, appliance_id);
  if (node == NULL) {
    res.status = ATRIUM_STATUS_NACK;
    res.rejection_code = ATRIUM_REJECT_INVALID_MODE;
    return res;
  }

  res.current_total_w = atrium_bus_total_power_w(bus);
  res.available_power_budget_w = bus->available_power_budget_w;

  /* 1. Validate mode existence before Fast Gate */
  uint8_t target_idx = 0U;
  if (!atrium_node_find_mode(node, mode_id, &target_idx)) {
    res.node_result = atrium_node_receive_command(node, mode_id, bypass_prep_check, false);
    res.status = ATRIUM_STATUS_NACK;
    res.rejection_code = ATRIUM_REJECT_INVALID_MODE;
    res.projected_total_w = res.current_total_w;
    return res;
  }

  /* 2. Check PHYSICAL_LOCK before Fast Gate hold */
  atrium_lock_eval_t lock = atrium_node_evaluate_lock(node);
  if (!lock.modifiable && target_idx != node->mode_index) {
    res.node_result = atrium_node_receive_command(node, mode_id, bypass_prep_check, false);
    res.status = ATRIUM_STATUS_NACK;
    res.rejection_code = ATRIUM_REJECT_PHYSICAL_LOCK;
    res.lock_code = res.node_result.lock_code;
    res.projected_total_w = res.current_total_w;
    return res;
  }

  /* 3. Check PREP_REQUIRED before Fast Gate hold */
  const atrium_mode_spec_t *target_mode = &node->manifest->modes[target_idx];
  bool is_idle = id_eq(target_mode->id, "idle") || id_eq(target_mode->id, "off");
  bool needs_prep = node->manifest->requires_prep && !target_mode->exempt_from_prep && !is_idle;
  if (needs_prep && !node->prep_ready && !bypass_prep_check) {
    res.node_result = atrium_node_receive_command(node, mode_id, bypass_prep_check, false);
    res.status = ATRIUM_STATUS_NACK;
    res.rejection_code = ATRIUM_REJECT_PREP_REQUIRED;
    res.projected_total_w = res.current_total_w;
    return res;
  }

  /* 4. System 1 Fast Gate admission check (exact boundary `== budget` is allowed) */
  uint32_t current_node_w = atrium_node_current_power_w(node);
  uint32_t next_node_w = atrium_node_mode_initial_power_w(target_mode);
  uint32_t projected_total_w = res.current_total_w - current_node_w + next_node_w;
  res.projected_total_w = projected_total_w;

  if (next_node_w > current_node_w &&
      projected_total_w > bus->available_power_budget_w &&
      node->manifest->fast_gate_enabled) {
    node->held_for_budget = true;
    node->has_held_transition = false;
    res.status = ATRIUM_STATUS_HOLD;
    res.rejection_code = ATRIUM_REJECT_HOLD_FOR_BUDGET;
    res.excess_w = projected_total_w - bus->available_power_budget_w;
    return res;
  }

  /* 5. Commit command deterministically */
  res.node_result = atrium_node_receive_command(node, mode_id, bypass_prep_check, false);
  res.status = res.node_result.status;
  res.rejection_code = res.node_result.reason;
  res.lock_code = res.node_result.lock_code;
  return res;
}

atrium_curtailment_report_t atrium_bus_set_power_budget(
    atrium_bus_t *bus,
    uint32_t next_available_w,
    atrium_budget_source_t source) {
  atrium_curtailment_report_t report;
  memset(&report, 0, sizeof(report));
  if (bus == NULL) {
    return report;
  }

  report.previous_budget_w = bus->available_power_budget_w;
  uint32_t clamped_w = clamp_budget_w(next_available_w, bus->breaker_hard_limit_w);
  bus->available_power_budget_w = clamped_w;
  bus->budget_source = source;
  report.available_power_budget_w = clamped_w;

  if (atrium_bus_total_power_w(bus) <= clamped_w) {
    report.new_total_w = atrium_bus_total_power_w(bus);
    return report;
  }

  atrium_node_t *candidates[ATRIUM_MAX_BUS_NODES];
  uint8_t candidate_count = 0U;

  for (uint8_t i = 0U; i < bus->node_count; ++i) {
    atrium_node_t *node = bus->nodes[i];
    uint32_t cur_w = atrium_node_current_power_w(node);
    if (cur_w <= node->manifest->standby_power_w) {
      continue;
    }
    atrium_lock_eval_t lock = atrium_node_evaluate_lock(node);
    if (!lock.modifiable) {
      report.skipped_locked[report.skipped_locked_count++] = node->manifest->id;
      report.unreducible_locked_load_w += cur_w;
    } else {
      candidates[candidate_count++] = node;
    }
  }

  sort_candidates_by_priority(candidates, candidate_count);

  /* Two-pass curtailment: Pass 1 = curtailment_fallback_mode, Pass 2 = idle */
  for (uint8_t pass = 0U; pass < 2U; ++pass) {
    for (uint8_t i = 0U; i < candidate_count; ++i) {
      if (atrium_bus_total_power_w(bus) <= clamped_w) {
        break;
      }
      atrium_node_t *node = candidates[i];
      const char *cur_mode_id = atrium_node_current_mode_id(node);
      const char *target_mode_id =
          pass == 0U ? node->manifest->curtailment_fallback_mode : "idle";
      if (target_mode_id == NULL || id_eq(cur_mode_id, target_mode_id)) {
        continue;
      }
      uint8_t target_idx = 0U;
      if (!atrium_node_find_mode(node, target_mode_id, &target_idx)) {
        continue;
      }
      uint32_t prev_w = atrium_node_current_power_w(node);
      uint32_t target_w = atrium_node_mode_initial_power_w(&node->manifest->modes[target_idx]);
      if (target_w >= prev_w) {
        continue;
      }

      atrium_node_cmd_result_t cmd =
          atrium_node_receive_command(node, target_mode_id, true, true);
      if (cmd.status != ATRIUM_STATUS_ACK) {
        continue;
      }
      uint32_t freed_w = prev_w > cmd.current_power_w ? (prev_w - cmd.current_power_w) : 0U;
      atrium_curtailment_entry_t *entry = &report.curtailed[report.curtailed_count++];
      entry->appliance_id = node->manifest->id;
      entry->appliance_uri = node->manifest->uri;
      entry->priority = node->manifest->curtailment_priority;
      entry->from_mode = cur_mode_id;
      entry->to_mode = target_mode_id;
      entry->freed_w = freed_w;
      entry->latency_ms = node->manifest->edge_reflex_latency_ms;
    }
    if (atrium_bus_total_power_w(bus) <= clamped_w) {
      break;
    }
  }

  report.new_total_w = atrium_bus_total_power_w(bus);
  report.remaining_over_budget_w =
      report.new_total_w > clamped_w ? (report.new_total_w - clamped_w) : 0U;
  return report;
}

static uint8_t curtail_for_incoming_phase(
    atrium_bus_t *bus,
    atrium_node_t *incoming,
    uint32_t deficit_w,
    atrium_curtailment_entry_t *out_entries) {
  uint8_t incoming_prio = incoming->manifest->curtailment_priority;
  atrium_node_t *candidates[ATRIUM_MAX_BUS_NODES];
  uint8_t candidate_count = 0U;

  for (uint8_t i = 0U; i < bus->node_count; ++i) {
    atrium_node_t *n = bus->nodes[i];
    if (n == incoming) {
      continue;
    }
    uint32_t cur_w = atrium_node_current_power_w(n);
    if (cur_w > n->manifest->standby_power_w &&
        atrium_node_evaluate_lock(n).modifiable &&
        n->manifest->curtailment_priority < incoming_prio) {
      candidates[candidate_count++] = n;
    }
  }

  sort_candidates_by_priority(candidates, candidate_count);

  uint32_t freed_total = 0U;
  uint8_t count = 0U;
  for (uint8_t i = 0U; i < candidate_count && freed_total < deficit_w; ++i) {
    atrium_node_t *node = candidates[i];
    const char *prev_mode = atrium_node_current_mode_id(node);
    const char *fallback = node->manifest->curtailment_fallback_mode;
    if (fallback == NULL || id_eq(prev_mode, fallback)) {
      continue;
    }
    uint32_t prev_w = atrium_node_current_power_w(node);
    atrium_node_cmd_result_t cmd = atrium_node_receive_command(node, fallback, true, true);
    if (cmd.status != ATRIUM_STATUS_ACK || cmd.current_power_w >= prev_w) {
      continue;
    }
    uint32_t freed = prev_w - cmd.current_power_w;
    freed_total += freed;
    if (out_entries != NULL) {
      atrium_curtailment_entry_t *e = &out_entries[count];
      e->appliance_id = node->manifest->id;
      e->appliance_uri = node->manifest->uri;
      e->priority = node->manifest->curtailment_priority;
      e->from_mode = prev_mode;
      e->to_mode = fallback;
      e->freed_w = freed;
      e->latency_ms = node->manifest->edge_reflex_latency_ms;
    }
    ++count;
  }
  return count;
}

uint8_t atrium_bus_tick_all(
    atrium_bus_t *bus,
    uint32_t delta_sec,
    atrium_bus_tick_result_t *out_events,
    uint8_t max_events) {
  if (bus == NULL) {
    return 0U;
  }
  uint8_t emitted = 0U;

  for (uint8_t i = 0U; i < bus->node_count; ++i) {
    atrium_node_t *node = bus->nodes[i];
    atrium_phase_preview_t preview = atrium_node_peek_phase_transition(node, delta_sec);
    bool allow_increase = true;
    uint8_t curtailed_count = 0U;
    atrium_curtailment_entry_t curtailed_buf[ATRIUM_MAX_BUS_NODES];

    if (preview.will_transition && preview.delta_w > 0) {
      uint32_t total_now = atrium_bus_total_power_w(bus);
      uint32_t projected = total_now + (uint32_t)preview.delta_w;
      if (projected > bus->available_power_budget_w) {
        uint32_t deficit = projected - bus->available_power_budget_w;
        curtailed_count = curtail_for_incoming_phase(bus, node, deficit, curtailed_buf);
        total_now = atrium_bus_total_power_w(bus);
        if (total_now + (uint32_t)preview.delta_w > bus->available_power_budget_w) {
          allow_increase = false;
        }
      }
    }

    atrium_tick_event_t evt = atrium_node_tick(node, delta_sec, allow_increase);
    if ((evt.type != ATRIUM_TICK_EVENT_NONE || curtailed_count > 0U) &&
        out_events != NULL && emitted < max_events) {
      atrium_bus_tick_result_t *slot = &out_events[emitted++];
      memset(slot, 0, sizeof(*slot));
      slot->appliance_id = node->manifest->id;
      slot->event = evt;
      slot->curtailed_count = curtailed_count;
      for (uint8_t c = 0U; c < curtailed_count; ++c) {
        slot->curtailed[c] = curtailed_buf[c];
      }
    }
  }

  return emitted;
}
