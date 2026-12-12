# Console PR #64 / merged PR #65 reconciliation spec

**Status:** verified scoped corrections; visual acceptance **HOLD**. PR #64 remains draft and unmerged. **Owner:** curtismu7  **Tier:** 2

## Goal

Reconcile the authorized Console corrections with the merged shared shell and Main behavior, then re-vendor the Console family from canonical AI-DEMO-Standalone revision `eb271e15e17fdb92dceaeb933d79097c33cc700d`. Preserve canonical bytes except declared import rewrites, explicitly pinned adapters, and lab-owned additions. Do not restore the superseded nine-tab portal or the unrelated legacy Story implementation.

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

No deployment, tenant/Real/PingFederate operation, credential, shared-kit/sibling-kit, parent submodule-pin or unrelated Story change. Original `web/src/story/` deletions remain outside the scoped diff. The production browser proof uses only `http://127.0.0.1:5271`, isolated Mock and `PF_BASE_URL=https://pf.invalid:9031`. The lab proxy is not an application dependency.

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
- Canonical family files were re-vendored at `eb271e15…`; declared import/adapters and `Decision.jsx`/README inventory are explicit in `console-adoption.pin.test.js`. No canonical route-label override is silently introduced in this lab.
- `agent-run.test.jsx` carries exactly two declared, source-reconstructible test-harness adapters: own the Save-click test's native 10-second URL-revocation timer and supply prompt animation frames only to the pure `fitConsoleRoutes` geometry test. Canonical Copy now owns its own timeout and needs no adapter at `eb271e15…`. The route-fitting `24`-attempt bound, `30s` timeout and geometric assertions are unchanged. Manifest/self-hashes bind those bytes. This GitHub Actions-run inventory is plain text because the shipped-file host scanner does not include this spec in its `github.com` exceptions.

### Scanner and drift attribution

- The canonical `fleet-drift.mjs --json --prs --lab cimd-LAB` report measures `origin/main`: **17 BEHIND / 21 DIVERGED / 6 MISSING**. It does not measure this uncommitted branch's declared `c158…` source/adapter accounting; report: `cimd-fleet-drift.json`.
- The advisory agent-standard checker remains **FAIL at criteria 24, 25, 26, 27 and 28 (12 findings)**. Criteria 24–26 are history heuristics that do not recognize declared `/console-story/` import rewrites and the `RunRecord` adapter; 27 misattributes the relocated canonical shell; 28 misses the external-header ShellBar composition and also identifies retained legacy `.shell-bar` rules at `app.css:134–148`. It is not claimed green and was not rewritten to hide the findings. Report: `cimd-agent-standard-final.log`.

### Review and delivery record

The earlier full-artifact review of SHA256 `a4aaedcf664860105ac63f102b52efd6a2b8f8847b7e65db93acf77b3218161d` (`cimd-current-full.diff`, reviewer `ses_da019a29fffe9Z0MrLorwWVaig`) found no new P0–P3 findings; the fresh Sequence measurements answer its older evidence caveat. For the first exact-head CI correction, reviewer `ses_da0098200ffeqDt0bG6jQ8TvwE` independently inspected the four-file diff SHA256 `5db95fa4a6e5d96f2fc8731791307c631e4bf4910bb017c3b67eac9442892161`. It found no P0–P3, but exact-head CI `48548389890` subsequently proved the first timer fix incomplete. For this revised correction, reviewer `ses_d9fff5e40ffeQZk9Z8RO2l4nOj` inspected `/private/var/folders/mr/z8wwjmr13c30csw2p9btb1q00000gp/T/opencode/cimd-save-timer-exact-v2.diff`, SHA256 `d0ca81e235a219e52ce5ffb921dc8988a36d264ba838307b4882a07908da3b58`, against `efce013a3943a0728432ba9174fe892c49d47a72`: **no P0–P3 findings**. It confirmed the synchronous fake-timer boundary and restoration before the asynchronous read, without weakening the turns/hops assertions. That static review does not recompute hashes, execute the suites, waive the four visual failures or turn red CI green. CI **48550916757** subsequently falsified the tested Save-owner explanation. The replacement timeout-scope diff is `/private/var/folders/mr/z8wwjmr13c30csw2p9btb1q00000gp/T/opencode/cimd-timeout-scope-exact.diff`, SHA256 `9a081b387876fc7519fb4dfb11768cb9ba903f85372386a61e7e01f93175d08f`; reviewer `ses_d9fea0320ffeHQdCbmuOcrhgh3` found **no P0–P2 correctness defects**. Its sole P3 was the stale "two adapters" inventory, corrected to "three" before delivery, with dependent hashes resynchronized. It confirmed the unchanged Copy assertions, mirrored reconstruction and scoped scheduler APIs; it also cautioned that fake timeouts remain a global count and this is not root-cause proof. Its review was static, not a test/digest run. Two inventory comments changed, but the timer configuration and product bytes are unchanged.

