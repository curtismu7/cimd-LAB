# cimd-LAB: one run and Details evidence; original-baseline Console blocked

**Tier:** 2. **Date:** 2026-12-08. **Branch:** `feat/console-ui`.

## What and for whom

Sales engineers move between CIMD's two directions and its MCP-gateway teaching simulation without translating three result formats. They need one bounded agent conversation, the same run's evidence and an explicit allowed/refused outcome, without an implicit remote action. This adds the shared Agent + Evidence details surface to the existing local guide. It keeps every existing tab available.

## Acceptance criteria

1. Vendor the shared `agent-run`, `evidence`, `json` and `diagram-kit` packages from AI-DEMO-Standalone `main`, byte-identical, with pinned hashes and the Ping waiting mark.
2. One browser-owned turn store retains prompt, reply, run identity, steps, outcome and observation. Switching to Details never re-runs it.
3. Adapt tester, PingFederate probe and gateway outputs to the shared evidence hops. Real inputs and simulated decisions are distinct. Unknown values stay unknown. Every currently supplied test, run and simulation input is carried without secrets.
4. Details uses shared `AgentColumn`, `AgentRunLayout`, `EvidenceColumn`, all five evidence views and Decision. No cap or overflow is added to `.agentcol__dock`.
5. Covered server responses: allowed and refused gateway; allowed and refused teaching-server outcomes; stubbed accepted, rejected and unreachable PingFederate. Real remote actions use only `https://pf.invalid:9031`, never a live service. Real is refused until configured and opted in.
6. The gateway simulation states that it has no Real path. PingFederate server behavior is unchanged.
7. Allowed and refused cases produce different evidence and verdicts. Empty state, 1600px and 375px, light/dark, keyboard and Details continuity are browser-verified.
8. All existing server/web/repo gates, isolated Docker Mock, independent exact-diff review and one unmerged draft PR are completed. PR records every met and unmet Console criterion, tests and Real status.

## Unhappy paths

- Unknown prompts provide guidance; no engine runs. Credentials are refused before routing.
- A missing or rejected Real upstream returns an honest outcome, never simulated evidence.
- A successful Reset invalidates old turns and aborts outstanding requests; a late reply cannot become current evidence. A failed Reset preserves the conversation and its pending request.
- Malformed responses do not fabricate token or actor evidence.
- For this draft's original kit snapshot, `ConsoleViews` is not on canonical `main`: **BLOCKED: kit**. No hand-built or unmerged Console is substituted. It is implemented in merged `c50a3e4cd…`, so a follow-up integrating that standard must replace this gap rather than claim the kit is still unpublished.

## Out of scope

PingFederate configuration/server changes, real tenants or gateways, LLM credentials, deployment, merge, submodule pin, unrelated refactors and changes to pinned shared components.
