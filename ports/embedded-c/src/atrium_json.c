// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

#include "atrium_json.h"

#include <stdarg.h>
#include <stdio.h>

typedef struct {
  char *buf;
  size_t cap;
  size_t len;
  atrium_json_status_t err;
} json_writer_t;

static void jw_init(json_writer_t *w, char *buf, size_t cap) {
  w->buf = buf;
  w->cap = cap;
  w->len = 0U;
  if (buf == NULL || cap == 0U) {
    w->err = ATRIUM_JSON_ERR_INVALID_ARG;
    return;
  }
  w->err = ATRIUM_JSON_OK;
  w->buf[0] = '\0';
}

static void jw_char(json_writer_t *w, char ch) {
  if (w->err != ATRIUM_JSON_OK) {
    return;
  }
  if (w->len + 1U >= w->cap) {
    w->err = ATRIUM_JSON_ERR_TRUNCATED;
    return;
  }
  w->buf[w->len++] = ch;
  w->buf[w->len] = '\0';
}

static void jw_printf(json_writer_t *w, const char *fmt, ...) {
  if (w->err != ATRIUM_JSON_OK) {
    return;
  }
  if (w->len >= w->cap) {
    w->err = ATRIUM_JSON_ERR_TRUNCATED;
    return;
  }
  size_t remaining = w->cap - w->len;
  va_list ap;
  va_start(ap, fmt);
  int n = vsnprintf(w->buf + w->len, remaining, fmt, ap);
  va_end(ap);

  if (n < 0 || (size_t)n >= remaining) {
    w->err = ATRIUM_JSON_ERR_TRUNCATED;
    return;
  }
  w->len += (size_t)n;
}

static void jw_escaped_str(json_writer_t *w, const char *src) {
  if (w->err != ATRIUM_JSON_OK) {
    return;
  }
  if (src == NULL) {
    src = "";
  }
  const unsigned char *p = (const unsigned char *)src;
  while (*p != '\0') {
    unsigned char c = *p++;
    switch (c) {
      case '"':
        jw_printf(w, "\\\"");
        break;
      case '\\':
        jw_printf(w, "\\\\");
        break;
      case '\b':
        jw_printf(w, "\\b");
        break;
      case '\f':
        jw_printf(w, "\\f");
        break;
      case '\n':
        jw_printf(w, "\\n");
        break;
      case '\r':
        jw_printf(w, "\\r");
        break;
      case '\t':
        jw_printf(w, "\\t");
        break;
      default:
        if (c < 0x20U) {
          jw_printf(w, "\\u%04x", (unsigned int)c);
        } else {
          jw_char(w, (char)c);
        }
        break;
    }
    if (w->err != ATRIUM_JSON_OK) {
      return;
    }
  }
}

static void jw_quoted(json_writer_t *w, const char *src) {
  jw_char(w, '"');
  jw_escaped_str(w, src);
  jw_char(w, '"');
}

static atrium_json_status_t jw_finish(const json_writer_t *w, size_t *out_len) {
  if (w->err != ATRIUM_JSON_OK) {
    return w->err;
  }
  if (out_len != NULL) {
    *out_len = w->len;
  }
  return ATRIUM_JSON_OK;
}

atrium_json_status_t atrium_json_format_sim_time(
    uint32_t sim_time_sec,
    char *buf,
    size_t cap) {
  if (buf == NULL || cap < 9U) {
    return buf == NULL ? ATRIUM_JSON_ERR_INVALID_ARG : ATRIUM_JSON_ERR_TRUNCATED;
  }
  uint32_t total = sim_time_sec % 86400U;
  uint32_t hh = total / 3600U;
  uint32_t mm = (total % 3600U) / 60U;
  uint32_t ss = total % 60U;
  int n = snprintf(buf, cap, "%02u:%02u:%02u", (unsigned int)hh, (unsigned int)mm, (unsigned int)ss);
  if (n < 0 || (size_t)n >= cap) {
    return ATRIUM_JSON_ERR_TRUNCATED;
  }
  return ATRIUM_JSON_OK;
}

