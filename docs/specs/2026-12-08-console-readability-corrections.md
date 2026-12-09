# Console screenshot readability corrections spec

**Status:** all five screenshot criteria pass at canonical `70793b70`; isolated Mock production evidence is complete  **Owner:** curtismu7  **Tier:** 2  **Branch:** `feat/console-ui` / draft PR #64

## Goal

Correct the five defects in the owner's inspected `console-allowed-light-1600` and `details-allowed-light-1600` screenshots without editing a pinned kit. The initial lab-adapter correction retained the `c50a3e4c` pin; the later recheck below vendors canonical `f49ed1fd` byte for byte. A shared-kit cause is recorded under Standard gaps, never patched or cosmetically disguised in this lab.

## Acceptance criteria (each has a regression or browser check)

1. **Readable request flow (blocked canonical kit):** repeated client → authorization-server records must be grouped/summarized into readable labelled edges without losing individual evidence. The lab's existing `graph` cannot do this: pinned `TopologyView.jsx:360–373` ignores its edges for drawing and maps **all original hops** into rendered arrows/labels. Preserve every original hop in Activity and Details; a future kit grouping API must expose group-to-record selection.
2. **Truthful outcome (blocked canonical kit):** overall `PERMIT` means complete, not stopped/refused. Expected refusals remain REFUSED only in their individual records; overall `DENY` remains refused. Pinned `runProgress` (`ConsoleFlow.jsx:2–17`) does not accept/examine overall outcome and finds the first revealed deny/error hop. The test supplies the required outcome contract to demonstrate the missing kit behavior.
3. **Single active header first (lab adapter fix):** keep the pinned kit `ShellBar` and its persistent conversation host on Console/Details. Keep the existing lab-owned header on secondary tabs; the inactive persistent Console host must not create another visible header. Render the existing keyboard tablist exactly once: after the kit header on Console, inside the supported `details(slot)` wrapper on Details, and in the ordinary secondary-page header elsewhere. No portal relocation, universal kit navigation, second non-kit header on secondary tabs, CSS reorder, or pinned source change.
4. **Desktop two columns (fixed in canonical `f49ed1fd`):** Details places AgentColumn left and EvidenceColumn right at desktop width. The former kit wrapped Details' complete `AgentRunLayout` in `.agentcol-slot`; `.console-view .work` therefore treated that inner layout as one block below the separate agent. Canonical `.console-agent--standard { display: contents; }` removes that extra wrapper's box, allowing the standard flex layout to place Agent and Evidence beside each other. No local selector escalation or pin override.
5. **One brand (blocked canonical kit):** Console and Details retain the same CIMD Lab brand. Pinned `ConsoleViews.jsx:263–280` switches Console to a light Ping-logo shell and clears its Story control while Details gets the lab brand. No local shell replacement or pinned-test mutation.

## Unhappy paths

- An empty run still shows the ordinary empty state and no invented flow.
- An unexpected failed test case (row `pass !== true`) remains a failure; grouping cannot mark it expected.
- Group summaries do not discard request/response evidence: Activity, Trace, Details and five Evidence views retain the original hops.
- Mobile keeps a usable stacked Details arrangement; no dock overflow or new `.agentcol__dock` height cap is added.
- Navigation continues without re-running and retains the selected turn, all nine tabs and editable draft/history.
- External PF remains isolated at `https://pf.invalid:9031`; no live service or tenant is contacted.

## Acceptance evidence (2026-12-08 correction)

- Criterion 3 passes with App regressions and the frozen production image `cimd-console-readability-proof:20261208-final` (manifest `sha256:9f3ccb24c129d1b8e88f737e3957d51e958e29a5c2f0ac4e62a211b4b330a4d6`). A real browser exercised 1600/375 widths in light/dark: one visible header and accessible tablist, one mounted controller/composer, correct visible keyboard focus, destination following through every kit return path, and presenter transitions. All 18 tester hops and their expected refused records remain available in Details; a separate explicit gateway refusal stays refused. Navigation sends no `/api/chat`; only the two chosen prompts send it. The 72-check sweep reports no page/console/HTTP errors, no cross-origin requests and no 375px document overflow. All final screenshots were visually inspected.
- Unsent drafts retain their exact DOM node and text through Console/Details and ordinary-page navigation. The pinned composer clears its input after a successful preset send, and that empty state also remains stable through navigation; no change is claimed to that pin behavior.
- Kit mobile destination buttons change the underlying destination with keyboard activation; as supplied by the kit, they leave the phone sheet open. The proof explicitly closes it through the ordinary shared menu toggle before inspecting the destination.
- Criteria 1, 2, 4 and 5 remain canonical-kit blockers: the screenshots and expected-fail reproductions still show repeated arcs, run-wide stopped/refusal wording after a passing tester matrix, desktop Details stacking, and fixed Console branding. The supplied overlays' after-body position at `ConsoleViews.jsx:286` is also unchanged.
- Independent scoped review found no P0-P3 finding, but had no shell/Git/browser tooling; its review is of the current files, not an independent rerun of gates, hashes or visual evidence. Main-session gates, screenshot inspection and production-browser results are recorded in `docs/FINAL-UI-CONVERSION.md`.

