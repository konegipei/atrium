// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

#include "atrium_json.h"

#include <stdio.h>
#include <string.h>

static int g_failures = 0;
static int g_checks = 0;

#define EXPECT(cond, msg)                                                      \
  do {                                                                         \
    g_checks++;                                                                \
    if (!(cond)) {                                                             \
      fprintf(stderr, "FAIL (%s:%d): %s\n", __FILE__, __LINE__, (msg));        \
      g_failures++;                                                            \
    }                                                                          \
  } while (0)

static const atrium_phase_spec_t RICE_NORMAL_PHASES[] = {
    {"soaking", 2U, 20U, true, true, NULL},
    {"boiling", 3U, 1200U, false, false, "PRESSURIZED_VESSEL_LOCK"},
    {"steaming", 2U, 180U, false, false, "THERMAL_QUALITY_LOCK"},
};

static const atrium_phase_spec_t RICE_WARM_PHASES[] = {
    {"warming", 0U, 13U, true, true, NULL},
};

static const atrium_mode_spec_t RICE_MODES[] = {
    {"idle", "Idle", 0U, 0U, NULL, 0U, NULL, true},
    {"normal", "Cook", 1200U, 7U, RICE_NORMAL_PHASES, 3U, "keep_warm", false},
    {"keep_warm", "Warm", 13U, 0U, RICE_WARM_PHASES, 1U, NULL, true},
};

static const char *const RICE_LOCK_PHASES[] = {"boiling", "steaming"};
static const atrium_lock_rule_t RICE_LOCKS[] = {
    {NULL, RICE_LOCK_PHASES, 2U, "Pressurized vessel lock."},
};

static const atrium_manifest_t RICE_MANIFEST = {
    "rice-cooker-01", "sdk://appliance/rice-cooker-01", "Rice", "pressure_ih_rice_cooker",
    1U, 1200U, 8U, true, true, 90U, "idle", "idle", RICE_MODES, 3U, RICE_LOCKS, 1U,
};

static const atrium_mode_spec_t DOCK_MODES[] = {
    {"idle", "Idle", 2U, 0U, NULL, 0U, NULL, false},
    {"trickle_charge", "Trickle", 300U, 0U, NULL, 0U, NULL, false},
    {"fast_charge", "Fast", 1200U, 0U, NULL, 0U, NULL, false},
};

static const atrium_manifest_t DOCK_MANIFEST = {
    "butler-dock-01", "sdk://appliance/butler-dock-01", "Dock", "robot_charging_dock",
    2U, 1200U, 5U, false, true, 10U, "trickle_charge", "idle", DOCK_MODES, 3U, NULL, 0U,
};

static const atrium_mode_spec_t TV_MODES[] = {
    {"idle", "Off", 0U, 0U, NULL, 0U, NULL, false},
    {"on", "On", 600U, 0U, NULL, 0U, NULL, false},
};

static const atrium_manifest_t TV_MANIFEST = {
    "tv-01", "sdk://appliance/tv-01", "TV", "smart_oled_tv",
    0U, 600U, 6U, false, true, 15U, "idle", "idle", TV_MODES, 2U, NULL, 0U,
};

static const atrium_mode_spec_t OVEN_MODES[] = {
    {"idle", "Idle", 0U, 0U, NULL, 0U, NULL, true},
    {"high", "High", 1201U, 3U, NULL, 0U, "idle", false},
    {"exact", "Exact", 1200U, 3U, NULL, 0U, "idle", false},
};

static const atrium_manifest_t OVEN_MANIFEST = {
    "oven-01", "sdk://appliance/oven-01", "Oven", "steam_convection_microwave_oven",
    0U, 1201U, 7U, true, true, 40U, "idle", "idle", OVEN_MODES, 3U, NULL, 0U,
};

