# CIMD Console → Details spec

**Status:** built and verified locally (Tier 2); independent exact-diff review reconciled with no remaining correctness findings. Console first supersedes the earlier direct Agent + Evidence-only proposal by explicit owner decision. Commit, push, a new PR, merge, focused local deployment and owned-worktree cleanup are authorized; no live Real/PingFederate operations. **Owner:** curtismu7.

## Goal
Open on a Console containing CIMD's agent, prompts/chat, activity, flow and tokens. **Show details** opens Agent + Evidence with the same conversation, selection and request. Keep the local guide, workflow destinations, scripted Story and Mock/Real controls; never invent authorization outcomes, tokens, MCP actions or successful calls.

## Acceptance criteria (runnable checks)
1. Default Console leads with the request-flow diagram, then Preset prompts, the agent/composer with Send and Step, collapsible Agent activity and Active Tokens. Panels and diagram resize and narrow layouts stack. The intro has four numbered steps and a collapsed API guide. **Show details** exposes Agent + Evidence with all five evidence views: Sequence, Movie reel, Topology, Tokens and Flow. Decision remains on Details and is never an invented PERMIT, DENY or HOLD.
2. `guideHops` preserves every returned step's order, text and refusal. Missing steps remain empty and `decision={null}`; the original `/api/chat` request is made once. Real retains the explicit local-guide opt-in and PingFederate sign-in controls.
3. Switching Console → Details → Console and ordinary workflow tabs preserves the mounted conversation, draft, selected hop and pending request. Evidence controls do not remount the composer. Real/mode changes retain the existing explicit clearing behavior.
4. An API error shows its explanation and any returned destination, with no invented run. **Retry the last request** clears the failed run, restores its draft and waits for explicit Send. Start over aborts the request and clears conversation, history, selected hop and evidence. Header Reset retains successful versus failed server-reset semantics.
5. One shared ShellBar supplies accessible workflow links and global controls in both views. Its `{ node, sheet }` slots carry the Console/Details switch on desktop and phone; no duplicate agent or header owns the page.
6. Merged shared Console revision `a50e01ad9ef98af8a0b62e83e68bd1a193bebedd` has explicit manifests, named CIMD adaptations, import rewrites and omissions. Only ConsoleViews/ConsumerViews have the documented external-header adapter. CIMD's scripted Story, legacy `web/src/top-menu/TopMenu.jsx` and version `0.1.0` are unchanged, including the existing version in `/api/health` and `/api/info.demo` (there is no `/api/version` route). Auto Story remains disabled; its required imports are retained without a Classic/consumer surface.
7. Full server/web tests, production build and dependency checks complete with reported counts. Browser exercises starter, evidence/error/retry/reset, Details persistence, all five views, workflows, Story and Real-entry controls on desktop and 375px. Screenshots and overflow measurements are inspected.

## Unhappy paths
- Empty or explanatory reply: no reported steps, verdict or token-chain success.
- Refusal or configuration hold: show only the returned status; never imply approval. For a returned PingFederate probe, `accepted` is Done, `rejected` is Refused, and `unreachable`, `unclear` and `client-accepted-sign-in-failed` are Failed. On the latter three, “run complete” means only that the returned evidence step was retrieved; it does not mean authorization or sign-in succeeded. Its Run record stays Recorded and invents no refusal or authorization step.
- API failure: retain actionable guidance and destination, evidence empty, explicit restored-draft retry.
- Clear while pending: abort and suppress late responses; a source/mode change cannot redraw a cleared request.
- Missing Real model configuration: explain the bounded local-guide alternative; do not claim an LLM ran.
- Missing Auto Story or Classic configuration: no consumer surface or fabricated automatic walk.