No direct-loopback browser check, focused test or CI result converts the disclosed flow-caption failure into acceptance. No merge, deployment, tenant call, credential action, sibling-kit change or parent submodule-pin change is authorized by this record.

## Current merge and `eb271e15…` record — 2026-12-12

This section supersedes the older `c158…`/Copy-timer/browser rectangles above. Current canonical revision is `eb271e15e17fdb92dceaeb933d79097c33cc700d`; the App uses the richer `ConsoleRunView` integration and Console-only auto-story files are in `web/src/console-story/`.

### Merge, source and CI

- Merge `33152878071f132e03f7a781cdab6bc19d6ea49a` has parents `8a068fd504c93d2cfdf0a22aef107f372ac8b19f` and `5e96eca601afa45b73d23d3d7155851a076d7f12`; no rebase or force-push. PR #64 remains DRAFT/OPEN/UNMERGED. The scoped merge diff contains no `web/src/story/` deletion.
- Exact-head CI run `48968285328` on `3315287…`: build 26s, doctor, forbidden-strings, gitleaks and Postman PASS; web tests FAIL. Fresh Air reproduces **317/317 server**, **1,620 web PASS / 9 SKIP / 4 FAIL**. Production build, doctor, content-pack validation and deployment-manifest dry run PASS on the same product sources; production build transforms **732 modules**. Source reconstruction/pins **9/9 PASS** against the clean detached `eb271e15…` checkout.
- The four failures are the stale supplied-graph count in lab-owned `console-readability.test.jsx:82` plus three canonical external-header/Reset cases below. The lab regression is corrected to assert canonical `groupedSupplied`: one grouped **6 operations** label and all six Activity records. Focused Air result: **7 PASS / 3 source-only SKIP**. Canonical product bytes and the two declared harness adapters remain unchanged.
- Fresh full Air gate after the lab-only expectation correction: **317/317 server PASS; 1,621 web PASS / 9 SKIP / 3 FAIL**, 67 web files pass / 1 fails. Remaining failures are only `ConsoleViews.test.jsx:3785`, `3980`, and `4021`, attributable to canonical `ConsoleViews.jsx:548–568` / `AgentColumn.jsx:794–822` as reviewed below. Candidate `2d0bad1195cc63adcd50a32e465225a3d2092b17` CI run `48969893690`: build 26s, doctor 9s, forbidden-strings 4s, gitleaks 5s and Postman 21s PASS; test FAIL 37s in the server step; web tests were skipped. The server failure was this new section's GitHub run link violating the shipped-repository host inventory at `server/test/packaging.test.js:215`; it was not a new product or web failure. With the URL stored as a plain run ID, packaging is **22/22 PASS** and full Air server is **317/317 PASS** on the final document-only increment. Independent one-file grouping review `ses_d95f1ad1fffeytHb6lv5SAtSeN`: **no P0–P3 findings**; all six Activity assertions retained and actor-description proof left to the canonical suite.

### Current browser evidence

Isolated production Mock endpoint `http://127.0.0.1:5271`; `/api/info` returns `source:"mock"`, `realAvailable:false`; configured PF origin is the required `pf.invalid`; no external request or browser JS error occurred. The owned server PID 26323 was stopped and its listener verified closed. Evidence root: `/private/var/folders/mr/z8wwjmr13c30csw2p9btb1q00000gp/T/opencode/cimd-eb271e15-browser/`.

