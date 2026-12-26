# SPDX-FileCopyrightText: 2026 The Atrium Authors
# SPDX-License-Identifier: Apache-2.0

cmake_minimum_required(VERSION 3.16)
project(atrium_embedded_c C)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS OFF)

add_library(atrium_s1 STATIC
  src/atrium_node.c
  src/atrium_fast_gate.c
  src/atrium_json.c
)
target_include_directories(atrium_s1 PUBLIC include)
target_compile_options(atrium_s1 PRIVATE -Wall -Wextra -Werror -pedantic)

add_executable(test_atrium_s1 tests/test_atrium_s1.c)
target_link_libraries(test_atrium_s1 PRIVATE atrium_s1)

add_executable(rice_cooker_mcu examples/rice_cooker_mcu.c)
target_link_libraries(rice_cooker_mcu PRIVATE atrium_s1)

add_executable(conformance_bridge tests/conformance_bridge.c)
target_link_libraries(conformance_bridge PRIVATE atrium_s1)