## Protected / must not break
CIMD's `evidence/JsonView.jsx`, scripted Story engine/pin, legacy TopMenu source, exact `elkjs@0.12.2` and `motion@14.14.0`, local guide routing, workflow observations and reset failure behavior. Canonical source is AI-DEMO-Standalone shared Console revision `a50e01ad9ef98af8a0b62e83e68bd1a193bebedd`; diagram controls retain CIMD's mixed `35a1cdf` provenance. `rightDragScroll.js` has only the named `console-shell/pageScroll` import rewrite. The packaging host scan excludes only named vendored directories with documentation/license references.

## Out of scope
Adding a model/MCP connection, enabling Auto Story or Classic views, changing unrelated lab content or published shared kits, live Real/PingFederate operations, and deployment beyond CIMD's focused local Docker container.

## Verification plan / evidence
- Focused `console-adoption.pin.test.js`, adapter and App integration tests; then complete `npm test`, `npm run build -w web`, ELK chunk and dependency checks.
- An isolated worktree API/web server, never the deployed `5250` container. Desktop/phone screenshots, DOM identity and overflow measurements.
- Update `~/Development/UI-STANDARD-STATUS.md` with measured evidence.
- The reviewer receives the exact diff and this spec, not a summary. Resolve substantive findings before committing; verify PR CI before the authorized merge and focused deployment.

## Evidence
Verified on 2026-12-08 after the final review fixes (Air SSH unavailable; established sequential local fallback):
- The complete server gate ran every `server/test/*.test.js` in a separate Node process, CI order, with explicit summaries: **302 passed / 0 failed across 21/21 files**. The added packaging regression failed when its nested-checkout boundary was removed and passes with it restored; the actual host scan also passed in a temporary CI-style nested checkout. The fix retains every existing host-policy rule and ordinary nested-file coverage. The Console presentation/payload integration subset is **77/77 across four files**; shared-kit tests in these runs are not canonical conformance. All probe classification is bounded/canned; no Real/PingFederate operation was made.
- Web: **1,164/1,164 tests PASS across 59/59 files**, including canonical provenance reconciliation at `a50e01ad9ef98af8a0b62e83e68bd1a193bebedd`. Named CIMD behavioral/layout adaptations remain explicit; unadapted source compares byte-for-byte with that revision. Production build PASS with **726 modules** and existing large-chunk advisories only.
- Isolated production server `127.0.0.1:5275`, unconfigured Mock: **46/46 browser checks PASS**, including the four-panel Console, all five evidence views, resizing, one preserved agent across workflows/Presenter, send/dedup/presets, returned refusal vs tester failure, Retry/Reset, Story, and desktop/375px return links. No uncaught page exceptions or horizontal document overflow at 1440px/375px. The additional five-view natural-size screenshot pass verifies layout without expanding a step. Evidence: `~/Development/scratchpad/cimd-console-2026-12-08/evidence/`.
- `/api/health` and `/api/info.demo` both preserve version **0.1.0**. `doctor`, content-pack validation, attribution, both diff checks, Gitleaks history/tree, SE render dry run, Compose rendering with supplied certificate paths, UI-standard canonical copy/pin, and zero-vulnerability production audit PASS.
- `check-ui-patterns.sh` on this worktree: **5 PASS / 1 INFO**. Its meta-aggregate WARN/DRIFT rows were previously generated with a different worktree layout; they are not acceptance. The rebased standalone checker retains known colour/literal/importance findings in inherited/adapted CSS; none is suppressed or newly accepted as clean final-UI compliance. Canonical `check-ui-standard.sh` passes even though the separate internal-origin checkout referenced by `check-drift.sh` has different shared resources.
- The candidate's complete normalized inventory was independently reconciled with no remaining correctness findings; the subsequent test-only CI follow-up and its regression received a separate no-findings review. Published **PR #65** initially failed only because its host scan traversed the CI-owned nested Console checkout; the subsequent walker boundary and regression are bounded to that cause. Merge and deployment have not occurred; `5250`/`5251` stay healthy and untouched, draft **#64** is separate. Deployment evidence will replace this checkpoint after merged-main verification.
