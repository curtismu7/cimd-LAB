# Console screenshot readability corrections spec

**Status:** implemented, locally verified; canonical-kit criteria remain open  **Owner:** curtismu7  **Tier:** 2  **Branch:** `feat/console-ui` / draft PR #64

## Goal

Correct the five defects in the owner's inspected `console-allowed-light-1600` and `details-allowed-light-1600` screenshots without changing the exact `c50a3e4c` agent-run/evidence/top-menu pin. A shared-kit cause is recorded with its source file and line under Standard gaps, never patched or cosmetically disguised in this lab.

## Acceptance criteria (each has a regression or browser check)

1. **Readable request flow (blocked canonical kit):** repeated client → authorization-server records must be grouped/summarized into readable labelled edges without losing individual evidence. The lab's existing `graph` cannot do this: pinned `TopologyView.jsx:341–371` ignores its edges for drawing and maps **all original hops** into rendered arrows/labels. Preserve every original hop in Activity and Details; a future kit grouping API must expose group-to-record selection.
2. **Truthful outcome (blocked canonical kit):** overall `PERMIT` means complete, not stopped/refused. Expected refusals remain REFUSED only in their individual records; overall `DENY` remains refused. Pinned `runProgress` (`ConsoleFlow.jsx:2–17`) does not accept/examine overall outcome and considers only the last revealed hop. The test supplies the required outcome contract to demonstrate the missing kit behavior.
3. **Single active header first (lab adapter fix):** keep the pinned kit `ShellBar` and its persistent conversation host on Console/Details. Keep the existing lab-owned header on secondary tabs; the inactive persistent Console host must not create another visible header. Render the existing keyboard tablist exactly once: after the kit header on Console, inside the supported `details(slot)` wrapper on Details, and in the ordinary secondary-page header elsewhere. No portal relocation, universal kit navigation, second non-kit header on secondary tabs, CSS reorder, or pinned source change.
4. **Desktop two columns (blocked canonical kit):** Details places AgentColumn left and EvidenceColumn right at desktop width. Pinned `console.css:215–219` globally forces `.console-view .work` to block, hides placement controls and makes the agent full width, overriding `agent-run.css:3,44,103`. No local selector escalation or pin override.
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

## Out of scope

Editing or restyling pinned shared components, changing their tests to manufacture passes, manufacturing unreadable replacement screenshots, merge, deployment, submodule pin, live Real verification, credentials or unrelated Story deletions.
