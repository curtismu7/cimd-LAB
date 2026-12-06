# Agent-chat default spec

**Status:** implementation ready for verification  **Owner:** curtismu7

## Goal

CIMD Lab opens on a shared-panel conversation. Fixed CIMD explanations guide the presenter; supported executable prompts reuse the existing loopback tester and offline gateway simulation, with their evidence beside the reply.

## Acceptance criteria

1. `Agent chat` is selected on first render. All seven existing tabs, Story, dialogs, header Mock/Real, Reset and presenter controls remain available.
2. The panel labels its bounded, scripted behavior. Mock uses no model; this integration adds no model SDK or live-model credential. The existing Real mode remains PingFederate-only and an unconfigured Real chat gives a named recovery, never an LLM or MCP-success claim.
3. The tester prompt uses `POST /api/tester/run`; the gateway prompt uses `POST /api/gateway-sim/evaluate` with the fixed public example. Both produce the same summaries as their existing tabs and carry labelled, inert evidence. No visitor-selected endpoint or arbitrary tool call is accepted.
4. Hostile/control text is escaped or rendered as text; empty, overlong, credential-bearing and unknown messages have bounded responses. Route methods and request bodies are validated.
5. Start over and global Reset clear the conversation. Reset and disconnecting a chat (Start over, a tab switch or mode change) cancel in-flight nested work before clearing or abandoning the workspace, including cancellation while the authorization handler is fetching its fixture or has acquired the pending request used by the full flow. A canceled chat launch cannot persist authorization or run state after the Reset boundary. LRU eviction cancels that workspace's work and revokes its delegation. A late result, repeated Send and a failed request do not corrupt a new conversation; Retry reuses the last prompt. Meta failure leaves chat usable. The observability action selects the exact completed chat-created record in the existing tester or Live-local-gateway tab. A stale exact-run link says the requested run is unavailable rather than implying no run exists. A cookie-less hosted chat operation and its later record retrieval share one workspace.
6. Shared panel, CSS and shared tests have matching SHA-256 pins and a regression test for the reset/evidence extensions. Node 26 server/web suites, production build and UI checks pass.
7. Desktop and 375px Chromium checks inspect initial, explanation, tester and simulation states in light/dark; no overflow or unexpected console errors. Independent diff review precedes merge. Only the owner-authorized local CIMD Docker deployment follows.

## Unhappy paths

- Empty/unknown input lists the valid actions; an unconfigured Real chat returns the named `agent_not_configured` recovery in both UI and route tests.
- Repeated Send is blocked while busy. A local operation failure returns a visible error with Retry.
- Start over, tab switches, Reset and mode changes discard pending replies and abort their browser request. The outer server request listens for disconnect and aborts the nested loopback operation too, before approval or token exchange. Reset and LRU eviction abort that workspace's operations and revoke its delegations before clearing its records and authorization state.
- Long/hostile text is limited to 2,000 input characters, bounded history/evidence, and never becomes HTML or a command.

## Out of scope

No new LLM dependency, no model credentials, no real MCP gateway or tools/call, no tenant writes, no dynamic-registration fallback, no changes to client.dev or upstream deployment, no new app/repository.

## Protected / must not break

Same-origin API/workspace handling; loopback-only tester and no-external-network simulation; server-side credentials; existing tabs, Story, reset, Mock/Real and pin integrity; original CIMD checkout's unrelated staged changes.

## Verification plan

Focused and complete Node 26 tests, Vite build, UI-standard checks and content packaging; independent reviewer gets this spec and the actual diff. Browser verification exercises all chat actions and failure/reset states. Local Docker deployment captures current mode, env, network and mounts before a candidate health check and preserves them on merge.
