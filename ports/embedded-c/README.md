# Atrium Embedded C11 System 1 SDK Reference Port

Zero-dependency, zero-heap-allocation (**zero `malloc`/`calloc`/`realloc`/`free`**) **ISO C11** reference implementation of the deterministic Atrium System 1 state machine, single-gate `FAST_GATE_REFLEX` M2M Bus, and truncation-safe JSON packet serializer.

## Design Invariants

- **Strict ISO C11**: compiles cleanly with `-std=c11 -Wall -Wextra -Werror -pedantic` using only standard C11 headers (`<stdarg.h>`, `<stdbool.h>`, `<stddef.h>`, `<stdint.h>`, `<stdio.h>`, `<string.h>`).
- **Zero dynamic allocation**: all state lives inside fixed-size caller-owned structs (`atrium_node_t`, `atrium_bus_t`); manifest definitions are `const` and Flash/ROM-friendly.
- **1:1 Parity with `@atrium-protocol/appliance-sdk`**:
  - `INVALID_MODE` leaves state unchanged.
  - `PHYSICAL_LOCK` blocks mode changes and skips locked loads during `BUDGET_DROP_CURTAILMENT`.
  - `PREP_REQUIRED` rejects active modes when unloaded while exempting `idle`/`off`.
  - `FAST_GATE_REFLEX` allows exact boundary (`projected_total_w == available_power_budget_w`) and holds `budget + 1W` with `HOLD_FOR_BUDGET`.
  - Two-pass priority-ordered `BUDGET_DROP_CURTAILMENT` (`curtailment_fallback_mode`, then `idle`).
  - Phase-jump admission control and `post_transition_mode` cycle completion in `atrium_bus_tick_all()`.
- **Safe Fixed-Buffer JSON (`atrium_json.{h,c}`)**: checks every `snprintf`/`vsnprintf` return value to detect both overflow and truncation (`ATRIUM_JSON_ERR_TRUNCATED`) and escapes `"`, `\`, `\b`, `\f`, `\n`, `\r`, `\t`, and control characters `< 0x20` as `\u00XX`.

## Measured Footprint

Measured with `Apple clang version 21.0.0` (`arm64-apple-darwin27.3.0`, `-std=c11 -O2`, 64-bit pointers):

| Struct / Object | Measured Size |
| :--- | :--- |
| `sizeof(atrium_manifest_t)` *(const/Flash)* | `96 bytes` |
| `sizeof(atrium_node_t)` *(RAM per node)* | `32 bytes` |
| `sizeof(atrium_bus_t)` *(RAM, `ATRIUM_MAX_BUS_NODES = 16`)* | `144 bytes` |
| `build/atrium_node.o` | `__TEXT`: `6,200 B`, `__DATA`: `64 B`, `others`: `576 B` (`dec: 6,840 B`) |
| `build/atrium_fast_gate.o` | `__TEXT`: `3,405 B`, `__DATA`: `0 B`, `others`: `224 B` (`dec: 3,629 B`) |
| `build/atrium_json.o` | `__TEXT`: `8,393 B`, `__DATA`: `0 B`, `others`: `288 B` (`dec: 8,681 B`) |

> On 32-bit MCUs (e.g. Cortex-M / RISC-V), struct sizes are smaller due to 4-byte pointer widths.

## Build & Verify

From repository root:

```bash
# Run C11 unit tests + example + cross-language @atrium-protocol/conformance (C1-C7 across 3 profiles)
npm run test:embedded
```

Directly inside `ports/embedded-c`:

```bash
make test
make size
```

CMake (`CMakeLists.txt`) is also provided for MCU SDK integrations.

## License

Apache License, Version 2.0. See root `LICENSE` and `NOTICE`.
