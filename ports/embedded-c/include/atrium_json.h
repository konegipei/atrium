// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

#ifndef ATRIUM_JSON_H
#define ATRIUM_JSON_H

#include "atrium_fast_gate.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
  ATRIUM_JSON_OK = 0,
  ATRIUM_JSON_ERR_INVALID_ARG = -1,
  ATRIUM_JSON_ERR_TRUNCATED = -2
} atrium_json_status_t;

atrium_json_status_t atrium_json_format_sim_time(
    uint32_t sim_time_sec,
    char *buf,
    size_t cap);

atrium_json_status_t atrium_json_escape_string(
    const char *src,
    char *dst,
    size_t dst_cap,
    size_t *out_len);

atrium_json_status_t atrium_json_write_command_packet(
    char *buf,
    size_t cap,
    const char *pkt_id,
    uint32_t sim_time_sec,
    const char *appliance_id,
    const char *receiver_uri,
    const char *command_mode,
    const char *reason,
    size_t *out_len);

atrium_json_status_t atrium_json_write_response_packet(
    char *buf,
    size_t cap,
    const char *pkt_id,
    uint32_t sim_time_sec,
    const atrium_node_t *node,
    const atrium_node_cmd_result_t *res,
    const char *requested_mode,
    size_t *out_len);

atrium_json_status_t atrium_json_write_fast_gate_hold_packet(
    char *buf,
    size_t cap,
    const char *pkt_id,
    uint32_t sim_time_sec,
    const atrium_node_t *node,
    const char *requested_mode,
    uint32_t requested_power_w,
    const atrium_dispatch_result_t *res,
    size_t *out_len);

atrium_json_status_t atrium_json_write_curtailment_packet(
    char *buf,
    size_t cap,
    const char *pkt_id,
    uint32_t sim_time_sec,
    const atrium_curtailment_entry_t *entry,
    uint32_t available_power_budget_w,
    uint32_t new_total_w,
    size_t *out_len);

atrium_json_status_t atrium_json_write_budget_changed_packet(
    char *buf,
    size_t cap,
    const char *pkt_id,
    uint32_t sim_time_sec,
    uint32_t previous_budget_w,
    uint32_t available_power_budget_w,
    uint32_t breaker_hard_limit_w,
    atrium_budget_source_t source,
    size_t *out_len);

#ifdef __cplusplus
}
#endif

#endif /* ATRIUM_JSON_H */
