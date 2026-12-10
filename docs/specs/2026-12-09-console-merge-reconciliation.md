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

- Worktree: `/Users/cmuir/Development/cimd-LAB-wt/cimd-LAB-wt/console-ui-merge`, local branch `reconcile/console-ui` pushes to `feat/console-ui`; PR #64 remains draft and unmerged. Exact-head CI **48548389890 FAILED** with **1,372 web tests passed / 1 failed / 7 skipped**; route fit was resolved. The later Save-owner head `389139f` also **FAILED CI 48550916757** on the same Copy count, proving that ownership correction insufficient. Subsequent diagnostic heads `568e265`, `e6d5757` and `c9b1da2` passed all six CI jobs, but contain temporary instrumentation and are not candidates for delivery. Clean implementation commit `bfd36ff28a65ee28a1c2b323821d15d9e9b30fa8` carries no diagnostic hooks. Its independently dispatched exact-head CI runs **48554231690 and 48554580385 both PASSED all six jobs**, each including **67 web files passed / 1 skipped and 1,373 web tests passed / 7 skipped**. This is repeated uninstrumented exact-head evidence against the previously intermittent failure, not proof that the unidentified original queue occupant has been named. No Browser caption failure is waived by CI. The task-owned Mock server on `127.0.0.1:5269` was stopped; unrelated listeners were left alone.
- Baseline before the exact-head CI correction: **67 files passed / 1 skipped; 1,370 web tests passed / 10 skipped**, zero failures (`cimd-console-final-local-gate.log`). Exact-head CI `48546165363` on `93b2ba1` nevertheless exposed two intermittent canonical scheduling tests: an extra timer counted by the Copy cleanup test and a 30-second route-fit timeout. Build, doctor, postman, gitleaks and forbidden-strings passed; web tests failed. Do not describe that run as green.
- Corrected web gate with canonical source supplied: **67 files passed / 1 skipped; 1,373 tests passed / 7 skipped**, zero failures. The three previously source-skipped canonical checks now ran. The focused agent-run file passed **167/167**, the source/pin pair **8/8**, and the original focused source/behavior trio **35/35**. The separate server suite passed **317/317**. Air returned exit 3 for overload (28.59 on 10 cores), so the permitted local fallback was used. Logs: `cimd-harness-full-web-local.log`, `cimd-harness-server-local.log`, `cimd-harness-fix-local-focused.log`, `cimd-harness-source-check.log` (superseded intermediate failure), and the latest terminal source-check output.
- The Save-click adapter owns and explicitly tests the native 10-second URL-revocation timer, then restores real timers before awaiting Blob/FileReader text. However, exact-head CI **48550916757** still counted 2 after that correction, so the owner's identity was not established by the hypothesis. The first attempted surrounding fake-timer form timed out at the Blob fallback and was discarded, not committed.
- Temporary CI instrumentation was then limited to the Copy test. The first wrapper changed global behavior and, after the intentional original assertion failed, restored stale clocks and caused many follow-on failures; it is discarded evidence, not a candidate fix. Pure clock-queue inspection and callback naming did not alter scheduler behavior: three consecutive exact CI runs passed, each sampled only Copy's 1500ms timer and no fake microtasks. Those greens neither sampled the anomaly nor established its identity.
- The final scheduling correction scopes only the Copy test's fake clock to `setTimeout` and `clearTimeout`, because its unchanged assertions own exactly Copy's Copied → Copy timeout. It does not clear or suppress a foreign timer/microtask, change rendering, skip tests or raise timeouts. Save still verifies its own URL revocation; route-fit retains its prompt-scheduler adapter. Focused Air: **175/175**; canonical-source web gate: **1,373 passed / 7 skipped**. Independent review and exact CI are measured separately below, not inferred from these greens.
- Fresh final Air gate: **317/317 server**, **67 web files passed / 1 skipped, 1,373 tests passed / 7 skipped** with the pinned canonical source, **720-module build**, doctor and content-pack validation. `story-checkPin.mjs`, `run-observability-checkPin.mjs`, `check-ui-standard.sh`, `check-no-ai-attribution.sh`, the packaging dry run, final-candidate diff check and working-diff whitespace check pass. The whole-base whitespace check has exactly two canonical-byte exceptions: `AgentColumn.jsx:786` and `consumer.css:117` retain canonical final blank lines; with only those files excluded, the base diff check passes. No diagnostic hooks, new credentials or AI attribution were introduced.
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
- `agent-run.test.jsx` carries exactly three declared, source-reconstructible test-harness adapters: own the Save-click test's native 10-second URL-revocation timer; supply prompt animation frames only to the pure `fitConsoleRoutes` geometry test; and scope the Copy test's clock to its owned set/clearTimeout pair. The route-fitting `24`-attempt bound, `30s` timeout, geometric assertions and Copy's exact 1-before-unmount / 0-after-unmount assertions are unchanged. Manifest/self-hashes bind those bytes. This GitHub Actions-run inventory is plain text because the shipped-file host scanner does not include this spec in its `github.com` exceptions.

