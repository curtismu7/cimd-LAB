import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { buildRun } from '../src/runSteps.js';
import { DEFAULTS, evaluate } from '../src/gateway-sim.js';
import { maskDeep } from '../src/mask.js';
import { createApp } from '../src/app.js';
import { startLab, post } from './sim-helpers.js';

const PF = 'https://pf.invalid:9031';

test('teaching-server evidence carries the expected allowed and refused checks', async () => {
  const lab = await startLab();
  try {
    const answer = await (await post(lab.base, '/api/chat', { message: 'Run the teaching-server tester' })).json();
    const details = answer.run.details;
    assert.equal(answer.run.kind, 'tester');
    assert.equal(details.kind, 'tester');
    assert.equal(details.outcome, 'PERMIT');
    assert.equal(details.runId, answer.observation.runId);
    assert.equal(details.steps[0].n, 1);
    assert.ok(details.steps.some(s => s.verdict === 'ok'));
    assert.ok(details.steps.some(s => s.verdict === 'deny' && s.title.includes('second use')));
    assert.ok(details.steps.every(s => s.request && typeof s.response.status === 'number' && /^(ok|deny)$/.test(s.verdict)));
    assert.ok(details.steps.every(s => s.n && s.from && s.to && s.title && s.traceparent));
    assert.ok(details.steps.every(s => s.to === 'authorization-server'), 'the lab actor is named as a teaching authorization server, not a product IdP');
    assert.ok(details.steps.some(s => s.kind === 'consent'));
    assert.ok(details.steps.some(s => s.kind === 'token-exchange'));
    assert.ok(details.steps.every(s => s.token == null), 'the lab issues opaque tokens, not JWT claims; evidence must not invent either');
    assert.ok(details.steps.every(s => JSON.stringify(s).includes('bodyStrings') === false));
  } finally { await lab.close(); }
});

test('gateway default and allowlist refusal produce distinct evidence and run outcomes', () => {
  const allowed = maskDeep(evaluate({ ...DEFAULTS, allowlist: [...DEFAULTS.allowlist] }, { traceId: '00000000000000000000000000000001' }));
  const refused = maskDeep(evaluate({ ...DEFAULTS, allowlist: ['https://unlisted.invalid/client.json'] }, { traceId: '00000000000000000000000000000002' }));
  const yes = buildRun({ kind: 'gateway', data: allowed, source: 'mock', runId: 'h2-one' });
  const no = buildRun({ kind: 'gateway', data: refused, source: 'mock', runId: 'h2-two' });
  assert.equal(yes.outcome, 'PERMIT');
  assert.equal(no.outcome, 'DENY');
  assert.ok(yes.steps.every(s => s.verdict === 'ok'));
  assert.ok(no.steps.filter(s => s.verdict === 'deny').length >= 1);
  assert.equal(no.steps.at(-1).check, 'not_allowlisted');
  assert.ok(yes.steps.every(s => typeof s.response.body === 'string'));
  assert.ok(yes.steps.filter(s => s.wired).every(s => typeof s.request.url === 'string'));
  assert.ok(yes.steps.filter(s => !s.wired).every(s => s.request.url === null && s.response.status === null));
  assert.equal(yes.summaryReal, false);
  assert.equal(yes.decision.text.includes('no Real path'), true);
});

