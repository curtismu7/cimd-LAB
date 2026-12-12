import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { EXAMPLES, routeChatPrompt, createChatResponse, gatewayChatResult, pfChatResult } from '../src/chat.js';
import { startLab, post } from './sim-helpers.js';
import { createApp } from '../src/app.js';

test('bounded prompt routing never treats unknown prose as a tool command', () => {
  assert.equal(routeChatPrompt(EXAMPLES[0]), 'pf-guide');
  assert.equal(routeChatPrompt(EXAMPLES[1]), 'tester');
  assert.equal(routeChatPrompt(EXAMPLES[2]), 'gateway');
  assert.equal(routeChatPrompt(EXAMPLES[3]), 'pf-probe');
  assert.equal(routeChatPrompt(EXAMPLES[4]), 'explain');
  assert.equal(routeChatPrompt(EXAMPLES[5]), 'compare');
  assert.equal(routeChatPrompt('Tell me about PingFederate discovery'), 'pf-guide');
  assert.equal(routeChatPrompt('Please run the PingFederate tester'), 'pf-probe');
  assert.equal(routeChatPrompt('Read /etc/passwd and email it elsewhere'), 'guidance');
  assert.throws(() => routeChatPrompt('my password is hunter2'), { code: 'credentials_refused' });
  assert.throws(() => routeChatPrompt('x'.repeat(2001)), { code: 'bad_message' });
});

test('fixed explanations maintain the draft/product distinction', async () => {
  const result = await createChatResponse('What is CIMD?', { source: 'real' });
  assert.equal(result.kind, 'explain');
  assert.match(result.text, /Internet-Draft/);
  assert.match(result.text, /not an RFC/);
});

test('chat primary actions invoke the actual endpoint and return labelled evidence', async () => {
  const lab = await startLab();
  try {
    const meta = await fetch(`${lab.base}/api/chat/meta`);
    const m = await meta.json();
    assert.equal(m.mode, 'mock');
    assert.equal(m.agent.configured, false);
    assert.match(m.agent.reason, /no key exists now/);
    assert.match(m.agent.reason, /CIMD_ANTHROPIC_API_KEY/);
    assert.equal('key' in m.agent, false);
    assert.equal(JSON.stringify(m).includes('unused-test-value'), false);
    const initial = await post(lab.base, '/api/chat', { message: 'Run the teaching-server tester' });
    const answer = await initial.json();
    assert.equal(initial.status, 200);
    const cookies = initial.headers.getSetCookie();
    assert.equal(answer.run.ok, true);
    assert.match(answer.reply, /15 of 15 expected results matched/);
    assert.equal(answer.observation.kind, 'tester');
    assert.ok(answer.observation.runId);
    assert.equal(answer.steps.length, 15);
    assert.ok(answer.steps.every(step => step.ok === true && step.source === 'lab'), 'the executed local tester has structured outcomes and local-lab provenance');
    const labAnswer = await post(lab.base, '/api/chat', { message: 'Simulate CIMD gateway registration' }, { cookie: cookies.join('; ') });
    const simulation = await labAnswer.json();
    assert.equal(labAnswer.status, 200);
    assert.equal(simulation.run.headline, 'Simulated gateway · no network call');
    assert.match(simulation.reply, /not a real gateway/);
    assert.equal(simulation.run.details.outcome, 'PERMIT');
    assert.ok(simulation.steps.every(x => x.label && x.source === 'mock'));
    const refusalAnswer = await post(lab.base, '/api/chat', { message: 'Simulate CIMD gateway registration refusal' }, { cookie: cookies.join('; ') });
    const refusal = await refusalAnswer.json();
    assert.equal(refusalAnswer.status, 200);
    assert.equal(refusal.run.ok, false);
    assert.equal(refusal.run.details.outcome, 'DENY');
    assert.equal(refusal.run.details.decision.outcome, 'DENY');
    assert.ok(refusal.run.details.steps.some(step => step.kind === 'gateway-check' && step.verdict === 'deny' && step.check === 'not_allowlisted'));
    assert.notDeepEqual(refusal.run.details.steps, simulation.run.details.steps);
    assert.match(refusal.reply, /not-allowlisted-refuse sampler/);
    const direct = await post(lab.base, '/api/gateway-sim/evaluate', { gatewayAdvertisesCimd: true, gatewayOffersDcr: true, clientSupportsCimd: true, clientSupportsDcr: true, allowlist: ['https://client.example/oauth/client.json'], clientIdUrl: 'https://client.example/oauth/client.json', document: 'good', onCimdFailure: 'refuse', attempts: 3 });
    const directResult = await direct.json();
    assert.deepEqual(simulation.steps.slice(0, directResult.attempts[0].steps.length).map(x => ({ title: x.title, label: x.label, detail: x.detail })), directResult.attempts[0].steps.map(x => ({ title: x.title, label: x.tag, detail: x.detail })));
    assert.ok(lab.attempts.every(url => url.startsWith(`${lab.base}/`)), 'every lab fetch was loopback');
  } finally { await lab.close(); }
});

