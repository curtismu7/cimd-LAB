import { DEFAULTS, evaluate } from './gateway-sim.js';
import { runServerTests } from './tester.js';
import { maskDeep } from './mask.js';

// A bounded guide to this lab, not an LLM. No visitor-provided URL or tool input is accepted: executable actions
// use the same fixed local defaults as the existing tester and simulation tabs. Unknown prose is never a command.
export const EXAMPLES = Object.freeze([
  'What is CIMD?',
  'Compare CIMD with dynamic client registration',
  'Run the teaching-server tester',
  'Simulate CIMD gateway registration',
]);

export const MAX_PROMPT = 2000;
export class ChatRefused extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function routeChatPrompt(prompt) {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > MAX_PROMPT) throw new ChatRefused('bad_message', 'Choose an example or enter a CIMD question of at most 2,000 characters.');
  const text = prompt.trim().toLowerCase();
  if (/password|passcode|client[ _-]?secret|private[ _-]?key|bearer\s+[a-z0-9._~-]{8}/.test(text)) throw new ChatRefused('credentials_refused', 'Never paste a password, client secret, private key or bearer token into this guide. Choose a CIMD example or use the lab’s own sign-in dialog.');
  if (/(teaching.server|authorization server).*(test|probe)|(test|probe).*(teaching.server|authorization server)|run the tester|lab as server/.test(text)) return 'tester';
  if (/(gateway|mcp).*(simulat|register)|(simulat|register).*(gateway|mcp)/.test(text)) return 'gateway';
  if (/compare|versus|\bvs\b|difference|dynamic registration|\bdcr\b/.test(text)) return 'compare';
  if (/what is cimd|explain cimd|client id metadata/.test(text)) return 'explain';
  return 'guidance';
}

export function guidance() {
  return {
    kind: 'guidance',
    label: 'Local guide · no tool called',
    text: 'I can explain CIMD or DCR, run the lab’s loopback teaching-server tester, or simulate gateway registration. I am a scripted local guide, not an LLM; unsupported requests are not executed.',
    examples: [...EXAMPLES],
  };
}

export function explain(kind, source) {
  const compare = kind === 'compare';
  return {
    kind: 'explain',
    label: 'CIMD draft · local guide',
    text: compare
      ? 'Dynamic client registration (DCR) asks an authorization server to create a stored registration and return a client_id. CIMD uses a public HTTPS document URL as client_id; the authorization server fetches and validates that document. DCR can issue a shared secret; CIMD forbids published secrets and shared-secret authentication because the document is public. CIMD does not remove the need for authorization or protect against a malicious client.'
      : 'A Client ID Metadata Document is a public HTTPS JSON document whose URL is the OAuth client_id. An authorization server fetches that document to learn the client’s metadata, instead of relying on a preregistered id or DCR. CIMD is an IETF Internet-Draft, not an RFC. This lab’s teaching server is not a product; its gateway example is a local simulation.',
    detail: compare
      ? 'With DCR, registrations live at each authorization server. With CIMD, the client publishes metadata and the server creates or caches its representation. A server still fetches an address chosen by a client, so it must validate redirects, addresses, size and content.'
      : 'Required document practices include HTTPS, matching client_id, registered callbacks and no published shared secret. Authorization server support must be measured separately.',
    source: compare ? 'RFC 7591; CIMD Internet-Draft. The full comparison is on Learn.' : 'CIMD Internet-Draft. See Learn for limits and security considerations.',
    mode: source,
  };
}

export async function runChatAction({ source, tester, evaluator }) {
  const testerRun = await tester();
  const data = testerRun.data;
  if (!testerRun.ok || !data || !Array.isArray(data.results) || typeof data.passed !== 'number' || typeof data.total !== 'number') {
    return { kind: 'error', label: 'Teaching server', text: 'The loopback tester did not return a valid result. Open Lab as server to inspect it and try again.' };
  }
  return {
    kind: 'tester',
    label: source === 'real' ? 'Teaching server · response from the local lab' : 'Teaching server · lab response',
    text: `The loopback teaching-server tester finished: ${data.passed} of ${data.total} expected results matched. Passing means this lab behaved as its tester expected—not that a product gateway is compatible.`,
    summary: { passed: data.passed, total: data.total },
    steps: data.results.slice(0, 64).map((row) => ({ title: String(row.title).slice(0, 300), label: row.pass === true ? 'PASS · lab response' : 'FAIL · lab response', detail: `Expected: ${String(row.expected).slice(0, 400)}. Got: ${String(row.got ?? 'HTTP 200 with a consent request').slice(0, 400)}.` })),
    mode: source,
    runId: testerRun.runId || null,
    observationKind: 'tester',
  };
}

export function gatewayChatResult(result, { source, runId = null } = {}) {
  const summary = result?.summary;
  const first = result?.attempts?.[0];
  if (!summary || !Array.isArray(first?.steps) || !['registered', 'refused'].includes(summary.outcome) || !['cimd', 'dcr'].includes(summary.via)) {
    return { kind: 'error', label: 'Local gateway simulation', text: 'The local simulation did not return a valid result. Nothing was registered.' };
  }
  const refused = summary.outcome === 'refused';
  return {
    kind: 'gateway', label: 'Simulated gateway · no network call', mode: source, runId, observationKind: 'h2',
    text: refused
      ? 'The local simulation refused registration. This is the lab’s engine with its default input, not a response from a Ping gateway.'
      : `The local simulation registered through ${String(summary.via).toUpperCase()} using the default public example document. This is not a real gateway, real tool call, or proof of traceability on your tenant.`,
    summary: { outcome: summary.outcome, via: summary.via, reason: typeof summary.reason === 'string' ? summary.reason : null },
    steps: first.steps.slice(0, 20).map((step) => ({ title: String(step.title).slice(0, 200), label: String(step.tag).slice(0, 100), detail: String(step.detail).slice(0, 1600), ok: step.ok === true })),
  };
}

// Tests use these pure response builders; production calls the existing API routes from one same-workspace route.
export async function createChatResponse(prompt, { source, tester, evaluator } = {}) {
  const kind = routeChatPrompt(prompt);
  if (kind === 'guidance') return guidance();
  if (kind === 'explain' || kind === 'compare') return explain(kind, source);
  if (kind === 'tester') {
    try {
      if (tester) return await runChatAction({ source, tester });
      const result = await runServerTests({ asBase: 'http://127.0.0.1/as', fixtureBase: 'http://127.0.0.1', fetchImpl: async () => { throw new Error('unit-test-only: supply the real loopback handler through the route'); } });
      return { kind: 'tester', label: 'Teaching server', text: `${result.passed} of ${result.total} expected results matched.`, summary: { passed: result.passed, total: result.total }, mode: source };
    } catch { return { kind: 'error', label: 'Teaching server', text: 'The loopback tester did not complete. No product service was contacted.' }; }
  }
  try {
    const result = maskDeep(evaluate({ ...DEFAULTS, allowlist: [...DEFAULTS.allowlist] }, { traceId: '00000000000000000000000000000001' }));
    return gatewayChatResult(result, { source });
  } catch { return { kind: 'error', label: 'Local gateway simulation', text: 'The local simulation did not complete. Nothing was registered; no network was contacted.' }; }
}
