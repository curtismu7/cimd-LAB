# Learn section tabs spec

**Status:** implementation and local verification complete; awaiting GitHub CI and owner merge/redeploy approval  **Owner:** curtismu7

## Goal
Split the long Learn page into its nine existing numbered sections, one visible at a time, so readers can choose a topic without losing the existing content or guided features.

## Acceptance criteria
1. Learn initially shows **1 What CIMD is** and a labelled secondary tablist of nine topics. Each tab opens only its existing section, including the diagram and controls in section 3; the existing top-level tabs are unchanged.
2. Tabs use ARIA `tab`/`tabpanel` relationships, a single tab stop, and Arrow Left/Right plus Home/End. Selection follows focus, and the selected tab is focused after keyboard navigation.
3. Tab changes leave the other eight sections out of the document. Top-level Reset returns Learn to its first section; leaving and returning to Learn uses the existing top-level reset behavior.
4. Story mode's opening target remains section 1. Before its registration-math bubble, Story selects **2 The registration problem, in full** through the page's own tab button.
5. All existing claims, citations, inputs, validation text and source lists remain available in their respective sections. The tab row scrolls horizontally when nine topics cannot fit rather than widening the page or clipping controls.
6. Full web/server suites, production build and doctor pass; story/run-observability/shared-UI pins and CSS checks remain valid. Browser proof covers pointer selection, keyboard navigation, Reset, Story's second Learn bubble, light/dark desktop and phone layouts, with no horizontal document overflow or console errors.

## Unhappy paths
- Repeatedly selecting a tab is idempotent; the same section stays selected without duplicate actions.
- Long labels and the nine-tab row remain usable at 390px. Hidden sections cannot receive focus.
- An unavailable tab target is not silently substituted: Story follows its existing no-target error behavior if the expected section/button is missing.
- The registration illustration keeps its bounded numeric behavior inside its own tab.

## Out of scope
No copy or product-claim changes; no authentication, PF connection, routing URL scheme, persistence across a full reload, shared component edits, or additional motion.

## Protected / must not break
Existing top-level keyboard tabs, Story engine/wiring, diagram simulation/Reset, sign-in and Mock/Real controls, shared styles and their pins, and loopback-only deployment. The separately owner-approved live-lane `.env` update is deployment configuration only: no environment, authentication or deployment file is part of this Learn-tabs diff.

## Verification plan
Add focused Learn/Story regressions, run full local suites/build/doctor and shared checks, inspect the actual diff independently, then exercise a throwaway loopback server with desktop/phone Playwright screenshots. Local deployment uses the protected settings unchanged; no real PF request or real login is part of this UI verification. Merge/redeploy on the owner's direction in this conversation, followed by CI verification.

## Local verification results

- Node 26.8.2: **280 server tests and 370 web tests** pass; production build, doctor and content-pack validation pass.
- Story, run-observability and shared stylesheet pins pass. The standalone UI-pattern checker reports all seven current pages clean. The unchanged pinned Story stylesheet retains its pre-existing `!important` notice from `check-css.sh`; no shared/vendored file is modified here.
- Chromium desktop and 390px evidence covers all nine topics, ARIA/focus and Arrow/Home/End navigation, unclipped focus rings, no document overflow, bounded Calculator inputs, diagram simulation, shell Reset, light/dark themes, Story advance/Back, end-of-story Restart and replay. No console or page errors.
- The final scroll regression has a red/green mutation check: removing the explicit nearest-edge scroll and changing `inline` to `center` each fail the test; the restored implementation passes.
- Independent review found no remaining defects in the implementation or strengthened regression test. GitHub CI, merge and any UI redeploy remain pending owner action.