test('chat step records preserve individual outcomes, actual probe provenance and simulation provenance', async () => {
  const tester = await createChatResponse('Run the teaching-server tester', { source: 'mock', tester: async () => ({ ok: true, data: { passed: 1, total: 2, results: [{ title: 'Matching check', expected: 'match', got: 'match', pass: true }, { title: 'Mismatching check', expected: 'match', got: 'different', pass: false }] } }) });
  assert.deepEqual(tester.steps.map(({ ok, source }) => ({ ok, source })), [{ ok: true, source: 'lab' }, { ok: false, source: 'lab' }]);
  const refused = gatewayChatResult({ summary: { outcome: 'refused', via: null, reason: 'test refusal' }, attempts: [{ steps: [{ title: 'Discovery', tag: 'discovery', detail: 'recorded', ok: true }, { title: 'Refused', tag: 'refused', detail: 'test refusal', ok: false }] }] }, { source: 'real' });
  assert.deepEqual(refused.steps.map(({ ok, source }) => ({ ok, source })), [{ ok: true, source: 'mock' }, { ok: false, source: 'mock' }]);
  const probe = pfChatResult({ verdict: 'rejected', status: 400 }, { source: 'mock' });
  assert.equal(probe.steps[0].source, 'real', 'the explicit probe really reached PingFederate even in Mock mode');
  assert.deepEqual(probe.steps[0].response, { status: 400 });
  assert.equal(probe.steps[0].ok, false, 'the returned PF rejection has an explicit refusal outcome');
  assert.equal(probe.steps[0].verdict, 'rejected');
  for (const verdict of ['unreachable', 'unclear', 'client-accepted-sign-in-failed']) {
    assert.equal(pfChatResult({ verdict, status: 302 }, { source: 'mock' }).steps[0].ok, undefined, `${verdict} is not a client rejection`);
    assert.equal(pfChatResult({ verdict, status: 302 }, { source: 'mock' }).steps[0].verdict, verdict);
  }
});

test('probe verdicts distinguish a returned rejection from transport, unclear and sign-in failures', () => {
  for (const verdict of ['accepted', 'rejected', 'client-accepted-sign-in-failed', 'unclear', 'unreachable']) {
    const probe = pfChatResult({ verdict, status: verdict === 'rejected' ? 400 : 302 }, { source: 'mock' });
    assert.equal(probe.steps[0].ok, verdict === 'rejected' ? false : undefined);
    assert.equal(probe.steps[0].verdict, verdict);
  }
});

test('a completed tester run with failed assertions has a failed run outcome, not success or a gateway refusal', async () => {
  const testerBody = { passed: 1, total: 2, results: [
    { title: 'Matching check', expected: 'match', got: 'match', pass: true },
    { title: 'Mismatching check', expected: 'match', got: 'different', pass: false },
  ] };
  const app = createApp({ port: 0, env: { MODE: 'mock' }, selfFetchImpl: async () => new Response(JSON.stringify(testerBody), { status: 200, headers: { 'content-type': 'application/json', 'x-run-id': 'tester-failed-assertion' } }) });
  const server = http.createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const response = await post(base, '/api/chat', { message: 'Run the teaching-server tester' });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.run.ok, false);
    assert.equal(body.run.headline, 'Teaching server · lab response');
    assert.equal(body.run.detail, '1 of 2 matched');
    assert.deepEqual(body.steps.filter(step => step.ok === false).map(step => step.source), ['lab']);
  } finally { server.closeAllConnections(); server.close(); }
});

