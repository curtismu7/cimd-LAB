# Agent companion dock spec

**Status:** agreed, implementation in progress  **Owner:** curtismu7

## Goal

Keep CIMD's scripted agent chat available beside the other lab views. A wide-screen companion column, drag-to-undock, resizing, and browser-window pop-out let a presenter inspect the lab and chat together without losing an in-progress conversation. The Agent chat tab remains the full-width inline view and the way to reopen a closed companion. This supersedes the earlier rule that an ordinary tab switch cancels the chat.

## Acceptance criteria

1. All seven tabs and the existing header, Mock/Real, Story, Help, Talk track and Reset controls remain. Agent chat is selected initially with chat inline below the normal main content. Selecting another desktop view opens a labeled right-hand `Agent chat` complementary column beside that view; the main content remains usable, with no backdrop or focus trap.
2. Dragging the companion header switches to the shared non-modal floating dialog and moves the existing chat DOM there without remounting its input, messages, busy operation or wrapper state. The floating dialog retains eight-direction resize, keyboard movement/resizing and a return-to-column control. Its browser-window Pop out uses the shared same-origin implementation; the shared placeholder's Close window action returns the chat to the column without clearing it. The dialog's Close/Escape also returns to the column rather than discarding the conversation; the column's Close hides it.
3. The column has an accessible left-edge pointer resizer and focused-divider Arrow/Shift+Arrow resizing, saved and bounded to 300–560px. The floating size and position are remembered separately. Reset clears conversation, evidence and pending work whichever surface is open; opting into closed resets the companion state. Start over and Retry keep their existing meanings. A mode switch resets the existing chat and does not claim an LLM or gateway connection.
4. An observability handoff selects exactly the requested tester or local-gateway run, hides the companion without disrupting the chat, and leaves it available from Agent chat. No general HTML, unsafe URL or untrusted tool output is introduced.
5. At 899px and below there is no two-column squeeze: every view retains its normal inline Agent chat below the main content; desktop-only controls are not shown. Generic phone and desktop light/dark screenshots show no unintended horizontal page overflow, clipped chat form or duplicate landmark.
6. Focused component tests, reset/late-response/evidence integration tests, Node 26 server and web suites, production build and repo UI gates pass. Independent review and fresh CI precede merge. The verified candidate is previewed in the real browser; only owner-authorized merged main is deployed to the existing local loopback-only CIMD service.

## Unhappy paths

- Closing the companion hides it only. Agent chat reopens the same conversation in its inline view; no automatic re-dock moves focus unexpectedly.
- Blocked pop-up displays the shared honest recovery and leaves the floating chat visible and usable.
- Repeated/invalid stored geometry is bounded; narrow windows use inline chat without pointer drag handles.
- A late response cannot restore a Reset/cleared conversation. A pop-out gaining focus suppresses the shared shell's presenter shortcut; normal Agent chat and other app keyboard behavior remain.
- Missing chat metadata, request failure, Retry and exact-run deletion use the existing local recovery text; no output claims a live model, OAuth exchange or real MCP call.

## Out of scope

No edits to pinned shared ChatPanel, shared CSS or shared FloatingDialog; no dependency or persistence server; no LLM, real MCP tools, tenant change, `client.dev` change, hosted deploy or remote environment change.

## Protected / must not break

Seven-tab keyboard navigation, existing evidence/Retry flows and one-shot observation handoffs, Reset cancellation, server-side credentials, PingFederate-only Real sign-in, story/dialog behavior, CSS tokens and pins, original protected checkout.

## Verification plan

Add component coverage for stable chat DOM and state across dock/drag/popup, both resize paths, blocked popup, keyboard and phone layout, closing/reopening and reset. Run focused regressions then the complete CIMD server/web gate and UI/content checks. Inspect desktop light/dark with dock and floating/pop-out states and 375px phone inline chat. Review the actual branch diff before any merge or local deployment.