static void test_guards_and_boundaries(void) {
  atrium_bus_t bus;
  atrium_node_t rice, dock, oven, tv;

  EXPECT(atrium_bus_init(&bus, 3000U, 2400U, ATRIUM_BUDGET_STATIC_CONTRACT), "bus init");
  EXPECT(atrium_node_init(&rice, &RICE_MANIFEST), "rice init");
  EXPECT(atrium_node_init(&dock, &DOCK_MANIFEST), "dock init");
  EXPECT(atrium_node_init(&oven, &OVEN_MANIFEST), "oven init");
  EXPECT(atrium_node_init(&tv, &TV_MANIFEST), "tv init");
  EXPECT(atrium_bus_register_node(&bus, &rice), "reg rice");
  EXPECT(atrium_bus_register_node(&bus, &dock), "reg dock");
  EXPECT(atrium_bus_register_node(&bus, &oven), "reg oven");
  EXPECT(atrium_bus_register_node(&bus, &tv), "reg tv");

  /* INVALID_MODE leaves state untouched */
  atrium_dispatch_result_t bad = atrium_bus_dispatch(&bus, "oven-01", "nope", false);
  EXPECT(bad.status == ATRIUM_STATUS_NACK, "invalid mode NACK");
  EXPECT(bad.rejection_code == ATRIUM_REJECT_INVALID_MODE, "invalid mode code");
  EXPECT(strcmp(atrium_node_current_mode_id(&oven), "idle") == 0, "state unchanged");

  /* PREP_REQUIRED rejects active mode, exempts idle, accepts after prep */
  atrium_dispatch_result_t prep_nack = atrium_bus_dispatch(&bus, "oven-01", "exact", false);
  EXPECT(prep_nack.status == ATRIUM_STATUS_NACK, "prep NACK");
  EXPECT(prep_nack.rejection_code == ATRIUM_REJECT_PREP_REQUIRED, "prep code");
  atrium_dispatch_result_t idle_ok = atrium_bus_dispatch(&bus, "oven-01", "idle", false);
  EXPECT(idle_ok.status == ATRIUM_STATUS_ACK, "idle exempt from prep");
  atrium_node_mark_prep_ready(&oven, true);

  /* Fast Gate exact boundary: 1200 + 1200 == 2400 -> ACK; 1200 + 1201 == 2401 -> HOLD */
  atrium_dispatch_result_t dock_ok = atrium_bus_dispatch(&bus, "dock", "fast_charge", false);
  EXPECT(dock_ok.status == ATRIUM_STATUS_NACK, "unknown node NACK");
  dock_ok = atrium_bus_dispatch(&bus, "butler-dock-01", "fast_charge", false);
  EXPECT(dock_ok.status == ATRIUM_STATUS_ACK, "dock fast_charge ACK");

  atrium_dispatch_result_t exact_ok = atrium_bus_dispatch(&bus, "oven-01", "exact", false);
  EXPECT(exact_ok.status == ATRIUM_STATUS_ACK, "exact == budget ACK");
  EXPECT(atrium_bus_total_power_w(&bus) == 2400U, "total == 2400W");

  (void)atrium_bus_dispatch(&bus, "oven-01", "idle", true);
  atrium_node_mark_prep_ready(&oven, true);
  atrium_dispatch_result_t over_hold = atrium_bus_dispatch(&bus, "oven-01", "high", false);
  EXPECT(over_hold.status == ATRIUM_STATUS_HOLD, "budget + 1 HOLD");
  EXPECT(over_hold.rejection_code == ATRIUM_REJECT_HOLD_FOR_BUDGET, "hold code");
  EXPECT(over_hold.excess_w == 1U, "excess_w == 1");
  EXPECT(atrium_bus_total_power_w(&bus) == 1200U, "total unchanged after HOLD");
}