| Required check | Result / current evidence |
|---|---|
| 1600×1000, 1440×900, 1280×800, 375×812; light/dark; initial → tester → Reset | Captured all eight combinations and inspected desktop, phone and supplementary 2000px captures. `*-load.png`, `*-run.png`, `*-reset.png`; per-run `*.json`. |
| Tester result and truthful refusal evidence | **PASS** all eight: **Run complete · 18 of 18 steps · Complete**, no contradictory overall Refused banner; individual refusal records remain in Activity. |
| Compact intro, controls and four working columns | **PASS:** desktop title/summary at y69–118.781; input/Send bottoms at most 596.531 initial and 942.375 completed; phone bottoms 183.188 and 267.188. Desktop first-track width **260px**; 1600 other tracks 357.141/535.703/357.156px; 1440 311.422/467.141/311.438px; 1280 300/378/252px. |
| Full-height working columns | **PASS:** grid track y/bottom 152.375/955.375 (1600), 153.969/854.969 (1440), 153.969/754.969 (1280). Tokens borders extend 1px below the other cards, matching the 803/800/701px measured grid. |
| Populated idle diagram | **FAIL visibility:** the neutral two-actor graph exists below the working columns, but is not in the desktop first screen. Initial page heights 1105 (1600), 1006 (1440), 906 (1280). |
| Desktop populated request flow, caption/legend/actor clearance | **PARTIAL:** current grouped **18 operations** is unclipped and clears both legend and actor boxes at all three desktop widths. **FAIL first-screen visibility:** actor boxes are entirely below each viewport. |
| Phone request flow and external guide | **FAIL:** current actors are y351.250–421.250 and caption y319.125–343.375, mutually clear. The canvas is y270.188–470.188 with the external guide intended at y470.188–500.188, but final `console.css:539` overrides `overflow:visible` from line 521 with `overflow:hidden`. The guide is clipped/overlapped by the next Preset Prompts panel; the actor's long subtitle also clips here. See current `375x812-flow.png` and `*-run.png`, not the older 230px rectangles. |
| Sequence labels | **PASS:** full-size SVG 1195×1214px; 18 step labels, all within it. Scroller 1195/1009px desktop and 1195/315px phone; `scrollLeft` reaches 186 and 880 respectively. No text shrinking or label disabling. |
| Show details | **PASS:** global Show details → Sequence and per-turn Show details both add **zero `/api/chat` requests** at desktop/phone × light/dark; selected Evidence is populated. |
| Reset | **PASS browser production path:** all eight combinations clear evidence and composer without repeating a request. This does not waive the three canonical fixture failures. |
| Current screenshot/light-dark exception | Visual acceptance remains **HOLD**, not inferred from the compact introduction, completed run or Sequence passes. |

Current geometry JSON: `*-flow-geometry-new.json`, `1600x1000-{light,dark}-details.json`, `375x812-{light,dark}-details.json`; flow-only images are `*-flow.png`. Supplementary 2000px is not a substitute for a required viewport.

### Exact kit-owned blockers after review

1. **Canonical external-header Reset coordination (P1)** — `web/src/agent-run/ConsoleViews.jsx:548–568` plus `AgentColumn.jsx:794–822`: the external-shell fixtures with their own `onStartOver` produce terminal Reset before the asynchronous prerequisite and two starts at `ConsoleViews.test.jsx:3980` and `4021`; prerequisite expectation at line 3785 receives one start instead of zero. `web/src/ConsoleRunView.jsx:129–143` intentionally supplies neither `layoutProps.onStartOver` nor `shellBar.resetStartOver`, so this was not reproduced in CIMD's production browser path.
2. **Desktop layout (P2)** — canonical `console.css:44–51` orders the full-height working grid before the diagram; `ConsoleViews.jsx:176–279` independently calculates its height. Completed-run canvas/actor positions: **960.375 / 1028.813–1098.813 at 1600×1000**; **860.969 / 929.406–999.406 at 1440×900**; **760.969 / 829.406–899.406 at 1280×800**. 2000px supplementary capture uses the same allocation.
3. **Phone clipping (P2)** — canonical `console.css:521–530` reserves the external guide but line 539 restores canvas clipping. In addition, phone Chat is content-sized while `ConsoleRunView.jsx`'s working grid is still a `data-seven-tracks` grid: its prompts/Activity use the compact small-panel defaults, so the completed diagram starts y270.188, just after Chat ends y265.188, even though base visual order assigns Chat first, diagram second and prompts third. The actual packed order is Chat → diagram → prompts. These are canonical sizing/interaction questions, not undocumented lab CSS overrides.
4. **Stale grouping regression (P2)** — former `console-readability.test.jsx:74–82` contradicted canonical `TopologyView.jsx:661–688`; the lab-only test expectation is corrected, with no weakening of Activity evidence coverage.

Independent exact-diff review `ses_d95fbaa40ffew6EZXqzl911wOS` supplied these four findings and confirmed no unrelated Story deletion or Console/Details ownership regression. It was read-only: it did not rerun tests, recalculate hashes or compare canonical bytes. The previous four failures are thereby explained, not “fixed by review.” No canonical Reset or geometry blocker is waived.
