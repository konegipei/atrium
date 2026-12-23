# Security Policy & Safety Disclaimer

**English** | [日本語](./SECURITY.ja.md)

## Electrical & Physical Safety Disclaimer

**Atrium (v0.1)** is a protocol specification and **virtual Web simulator** intended for architecture exploration, software prototyping, and research discussion.

- **Do not connect directly to live mains circuits, physical appliances, or autonomous actuators without independent safety engineering.**
- Software-level admission control (`FAST_GATE_REFLEX`) and physical lock responses (`NACK: PHYSICAL_LOCK`) modeled in this repository **do not replace** hardware circuit breakers, thermal fuses, pressure relief valves, emergency stops, or regulatory safety interlocks.
- Any real-world integration or commercial product must independently comply with applicable electrical safety regulations, appliance safety directives, and IEC standards in the target jurisdiction.

## API Key Handling

- When running the simulator in **Live LLM mode**, API keys entered in the in-app Settings modal are stored strictly in React component state (browser memory only) and are never persisted to `localStorage`, cookies, or a backend server.
- Requests to the Gemini API transmit the key via the `x-goog-api-key` HTTP header rather than URL query parameters.
- **Never set `VITE_GEMINI_API_KEY` when building for public or static hosting** (such as GitHub Pages, Cloudflare Pages, Netlify, or Vercel). Vite statically inlines `VITE_*` environment variables into client-side JavaScript bundles, which exposes any secret to all visitors.

## Reporting a Vulnerability

If you discover a security vulnerability in the specification, reference simulator, or CI configuration:

1. **Do not disclose exploitable physical-safety or credential-leakage flaws in public issues or pull requests.**
2. Report privately via **GitHub Private Vulnerability Reporting** (Security Advisories) on the repository once published.
3. Include a clear description, reproduction steps, affected files or spec sections, and potential impact.

Maintainers will acknowledge reports as quickly as possible and coordinate remediation and disclosure responsibly.
