import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES, routeChatPrompt, createChatResponse } from '../src/chat.js';
import { startLab, post } from './sim-helpers.js';

test('bounded prompt routing never treats unknown prose as a tool command', () => {
  assert.equal(routeChatPrompt(EXAMPLES[0]), 'explain');
  assert.equal(routeChatPrompt(EXAMPLES[1]), 'compare');
  assert.equal(routeChatPrompt(EXAMPLES[2]), 'tester');
  assert.equal(routeChatPrompt(EXAMPLES[3]), 'gateway');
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
    const labAnswer = await post(lab.base, '/api/chat', { message: 'Simulate CIMD gateway registration' }, { cookie: cookies.join('; ') });
    const simulation = await labAnswer.json();
    assert.equal(labAnswer.status, 200);
    assert.equal(simulation.run.headline, 'Simulated gateway · no network call');
    assert.match(simulation.reply, /not a real gateway/);
    assert.ok(simulation.steps.every(x => x.label));
    const direct = await post(lab.base, '/api/gateway-sim/evaluate', { gatewayAdvertisesCimd: true, gatewayOffersDcr: true, clientSupportsCimd: true, clientSupportsDcr: true, allowlist: ['https://client.example/oauth/client.json'], clientIdUrl: 'https://client.example/oauth/client.json', document: 'good', onCimdFailure: 'refuse', attempts: 3 });
    const directResult = await direct.json();
    assert.deepEqual(simulation.steps.slice(0, directResult.attempts[0].steps.length).map(x => ({ title: x.title, label: x.label, detail: x.detail })), directResult.attempts[0].steps.map(x => ({ title: x.title, label: x.tag, detail: x.detail })));
    assert.ok(lab.attempts.every(url => url.startsWith(`${lab.base}/`)), 'every lab fetch was loopback');
  } finally { await lab.close(); }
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
  } finally { await lab.close(); }
});