test('PingFederate uses the response, distinguishes refusals from accepted replies, and never invents an unavailable decision', () => {
  const accepted = buildRun({ kind: 'pf-probe', data: { request: `${PF}/as/authorization.oauth2`, reachable: true, verdict: 'accepted', status: 302, traceparent: '00-00000000000000000000000000000001-0000000000000001-01' }, source: 'real', runId: 'probe-one' });
  const rejected = buildRun({ kind: 'pf-probe', data: { request: `${PF}/as/authorization.oauth2`, reachable: true, verdict: 'rejected', status: 400, traceparent: '00-00000000000000000000000000000002-0000000000000001-01' }, source: 'real', runId: 'probe-two' });
  const unreachable = buildRun({ kind: 'pf-probe', data: { request: `${PF}/as/authorization.oauth2`, reachable: false, verdict: 'unreachable', traceparent: '00-00000000000000000000000000000003-0000000000000001-01' }, source: 'real', runId: 'probe-three' });
  const unclear = buildRun({ kind: 'pf-probe', data: { request: `${PF}/as/authorization.oauth2`, reachable: true, verdict: 'unclear', status: 200 }, source: 'real', runId: 'probe-four' });
  assert.equal(accepted.outcome, 'PERMIT');
  assert.equal(accepted.steps[0].verdict, 'ok');
  assert.equal(accepted.steps[0].source, 'real');
  assert.equal(rejected.outcome, 'DENY');
  assert.equal(rejected.steps[0].verdict, 'deny');
  const signInFailed = buildRun({ kind: 'pf-probe', data: { request: `${PF}/as/authorization.oauth2`, reachable: true, verdict: 'client-accepted-sign-in-failed', status: 302, authError: { error: 'access_denied' } }, source: 'real', runId: 'probe-sign-in-failed' });
  assert.equal(signInFailed.outcome, null, 'client acceptance is not sign-in success');
  assert.equal(signInFailed.decision, null);
  assert.equal(signInFailed.steps[0].verdict, null);
  assert.equal(signInFailed.steps[0].outcomeWord, 'NO OUTCOME');
  assert.equal(unreachable.outcome, null);
  assert.equal(unreachable.steps[0].verdict, 'error');
  assert.equal(unreachable.steps[0].response.status, null);
  assert.equal(unclear.outcome, null);
  assert.equal(unclear.steps[0].verdict, null);
  assert.equal(unclear.decision, null);
  for (const run of [accepted, rejected, unreachable, unclear]) assert.equal(run.steps[0].request.url.startsWith(PF), true);
});

test('Real probes are stub-tested at pf.invalid and are refused before any request when PF_BASE_URL is unset', async (t) => {
  const calls = [];
  const replies = {
    accepted: () => new Response('', { status: 302, headers: { location: `${PF}/as/login` } }),
    rejected: () => new Response('no matching CIMD policy', { status: 400 }),
    unreachable: () => { throw new Error('stub unreachable'); },
  };
  for (const [expected, reply] of Object.entries(replies)) {
    await t.test(expected, async () => {
      const server = http.createServer();
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const base = `http://127.0.0.1:${server.address().port}`;
      const fetchImpl = async (url, init) => {
        calls.push(String(url));
        if (String(url).startsWith(PF)) return reply(url, init);
        return fetch(url, init);
      };
      server.on('request', createApp({ port: server.address().port, env: { PF_BASE_URL: PF }, fetchImpl, selfFetchImpl: fetchImpl }));
      try {
        const response = await post(base, '/api/chat', { message: 'Run a PingFederate CIMD probe' });
        const result = await response.json();
        assert.equal(response.status, 200);
        assert.equal(result.run.details.steps[0].source, 'real');
        assert.equal(result.run.details.steps[0].outcomeWord, expected === 'rejected' ? 'REFUSED' : expected === 'accepted' ? 'ALLOWED' : 'NO OUTCOME');
        assert.equal(result.run.details.steps[0].response.status, expected === 'accepted' ? 302 : expected === 'rejected' ? 400 : null);
      } finally { server.closeAllConnections(); server.close(); }
    });
  }
  assert.ok(calls.length >= 3);
  assert.ok(calls.every(url => !url.startsWith('https://') || url.startsWith(PF)));
  const lab = await startLab();
  try {
    const result = await post(lab.base, '/api/chat', { message: 'Run a PingFederate CIMD probe' });
    assert.equal(result.status, 502);
    assert.equal((await result.json()).error, 'lab_flow_failed');
    assert.equal(lab.attempts.some(url => url.startsWith('https://')), false);
  } finally { await lab.close(); }
});
