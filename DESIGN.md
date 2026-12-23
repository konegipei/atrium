---
name: Atrium Living Studio
description: Japandi（漆喰・和紙・深緑ティール・藍・朱）の静謐な建築トーンで、2.5Dアイソメ空間・ライブ電力タイムライン・トポロジー図を統一した自律協調スマートホーム・シミュレーター。
colors:
  bg-canvas: "#EFECE4"
  bg-surface: "#FAF8F3"
  bg-surface-alt: "#F2EEE5"
  bg-stage: "#E8E3D7"
  bg-ink-panel: "#1B1E1C"
  border-subtle: "#DBD4C4"
  border-strong: "#BFB5A0"
  ink-primary: "#1F1D1A"
  ink-secondary: "#524D45"
  ink-muted: "#736C62"
  accent-teal: "#1D6B62"
  status-amber: "#B45309"
  status-vermilion: "#B91C1C"
  status-indigo: "#3C508A"
typography:
  body:
    fontFamily: "\"Noto Sans JP\", system-ui, -apple-system, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.45
  mono:
    fontFamily: "\"JetBrains Mono\", ui-monospace, SFMono-Regular, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.4
---

# Design System: Atrium Living Studio

## Creative North Star: "Japandi Architectural Reference Studio"

Atrium Living Studio rejects dark neon IoT dashboards and static photo backdrops. Instead, it presents an interactive, calm **Japandi architectural workspace** where every pixel serves clarity, spatial causality, and zero-dialog autonomy.

## Core Rules

1. **Single Source of Truth (`simulator/src/styles/tokens.css`)**:
   - Every HTML surface, border, typography ink, **2.5D SVG `fill` / `stroke`**, chart series, and **`@xyflow/react` Topology View** node/edge references CSS custom properties (`var(--...)`).
   - Zero hardcoded hex colors inside `src/components/spatial/` or `src/components/topology/`.
2. **Flat Surfaces, Crisp Borders, Zero Clutter**:
   - Avoid card-in-card nesting and heavy blur/glassmorphism overlays. Separate regions with `1px solid var(--border-subtle)` hairlines and generous warm neutral surfaces (`--bg-surface`, `--bg-surface-alt`, `--bg-stage`).
3. **1280×800 Ergonomics**:
   - TopBar (`52px`) + collapsible Left Console (`244px`) + collapsible Right Inspector (`272px`) + flexible center stage (`2.5D Spatial | Topology`) + collapsible Power & Task Timeline (`186px`, scrollable Gantt lanes for all 11+ nodes).
4. **Bilingual Parity (`JA | EN`)**:
   - Type-safe lightweight dictionaries (`simulator/src/i18n/dict.ts`) auto-detected from browser language and switchable via a high-contrast `JA | EN` segmented toggle.
   - Protocol identifiers (`FAST_GATE_REFLEX`, `BUDGET_DROP_CURTAILMENT`, `NACK: PHYSICAL_LOCK`, `NACK: PREP_REQUIRED`, `OBSTACLE_FOUND`, `OBSTACLE_CLEARED`, `RESUMING_UNCLEANED_AREA`, `SDK_MANIFEST`, `System 1`, `System 2`, `M2M Bus`) remain untranslated English across locales.
5. **Accessibility & Motion**:
   - Native `<dialog>` for the BYOK modal, explicit `id`/`name` on all form controls, IME-safe Japanese composer (`isComposing`), and all SVG flow/pulse/steam animations gated by `@media (prefers-reduced-motion: no-preference)`.
