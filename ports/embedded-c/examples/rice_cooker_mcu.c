// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

#include "atrium_json.h"

#include <stdio.h>

static const atrium_phase_spec_t RICE_NORMAL_PHASES[] = {
    {"soaking", 18U, 20U, true, true, NULL},
    {"boiling", 18U, 1210U, false, false, "PRESSURIZED_VESSEL_LOCK"},
    {"steaming", 12U, 180U, false, false, "THERMAL_QUALITY_LOCK"},
};

static const atrium_phase_spec_t RICE_WARM_PHASES[] = {
    {"warming", 0U, 13U, true, true, NULL},
};

static const atrium_mode_spec_t RICE_MODES[] = {
    {"idle", "Idle", 0U, 0U, NULL, 0U, NULL, true},
    {"normal", "Standard Cook", 1210U, 48U, RICE_NORMAL_PHASES, 3U, "keep_warm", false},
    {"keep_warm", "Keep Warm", 13U, 0U, RICE_WARM_PHASES, 1U, NULL, true},
};

static const char *const RICE_LOCK_PHASES[] = {"boiling", "steaming"};
static const atrium_lock_rule_t RICE_LOCKS[] = {
    {NULL, RICE_LOCK_PHASES, 2U, "Inner vessel pressurized or steaming."},
};

static const atrium_manifest_t RICE_MANIFEST = {
    "rice-cooker-01",
    "sdk://appliance/rice-cooker-01",
    "Rice Cooker",
    "pressure_ih_rice_cooker",
    1U,
    1210U,
    8U,
    true,
    true,
    90U,
    "idle",
    "idle",
    RICE_MODES,
    3U,
    RICE_LOCKS,
    1U,
};

static const atrium_mode_spec_t DOCK_MODES[] = {
    {"idle", "Standby", 2U, 0U, NULL, 0U, NULL, false},
    {"trickle_charge", "Trickle Charge", 300U, 0U, NULL, 0U, NULL, false},
    {"fast_charge", "Fast Charge", 1200U, 0U, NULL, 0U, NULL, false},
};

static const atrium_manifest_t DOCK_MANIFEST = {
    "butler-dock-01",
    "sdk://appliance/butler-dock-01",
    "Dock",
    "robot_charging_dock",
    2U,
    1800U,
    5U,
    false,
    true,
    10U,
    "trickle_charge",
    "idle",
    DOCK_MODES,
    3U,
    NULL,
    0U,
};

int main(void) {
  atrium_bus_t bus;
  atrium_node_t rice;
  atrium_node_t dock;

  if (!atrium_bus_init(&bus, 3000U, 3000U, ATRIUM_BUDGET_STATIC_CONTRACT) ||
      !atrium_node_init(&rice, &RICE_MANIFEST) ||
      !atrium_node_init(&dock, &DOCK_MANIFEST) ||
      !atrium_bus_register_node(&bus, &rice) ||
      !atrium_bus_register_node(&bus, &dock)) {
    fprintf(stderr, "Initialization failed.\n");
    return 1;
  }

  printf("Atrium Embedded C11 Reference Example\n");
  printf("sizeof(atrium_manifest_t) = %lu bytes\n", (unsigned long)sizeof(atrium_manifest_t));
  printf("sizeof(atrium_node_t)     = %lu bytes\n", (unsigned long)sizeof(atrium_node_t));
  printf("sizeof(atrium_bus_t)      = %lu bytes\n", (unsigned long)sizeof(atrium_bus_t));

  /* 1. PREP_REQUIRED before robot loads inner pot */
  atrium_dispatch_result_t r1 = atrium_bus_dispatch(&bus, "rice-cooker-01", "normal", false);
  printf("Unloaded start -> %s (%s)\n", atrium_status_str(r1.status), atrium_reject_code_str(r1.rejection_code));

  /* 2. Prep complete, start cooking, start dock fast charge */
  atrium_node_mark_prep_ready(&rice, true);
  (void)atrium_bus_dispatch(&bus, "rice-cooker-01", "normal", false);
  (void)atrium_bus_dispatch(&bus, "butler-dock-01", "fast_charge", false);

  /* 3. Advance 18 min into boiling lock */
  atrium_bus_tick_result_t evts[4];
  (void)atrium_bus_tick_all(&bus, 18U * 60U, evts, 4U);

  /* 4. Attempt cancel during pressurized boil -> NACK: PHYSICAL_LOCK */
  atrium_dispatch_result_t r2 = atrium_bus_dispatch(&bus, "rice-cooker-01", "idle", false);
  printf("Cancel boiling -> %s (%s / %s)\n",
         atrium_status_str(r2.status),
         atrium_reject_code_str(r2.rejection_code),
         r2.lock_code != NULL ? r2.lock_code : "NONE");

  /* 5. Budget drop to 1800W -> dock curtails to trickle_charge, rice stays locked */
  atrium_curtailment_report_t report = atrium_bus_set_power_budget(&bus, 1800U, ATRIUM_BUDGET_DEMAND_RESPONSE);
  printf("Budget drop 1800W -> curtailed=%u skipped_locked=%u total=%uW\n",
         (unsigned int)report.curtailed_count,
         (unsigned int)report.skipped_locked_count,
         (unsigned int)report.new_total_w);

  char json_buf[512];
  size_t out_len = 0U;
  if (report.curtailed_count > 0U &&
      atrium_json_write_curtailment_packet(
          json_buf, sizeof(json_buf), "pkt-ex-1", 18U * 3600U,
          &report.curtailed[0], report.available_power_budget_w, report.new_total_w, &out_len) == ATRIUM_JSON_OK) {
    printf("Sample JSON (%luB): %s\n", (unsigned long)out_len, json_buf);
  }
  return 0;
}
