# cimd-LAB: Console first, then the same run in Agent + Evidence

**Tier:** 2. **Date:** 2026-12-08. **Branch:** `feat/console-ui`.

## What and for whom

Sales engineers move between CIMD's two directions and its MCP-gateway teaching simulation without translating three result formats. They land on the shared Console, choose a bounded preset that visibly fills Chat and immediately sends through the existing local guide, and inspect the same run's evidence and allowed/refused outcome under Show details. The page keeps every existing tab available and never performs an implicit remote action.

## Acceptance criteria

1. Vendor `agent-run`, `evidence` and `top-menu` byte-for-byte from AI-DEMO-Standalone merge `c50a3e4cdf054321517ead9ab45bb485be22b20d` (#1195), preserve the existing `json` and `diagram-kit` packages, and apply every supplied manifest and required Ping logo asset. A fresh manifest/hash check passes; the Console must be that exact pinned `ConsoleViews`, never a local replacement.
2. Fresh-page, full-App regression: start on Console with Request flow, Preset prompts, Chat, Agent activity, Active Tokens, a title, explanation, four own lab-specific steps and collapsed Understand the APIs. Every existing tab remains operable.
3. One App-owned turn store and one pinned `AgentColumn` retain prompt, reply, run identity, steps, outcome, editable draft and observation across Console ↔ Details. There is no second agent store and no added `/api/chat/meta` or `/api/chat` request during navigation.
4. Preset regressions cover tester allowed, gateway allowed and refused, and the explicit `pf.invalid:9031` stub probe. A preset calls `onFill`, commits that controlled field, calls `onAsk` exactly once immediately and clears per the existing successful-send contract. A busy preset starts no second run; typed draft input waits for Send or Enter. A Real sign-in-unavailable fallback exposes the local guide as before.
5. Show-details regressions open the exact selected browser turn and its same `runId`, five Evidence views and Decision, all existing tabs and the returned Console without rerunning or losing draft/history. Pending or failed replacement never revives earlier evidence; choosing an earlier run preserves its identity.
6. Details uses the existing `AgentRunLayout`, `EvidenceColumn`, all five views, Decision and run-backed Request/Response disclosures; Console exposes the same run's recorded Activity and the shared token viewer. Opaque token evidence is explicitly reported, never invented. No cap or overflow is added locally to `.agentcol__dock`.
7. Covered server responses: allowed and refused gateway; allowed and refused teaching-server outcomes; stubbed accepted, rejected and unreachable PingFederate. Real remote actions use only `https://pf.invalid:9031`, never a live service. Real is refused until configured and opted in.
8. The gateway simulation states that it has no Real path. PingFederate server behavior is unchanged.
9. Allowed and refused cases produce different evidence and verdicts. Empty state, long prompts, 1600px and 375px, light/dark, keyboard, failed/successful Reset and Details continuity are browser-verified with no horizontal overflow or unexplained browser errors.
10. All existing server/web/repo gates, isolated Docker Mock, independent exact-diff review and one unmerged draft PR are completed. PR records every met and unmet Console criterion, tests and Real status.

## Unhappy paths

- Unknown prompts provide guidance; no engine runs. Credentials are refused before routing.
- A missing or rejected Real upstream returns an honest outcome, never simulated evidence.
- A successful Reset invalidates old turns and aborts outstanding requests; a late reply cannot become current evidence. A failed Reset preserves the conversation and its pending request.
- Malformed responses do not fabricate token or actor evidence.
- If any required pinned package differs, stop and repair the vendoring/pin operation; do not replace it with a local Console. If live configuration is not supplied and authorized, label Real unverified and keep all upstream coverage on the explicitly stubbed `pf.invalid:9031` endpoint.

## Out of scope

PingFederate configuration/server changes, real tenants or gateways, LLM credentials, deployment, merge, submodule pin, unrelated refactors and changes to pinned shared components.

## Verification record — 2026-12-08

| Criterion | Result | Exact evidence |
|---|---|---|
| 1 | Met | `web/src/console-kit.pin.test.js`: three full manifests against their canonical hashes, every contained entry, and both copies of the Ping logo. Direct Console/shared test: 77 passed, 1 skipped (the pinned monorepo-only source-tree assertion). No pinned code tests or files edited locally. |
| 2 | Met | Full-App tests start at `console-view`; tabs assert Console, Agent chat, Details, Learn, PingFederate as server, Lab as server, CIMD on the MCP gateway, Stories and Talk track. Isolated screenshots show the four-step intro, collapsed API guide, presets, Chat, request flow, Activity and Tokens. |
| 3 | Met | One `useAgentChat` store serves `ConsoleRunView`; the pinned kit owns its persistent Agent slot. Production navigation checks report only the initiating chat request, identical composer DOM identity and an editable unsent draft. Unit tests also prevent metadata/navigation reruns and stale-run substitution. |
| 4 | Met | Immediate-send/prefill/busy/draft/send-clearance regressions and real browser direct presets, Details picker and Enter-key refusal. Tester, allowed gateway, named refused gateway and explicit `pf.invalid` probe all ran through actual Mock APIs. Real guide fallback is covered in the suite. |
| 5 | Met | Production run IDs match between Console and Details; five Evidence views and Decision, every tab and return navigation retain the run/draft without rerunning. Full-App regressions cover older-run selection and pending/failed replacement with no stale evidence. |
| 6 | Met with Standard gaps | `AgentRunLayout`/`EvidenceColumn` expose Sequence, Movie reel, Topology, Tokens, Flow, Decision and run-backed request/response data. Console uses the same run's Activity/Tokens. Opaque-token explanation says no JWT is invented. No new dock cap/overflow rule exists; canonical compact `50dvh` and topology portal bounds remain disclosed in the conversion record. |
| 7 | Met for isolated Mock/stubs only | Server tests cover teaching allow/refusal, gateway allow/refusal, and PF accepted/rejected/unreachable/unconfigured. Container uses only `https://pf.invalid:9031`, no live credentials. Browser PF probe returns `kind=pf-probe`, unreachable and null outcome/decision. Live Real not available/authorized and not run. |
| 8 | Met | Production refused Decision says the simulation has no Real path and makes no network call. No PingFederate server code/configuration is changed by this diff. |
| 9 | Met | `cimd-console-browser-19.log`: light/dark at 1600/375, allowed/refused evidence, empty/long prompt, keyboard/mobile, successful Reset; failed Reset full-App regression; all asserted document widths match viewport; zero off-origin requests or browser/resource errors. Final screenshots inspected. Failed Reset retains turn/pending request without abort; successful Reset clears them. Production also proves one unique correctly-labelled panel in Console and Details, and the Details picker visibly fills its exact sent prompt. |
| 10 | Met | Source and clean-tree gates: server 312/312; web 1,258 passed + 1 intentional skip/64 files; 720-module build; doctor/content-pack/SE dry-run/UI/Story/observability/attribution/Gitleaks/0-vulnerability production audit; Postman 14/14. Isolated production Docker is healthy and contains all eight final build hashes. Manual conformance: 27 passes, 1 pre-existing GatewayTrace packaging failure. Independent final frozen-diff review has no P0-P3 findings. Reviewed implementation `a0c46b4` CI run 48187578667 and receipt head `7828730` run 48188320484 each have 6/6 passing jobs; the final docs-only clarification's exact-head CI is recorded in the PR; draft #64 stays unmerged. |

The successful isolated production browser harness is `cimd_console_final.py` in the session scratch directory; its output is `cimd-console-browser-19.log`, with screenshots in `cimd-console-final/`. On the verifying host that directory was `/private/var/folders/mr/z8wwjmr13c30csw2p9btb1q00000gp/T/opencode/`; those temporary logs/screenshots are not repository artifacts or reviewer-rerun results. The harness intercepts no responses and does not supply fixtures; off-origin browser requests were `[]`. The dedicated Refused Reset scenario is in `web/src/test/chat.app.test.jsx`; the successful server-backed Reset is in the production browser sweep.
