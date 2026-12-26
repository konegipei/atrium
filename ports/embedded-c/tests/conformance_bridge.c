// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

/*
 * Simple line-oriented stdin/stdout conformance bridge for the embedded C11 System 1 SDK.
 * Intentionally avoids embedding a JSON parser in C; emits spec/v0.1 packets via atrium_json_*.
 *
 * Commands:
 *   MANIFEST
 *   RESET <hard_limit_w> <available_budget_w> <background_load_w> <sim_time_sec>
 *   SNAPSHOT
 *   FORCE <mode_id> <phase_or_dash> <prep_0_or_1>
 *   MARK_PREP <0_or_1>
 *   DISPATCH <mode_id> <sim_time_sec> <bypass_prep_0_or_1>
 *   SET_BUDGET <available_budget_w> <source> <sim_time_sec>
 *   QUIT
 */

#include "atrium_json.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static const char *const TARGET_MANIFEST_JSON =
    "{\"protocol\":\"atrium/v0.1\",\"packet_type\":\"SDK_MANIFEST\","
    "\"sdk_version\":\"0.3.0-embedded-c\","
    "\"device_uri\":\"sdk://appliance/sample-countertop-oven-01\","
    "\"implementation_mode\":\"native_sdk\","
    "\"identity\":{\"category\":\"steam_convection_microwave_oven\","
    "\"reference_class\":\"compact_countertop_oven\","
    "\"reference_model\":\"Generic Sample Countertop Convection Oven\","
    "\"tier\":1,\"location\":\"kitchen\",\"rated_voltage_v\":100,"
    "\"rated_frequency_hz\":\"50/60\",\"max_rated_power_w\":1300,"
    "\"standby_power_w\":1,\"edge_reflex_latency_ms\":6},"
    "\"physical_io_requirements\":{\"requires_human_or_robot_prep\":true,"
    "\"prep_duration_min\":1.0,\"prep_actions\":[\"Place baking tray inside chamber\"],"
    "\"post_completion_actions\":[\"Remove cooked tray\"],"
    "\"notes\":\"Requires physical loading before heating.\"},"
    "\"operating_modes\":["
    "{\"mode_id\":\"idle\",\"label\":\"Idle\",\"total_duration_min\":0,\"peak_power_w\":0,\"acoustic_db\":0},"
    "{\"mode_id\":\"reheat_eco\",\"label\":\"Eco Reheat\",\"total_duration_min\":5,\"peak_power_w\":600,"
    "\"post_transition_mode\":\"idle\",\"phases\":[{\"phase\":\"warming\",\"duration_min\":5,\"power_w\":600,\"modifiable\":true,\"cancellable\":true}]},"
    "{\"mode_id\":\"roast_pro\",\"label\":\"Convection Roast\",\"total_duration_min\":18,\"peak_power_w\":1300,"
    "\"post_transition_mode\":\"idle\",\"phases\":["
    "{\"phase\":\"preheating\",\"duration_min\":4,\"power_w\":1300,\"modifiable\":true,\"cancellable\":true},"
    "{\"phase\":\"roasting\",\"duration_min\":14,\"power_w\":1150,\"modifiable\":false,\"cancellable\":false,\"lock_code\":\"THERMAL_CHAMBER_LOCK\"}"
    "]}],"
    "\"deterministic_guards\":{\"fast_gate_enabled\":true,\"breaker_hard_limit_w\":3000,"
    "\"curtailment_priority\":35,\"curtailment_fallback_mode\":\"idle\","
    "\"physical_locks\":[{\"when_phase_in\":[\"roasting\"],\"when_mode_is\":\"roast_pro\","
    "\"reject_commands\":[\"mode_change\",\"cancel\",\"curtail\"],\"response_status\":\"NACK\","
    "\"error_code\":\"PHYSICAL_LOCK\",\"reason\":\"Roasting phase locked.\"}]},"
    "\"telemetry_schema\":{}}";

static const atrium_phase_spec_t OVEN_REHEAT_PHASES[] = {
    {"warming", 5U, 600U, true, true, NULL},
};

static const atrium_phase_spec_t OVEN_ROAST_PHASES[] = {
    {"preheating", 4U, 1300U, true, true, NULL},
    {"roasting", 14U, 1150U, false, false, "THERMAL_CHAMBER_LOCK"},
};