static void test_lock_curtailment_and_tick(void) {
  atrium_bus_t bus;
  atrium_node_t rice, dock, tv;
  atrium_bus_tick_result_t evts[8];

  EXPECT(atrium_bus_init(&bus, 3500U, 3000U, ATRIUM_BUDGET_STATIC_CONTRACT), "bus init");
  EXPECT(atrium_node_init(&rice, &RICE_MANIFEST), "rice init");
  EXPECT(atrium_node_init(&dock, &DOCK_MANIFEST), "dock init");
  EXPECT(atrium_node_init(&tv, &TV_MANIFEST), "tv init");
  (void)atrium_bus_register_node(&bus, &rice);
  (void)atrium_bus_register_node(&bus, &dock);
  (void)atrium_bus_register_node(&bus, &tv);

  atrium_node_mark_prep_ready(&rice, true);
  EXPECT(atrium_bus_dispatch(&bus, "rice-cooker-01", "normal", false).status == ATRIUM_STATUS_ACK, "rice start");
  EXPECT(atrium_bus_dispatch(&bus, "butler-dock-01", "fast_charge", false).status == ATRIUM_STATUS_ACK, "dock start");
  EXPECT(atrium_bus_dispatch(&bus, "tv-01", "on", false).status == ATRIUM_STATUS_ACK, "tv start");

  /* Advance 2 min -> rice enters boiling (1200W) while dock (1200W) + tv (600W) = 3000W exact */
  uint8_t n = atrium_bus_tick_all(&bus, 120U, evts, 8U);
  EXPECT(n >= 1U, "tick emitted phase event");
  EXPECT(strcmp(atrium_node_current_phase(&rice), "boiling") == 0, "rice boiling");
  EXPECT(atrium_bus_total_power_w(&bus) == 3000U, "total 3000W exact");

  /* PHYSICAL_LOCK blocks cancel */
  atrium_dispatch_result_t lock_nack = atrium_bus_dispatch(&bus, "rice-cooker-01", "idle", false);
  EXPECT(lock_nack.status == ATRIUM_STATUS_NACK, "lock NACK");
  EXPECT(lock_nack.rejection_code == ATRIUM_REJECT_PHYSICAL_LOCK, "lock code");
  EXPECT(strcmp(lock_nack.lock_code, "PRESSURIZED_VESSEL_LOCK") == 0, "vessel lock code");

  /* Drop budget to 1200W: dock (p=10) -> trickle -> idle; tv (p=15) -> idle; rice stays locked */
  atrium_curtailment_report_t report = atrium_bus_set_power_budget(&bus, 1200U, ATRIUM_BUDGET_DEMAND_RESPONSE);
  EXPECT(report.skipped_locked_count == 1U, "rice skipped locked");
  EXPECT(strcmp(report.skipped_locked[0], "rice-cooker-01") == 0, "skipped rice id");
  EXPECT(strcmp(atrium_node_current_phase(&rice), "boiling") == 0, "rice still boiling");
  EXPECT(report.curtailed_count >= 2U, "two-pass curtailment executed");
  EXPECT(strcmp(report.curtailed[0].appliance_id, "butler-dock-01") == 0, "lowest priority curtailed first");
  EXPECT(strcmp(atrium_node_current_mode_id(&dock), "idle") == 0, "pass 2 dropped dock to idle");
  EXPECT(strcmp(atrium_node_current_mode_id(&tv), "idle") == 0, "tv dropped to idle");
  EXPECT(report.new_total_w <= 1202U, "remaining power bounded (locked + idle standby)");

  /* Phase completion transitions to keep_warm and resets prep_ready */
  (void)atrium_bus_tick_all(&bus, 180U, evts, 8U);
  EXPECT(strcmp(atrium_node_current_phase(&rice), "steaming") == 0, "rice steaming");
  (void)atrium_bus_tick_all(&bus, 120U, evts, 8U);
  EXPECT(strcmp(atrium_node_current_mode_id(&rice), "keep_warm") == 0, "post_transition_mode keep_warm");
  EXPECT(!rice.prep_ready, "prep_ready reset after completion");
}