### Scanner and drift attribution

- The canonical `fleet-drift.mjs --json --prs --lab cimd-LAB` report measures `origin/main`: **17 BEHIND / 21 DIVERGED / 6 MISSING**. It does not measure this uncommitted branch's declared `c158…` source/adapter accounting; report: `cimd-fleet-drift.json`.
- The advisory agent-standard checker remains **FAIL at criteria 24, 25, 26, 27 and 28 (12 findings)**. Criteria 24–26 are history heuristics that do not recognize declared `/console-story/` import rewrites and the `RunRecord` adapter; 27 misattributes the relocated canonical shell; 28 misses the external-header ShellBar composition and also identifies retained legacy `.shell-bar` rules at `app.css:134–148`. It is not claimed green and was not rewritten to hide the findings. Report: `cimd-agent-standard-final.log`.

### Review and delivery record

The earlier full-artifact review of SHA256 `a4aaedcf664860105ac63f102b52efd6a2b8f8847b7e65db93acf77b3218161d` (`cimd-current-full.diff`, reviewer `ses_da019a29fffe9Z0MrLorwWVaig`) found no new P0–P3 findings; the fresh Sequence measurements answer its older evidence caveat. For the first exact-head CI correction, reviewer `ses_da0098200ffeqDt0bG6jQ8TvwE` independently inspected the four-file diff SHA256 `5db95fa4a6e5d96f2fc8731791307c631e4bf4910bb017c3b67eac9442892161`. It found no P0–P3, but exact-head CI `48548389890` subsequently proved the first timer fix incomplete. For this revised correction, reviewer `ses_d9fff5e40ffeQZk9Z8RO2l4nOj` inspected `/private/var/folders/mr/z8wwjmr13c30csw2p9btb1q00000gp/T/opencode/cimd-save-timer-exact-v2.diff`, SHA256 `d0ca81e235a219e52ce5ffb921dc8988a36d264ba838307b4882a07908da3b58`, against `efce013a3943a0728432ba9174fe892c49d47a72`: **no P0–P3 findings**. It confirmed the synchronous fake-timer boundary and restoration before the asynchronous read, without weakening the turns/hops assertions. That static review does not recompute hashes, execute the suites, waive the four visual failures or turn red CI green. CI **48550916757** subsequently falsified the tested Save-owner explanation. The replacement timeout-scope diff is `/private/var/folders/mr/z8wwjmr13c30csw2p9btb1q00000gp/T/opencode/cimd-timeout-scope-exact.diff`, SHA256 `9a081b387876fc7519fb4dfb11768cb9ba903f85372386a61e7e01f93175d08f`; reviewer `ses_d9fea0320ffeHQdCbmuOcrhgh3` found **no P0–P2 correctness defects**. Its sole P3 was the stale "two adapters" inventory, corrected to "three" before delivery, with dependent hashes resynchronized. It confirmed the unchanged Copy assertions, mirrored reconstruction and scoped scheduler APIs; it also cautioned that fake timeouts remain a global count and this is not root-cause proof. Its review was static, not a test/digest run. Two inventory comments changed, but the timer configuration and product bytes are unchanged.

No direct-loopback browser check, focused test or CI result converts the disclosed flow-caption failure into acceptance. No merge, deployment, tenant call, credential action, sibling-kit change or parent submodule-pin change is authorized by this record.