atrium_json_status_t atrium_json_escape_string(
    const char *src,
    char *dst,
    size_t dst_cap,
    size_t *out_len) {
  if (src == NULL || dst == NULL || dst_cap == 0U) {
    return ATRIUM_JSON_ERR_INVALID_ARG;
  }
  json_writer_t w;
  jw_init(&w, dst, dst_cap);
  jw_escaped_str(&w, src);
  return jw_finish(&w, out_len);
}

atrium_json_status_t atrium_json_write_command_packet(
    char *buf,
    size_t cap,
    const char *pkt_id,
    uint32_t sim_time_sec,
    const char *appliance_id,
    const char *receiver_uri,
    const char *command_mode,
    const char *reason,
    size_t *out_len) {
  if (buf == NULL || pkt_id == NULL || appliance_id == NULL ||
      receiver_uri == NULL || command_mode == NULL) {
    return ATRIUM_JSON_ERR_INVALID_ARG;
  }
  char sim_time[16];
  atrium_json_status_t ts = atrium_json_format_sim_time(sim_time_sec, sim_time, sizeof(sim_time));
  if (ts != ATRIUM_JSON_OK) {
    return ts;
  }

  json_writer_t w;
  jw_init(&w, buf, cap);
  jw_printf(&w, "{\"id\":");
  jw_quoted(&w, pkt_id);
  jw_printf(&w, ",\"tier\":\"system2\",\"latencyMs\":0,\"protocol\":\"%s\",\"simTimeSec\":%u,\"simTime\":\"%s\",\"timestamp\":%u,\"packet_type\":\"ORCHESTRATION_COMMAND\",\"sender\":\"agent://host/butler-robot\",\"receiver\":",
            ATRIUM_PROTOCOL_VERSION,
            (unsigned int)sim_time_sec,
            sim_time,
            (unsigned int)(sim_time_sec * 1000U));
  jw_quoted(&w, receiver_uri);
  jw_printf(&w, ",\"applianceId\":");
  jw_quoted(&w, appliance_id);
  jw_printf(&w, ",\"severity\":\"info\",\"summary\":\"command ");
  jw_escaped_str(&w, command_mode);
  jw_printf(&w, "\",\"payload\":{\"command_mode\":");
  jw_quoted(&w, command_mode);
  jw_printf(&w, ",\"reason\":");
  jw_quoted(&w, reason != NULL ? reason : "Command dispatch");
  jw_printf(&w, "}}");
  return jw_finish(&w, out_len);
}

atrium_json_status_t atrium_json_write_response_packet(
    char *buf,
    size_t cap,
    const char *pkt_id,
    uint32_t sim_time_sec,
    const atrium_node_t *node,
    const atrium_node_cmd_result_t *res,
    const char *requested_mode,
    size_t *out_len) {
  if (buf == NULL || pkt_id == NULL || node == NULL || node->manifest == NULL || res == NULL) {
    return ATRIUM_JSON_ERR_INVALID_ARG;
  }
  char sim_time[16];
  atrium_json_status_t ts = atrium_json_format_sim_time(sim_time_sec, sim_time, sizeof(sim_time));
  if (ts != ATRIUM_JSON_OK) {
    return ts;
  }

  const char *severity =
      res->status == ATRIUM_STATUS_ACK
          ? "success"
          : (res->reason == ATRIUM_REJECT_PHYSICAL_LOCK ? "danger" : "warning");

  json_writer_t w;
  jw_init(&w, buf, cap);
  jw_printf(&w, "{\"id\":");
  jw_quoted(&w, pkt_id);
  jw_printf(&w, ",\"tier\":\"system1\",\"latencyMs\":%u,\"protocol\":\"%s\",\"simTimeSec\":%u,\"simTime\":\"%s\",\"timestamp\":%u,\"packet_type\":\"SDK_RESPONSE\",\"sender\":",
            (unsigned int)node->manifest->edge_reflex_latency_ms,
            ATRIUM_PROTOCOL_VERSION,
            (unsigned int)sim_time_sec,
            sim_time,
            (unsigned int)(sim_time_sec * 1000U));
  jw_quoted(&w, node->manifest->uri);
  jw_printf(&w, ",\"receiver\":\"agent://host/butler-robot\",\"applianceId\":");
  jw_quoted(&w, node->manifest->id);
  jw_printf(&w, ",\"severity\":\"%s\",\"summary\":\"%s ", severity, atrium_status_str(res->status));
  if (res->status == ATRIUM_STATUS_ACK) {
    jw_escaped_str(&w, res->applied_mode != NULL ? res->applied_mode : "");
    jw_printf(&w, "\",\"payload\":{\"status\":\"ACK\",\"applied_mode\":");
    jw_quoted(&w, res->applied_mode != NULL ? res->applied_mode : "");
    jw_printf(&w, ",\"phase\":");
    jw_quoted(&w, res->current_phase != NULL ? res->current_phase : "idle");
    jw_printf(&w, ",\"current_power_w\":%u,\"remaining_min\":%u}}",
              (unsigned int)res->current_power_w,
              (unsigned int)res->remaining_min);
  } else {
    const char *reason_str = atrium_reject_code_str(res->reason);
    jw_escaped_str(&w, reason_str);
    jw_printf(&w, "\",\"payload\":{\"status\":\"NACK\",\"reason\":\"%s\",\"requested_mode\":", reason_str);
    jw_quoted(&w, requested_mode != NULL ? requested_mode : "");
    if (res->lock_code != NULL) {
      jw_printf(&w, ",\"lock_code\":");
      jw_quoted(&w, res->lock_code);
    }
    jw_printf(&w, "}}");
  }
  return jw_finish(&w, out_len);
}