static const atrium_mode_spec_t OVEN_MODES[] = {
    {"idle", "Idle", 0U, 0U, NULL, 0U, NULL, true},
    {"reheat_eco", "Eco Reheat", 600U, 5U, OVEN_REHEAT_PHASES, 1U, "idle", false},
    {"roast_pro", "Convection Roast", 1300U, 18U, OVEN_ROAST_PHASES, 2U, "idle", false},
};

static const char *const OVEN_LOCK_PHASES[] = {"roasting"};
static const atrium_lock_rule_t OVEN_LOCKS[] = {
    {"roast_pro", OVEN_LOCK_PHASES, 1U, "Roasting phase locked."},
};

static const atrium_manifest_t OVEN_MANIFEST = {
    "sample-countertop-oven-01",
    "sdk://appliance/sample-countertop-oven-01",
    "Sample Oven",
    "steam_convection_microwave_oven",
    1U,
    1300U,
    6U,
    true,
    true,
    35U,
    "idle",
    "idle",
    OVEN_MODES,
    3U,
    OVEN_LOCKS,
    1U,
};

static atrium_phase_spec_t g_bg_phase[1] = {
    {"locked_load", 0U, 0U, false, false, "CONFORMANCE_BG_LOCK"},
};

static atrium_mode_spec_t g_bg_mode[1] = {
    {"bg_active", "Locked Background Load", 0U, 0U, g_bg_phase, 1U, NULL, false},
};

static const char *const BG_LOCK_PHASES[] = {"locked_load"};
static const atrium_lock_rule_t BG_LOCKS[] = {
    {"bg_active", BG_LOCK_PHASES, 1U, "Synthetic background load."},
};

static atrium_manifest_t g_bg_manifest = {
    "__conformance-bg-load__",
    "sdk://appliance/__conformance-bg-load__",
    "BG-Load",
    "hybrid_bath_water_heater",
    0U,
    0U,
    1U,
    false,
    false,
    100U,
    "bg_active",
    "bg_active",
    g_bg_mode,
    1U,
    BG_LOCKS,
    1U,
};

static atrium_bus_t g_bus;
static atrium_node_t g_oven;
static atrium_node_t g_bg;
static uint32_t g_pkt_seq = 1U;

static void next_pkt_id(char *out, size_t cap) {
  (void)snprintf(out, cap, "c-pkt-%u", (unsigned int)(g_pkt_seq++));
}

static atrium_budget_source_t parse_source(const char *s) {
  if (strcmp(s, "dynamic_solar_battery") == 0) {
    return ATRIUM_BUDGET_DYNAMIC_SOLAR_BATTERY;
  }
  if (strcmp(s, "demand_response") == 0) {
    return ATRIUM_BUDGET_DEMAND_RESPONSE;
  }
  if (strcmp(s, "tariff_cap") == 0) {
    return ATRIUM_BUDGET_TARIFF_CAP;
  }
  return ATRIUM_BUDGET_STATIC_CONTRACT;
}

static void print_snapshot_json(void) {
  atrium_lock_eval_t lock = atrium_node_evaluate_lock(&g_oven);
  const char *mode_id = atrium_node_current_mode_id(&g_oven);
  uint32_t power_w = atrium_node_current_power_w(&g_oven);
  uint32_t total_w = atrium_bus_total_power_w(&g_bus);
  bool is_on = strcmp(mode_id, "idle") != 0 && power_w > g_oven.manifest->standby_power_w;
  printf("{\"id\":\"%s\",\"uri\":\"%s\",\"name\":\"Sample Oven\",\"shortName\":\"Sample Oven\","
         "\"tier\":1,\"room\":\"kitchen\",\"category\":\"%s\",\"implementationMode\":\"native_sdk\","
         "\"modeId\":\"%s\",\"modeLabel\":\"%s\",\"phase\":\"%s\",\"phaseIndex\":%u,\"phaseProgressPct\":0,"
         "\"currentPowerW\":%u,\"noiseDb\":0,\"remainingSec\":%u,\"remainingMin\":%u,\"totalDurationMin\":0,"
         "\"modifiable\":%s,\"cancellable\":%s,\"prepReady\":%s,\"requiresPrep\":true,"
         "\"isOn\":%s,\"sensors\":{},\"totalPowerW\":%u",
         g_oven.manifest->id,
         g_oven.manifest->uri,
         g_oven.manifest->category,
         mode_id,
         mode_id,
         atrium_node_current_phase(&g_oven),
         (unsigned int)g_oven.phase_index,
         (unsigned int)power_w,
         (unsigned int)g_oven.total_remaining_sec,
         (unsigned int)atrium_node_remaining_min(&g_oven),
         lock.modifiable ? "true" : "false",
         lock.cancellable ? "true" : "false",
         g_oven.prep_ready ? "true" : "false",
         is_on ? "true" : "false",
         (unsigned int)total_w);
  if (lock.lock_code != NULL) {
    printf(",\"lockCode\":\"%s\"", lock.lock_code);
  }
  printf("}\n");
  fflush(stdout);
}

