# CIMD Console six-fix adoption and browser verification

**Status:** owner-approved draft PR #66; missing canonical supplier locally repaired and independently reviewed  **Owner:** curtismu7  **Tier:** 2  **Lane:** `feat/console-six-fix-verification`

## Goal

Re-vendor CIMD's Console and its pinned shared evidence/shell dependencies from the merged, independently reviewed canonical PR #1274 head `fd2b93bb894ffa61f5e642dfc42771b1e8f0a86d`, then measure the six specified Console behaviors in Mock desktop Chromium without touching the owner's in-flight A2A `RequestNavigator` files or accepting them as canonical.

## Acceptance criteria

1. Canonical base and imported source are recorded; every imported file matches that immutable source, subject only to the already-declared CIMD import/adaptation checks.
2. The canonical revision advances in the existing source/pin assertions. No allowed-file exclusion, pin comparison, mutation check or inventory assertion is removed or weakened.
3. The full Node 26 server/web suites, production build, doctor, content validation, pin/UI/immutable-supplier checks and no-attribution check pass locally. Any pre-existing local-tool limitation is named.
4. In isolated Mock desktop Chrome/Chromium, the teaching-server preset exercises initial load, a completed expected-refusal run, and Reset at 1600×1000 and 1440×900 in light and dark. Record title/summary/journey ordering, run-decision/per-hop refusal truth, supplied actors and grouped repeated routes, Sequence labels and intrinsic overflow, prompt input/Send bounds and document overflow. Inspect screenshots.
5. The separate 375×812 failures and intrinsic-Sequence horizontal-scroll limitation in the canonical spec are reported, not silently called fixed. No phone expansion is claimed.
6. Save the exact diff for independent P0–P3 review, resolve findings and rerun affected checks. Owner subsequently approved commit/push and draft PR #66 with its configured CI; no deployment, Real/PF call, credentials, container or merge action.

## Unhappy paths and regressions

- No run: retain the truthful empty Console; do not invent CIMD actors.
- Expected denied hop: the overall completed/PERMIT decision is primary, while per-hop denial remains. The CIMD adapter receives an explicit `expectedRefusal` fact from the tester result, rather than inferring denial from its own Activity prose. A false or mismatched expectation remains an error.
- Repeated local-guide records: for the loopback tester, supply explicit `h1…h15` routes with the shared caption `Lab checks`, including the returned `CIMD lab` actor and the three pre-run actors. Canonical matching and supplied-route grouping retain every real record under one compact route; Activity and Details retain all full titles/results. No canonical caption API or adapter hook is added.
- Reset: restore the preset and empty run with no fabricated evidence.
- Responsive controls, palette and type floor: existing local adaptations and tests remain enforced.
- Missing canonical dependency: advance every affected existing manifest and source comparator together; do not weaken immutable-supplier checks.

## Out of scope

Canonical edits, actor-position persistence, Requests/`RequestNavigator`, phone repair, new host APIs or parser, deployment, live PingFederate, credentials, merges, publication and pin PRs in other repositories.

## Verification evidence

All browser evidence is from the rebuilt production bundle on the isolated Mock-only server `127.0.0.1:5312`, with `PF_BASE_URL` unset. No Real/PF request or credential was used. Chromium was inspected and measured at both desktop sizes in both themes. Screenshots, `verify.py` and `results.json` are in the session scratch directory `cimd-six-browser`, not the repository.

