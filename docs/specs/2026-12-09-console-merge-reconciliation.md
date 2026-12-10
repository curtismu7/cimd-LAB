# Console PR #64 / merged PR #65 reconciliation spec

**Status:** verified scoped corrections; visual acceptance **HOLD**. PR #64 remains draft and unmerged. **Owner:** curtismu7  **Tier:** 2

## Goal

Reconcile the authorized Console corrections with the merged shared shell and Main behavior, then re-vendor the Console family from canonical AI-DEMO-Standalone revision `c158c981435e20eaa5cad645f411a09dac91660e`. Preserve canonical bytes except declared import rewrites, explicitly pinned adapters, and lab-owned additions. Do not restore the superseded nine-tab portal or the unrelated legacy Story implementation.

## Acceptance criteria

1. One shared ShellBar owns navigation and controls. Console and Details preserve one conversation, composer and reveal controller, with a single rich-run implementation.
2. Tester/PingFederate actors and generic fallback actors retain accurate descriptions. Overall completion changes only for a finished overall PERMIT run; returned DENY, ERROR and unknown outcomes remain truthful. Per-hop refusals remain visible.
3. A workflow response includes its actual `run.details`; `run.ok` retains accepted-probe, tester-expectation and refused-gateway behavior. Local-guide records do not invent HTTP calls or authorization decisions.
4. Empty/error/refusal/configuration-hold responses invent no approval. Retry restores a draft but does not send. Reset succeeds exactly once and does not discard a draft on server failure.
5. Details offers Replay only when a replay controller exists. JSON export includes the displayed active turn's question and answer. Reset clears evidence and conversation without rerunning a request.
6. At 1600×1000 and 375×812 in both themes, initially, after a tester run, and after Reset: title → summary → four-step guide order, visible/hit-testable composer/Send/first preset, no stacked identical arcs, no overall Refused banner on the allowed tester run, readable flow, unclipped or accessibly scrollable Sequence labels, and no unexpected browser/network errors.
7. Canonical source checks, full tests, build, scoped static gates, exact-diff independent review and exact-head CI are verified. A remaining visual failure prevents visual acceptance even if the other gates pass.

## Unhappy paths

- Missing run: no fabricated actor, evidence or decision.
- Additional actor: generic node, no guessed description.
- Unfinished PERMIT: no premature completion; explicit DENY never becomes Done.
- API failure: actionable error, no invented run; retry is explicit.
- Failed Reset: preserve the conversation and unsent draft.
- Local guide: retain returned records while offering neither a nonexistent replay controller nor misleading completed protocol claims.

## Protected / out of scope

No deployment, tenant/Real/PingFederate operation, credential, shared-kit/sibling-kit, parent submodule-pin or unrelated Story change. Original `web/src/story/` deletions remain outside the scoped diff. The production browser proof uses only `http://127.0.0.1:5269`, isolated Mock and `PF_BASE_URL=https://pf.invalid:9031`. The lab proxy is not an application dependency.

## Verification record — refreshed 2026-12-10

### Current test and source evidence

- Worktree: `/Users/cmuir/Development/cimd-LAB-wt/cimd-LAB-wt/console-ui-merge`, branch `reconcile/console-ui`; PR #64 remains draft. The checkpoint stash is retained.
- Final `npm test`: **67 files passed / 1 skipped; 1,370 tests passed / 10 skipped**, zero failures. Air returned exit 3 for overload, so the permitted local fallback was used. Test log: `cimd-console-final-local-gate.log` in the session scratchpad. The separate final `npm run build` transformed **720 modules** with only the established chunk-size advisory (`cimd-console-final-build.log`).
- Exact focused run with canonical source supplied: **35/35** in `console-adoption.pin.test.js`, `ConsoleRunView.test.jsx`, and `RunDetailsView.test.jsx`. This includes all four source-dependent canonical checks. Source: `/private/var/folders/mr/z8wwjmr13c30csw2p9btb1q00000gp/T/opencode/cimd-console-revendor-c158/source`.
- `story-checkPin.mjs`, `run-observability-checkPin.mjs`, `check-ui-standard.sh`, `check-no-ai-attribution.sh`, and `git diff --check HEAD` pass. No new credential or AI attribution was introduced.
- This lab has no `npm run ci:local` and no local `check-css.sh`/`check-drift.sh`; its actual `npm test`, UI-standard and canonical source/pin checks are used instead of claiming nonexistent scripts passed.

### Current browser evidence

Harness: `cimd-console-c158-browser.py`; results and screenshots: `cimd-console-c158-browser/` in the session scratchpad. Endpoint `/api/info` reports `source:"mock"`, `realAvailable:false`; the configured PingFederate URL is the invalid test origin. The shared lab-proxy `/cimd-lab/api/info` remains **502**, but the required direct-loopback proof does not depend on it.

The final measured run is **114/118 PASS**, with four failed flow-caption geometry checks. The four failures are the same kit-owned defect at both themes and both viewports, not four separate behavioral regressions. The test deliberately exits nonzero on these failures.