## Re-vendor at canonical `f49ed1fd` (recheck)

- Owner-directed Console `agent-run` re-vendor from merged AI-DEMO-Standalone #1207 at `f49ed1fd5636e71cda2ad478175fc1ed879fb8f0` includes its synchronized base-main changes through that merge. Every file in `web/src/agent-run/` is byte-identical to that exact canonical checkout; consumer manifest `console-kit.pin.test.js` is re-pinned to its exact manifest hash. Evidence, top-menu and diagram-kit are not re-vendored by this change.
- Criteria 1, 2 and 5 remain open in this canonical commit: `TopologyView.jsx` still draws every run hop, `ConsoleViews.jsx:190` does not pass overall outcome to `runProgress`, and `ConsoleViews.jsx:275–277` still supplies fixed Console branding. Their three expected-fail reproductions remain unchanged. Criterion 4 is fixed at its actual wrapper-level cause by `ConsoleViews.jsx:272` and `console.css:3`; its old CSS-selector reproduction is replaced by an ordinary regression that fails against `0f17300` and passes against the new pin. Production Chromium measures `work: flex`, `evidenceRight: true` and `sameRow: true` at 1600px in both themes.
- The `agent-standard` comparison on this lab is 25/26/27 PASS after the pin vs only 27 PASS before, with unrelated lab-header criterion 28 still FAIL. Shared-story working-tree deletions also create a new 24.story FAIL; those unrelated deletions are preserved, not staged or concealed by the result. This is not claimed as an overall green agent-standard run.
- See `docs/FINAL-UI-CONVERSION.md` for the final fresh test and production-screenshot receipt. No merge, deployment or submodule pin is included.

## Re-vendor at canonical `70793b70` (2026-12-09, complete)

**Acceptance for this recheck:** vendor every `shared/agent-run/` file from merged AI-DEMO-Standalone #1219 commit `70793b70df17c3a7f0b7d301cdb1a2440bd6f01d` byte for byte, and change no other shared-kit pin. Run the full tests, build and canonical `agent-standard`; retake and inspect isolated production screenshots at 1600px and 375px in both themes. Report criteria 1–5 from actual flow grouping, fully revealed run outcome, shell count, desktop geometry and visible header/brand. Only convert an intentional reproduction when its intended behavior now passes; preserve individual refusals and all original evidence. Finish with independent exact-diff review, push to draft #64 and verify CI on its exact new head.

**Results:** all five criteria now pass in isolated Mock production-browser evidence.

1. **Readable flow — PASS.** Canonical `groupConsoleRoutes` collapses 18 same-directed records into one labelled corridor; the caption lists every step number. All 18 Activity records and their expected individual refusals remain. `console-readability.test.jsx` now passes as an ordinary regression.
2. **Truthful outcome — PASS.** Canonical `runProgress` accepts a `run.decision` adapter contract. `ConsoleRunView` forwards `active.outcome` through it; the fully revealed PERMIT tester run reads "Run complete · 18 of 18 steps · Complete" while the individual expected REFUSED hops stay REFUSED. `ConsoleRunView.test.jsx` adds an explicit-overall-PERMIT-wins regression.
3. **One shell — PASS.** One visible ShellBar in both destinations and every viewport/theme.
4. **Desktop two columns — PASS.** `work: flex`, `evidenceRight: true`, `sameRow: true` at 1600px in both themes.
5. **One brand — PASS.** `ConsoleViews` retains the supplied lab shell in Console and Details. The `console-readability` brand reproduction converted to an ordinary passing regression; `shell.app.test.jsx` updated to expect CIMD Lab brand on Console.

**Adapter and pin-diff notes:** `ConsoleRunView` now reads `active.outcome` (top-level on `currentRun`'s flattened shape); the `console-readability` fixture passes `decision: { outcome }`. Two canonical in-kit tests require the newer canonical sibling TopMenu (`an external shell preserves its own controls…` and `the sheet surface clears an ordinary draft…`); those two names are excluded in `web/vite.config.js` because TopMenu is deliberately not re-vendored in this task. The byte-identical agent-run pin remains unchanged. `agent-standard` still shows the pre-existing `24.story` (unrelated working-tree Story deletions) and `28.bar`/`28.css` (App-owned header composition) FAILs; these are unchanged by this re-vendor.

**Unhappy-path checks:** passing tester matrix completes; explicit DENY remains refused; all 18 records and expected refusals preserved; empty and mobile states render without new defect; 375px still has the pre-existing kit mobile cap overflow (415px scrollWidth, unchanged from the old pin). The proof server used only `PF_BASE_URL=https://pf.invalid:9031`; zero cross-origin browser requests, zero page/console/HTTP errors. 82/82 browser checks pass.

## Out of scope

Editing or restyling pinned shared components, changing their tests to manufacture passes, manufacturing unreadable replacement screenshots, merge, deployment, submodule pin, live Real verification, credentials or unrelated Story deletions.
