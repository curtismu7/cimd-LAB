// Map the actual engine replies onto demo-hop/1 for the shared, read-only evidence views.
// This is not an engine: it changes no outcome, issues no token and accepts no upstream address.
import { maskDeep } from './mask.js';

const text = (value, max = 2000) => String(value ?? '').slice(0, max);
const validStatus = (value) => Number.isInteger(value) && value >= 100 && value <= 599 ? value : null;

function testerSteps(result) {
  if (!Array.isArray(result?.results)) return [];
  const hops = [];
  for (const row of result.results) {
    const calls = Array.isArray(row.trace) ? row.trace : row.trace ? [row.trace] : [];
    for (const [index, call] of calls.entries()) {
      let path;
      try { path = new URL(call?.request?.url).pathname; } catch { path = ''; }
      const status = validStatus(call?.response?.status);
      const kind = path === '/as/approve' ? 'consent' : path === '/as/token' ? (status === 200 ? 'token-exchange' : 'token-refused') : path.includes('/.well-known/') ? 'discovery' : 'authorize-decision';
      const expected = text(row.expected, 1600);
      hops.push({
        kind,
        from: 'client', to: 'authorization-server',
        title: calls.length > 1 ? `${text(row.title, 260)} · step ${index + 1}` : text(row.title, 300),
        label: `${text(call?.request?.method, 10)} · ${row.pass === true ? 'expected lab response' : 'lab response did not match'}`,
        detail: expected,
        verdict: status === null ? 'error' : status >= 400 ? 'deny' : 'ok',
        traceparent: text(call?.traceparent, 100),
        request: { method: text(call?.request?.method, 10), url: text(call?.request?.url, 4096) },
        response: { status, body: call?.response?.body ?? null },
      });
    }
  }
  return hops;
}

function simulatedWire(step) {
  if (!step.hop || !step.hop.request) return { request: { method: null, url: null }, response: { status: null, body: step.detail ?? null } };
  const request = text(step.hop.request, 4096);
  const response = text(step.hop.response, 4096);
  const method = /^[A-Z]+/.exec(request)?.[0] ?? 'GET';
  const target = request.slice(method.length).trim();
  let url;
  try {
    url = target.startsWith('/')
      ? `https://gateway.example${target}`
      : new URL(target, 'https://gateway.example/mcp').href;
  } catch { url = null; }
  const status = validStatus(Number(/^(\d{3})(?:\s|$)/.exec(response)?.[1]));
  return {
    traceparent: text(step.hop.traceparent, 100),
    request: { method, url },
    response: { status, body: response },
    ...(step.document ? { responseDocument: step.document } : {}),  };
}

function gatewaySteps(result) {
  const hops = [];
  for (const attempt of Array.isArray(result?.attempts) ? result.attempts : []) {
    for (const step of Array.isArray(attempt?.steps) ? attempt.steps : []) {
      const wire = simulatedWire(step);
      const kind = step.id === 'dcr' || step.id === 'register' ? 'register' : step.id === 'fetch' ? 'resource' : 'gateway-check';
      hops.push({
        kind,
        from: ['cache', 'fetch', 'validate', 'allowlist', 'address', 'refuse'].includes(step.id) ? 'gateway' : 'client',
        to: 'gateway',
        title: `${text(step.title, 260)} · attempt ${attempt.n ?? '?'}`,
        label: text(step.tag, 100),
        detail: text(step.detail, 2000),
        notes: Array.isArray(step.notes) ? step.notes : [],
        verdict: step.ok === false ? 'deny' : 'ok',
        check: typeof attempt.reason === 'string' && step.ok === false ? attempt.reason : null,
        source: 'simulated',
        wired: Boolean(step.hop),
        traceparent: step.hop?.traceparent ? wire.traceparent : null,
        ...wire,
      });
    }
  }
  return hops;
}

function probeSteps(result) {
  if (!result?.request) return [];
  const reachable = result.reachable === true;
  const labels = {
    accepted: 'PingFederate accepted the client; the probe moved to sign-in',
    rejected: 'PingFederate answered HTTP 400; the client was rejected',
    'client-accepted-sign-in-failed': 'PingFederate accepted the client; sign-in then stopped',
    unreachable: 'PingFederate did not answer',
    unclear: 'PingFederate answered; this lab cannot classify the reply',
  };
  return [{
    kind: result.verdict === 'rejected' ? 'client-refused' : 'authorize-decision',
    from: 'client', to: 'idp',
    title: labels[result.verdict] ?? 'PingFederate response',
    label: 'Lab reading of the response; not a product-reported decision',
    detail: reachable ? text(result.excerpt, 600) : 'PingFederate did not answer. No acceptance or refusal is inferred.',
    verdict: result.verdict === 'rejected' ? 'deny' : ['accepted', 'client-accepted-sign-in-failed'].includes(result.verdict) ? 'ok' : result.verdict === 'unreachable' ? 'error' : null,
    request: { method: 'GET', url: text(result.request, 4096) },
    response: { status: validStatus(result.status), body: { verdict: result.verdict, authError: result.authError ?? null, location: result.location ?? null, excerpt: text(result.excerpt, 600) } },
    traceparent: text(result.traceparent, 100),
    source: 'real',
  }];
}

export function outcomeOf(result, kind) {
  if (kind === 'tester') return result?.results?.find(row => row.id === 'full-flow')?.pass === true ? 'PERMIT' : 'DENY';
  if (kind === 'pf-probe') return ['accepted', 'client-accepted-sign-in-failed'].includes(result?.verdict) ? 'PERMIT' : result?.verdict === 'rejected' ? 'DENY' : null;
  return result?.summary?.outcome === 'registered' ? 'PERMIT' : result?.summary?.outcome === 'refused' ? 'DENY' : null;
}

export function buildRun({ kind, data, source, runId }) {
  const unsupported = !['tester', 'gateway', 'pf-probe'].includes(kind);
  const steps = unsupported ? [] : kind === 'tester' ? testerSteps(data) : kind === 'gateway' ? gatewaySteps(data) : probeSteps(data);
  const outcome = unsupported ? null : outcomeOf(data, kind);
  const texts = {
    tester: outcome === 'PERMIT' ? "The lab's own tester completed consent, one code exchange and the expected second-use refusal. Expected refusals in the test matrix stay REFUSED on their own hops; this is not product conformance." : 'The lab tester did not complete its expected happy path. Read the individual responses; this says nothing about a product.',
    gateway: outcome === 'PERMIT' ? 'The local simulation registered through its selected path. This is simulated evidence only; the gateway simulation has no Real path and makes no network call.' : 'The local simulation refused registration. This is simulated evidence only; the gateway simulation has no Real path and makes no network call.',
    'pf-probe': outcome === 'PERMIT' ? 'PingFederate replied in a way this lab reads as accepting the client. The probe is not a completed sign-in or token exchange.' : outcome === 'DENY' ? 'PingFederate replied HTTP 400; this lab reads the reply as rejecting the client.' : null,
  };
  const decision = texts[kind] ? { outcome, text: texts[kind] } : null;
  return maskDeep({
    schema: 'cimd-run/1', kind, source, runId: runId ?? null, outcome, decision,
    summaryReal: kind === 'pf-probe' && source === 'real',
    steps: steps.map((hop, index) => ({ ...hop, id: `${kind}-${runId ?? 'pending'}-${index + 1}`, n: index + 1, outcomeWord: hop.verdict === 'deny' ? 'REFUSED' : hop.verdict === 'ok' ? 'ALLOWED' : 'NO OUTCOME' })),
  });
}