- **Initial and Reset:** the summary precedes the four journey steps. Three named idle actors are present, with no supplied routes, Activity rows, overall decision, or fabricated token evidence. Reset restores that state, the preset and empty composer. At 1600×1000 the preset/input/Send bottoms are **559.16/651.44/651.44px**; at 1440×900 they are **595.86/706.39/706.39px**. Document width equals the viewport in every case.
- **Completed tester:** the overall state is **Complete · PERMIT**, with 15 Activity rows. The **13** matched refusal expectations remain per-hop `deny` records and the secondary banner says `Expected refusal matched the returned lab response.` One `Lab checks` route captions **all steps 1–15**. Four named actors and the complete caption fit inside the measured diagram canvas; `data-fit="true"` is set. The caption is 264.73px wide with no element-level horizontal overflow. Completed preset/input/Send bottoms are **693.45/938.56/938.56px** at 1600×1000 and **714.16/839.27/839.27px** at 1440×900. There were no page JavaScript errors or document-level horizontal overflow.
- **Sequence:** all 15 label boxes are present, readable and vertically contained, with 16px text. Browser text metrics report a **1px** ascent overhang above each painted label box; pictures are not missing or clipped by the label box. The evidence images were inspected in both themes. At 1600px the 937px SVG fits a 937px scroller; at 1440px the same 937px SVG is horizontally scrollable in an 881px client region. Narrow-panel panning is intentional; no font reduction or phone repair is introduced.
- **Static gates:** Node **26.8.2** server tests passed **310/310**. Production build passed (**727 modules**), and doctor passed against `5312` (PingFederate explicitly unconfigured). Content-pack, canonical UI stylesheet/hash, no-attribution and `git diff --check` checks passed. `TopologyView.jsx` compares byte-for-byte with canonical `fd2b93bb…`. Focused source reconciliation/pins, adapter and Reset-contract tests passed **21/21** with the immutable canonical checkout supplied explicitly.
- **Runner evidence:** Air has no `.git` in its synced copy, so its full run stops on the existing `git diff` pin guard; that check was not weakened. The tracked web gate runs locally with the real canonical checkout and only the unrelated untracked Start-over suite excluded: **60/60 files, 1207/1207 tests passed** on Node 26.8.2. The separate untracked `top-menu-startover.test.jsx` retains **4/4 failures** against its incompatible Start-over API assumptions; it was not modified or counted as passing. The root `node_modules` symlink is excluded. Canonical `startupGreeting.js` is now inventoried and published with the same pinned revision.

- **Published CI and repair:** PR #66's first head `09d8b783` failed build, doctor and Postman because canonical `ConsumerStarter` imports `./startupGreeting` but its supplier was excluded from the commit. A fresh archive of that head reproduced the failure at 726 transformed modules. The follow-up includes the byte-identical canonical three-line supplier and its existing inventory entry; an archive plus those exact code/manifest hunks builds **727 modules**. Focused pin/adapter/Reset checks pass **21/21** and doctor passes on free port 5312 with PingFederate unconfigured. No application or UI change is introduced by this repair; no new browser-matrix claim is made. The initial CI web test job was cancelled with 12 tests passing, not reported as a complete run; final CI is the gate for the repaired published head.

### Canonical limitations retained

The separately supplied canonical evidence at 375×812 still fails first-viewport containment: preset bottom 1197.828px, input bottom 1103.094px and Send bottom 1105.094px against the 812px viewport, plus 425px document width against 375px, in both themes. This adoption does not claim to resolve phone containment.

Canonical 18-label Sequence evidence uses a 1,195px SVG at 16px; only a subregion is initially visible through a 528px panel. Horizontal scrolling remains expected for genuine narrow-panel content and this adoption does not claim full-panel initial visibility.

### Independent exact-diff review

An independent reviewer examined the exact saved tracked patch (SHA-256 `ce8615d7eee23716c061427e1d728dea11b59a367887981dc1c3fb08bac3685e`) plus this spec and `topMenuResetContract.test.jsx`, with named owner untracked files explicitly excluded. **No concrete P0–P3 code defects were found.** Refusal/failure precedence, record retention, reveal/hold behavior, Reset, hooks, fit fallback and canonical pins were reviewed.

Review limitations: the read-only reviewer did not independently rerun the reported gates or browser matrix. Canonical source fidelity does not prove geometry for every extreme topology or container size. Reset tests do not exhaust all mount/queue/rapid-reset interleavings. Phone containment, measured Sequence text-ascent overhang, narrow-panel panning and the separately reported untracked Start-over assumptions remain explicitly unresolved/out of scope, not hidden by this verdict.

The follow-up review caught that the first supplier-review patch still omitted the untracked greeting file; the regenerated four-file patch includes it explicitly. Independent review of that actual patch found **P1 resolved and no remaining concrete P0–P3 findings**. That reviewer did not independently rerun the clean-archive build or focused checks.