atrium_json_status_t atrium_json_write_fast_gate_hold_packet(
    char *buf,
    size_t cap,
    const char *pkt_id,
    uint32_t sim_time_sec,
    const atrium_node_t *node,
    const char *requested_mode,
    uint32_t requested_power_w,
    const atrium_dispatch_result_t *res,
    size_t *out_len) {
  if (buf == NULL || pkt_id == NULL || node == NULL || node->manifest == NULL || res == NULL) {
    return ATRIUM_JSON_ERR_INVALID_ARG;
  }
  char sim_time[16];
  atrium_json_status_t ts = atrium_json_format_sim_time(sim_time_sec, sim_time, sizeof(sim_time));
  if (ts != ATRIUM_JSON_OK) {
    return ts;
  }

  json_writer_t w;
  jw_init(&w, buf, cap);
  jw_printf(&w, "{\"id\":");
  jw_quoted(&w, pkt_id);
  jw_printf(&w, ",\"tier\":\"system1\",\"latencyMs\":%u,\"protocol\":\"%s\",\"simTimeSec\":%u,\"simTime\":\"%s\",\"timestamp\":%u,\"packet_type\":\"FAST_GATE_REFLEX\",\"sender\":",
            (unsigned int)node->manifest->edge_reflex_latency_ms,
            ATRIUM_PROTOCOL_VERSION,
            (unsigned int)sim_time_sec,
            sim_time,
            (unsigned int)(sim_time_sec * 1000U));
  jw_quoted(&w, node->manifest->uri);
  jw_printf(&w, ",\"receiver\":\"agent://host/butler-robot\",\"applianceId\":");
  jw_quoted(&w, node->manifest->id);
  jw_printf(&w, ",\"severity\":\"danger\",\"summary\":\"FAST_GATE_REFLEX HOLD_FOR_BUDGET\",\"payload\":{\"action\":\"HOLD_FOR_BUDGET\",\"latency_ms\":%u,\"requested_mode\":",
            (unsigned int)node->manifest->edge_reflex_latency_ms);
  jw_quoted(&w, requested_mode != NULL ? requested_mode : "");
  jw_printf(&w, ",\"requested_power_w\":%u,\"current_total_w\":%u,\"projected_total_w\":%u,\"available_power_budget_w\":%u,\"excess_w\":%u}}",
            (unsigned int)requested_power_w,
            (unsigned int)res->current_total_w,
            (unsigned int)res->projected_total_w,
            (unsigned int)res->available_power_budget_w,
            (unsigned int)res->excess_w);
  return jw_finish(&w, out_len);
}