static void emit_or_fail(atrium_json_status_t st, const char *buf) {
  if (st != ATRIUM_JSON_OK) {
    fprintf(stderr, "JSON serialization error (%d)\n", (int)st);
    exit(2);
  }
  printf("%s\n", buf);
}

int main(void) {
  char line[512];
  char pkt_buf[1024];
  char pkt_id[32];

  (void)atrium_bus_init(&g_bus, 3000U, 3000U, ATRIUM_BUDGET_STATIC_CONTRACT);
  (void)atrium_node_init(&g_oven, &OVEN_MANIFEST);
  (void)atrium_bus_register_node(&g_bus, &g_oven);

  while (fgets(line, sizeof(line), stdin) != NULL) {
    size_t len = strlen(line);
    while (len > 0U && (line[len - 1U] == '\n' || line[len - 1U] == '\r')) {
      line[--len] = '\0';
    }
    if (len == 0U) {
      continue;
    }

    char cmd[32];
    if (sscanf(line, "%31s", cmd) != 1) {
      continue;
    }

    if (strcmp(cmd, "QUIT") == 0) {
      break;
    }
    if (strcmp(cmd, "MANIFEST") == 0) {
      printf("%s\n", TARGET_MANIFEST_JSON);
      fflush(stdout);
      continue;
    }
    if (strcmp(cmd, "SNAPSHOT") == 0) {
      print_snapshot_json();
      continue;
    }
    if (strcmp(cmd, "RESET") == 0) {
      unsigned int hard_w = 3000U;
      unsigned int avail_w = 3000U;
      unsigned int bg_w = 0U;
      unsigned int sim_sec = 0U;
      if (sscanf(line, "%31s %u %u %u %u", cmd, &hard_w, &avail_w, &bg_w, &sim_sec) == 5) {
        (void)sim_sec;
        (void)atrium_bus_init(&g_bus, hard_w, avail_w, ATRIUM_BUDGET_STATIC_CONTRACT);
        (void)atrium_node_init(&g_oven, &OVEN_MANIFEST);
        (void)atrium_bus_register_node(&g_bus, &g_oven);
        if (bg_w > 0U) {
          g_bg_phase[0].power_w = bg_w;
          g_bg_mode[0].power_w = bg_w;
          g_bg_manifest.max_rated_power_w = bg_w;
          (void)atrium_node_init(&g_bg, &g_bg_manifest);
          (void)atrium_bus_register_node(&g_bus, &g_bg);
        }
        printf("OK\n");
      } else {
        printf("ERR\n");
      }
      fflush(stdout);
      continue;
    }
    if (strcmp(cmd, "FORCE") == 0) {
      char mode_id[64];
      char phase[64];
      int prep = 0;
      if (sscanf(line, "%31s %63s %63s %d", cmd, mode_id, phase, &prep) == 4) {
        const char *phase_arg = strcmp(phase, "-") == 0 ? NULL : phase;
        bool ok = atrium_node_force_state(&g_oven, mode_id, phase_arg, true, prep != 0);
        printf("%s\n", ok ? "OK" : "ERR");
      } else {
        printf("ERR\n");
      }
      fflush(stdout);
      continue;
    }
    if (strcmp(cmd, "MARK_PREP") == 0) {
      int prep = 0;
      if (sscanf(line, "%31s %d", cmd, &prep) == 2) {
        atrium_node_mark_prep_ready(&g_oven, prep != 0);
        printf("OK\n");
      } else {
        printf("ERR\n");
      }
      fflush(stdout);
      continue;
    }
    if (strcmp(cmd, "DISPATCH") == 0) {
      char mode_id[64];
      unsigned int sim_sec = 0U;
      int bypass = 0;
      if (sscanf(line, "%31s %63s %u %d", cmd, mode_id, &sim_sec, &bypass) == 4) {
        atrium_dispatch_result_t res = atrium_bus_dispatch(&g_bus, g_oven.manifest->id, mode_id, bypass != 0);
        printf("{\"status\":\"%s\"", atrium_status_str(res.status));
        if (res.rejection_code != ATRIUM_REJECT_NONE) {
          printf(",\"rejectionCode\":\"%s\"", atrium_reject_code_str(res.rejection_code));
        }
        if (res.lock_code != NULL) {
          printf(",\"lockCode\":\"%s\"", res.lock_code);
        }
        printf(",\"excessW\":%u,\"totalPowerW\":%u,\"packetCount\":2}\n",
               (unsigned int)res.excess_w,
               (unsigned int)atrium_bus_total_power_w(&g_bus));

        next_pkt_id(pkt_id, sizeof(pkt_id));
        emit_or_fail(
            atrium_json_write_command_packet(
                pkt_buf, sizeof(pkt_buf), pkt_id, sim_sec,
                g_oven.manifest->id, g_oven.manifest->uri, mode_id, "Conformance bridge", NULL),
            pkt_buf);

        next_pkt_id(pkt_id, sizeof(pkt_id));
        if (res.status == ATRIUM_STATUS_HOLD) {
          uint8_t mode_idx = 0U;
          uint32_t req_w = 0U;
          if (atrium_node_find_mode(&g_oven, mode_id, &mode_idx)) {
            req_w = atrium_node_mode_initial_power_w(&g_oven.manifest->modes[mode_idx]);
          }
          emit_or_fail(
              atrium_json_write_fast_gate_hold_packet(
                  pkt_buf, sizeof(pkt_buf), pkt_id, sim_sec, &g_oven, mode_id, req_w, &res, NULL),
              pkt_buf);
        } else {
          emit_or_fail(
              atrium_json_write_response_packet(
                  pkt_buf, sizeof(pkt_buf), pkt_id, sim_sec, &g_oven, &res.node_result, mode_id, NULL),
              pkt_buf);
        }
        print_snapshot_json();
      } else {
        printf("ERR\n");
        fflush(stdout);
      }
      continue;
    }
    if (strcmp(cmd, "SET_BUDGET") == 0) {
      unsigned int avail_w = 3000U;
      char src[64];
      unsigned int sim_sec = 0U;
      if (sscanf(line, "%31s %u %63s %u", cmd, &avail_w, src, &sim_sec) == 4) {
        atrium_budget_source_t source = parse_source(src);
        atrium_curtailment_report_t report = atrium_bus_set_power_budget(&g_bus, avail_w, source);
        uint8_t pkt_count = (uint8_t)(1U + report.curtailed_count);

        printf("{\"remainingOverBudgetW\":%u,\"totalPowerW\":%u,\"packetCount\":%u,\"curtailed\":[",
               (unsigned int)report.remaining_over_budget_w,
               (unsigned int)report.new_total_w,
               (unsigned int)pkt_count);
        for (uint8_t i = 0U; i < report.curtailed_count; ++i) {
          const atrium_curtailment_entry_t *e = &report.curtailed[i];
          printf("%s{\"applianceId\":\"%s\",\"priority\":%u,\"fromMode\":\"%s\",\"toMode\":\"%s\",\"freedW\":%u}",
                 i == 0U ? "" : ",",
                 e->appliance_id,
                 (unsigned int)e->priority,
                 e->from_mode,
                 e->to_mode,
                 (unsigned int)e->freed_w);
        }
        printf("],\"skippedLocked\":[");
        for (uint8_t i = 0U; i < report.skipped_locked_count; ++i) {
          printf("%s\"%s\"", i == 0U ? "" : ",", report.skipped_locked[i]);
        }
        printf("]}\n");

        next_pkt_id(pkt_id, sizeof(pkt_id));
        emit_or_fail(
            atrium_json_write_budget_changed_packet(
                pkt_buf, sizeof(pkt_buf), pkt_id, sim_sec,
                report.previous_budget_w, report.available_power_budget_w,
                g_bus.breaker_hard_limit_w, source, NULL),
            pkt_buf);

        for (uint8_t i = 0U; i < report.curtailed_count; ++i) {
          next_pkt_id(pkt_id, sizeof(pkt_id));
          emit_or_fail(
              atrium_json_write_curtailment_packet(
                  pkt_buf, sizeof(pkt_buf), pkt_id, sim_sec,
                  &report.curtailed[i], report.available_power_budget_w, report.new_total_w, NULL),
              pkt_buf);
        }
        print_snapshot_json();
      } else {
        printf("ERR\n");
        fflush(stdout);
      }
      continue;
    }

    printf("ERR unknown_cmd\n");
    fflush(stdout);
  }
  return 0;
}