| Check | Result |
|---|---|
| Desktop/phone, light/dark initial → run → Reset screenshots inspected | PASS for controls/evidence/layout; flow-caption exception below |
| Intro title → summary → four steps | PASS, all 12 stage/view/theme combinations |
| Composer, Send and first preset visible and hit-testable | PASS, all 36 measured controls |
| Phone after-run controls | input **629.703–671.703**, Send **629.703–673.703**, first preset **739.703–777.703**; viewport height **812** |
| Eighteen evidence hops, no duplicated arc path | PASS, all four runs |
| Allowed run: no overall Refused banner; per-hop DENY evidence retained | PASS, all four runs |
| Per-turn Details ALLOWED; no extra chat request | PASS, all four runs |
| Sequence actor labels inside SVG; step text fits boxes and both scroll extremes reachable | PASS, all four runs |
| Reset removes all evidence/conversation and adds no request | PASS, all four runs |
| Phone has only the shared Reset action after a run | PASS; computed local Start over `display:none`; shell Reset remains available |
| No page errors, unexpected alert or off-loopback request | PASS, all four runs |
| Visible route captions clear of legend/actors and not clipped at the canvas top | **FAIL**, all four runs |

The complete Activity and readable, horizontally scrollable Sequence remain available for all 18 records; they are not a reason to mark the request-flow requirement green.

### Kit-owned visual failure — exact attribution

Canonical `web/src/agent-run/TopologyView.jsx:535–558` explicitly says React Flow fits node boxes, not detour curves and labels. Its fitting and route-label placement do not reserve the top legend/caption clearance required by this two-actor reversed route. `ConsoleViews.jsx:205–213` places the legend inside the canonical canvas; adjacent `console.css` positions it at the top. Lab-owned `web/src/app.css` now retains the canonical diagram height, so its fitting and resize controller agree.

| View | Canvas y/bottom | Visible caption y/bottom | Failure |
|---|---|---|---|
| 1600×1000, either theme | **211.750 / 451.750** | **205.063 / 238.563** | caption begins 6.688px above canvas and crosses the top legend area |
| 375×812, either theme | **278.172 / 478.172** | **270.116 / 298.591** | caption begins 8.056px above canvas and overlaps legend **278.172–306.172** |

Exact geometry is also written per combination to `*-flow-geometry.json`. Earlier raw SVG off-viewBox rectangles were excluded from the failure count; only caption rectangles intersecting the visible canvas clip count. No canonical source was edited or labels hidden to conceal this failure. The fix belongs in the canonical renderer/layout, followed by intentional re-vendoring.

### Lab-owned corrections in the scoped diff

- Completed overall-PERMIT tester runs suppress only the overall banner via `run.showRefusal === false`; DENY/ERROR and individual refused hops remain truthful.
- `ConsoleRunView.jsx` supplies Replay only when an actual replay controller exists and enables active-turn JSON export for local-guide records. Generic `RunDetailsView.jsx` also guards its fallback Replay. Both generic and composed regressions retain the question/answer export and absent broken Replay.
- Phone geometry remains in `app.css`: compact four-step guide, content-sized Chat, 160px prompt panel, horizontal Category selector, canonical diagram sizing and one shared Reset action. Desktop disclaimer and supported local Start over remain.
- Canonical family files were re-vendored at `c158…`; declared import/adapters and `Decision.jsx`/README inventory are explicit in `console-adoption.pin.test.js`. No canonical route-label override is silently introduced in this lab.

### Scanner and drift attribution

- The canonical `fleet-drift.mjs --json --prs --lab cimd-LAB` report measures `origin/main`: **17 BEHIND / 21 DIVERGED / 6 MISSING**. It does not measure this uncommitted branch's declared `c158…` source/adapter accounting; report: `cimd-fleet-drift.json`.
- The advisory agent-standard checker remains **FAIL at criteria 24, 25, 26, 27 and 28 (12 findings)**. Criteria 24–26 are history heuristics that do not recognize declared `/console-story/` import rewrites and the `RunRecord` adapter; 27 misattributes the relocated canonical shell; 28 misses the external-header ShellBar composition and also identifies retained legacy `.shell-bar` rules at `app.css:134–148`. It is not claimed green and was not rewritten to hide the findings. Report: `cimd-agent-standard-final.log`.

### Review and delivery record

The reviewed mixed staged/unstaged artifact is `/private/var/folders/mr/z8wwjmr13c30csw2p9btb1q00000gp/T/opencode/cimd-current-full.diff`, SHA256 `a4aaedcf664860105ac63f102b52efd6a2b8f8847b7e65db93acf77b3218161d`. Independent reviewer `ses_da019a29fffe9Z0MrLorwWVaig` reports **no new P0–P3 correctness or regression findings** for this exact artifact; it explicitly does not waive the four visual failures and did not independently execute tests. Its claim that this artifact's older prose did not revalidate Sequence is answered by the fresh four-cell Sequence measurements above. After the review, only this evidence document changed (including removal of a stale mixed-patch boundary in this paragraph); no implementation or test changed again. Earlier reviews of older artifacts are not reused.

No direct-loopback browser check, focused test or CI result converts the disclosed flow-caption failure into acceptance. No merge, deployment, tenant call, credential action, sibling-kit change or parent submodule-pin change is authorized by this record.