atrium_json_status_t atrium_json_write_curtailment_packet(
    char *buf,
    size_t cap,
    const char *pkt_id,
    uint32_t sim_time_sec,
    const atrium_curtailment_entry_t *entry,
    uint32_t available_power_budget_w,
    uint32_t new_total_w,
    size_t *out_len) {
  if (buf == NULL || pkt_id == NULL || entry == NULL) {
    return ATRIUM_JSON_ERR_INVALID_ARG;
  }
  char sim_time[16];
  atrium_json_status_t ts = atrium_json_format_sim_time(sim_time_sec, sim_time, sizeof(sim_time));
  if (ts != ATRIUM_JSON_OK) {
    return ts;
  }

  json_writer_t w;
  jw_init(&w, buf, cap);
  jw_printf(&w, "{\"id\":");
  jw_quoted(&w, pkt_id);
  jw_printf(&w, ",\"tier\":\"system1\",\"latencyMs\":%u,\"protocol\":\"%s\",\"simTimeSec\":%u,\"simTime\":\"%s\",\"timestamp\":%u,\"packet_type\":\"FAST_GATE_REFLEX\",\"sender\":",
            (unsigned int)entry->latency_ms,
            ATRIUM_PROTOCOL_VERSION,
            (unsigned int)sim_time_sec,
            sim_time,
            (unsigned int)(sim_time_sec * 1000U));
  jw_quoted(&w, entry->appliance_uri);
  jw_printf(&w, ",\"receiver\":\"agent://host/butler-robot\",\"applianceId\":");
  jw_quoted(&w, entry->appliance_id);
  jw_printf(&w, ",\"severity\":\"warning\",\"summary\":\"BUDGET_DROP_CURTAILMENT\",\"payload\":{\"action\":\"BUDGET_DROP_CURTAILMENT\",\"event\":\"BUDGET_CURTAILED\",\"curtailment_priority\":%u,\"from_mode\":",
            (unsigned int)entry->priority);
  jw_quoted(&w, entry->from_mode);
  jw_printf(&w, ",\"to_mode\":");
  jw_quoted(&w, entry->to_mode);
  jw_printf(&w, ",\"freed_w\":%u,\"available_power_budget_w\":%u,\"new_total_w\":%u,\"latency_ms\":%u}}",
            (unsigned int)entry->freed_w,
            (unsigned int)available_power_budget_w,
            (unsigned int)new_total_w,
            (unsigned int)entry->latency_ms);
  return jw_finish(&w, out_len);
}

atrium_json_status_t atrium_json_write_budget_changed_packet(
    char *buf,
    size_t cap,
    const char *pkt_id,
    uint32_t sim_time_sec,
    uint32_t previous_budget_w,
    uint32_t available_power_budget_w,
    uint32_t breaker_hard_limit_w,
    atrium_budget_source_t source,
    size_t *out_len) {
  if (buf == NULL || pkt_id == NULL) {
    return ATRIUM_JSON_ERR_INVALID_ARG;
  }
  char sim_time[16];
  atrium_json_status_t ts = atrium_json_format_sim_time(sim_time_sec, sim_time, sizeof(sim_time));
  if (ts != ATRIUM_JSON_OK) {
    return ts;
  }

  const char *severity = available_power_budget_w < previous_budget_w ? "warning" : "info";
  json_writer_t w;
  jw_init(&w, buf, cap);
  jw_printf(&w, "{\"id\":");
  jw_quoted(&w, pkt_id);
  jw_printf(&w, ",\"tier\":\"system1\",\"latencyMs\":2,\"protocol\":\"%s\",\"simTimeSec\":%u,\"simTime\":\"%s\",\"timestamp\":%u,\"packet_type\":\"STATE_BROADCAST\",\"sender\":\"sensor://grid/breaker-panel\",\"receiver\":\"bus://atrium/broadcast\",\"severity\":\"%s\",\"summary\":\"Power budget changed\",\"payload\":{\"event\":\"BUDGET_CHANGED\",\"previous_budget_w\":%u,\"available_power_budget_w\":%u,\"breaker_hard_limit_w\":%u,\"source\":\"%s\"}}",
            ATRIUM_PROTOCOL_VERSION,
            (unsigned int)sim_time_sec,
            sim_time,
            (unsigned int)(sim_time_sec * 1000U),
            severity,
            (unsigned int)previous_budget_w,
            (unsigned int)available_power_budget_w,
            (unsigned int)breaker_hard_limit_w,
            atrium_budget_source_str(source));
  return jw_finish(&w, out_len);
}
