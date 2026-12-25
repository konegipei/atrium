---
name: Regional reference profile proposal
about: Propose a new regional electrical & billing reference profile under profiles/
title: "[Profile] "
labels: enhancement
assignees: ""
---

> **Note:** Atrium is maintained independently on a best-effort basis. Please avoid real utility company names or vendor trademarks.

## Proposed Profile Details
- **Proposed `profile_id`**: <!-- e.g., uk-230v-32a -->
- **Region / Locale**: <!-- e.g., GB / en-GB -->
- **Nominal Grid**: <!-- Voltage (V), Frequency (Hz), Main Breaker (A) -->
- **Power Budget**: <!-- breaker_hard_limit_w, available_power_budget_w, source -->
- **Billing**: <!-- ISO 4217 currency code, representative default_tariff_per_kwh -->

## Rationale
<!-- Explain what residential electrical constraint or demand-response scenario this profile helps test. -->

## Schema Check
- [ ] Fits [`spec/v0.1/profile.schema.json`](../../spec/v0.1/profile.schema.json)
- [ ] Uses generic, vendor-neutral naming (no utility company trademarks)