static void test_phase_jump_fast_gate_hold(void) {
  atrium_bus_t bus;
  atrium_node_t rice, dock;
  atrium_bus_tick_result_t evts[4];

  EXPECT(atrium_bus_init(&bus, 2000U, 1500U, ATRIUM_BUDGET_STATIC_CONTRACT), "bus init");
  EXPECT(atrium_node_init(&rice, &RICE_MANIFEST), "rice init");
  EXPECT(atrium_node_init(&dock, &DOCK_MANIFEST), "dock init");
  (void)atrium_bus_register_node(&bus, &rice);
  (void)atrium_bus_register_node(&bus, &dock);

  atrium_node_mark_prep_ready(&rice, true);
  EXPECT(atrium_bus_dispatch(&bus, "rice-cooker-01", "normal", false).status == ATRIUM_STATUS_ACK, "rice soak");
  EXPECT(atrium_bus_dispatch(&bus, "butler-dock-01", "fast_charge", false).status == ATRIUM_STATUS_ACK, "dock fast");

  /* Advance 2 min: rice wants boiling (1200W); dock (p=10 < 90) curtails to trickle (300W) -> 1500W exact! */
  uint8_t n = atrium_bus_tick_all(&bus, 120U, evts, 4U);
  EXPECT(n >= 1U, "tick emitted");
  EXPECT(strcmp(atrium_node_current_mode_id(&dock), "trickle_charge") == 0, "dock curtailed for phase");
  EXPECT(strcmp(atrium_node_current_phase(&rice), "boiling") == 0, "rice allowed boiling");
  EXPECT(atrium_bus_total_power_w(&bus) == 1500U, "exact budget 1500W");

  /* Second scenario: budget too tight even after curtailment -> PHASE_HELD */
  (void)atrium_bus_init(&bus, 2000U, 1000U, ATRIUM_BUDGET_STATIC_CONTRACT);
  (void)atrium_node_init(&rice, &RICE_MANIFEST);
  (void)atrium_bus_register_node(&bus, &rice);
  atrium_node_mark_prep_ready(&rice, true);
  (void)atrium_bus_dispatch(&bus, "rice-cooker-01", "normal", false);
  n = atrium_bus_tick_all(&bus, 120U, evts, 4U);
  EXPECT(n == 1U && evts[0].event.type == ATRIUM_TICK_EVENT_PHASE_HELD, "phase held when over budget");
  EXPECT(strcmp(atrium_node_current_phase(&rice), "soaking") == 0, "stayed in soaking");

  /* Raise budget -> held transition resumes cleanly */
  (void)atrium_bus_set_power_budget(&bus, 1500U, ATRIUM_BUDGET_STATIC_CONTRACT);
  n = atrium_bus_tick_all(&bus, 10U, evts, 4U);
  EXPECT(n == 1U && evts[0].event.type == ATRIUM_TICK_EVENT_PHASE_CHANGED, "held phase resumed");
  EXPECT(strcmp(atrium_node_current_phase(&rice), "boiling") == 0, "entered boiling after headroom");
}

static void test_json_escape_and_truncation(void) {
  char buf[64];
  size_t out_len = 0U;

  atrium_json_status_t st = atrium_json_escape_string("a\"b\\c\nd\te\x01", buf, sizeof(buf), &out_len);
  EXPECT(st == ATRIUM_JSON_OK, "escape OK");
  EXPECT(strcmp(buf, "a\\\"b\\\\c\\nd\\te\\u0001") == 0, "escaped quotes, backslash, ws, ctrl");
  EXPECT(out_len == strlen(buf), "out_len matches strlen");

  /* Truncation detection: buffer too small for escaped string */
  char tiny[8];
  st = atrium_json_escape_string("hello\"world", tiny, sizeof(tiny), &out_len);
  EXPECT(st == ATRIUM_JSON_ERR_TRUNCATED, "escape detects truncation");

  /* Truncation detection on packet serializer */
  char small_pkt[40];
  st = atrium_json_write_budget_changed_packet(
      small_pkt, sizeof(small_pkt), "pkt-1", 64800U, 3000U, 1800U, 3000U,
      ATRIUM_BUDGET_DEMAND_RESPONSE, &out_len);
  EXPECT(st == ATRIUM_JSON_ERR_TRUNCATED, "packet serializer detects truncation");

  /* Full-size packet succeeds cleanly */
  char full_pkt[512];
  st = atrium_json_write_budget_changed_packet(
      full_pkt, sizeof(full_pkt), "pkt-1", 64800U, 3000U, 1800U, 3000U,
      ATRIUM_BUDGET_DEMAND_RESPONSE, &out_len);
  EXPECT(st == ATRIUM_JSON_OK, "packet serializer succeeds");
  EXPECT(strstr(full_pkt, "\"packet_type\":\"STATE_BROADCAST\"") != NULL, "contains packet_type");
}

int main(void) {
  test_guards_and_boundaries();
  test_lock_curtailment_and_tick();
  test_phase_jump_fast_gate_hold();
  test_json_escape_and_truncation();

  printf("Embedded C11 tests: %d checks, %d failed\n", g_checks, g_failures);
  return g_failures == 0 ? 0 : 1;
}