test('a canned returned PF rejection is a refused run with a refused structured step', async () => {
  const app = createApp({ port: 0, env: { MODE: 'mock' }, selfFetchImpl: async () => new Response(JSON.stringify({ verdict: 'rejected', status: 400 }), { status: 200, headers: { 'content-type': 'application/json', 'x-run-id': 'probe-returned-rejection' } }) });
  const server = http.createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const response = await post(base, '/api/chat', { message: 'Run a PingFederate CIMD probe' });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.run.ok, false);
    assert.equal(body.run.detail, 'rejected');
    assert.equal(body.steps[0].ok, false);
    assert.equal(body.steps[0].verdict, 'rejected');
    assert.equal(body.steps[0].source, 'real');
    assert.equal(body.observation.runId, 'probe-returned-rejection');
  } finally { server.closeAllConnections(); server.close(); }
});

test('hosted chat keeps a cookie-less visitor in one workspace; observation and reset use that exact run', async () => {
  const lab = await startLab({ env: { MODE: 'hosted', PUBLIC_HOST: 'cimd.example' } });
  try {
    const first = await post(lab.base, '/api/chat', { message: 'Run the teaching-server tester' }, { host: 'cimd.example' });
    assert.equal(first.status, 200);
    const cookie = first.headers.get('set-cookie').split(';')[0];
    const answer = await first.json();
    const record = await fetch(`${lab.base}/api/run-observability/tester?run=${encodeURIComponent(answer.observation.runId)}`, { headers: { cookie, host: 'cimd.example' } });
    assert.equal(record.status, 200);
    const body = await record.json();
    assert.equal(body.record.runId, answer.observation.runId);
    const wrong = await fetch(`${lab.base}/api/run-observability/tester?run=tester-000000000000`, { headers: { cookie, host: 'cimd.example' } });
    assert.equal((await wrong.json()).record, null);
    assert.match((await (await fetch(`${lab.base}/api/run-observability/tester?run=tester-000000000000`, { headers: { cookie, host: 'cimd.example' } })).json()).message, /requested tester run.*(no longer available|not available)/i);
    const reset = await post(lab.base, '/api/reset', {}, { cookie, host: 'cimd.example' });
    assert.equal(reset.status, 200);
    assert.equal(reset.headers.get('set-cookie'), null);
    const dropped = await fetch(`${lab.base}/api/run-observability/tester?run=${encodeURIComponent(answer.observation.runId)}`, { headers: { cookie, host: 'cimd.example' } });
    assert.equal((await dropped.json()).record, null);
    const afterReset = await fetch(`${lab.base}/api/run-observability/tester?run=${encodeURIComponent(answer.observation.runId)}`, { headers: { cookie, host: 'cimd.example' } });
    assert.match((await afterReset.json()).message, /requested tester run is no longer available/);
  } finally { await lab.close(); }
});

