# Console four corrections spec

**Status:** implemented, independently reviewed and locally verified; exact-head CI pending  **Owner:** curtismu7  **Tier:** 2  **Branch:** `feat/console-ui` / draft PR #64

## Goal

Correct four specific defects in the shared Console and Details without changing a vendored pin: explain the two CIMD actors accurately, keep an overall passing run from announcing a stopped outcome, and put all nine lab tabs below the same header in both destinations.

## Acceptance criteria

1. A tester run's Console actor cards name `client` as the CIMD client whose metadata document is fetched and `authorization-server` as the lab's teaching authorization server. The original run still supplies every actor and route.
2. A fully revealed tester run whose overall outcome is `PERMIT` has no `Stopped at step …` Agent line. Expected individual refused hops remain REFUSED. An overall `DENY`, an unfinished run and a run without an outcome retain the existing halted, working or unknown-outcome behavior.
3. Console and Details each render one nine-tab Views row immediately after the single kit ShellBar; each existing tab remains usable and keyboard navigation preserves the mounted conversation/composer.
4. The Sequence label clipping is classified by exact source. If it is kit-owned, document its canonical file and lines under **Standard gaps**, with no vendored-file or lab-CSS patch; fresh screenshots report what remains visible.
5. Focused regressions fail at `eeec4d8e406802a80bfd587f15f69d952ca53239` and pass with the scoped changes. Full suites/build/checks pass and independent review has no unaddressed correctness finding.
6. Fresh isolated Mock production screenshots cover Console and Details at 1600px and 375px in light and dark. Each image is personally inspected. The proof uses only `PF_BASE_URL=https://pf.invalid:9031`, makes no off-origin request, and CI passes on the exact final remote head. PR #64 stays draft and unmerged.

## Unhappy paths

- Expected tester refusals do not redefine the overall outcome, while an explicit refused run remains refused.
- No run, an unrevealed run and unknown actor ids do not receive fabricated status or actor descriptions.
- Long Sequence labels retain their full textual evidence in other views; truncation is not falsely claimed fixed.
- The 375px screenshot and document-width measurement disclose rather than hide any remaining shared-kit overflow.

## Protected / out of scope

No merge, deploy, live Real check, credential or tenant operation, submodule or sibling-kit change, vendored-kit edit, unrelated visual refinement, or modification/staging of the existing `web/src/story/` deletions. No change to run engines, tester assertions, individual hop outcomes or the existing flattened Console decision wiring.

## Verification plan

Add server/web/App regressions first and record their pre-fix failures. Run the full local gate (document any Air fallback), production build, pin checks, doctor/content-pack and design detector. Inspect fresh four-size/theme Console/Details captures in one bounded pass and correct only scoped defects. Review the exact scoped diff independently, commit explicit files only, push to draft #64, and run CI against the pushed SHA.

## Verification receipt

- Actor descriptions, PERMIT-versus-stopped wording and header/tab placement each failed in pre-fix reproductions at `eeec4d8e406802a80bfd587f15f69d952ca53239`; focused App/adapter regressions now cover them. Negative coverage keeps DENY and unknown outcome stopped and an unfinished PERMIT run running, while an explicit PingFederate probe gets its own actor description.
- The focused App/adapter/readability set passes 56/56. The additional-actor test failed before metadata-only overlays were derived from the complete cast; the unfinished test now has a shown denied hop and non-null `last`, so it actually protects `live.done`. Heavy-test Air offload was unavailable (`air-test` exit 3); local verification is the documented fallback. The final full run after review corrections passes 312/312 server and 1,312 web plus four documented skips. Build, doctor, content-pack, pin/UI-standard/no-attribution, audit and design-detector checks pass. Advisory agent-standard findings and the two kit visual gaps remain disclosed.
- Production Mock browser proof uses image `cimd-console-four-proof:20261208` and only `PF_BASE_URL=https://pf.invalid:9031`. The corrected harness passes 41/41: one explicit tester request, no navigation rerun, zero cross-origin requests, and zero page/console/HTTP errors.
- All eight fresh Console/Details screenshots at 1600px/375px in light/dark were personally inspected with the View menu closed. One header is followed by the nine tabs; tester actors have the intended descriptions; overall completion is truthful; all 18 evidence hops and 13 deny rows remain. Fresh 375px document widths are exactly 375px for both destinations/themes. The earlier 415px overflow did not reproduce, but no underlying kit-cap change is claimed.
- Remaining kit-owned findings are documented in `docs/FINAL-UI-CONVERSION.md`: graph supply disables grouping at `TopologyView.jsx:376` and Sequence label layout clips at the natural-width drawing viewport (`SequenceView.jsx:172–212,312–358`). The compact API request-line ellipsis at `evidence.css:97–106` is not the `.sq-al` label mechanism. Neither is called fixed; no vendored file or masking lab CSS was changed.
- Independent exact-diff re-review reports **no remaining P0–P3 findings**. Reviewed patch SHA-256 `e8887fc0db347adf4ca15dc8ecdeaaa5f17b140728e4e41ecd4643dfc2702677`; this receipt line is the only post-review documentation change. The reviewer was read-only/static and did not independently reproduce execution evidence. Exact-final-remote-head CI remains pending.
