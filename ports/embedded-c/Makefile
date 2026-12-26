# SPDX-FileCopyrightText: 2026 The Atrium Authors
# SPDX-License-Identifier: Apache-2.0

CC ?= cc
AR ?= ar
CFLAGS := -std=c11 -Wall -Wextra -Werror -pedantic -O2 -Iinclude
BUILD_DIR := build

CORE_SRCS := src/atrium_node.c src/atrium_fast_gate.c src/atrium_json.c
CORE_OBJS := $(BUILD_DIR)/atrium_node.o $(BUILD_DIR)/atrium_fast_gate.o $(BUILD_DIR)/atrium_json.o
LIB := $(BUILD_DIR)/libatrium_s1.a

TEST_BIN := $(BUILD_DIR)/test_atrium_s1
EXAMPLE_BIN := $(BUILD_DIR)/rice_cooker_mcu
BRIDGE_BIN := $(BUILD_DIR)/conformance_bridge

.PHONY: all test size clean

all: $(LIB) $(TEST_BIN) $(EXAMPLE_BIN) $(BRIDGE_BIN)

$(BUILD_DIR):
	mkdir -p $(BUILD_DIR)

$(BUILD_DIR)/%.o: src/%.c include/atrium_protocol.h include/atrium_node.h include/atrium_fast_gate.h include/atrium_json.h | $(BUILD_DIR)
	$(CC) $(CFLAGS) -c $< -o $@

$(LIB): $(CORE_OBJS)
	$(AR) rcs $@ $^

$(TEST_BIN): tests/test_atrium_s1.c $(LIB)
	$(CC) $(CFLAGS) $< $(LIB) -o $@

$(EXAMPLE_BIN): examples/rice_cooker_mcu.c $(LIB)
	$(CC) $(CFLAGS) $< $(LIB) -o $@

$(BRIDGE_BIN): tests/conformance_bridge.c $(LIB)
	$(CC) $(CFLAGS) $< $(LIB) -o $@

test: all
	./$(TEST_BIN)
	./$(EXAMPLE_BIN)

size: $(CORE_OBJS)
	size $(CORE_OBJS)

clean:
	rm -rf $(BUILD_DIR)