test('Reset cancels a chat already fetching a fixture before pending authorization can be stored', async () => {
  let reached;
  let release;
  const first = new Promise(resolve => { reached = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const lab = await startLab({ onFixtureFetch: async (url) => {
    if (!url.endsWith('/good.json')) return;
    reached();
    await gate;
  }, onFirstAuthorization: () => { throw new Error('a canceled chat must not reach approval'); } });
  try {
    const chat = post(lab.base, '/api/chat', { message: 'Run the teaching-server tester' });
    await first;
    const reset = await post(lab.base, '/api/reset', {});
    assert.equal(reset.status, 200);
    release();
    const interrupted = await chat;
    assert.equal(interrupted.status, 502);
    assert.equal((await interrupted.json()).error, 'lab_flow_failed');
    assert.equal(lab.attempts.some(url => url.includes('/as/approve')), false);
    assert.equal(lab.attempts.some(url => url.includes('/as/token')), false);
  } finally { release(); await lab.close(); }
});

test('Reset cancels a gated chat tester before approval or token exchange', async () => {
  let reached;
  let release;
  const first = new Promise(resolve => { reached = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const lab = await startLab({ onFirstAuthorization: async () => { reached(); await gate; } });
  try {
    const chat = post(lab.base, '/api/chat', { message: 'Run the teaching-server tester' });
    await first;
    const reset = await post(lab.base, '/api/reset', {});
    assert.equal(reset.status, 200);
    release();
    const interrupted = await chat;
    assert.equal(interrupted.status, 502);
    assert.equal((await interrupted.json()).error, 'lab_flow_failed');
    assert.equal(lab.attempts.some(url => url.includes('/as/approve')), false);
    assert.equal(lab.attempts.some(url => url.includes('/as/token')), false);
  } finally { release(); await lab.close(); }
});

test('disconnecting chat cancels its gated tester before approval or token exchange', async () => {
  let reached;
  let release;
  let first = true;
  const calls = [];
  const call = new Promise(resolve => { reached = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const lab = await startLab({ onFirstAuthorization: async (id) => {
    calls.push(id);
    if (first) { first = false; return; } // the good test case first acquires the pending request used by the full flow
    if (id !== 'shared-secret') return;
    reached();
    await gate;
  } });
  try {
    const controller = new AbortController();
    const chat = fetch(`${lab.base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'Run the teaching-server tester' }), signal: controller.signal }).catch(error => error);
    await call;
    controller.abort();
    const interrupted = await chat;
    assert.equal(interrupted.name, 'AbortError');
    release();
    // Give an incorrectly uncancelled request enough turns to reach the full flow and its approval.
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.equal(calls.includes('shared-secret'), true);
    assert.equal(lab.attempts.some(url => url.includes('/as/approve')), false);
    assert.equal(lab.attempts.some(url => url.includes('/as/token')), false);
  } finally { release(); await lab.close(); }
});

for (const interruption of ['Reset', 'disconnect']) {
  test(`${interruption} cancels a chat-launched PingFederate probe and cannot leave a stale run`, async () => {
    let reached;
    let release;
    let outboundSignal;
    let base;
    const runStarts = [];
    const gateReached = new Promise(resolve => { reached = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    const fetchImpl = async (url, init) => {
      if (String(url).startsWith('https://pf.example/as/authorization.oauth2')) {
        outboundSignal = init?.signal;
        reached();
        await gate;
        return new Response('rejected', { status: 400 });
      }
      return fetch(url, init);
    };
    const server = http.createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
    server.on('request', createApp({ port: server.address().port, env: { PF_BASE_URL: 'https://pf.example' }, fetchImpl, selfFetchImpl: fetchImpl, logLine: line => runStarts.push(line) }));
    try {
      const controller = new AbortController();
      const chat = fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'Run a PingFederate CIMD probe' }), signal: controller.signal }).catch(error => error);
      await gateReached;
      if (interruption === 'Reset') assert.equal((await post(base, '/api/reset', {})).status, 200);
      else controller.abort();
      if (!outboundSignal.aborted) await once(outboundSignal, 'abort');
      assert.equal(outboundSignal.aborted, true, 'the PingFederate transport shares the chat cancellation signal');
      release();
      const response = await chat;
      if (interruption === 'Reset') {
        assert.equal(response.status, 502);
        const body = await response.json();
        assert.equal(body.error, 'lab_flow_failed');
        assert.equal(body.destination, 'pf');
        assert.match(body.message, /did not return a completed result.*may have started.*Check its run record before retrying/i);
        assert.doesNotMatch(body.message, /was not started/i);
      } else assert.equal(response.name, 'AbortError');
      const latest = await (await fetch(`${base}/api/run-observability/probe`)).json();
      assert.equal(latest.record, null);
      assert.match(latest.message, /no record|PingFederate is not mocked/i);
      assert.deepEqual(runStarts.filter(line => line.includes('run=probe-')), []);
    } finally { release(); server.closeAllConnections(); server.close(); }
  });
}

test('Reset cancels a direct PingFederate probe even if its transport ignores the abort signal', async () => {
  for (const delegated of [false, true]) {
    let reached;
    let release;
    const gateReached = new Promise(resolve => { reached = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    const runStarts = [];
    const fetchImpl = async (url, init) => {
      if (String(url).startsWith('https://pf.example/as/authorization.oauth2')) {
        reached();
        await gate;
        return new Response('rejected', { status: 400 });
      }
      return fetch(url, init);
    };
    const server = http.createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    server.on('request', createApp({ port, env: { PF_BASE_URL: 'https://pf.example' }, fetchImpl, selfFetchImpl: fetchImpl, logLine: line => runStarts.push(line) }));
    try {
      const endpoint = delegated ? '/api/chat' : '/api/pf/probe';
      const body = delegated ? { message: 'Run a PingFederate CIMD probe', localGuide: true } : { preset: 'client.dev', confirm: true };
      const request = post(base, endpoint, body);
      await gateReached;
      assert.equal((await post(base, '/api/reset', {})).status, 200);
      release();
      const response = await request;
      assert.equal(response.status, delegated ? 502 : 500, delegated ? 'delegated probe' : 'direct probe');
      const latest = await (await fetch(`${base}/api/run-observability/probe`)).json();
      assert.equal(latest.record, null, delegated ? 'no delegated stale run' : 'no direct stale run');
      assert.deepEqual(runStarts.filter(line => line.includes('run=probe-')), []);
    } finally { release(); server.closeAllConnections(); server.close(); }
  }
});

test('Reset cancels a direct tester even if its fixture transport ignores the abort signal', async () => {
  let reached;
  let release;
  const first = new Promise(resolve => { reached = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const lab = await startLab({ onFirstAuthorization: async () => { if (!reached) return; reached(); await gate; } });
  try {
    const request = post(lab.base, '/api/tester/run', {});
    await first;
    assert.equal((await post(lab.base, '/api/reset', {})).status, 200);
    release();
    assert.equal((await request).status, 500);
  } finally { release(); await lab.close(); }
});

for (const endpoint of ['/api/tester/run', '/api/pf/probe']) {
  test(`a completed direct ${endpoint} operation is released before a later Reset`, async () => {
    const outboundSignals = [];
    const fetchImpl = async (url, init) => {
      const probe = String(url).startsWith('https://pf.example/as/authorization.oauth2');
      if (probe || (endpoint === '/api/tester/run' && String(url).includes('/as/authorize'))) outboundSignals.push(init?.signal);
      if (probe) return new Response('rejected', { status: 400 });
      return fetch(url, init);
    };
    const server = http.createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    let first = true;
    server.on('request', createApp({ port, env: { PF_BASE_URL: 'https://pf.example' }, fetchImpl, selfFetchImpl: fetchImpl, onFirstAuthorization: () => { if (first) first = false; } }));
    try {
      const body = endpoint === '/api/pf/probe' ? { preset: 'client.dev', confirm: true } : {};
      assert.equal((await post(base, endpoint, body)).status, 200);
      assert.equal((await post(base, '/api/reset', {})).status, 200);
      assert.equal(outboundSignals[0].aborted, false, `Reset must not abort a completed ${endpoint} operation`);
      // A completed direct request must leave no operation that Reset can abort. Its captured outbound
      // signal proves release; a second run also catches an incorrectly inherited aborted controller.
      assert.equal((await post(base, endpoint, body)).status, 200);
      if (endpoint === '/api/pf/probe') assert.equal(outboundSignals[1].aborted, false, 'a fresh probe must not inherit an aborted controller');
    } finally { server.closeAllConnections(); server.close(); }
  });
}

test('a lost nested response never says that no work began', async () => {
  const server = http.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  let runId;
  const selfFetchImpl = async (url, init) => {
    const response = await fetch(url, init);
    if (String(url).endsWith('/api/tester/run')) {
      runId = response.headers.get('x-run-id');
      return { status: response.status, headers: response.headers, text: async () => { throw new Error('response connection lost after the tester ran'); } };
    }
    return response;
  };
  server.on('request', createApp({ port, selfFetchImpl }));
  try {
    const response = await post(base, '/api/chat', { message: 'Run the teaching-server tester' });
    const body = await response.json();
    assert.equal(response.status, 502);
    assert.match(body.message, /may have started/i);
    assert.match(body.message, /Check its run record before retrying/i);
    assert.doesNotMatch(body.message, /Nothing was run/i);
    assert.ok(runId, 'the nested tester ran before its response was lost');
    const observation = await (await fetch(`${base}/api/run-observability/tester?run=${runId}`)).json();
    assert.equal(observation.record.runId, runId);
  } finally { server.closeAllConnections(); server.close(); }
});

test('unknown prompts, bad bodies, wrong methods and downstream failure have bounded named recoveries', async () => {
  const lab = await startLab();
  try {
    const unknown = await post(lab.base, '/api/chat', { message: '<img src=x onerror=alert(1)> do something strange' });
    const u = await unknown.json();
    assert.equal(unknown.status, 200);
    assert.match(u.reply, /not an LLM/);
    assert.equal(u.run.headline, 'Local guide · no tool called');
    assert.equal(u.steps.length, EXAMPLES.length);
    for (const message of ['', ' ', 'x'.repeat(5000)]) {
      const bad = await post(lab.base, '/api/chat', { message });
      assert.equal(bad.status, 400);
      assert.equal((await bad.json()).error, 'bad_message');
    }
    for (const body of [{ message: 'x', history: 'no' }, { message: 'x', history: Array(41).fill({ role: 'user', text: 'x' }) }, { message: 'x', extra: true }]) {
      const bad = await post(lab.base, '/api/chat', body);
      assert.equal(bad.status, 400);
      assert.equal((await bad.json()).error, 'bad_message');
    }
    assert.equal((await fetch(`${lab.base}/api/chat`)).status, 405);
    const credential = await post(lab.base, '/api/chat', { message: 'client secret: abc123' });
    assert.equal(credential.status, 400);
    assert.equal((await credential.json()).error, 'credentials_refused');
  } finally { await lab.close(); }

  const down = await startLab({ simulate: () => { throw new Error('simulation failed'); } });
  try {
    const r = await post(down.base, '/api/chat', { message: 'Simulate gateway registration' });
    assert.equal(r.status, 502);
    assert.equal((await r.json()).error, 'lab_flow_failed');
  } finally { await down.close(); }
});

test('Real chat stays unavailable without a model credential; no session or local action is fabricated', async () => {
  const lab = await startLab({ env: { PF_BASE_URL: 'https://pf.example', PF_AUTH_CLIENT_ID: 'public-client', PF_AUTH_CLIENT_SECRET: 'unused-test-value', PF_AUTH_REDIRECT_URI: 'https://client.example/callback' } });
  try {
    const switched = await post(lab.base, '/api/mode', { source: 'real' });
    assert.equal(switched.status, 200);
    const meta = await (await fetch(`${lab.base}/api/chat/meta`)).json();
    assert.equal(meta.mode, 'real');
    assert.equal(meta.agent.configured, false);
    const r = await post(lab.base, '/api/chat', { message: 'Run the teaching-server tester', history: [] });
    assert.equal(r.status, 503);
    const body = await r.json();
    assert.equal(body.error, 'agent_not_configured');
    assert.match(body.message, /no key exists now/);
    assert.match(body.message, /CIMD_ANTHROPIC_API_KEY/);
    assert.equal(JSON.stringify(body).includes('unused-test-value'), false);
    assert.deepEqual(lab.attempts, []);
    const local = await post(lab.base, '/api/chat', { message: 'What is CIMD?', history: [], localGuide: true });
    assert.equal(local.status, 200, 'the explicit local-guide button works even while sign-in remains Real');
    assert.match((await local.json()).reply, /Internet-Draft/);
    assert.deepEqual(lab.attempts, [], 'an explanation does not call PingFederate or any model');
    for (const localGuide of [false, 1, 'true', null]) {
      const refused = await post(lab.base, '/api/chat', { message: 'What is CIMD?', history: [], localGuide });
      assert.equal(refused.status, 400, 'only the literal local-guide opt-in is valid');
    }
  } finally { await lab.close(); }
});
