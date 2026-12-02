# Standard PingFederate pi.flow sign-in spec

**Status:** agreed (owner reported the defect and the non-standard form), **Owner:** curtismu7

## Goal

Replace CIMD Lab's custom inline login with the PingFederate lab's PF-specific standard dialog/header pattern and make the existing server-side PingFederate pi.flow sequence faithful and diagnosable. No browser redirect login, no credential persistence, no real-tenant probe from an agent.

## Acceptance criteria (runnable checks)

1. In configured Real mode, a signed-out visitor gets a header Sign in control. It opens the standard pi.flow dialog in the already-vendored FloatingDialog: **Welcome back / PingFederate pi.flow**, Username/Password, primary Sign in and Cancel, focus and busy/error states, and password clearing—not an inline form. Cancel closes and header Sign in reopens it.
2. Signing in calls the same-origin `/api/auth/real/start` then `/api/auth/real/credentials`. The server starts with `response_mode=pi.flow`, PKCE, state and nonce; posts `checkUsernamePassword` with PF cookie replay and the PF XSRF header; follows supported continuation; redeems the returned authorization code; and returns only bounded subject claims. No `/callback` browser navigation or credentials in URLs/logs/responses. Wrong credentials retain the same flow for corrected credentials.
3. Requests and discovery accept the configured PF origin only and include its configured path prefix. An explicitly empty PF_AUTH_SCOPE omits the scope parameter; unset uses the standard `openid profile` default, in both Node and the shipped Compose file. Start returns the actual PF action names. Compose forwards only the PF_AUTH_* settings values; secrets never enter the build context.
4. Transport/DNS/TLS/timeout failures return non-2xx structured JSON `{error,message}` naming the failing pi.flow discovery/start/check/resume/token step, with a bounded category but no remote text, cookies, tokens, or credentials. Non-JSON/redirect discovery and unsupported flow status similarly name the stage. A credential refusal distinguishes that case from transport failure. Browser/API failures render the safe message, keep the dialog open, clear the password, and allow retry.
5. Regression assertions over PF_AUTH_* Compose forwarding, actual actions, wrong-password same-flow retry and the PF fixture catch both defects. Requests' origin, query, headers, bodies and cookies are checked.
6. Browser evidence against local API stubs demonstrates open dialog, focused username, cleared password, structured error, retry and signed-in state. Phone/desktop screenshots, Escape/dismissal, lost-run restart, same-flow credential/transport retries, and no unexpected console errors. UI pins/hashes remain valid. A real user sign-in is explicitly labeled **MANUAL / not verified by automation**.

## Unhappy paths
- Real not configured: Real selection is refused with configuration instructions; form does not offer a false login.
- Wrong credentials: structured refusal and same-flow retry, no password output.
- No flow/expired flow/flow rejection: typed message, no hangs.
- Discovery/token 4xx/5xx and fetch/TLS/DNS/timeout: named step; never a raw "fetch failed".
- Repeated submit: one in-flight browser credential check.

## Out of scope
- Replacing the PF tenant configuration, doing a live login or tenant probe, changing PF configuration, redirect authentication, token/JWKS verification rework, Story behavior, unrelated shared package drift, SE deploy.

## Protected / must not break
- Existing `.env` byte content, loopback and one-PF-origin network guard, CIMD tabs and Mock behavior, no-token-retention contract, vendored shared components/pins, privacy/error redaction, credentials in owner-run browser only.

## Verification plan
Focused failing server + web tests first; local full Node 26 suites/build/doctor and scoped UI/packing checks; independent review of the complete diff. Merge only on the owner's explicit go in this session, run all CI on main, deploy through OrbStack with the preserved `.env`, and verify the fixed UI against injected loopback stubs before handing the real login to the owner.

## Verification status (2026-12-02)

- Full Node 26 suites: 280 server and 362 web tests passed; build/doctor, shared stylesheet and component pins, content pack and no-attribution checks passed. The build retains the existing large-chunk warning.
- Compose rendering was checked with dummy values: unset, explicitly empty and configured scopes retain their distinct semantics. No `.env` content enters the build context.
- Playwright on the production UI with same-origin API stubs checked transient and credential same-flow retry, missing-flow restart, password clearing/focus, Cancel/Escape, signed-in state and the phone layout. No external requests or unexpected console entries; only the deliberately stubbed 401/409/502 network messages appeared. Screenshots and JSON evidence are in the session scratch directory, not the repository.
- Independent review found concrete retry, 401-message, path-prefix and Compose-edge defects; each was repaired and re-reviewed. The live upstream cause of the original fetch failure is **not proven**.
- **MANUAL / not verified by automation:** real PingFederate credentials, live tenant pi.flow login and its returned claims. No real tenant was probed; the protected `.env` checksum is unchanged.
