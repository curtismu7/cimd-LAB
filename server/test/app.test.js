import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { s256 } from '../src/authserver.js';
import { createPiFlowLogin } from '../src/piFlowLogin.js';

// Netguard: every URL the app tries to fetch is recorded. Only the lab's own loopback address and the one
// configured PingFederate origin (answered with canned replies here; tests never touch a real PingFederate) may appear.
const PF = 'https://pf.invalid:9031';

async function start(env = {}, pfReply) {
  const attempts = [];
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const fetchImpl = async (url, init) => {
    const target = new URL(url);
    attempts.push(target.origin);
    if (target.origin === PF) return pfReply ? pfReply(target, init) : new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    assert.equal(target.hostname, '127.0.0.1', `unexpected outbound call to ${target.origin}`);
    return fetch(url, init);
  };
  server.on('request', createApp({ port, env: { PF_BASE_URL: PF, ...env }, fetchImpl }));
  const base = `http://127.0.0.1:${port}`;
  return { base, port, attempts, close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }) };
}

test('GET /api/shelf answers with the configured SHELF_URL (no web build needed) and is GET only', async () => {
  const lab = await start({ SHELF_URL: 'https://shelf.example:8443/' });
  try {
    const r = await fetch(`${lab.base}/api/shelf`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await r.json(), { shelfUrl: 'https://shelf.example:8443' });
    assert.notEqual((await fetch(`${lab.base}/api/shelf`, { method: 'POST' })).status, 200);
  } finally { await lab.close(); }
});

test('health follows demo-health/1', async () => {
  const lab = await start();
  try {
    const response = await fetch(`${lab.base}/api/health`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json();
    assert.equal(body.schema, 'demo-health/1');
    assert.equal(body.state, 'ready');
    assert.equal(body.runtime, 'live');
    assert.equal(body.demo.id, 'cimd-lab');
  } finally { await lab.close(); }
});

test('Host check and same-origin writes', async () => {
  const lab = await start();
  try {
    const wrongHost = await fetch(`${lab.base}/api/config`, { headers: { host: 'evil.example' } }).catch(() => null);
    // fetch forbids overriding Host, so use a raw request.
    const status = await new Promise((resolve) => {
      http.get({ host: '127.0.0.1', port: lab.port, path: '/api/config', headers: { host: 'evil.example' } }, (res) => { res.resume(); resolve(res.statusCode); });
    });
    assert.equal(status, 403);
    void wrongHost;
    const cross = await fetch(`${lab.base}/api/reset`, { method: 'POST', headers: { origin: 'https://evil.example' } });
    assert.equal(cross.status, 403);
    const same = await fetch(`${lab.base}/api/reset`, { method: 'POST', headers: { origin: lab.base } });
    assert.equal(same.status, 200);
  } finally { await lab.close(); }
});

test('the server tester passes every case against the lab server, and only loopback is contacted', async () => {
  const lab = await start();
  try {
    const body = await (await fetch(`${lab.base}/api/tester/run`, { method: 'POST' })).json();
    const failed = body.results.filter((entry) => !entry.pass).map((entry) => `${entry.id}: expected ${entry.expected}, got ${entry.got ?? 'n/a'}`);
    assert.deepEqual(failed, []);
    assert.equal(body.total, 15);
    assert.equal(body.passed, body.total);
    for (const entry of body.results) assert.match(entry.trace.traceparent ?? entry.trace[0].traceparent, /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    assert.deepEqual([...new Set(lab.attempts)], [lab.base]);
  } finally { await lab.close(); }
});

test('authorization server: discovery, consent from the document, PKCE, single-use code', async () => {
  const lab = await start();
  try {
    const meta = await (await fetch(`${lab.base}/as/.well-known/oauth-authorization-server`)).json();
    assert.equal(meta.client_id_metadata_document_supported, true);
    assert.deepEqual(meta.token_endpoint_auth_methods_supported, ['none']);

    const verifier = 'v'.repeat(48);
    const clientId = `${lab.base}/fixtures/good.json`;
    const redirectUri = `${lab.base}/callback`;
    const query = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, code_challenge: s256(verifier), code_challenge_method: 'S256', state: 's1' });
    const authorize = await (await fetch(`${lab.base}/as/authorize?${query}`)).json();
    assert.equal(authorize.consent.client_name, 'CIMD Lab test client');
    assert.equal(authorize.checks.every((check) => check.ok), true);

    const approve = await (await fetch(`${lab.base}/as/approve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pending: authorize.pending, decision: 'allow' }) })).json();
    const redirect = new URL(approve.redirect);
    assert.equal(redirect.origin + redirect.pathname, redirectUri);
    assert.equal(redirect.searchParams.get('state'), 's1');
    const code = redirect.searchParams.get('code');

    const exchange = (verifierValue) => fetch(`${lab.base}/as/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifierValue, client_id: clientId, redirect_uri: redirectUri }),
    });
    assert.equal((await exchange('w'.repeat(48))).status, 400, 'wrong verifier');
    assert.equal((await exchange(verifier)).status, 400, 'the failed attempt used the code up');

    // A fresh grant: the right verifier works once.
    const second = await (await fetch(`${lab.base}/as/authorize?${query}`)).json();
    const approved = await (await fetch(`${lab.base}/as/approve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pending: second.pending, decision: 'allow' }) })).json();
    const freshCode = new URL(approved.redirect).searchParams.get('code');
    const good = await fetch(`${lab.base}/as/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: freshCode, code_verifier: verifier, client_id: clientId, redirect_uri: redirectUri }) });
    assert.equal(good.status, 200);
    assert.match((await good.json()).access_token, /^cimd-lab\./);

    const denied = await (await fetch(`${lab.base}/as/authorize?${query}`)).json();
    const refusal = await (await fetch(`${lab.base}/as/approve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pending: denied.pending, decision: 'deny' }) })).json();
    assert.equal(new URL(refusal.redirect).searchParams.get('error'), 'access_denied');
  } finally { await lab.close(); }
});

test('missing PKCE and a wrong response_type are refused without a redirect', async () => {
  const lab = await start();
  try {
    const base = { response_type: 'code', client_id: `${lab.base}/fixtures/good.json`, redirect_uri: `${lab.base}/callback` };
    const noPkce = await fetch(`${lab.base}/as/authorize?${new URLSearchParams(base)}`);
    assert.equal(noPkce.status, 400);
    assert.equal((await noPkce.json()).check, 'pkce');
    const token = await fetch(`${lab.base}/as/authorize?${new URLSearchParams({ ...base, response_type: 'token' })}`);
    assert.equal((await token.json()).error, 'unsupported_response_type');
  } finally { await lab.close(); }
});

test('fixtures: unknown and prototype names are 404', async () => {
  const lab = await start();
  try {
    for (const name of ['nope', '__proto__', 'constructor', 'toString']) assert.equal((await fetch(`${lab.base}/fixtures/${name}.json`)).status, 404, name);
    assert.equal((await fetch(`${lab.base}/fixtures/good.json`)).status, 200);
  } finally { await lab.close(); }
});

test('validate endpoint checks a pasted document and bounds its size', async () => {
  const lab = await start();
  try {
    const post = (body) => fetch(`${lab.base}/api/validate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const bad = await (await post({ document: '{"client_id":"http://x"}' })).json();
    assert.equal(bad.valid, false);
    assert.equal((await post({ document: 'nope' })).status, 400);
    assert.equal((await post({ document: 'x'.repeat(20000) })).status, 413);
  } finally { await lab.close(); }
});

test('PingFederate probe: confirm gate, presets only, verdict from canned replies, one origin', async () => {
  const lab = await start({ CIMD_CLIENT_ID_URL: 'https://lab.example/client.json', CIMD_REDIRECT_URI: 'https://lab.example/cb' }, (url) => {
    if (url.pathname === '/.well-known/openid-configuration') {
      return new Response(JSON.stringify({ issuer: PF, authorization_endpoint: `${PF}/as/authorization.oauth2`, client_id_metadata_document_supported: true, token_endpoint_auth_methods_supported: ['none'] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.searchParams.get('client_id') === 'https://client.dev/oauth/metadata.json') return new Response('Invalid client_id', { status: 400 });
    return new Response('', { status: 302, headers: { location: `${PF}/as/authorization.ping?secret=1` } });
  });
  try {
    const status = await (await fetch(`${lab.base}/api/pf/status`)).json();
    assert.equal(status.cimdSupported, true);
    const probe = (body) => fetch(`${lab.base}/api/pf/probe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await probe({ preset: 'client.dev' })).status, 400, 'confirm required');
    assert.equal((await probe({ preset: 'http://anything', confirm: true })).status, 400, 'free-form targets are not accepted');
    const rejected = await (await probe({ preset: 'client.dev', confirm: true })).json();
    assert.equal(rejected.verdict, 'rejected');
    const accepted = await (await probe({ preset: 'own', confirm: true })).json();
    assert.equal(accepted.verdict, 'accepted');
    assert.equal(accepted.location, `${PF}/as/authorization.ping`, 'the query string of the redirect is dropped');
    assert.deepEqual([...new Set(lab.attempts)], [PF]);
  } finally { await lab.close(); }
});

test('conformance run: three probes against the own document, each row tagged measured', async () => {
  const lab = await start({ CIMD_CLIENT_ID_URL: 'https://lab.example:5251/client.json', CIMD_REDIRECT_URI: 'https://lab.example:5251/callback' }, (url) => {
    // PingFederate accepts the allowlisted document URL and refuses the unlisted one.
    if (url.searchParams.get('client_id') === 'https://unlisted.invalid/doc.json') return new Response('Invalid client_id', { status: 400 });
    return new Response('<html><form>password</form></html>', { status: 200 });
  });
  try {
    const run = (body) => fetch(`${lab.base}/api/pf/conformance`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await run({})).status, 400, 'confirm required');
    const none = await start({}, () => assert.fail('must not be contacted'));
    try {
      assert.equal((await fetch(`${none.base}/api/pf/conformance`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: true }) })).status, 409, 'no PF_BASE_URL: not configured');
    } finally { await none.close(); }
    const data = await (await run({ confirm: true })).json();
    assert.deepEqual(data.results.map((r) => r.id), ['listed-document', 'unlisted-document', 'pkce-omitted']);
    const byId = Object.fromEntries(data.results.map((r) => [r.id, r]));
    assert.equal(byId['listed-document'].verdict, 'accepted');
    assert.equal(byId['unlisted-document'].verdict, 'rejected');
    assert.equal(byId['pkce-omitted'].verdict, 'accepted', 'the fake PF answers the form page regardless');
    for (const r of data.results) assert.equal(r.tag, 'measured (our note)');
  } finally { await lab.close(); }
});

test('own-client probe needs configuration; PF_BASE_URL must be https', async () => {
  const lab = await start({}, () => new Response('', { status: 302, headers: { location: '/x' } }));
  try {
    const own = await fetch(`${lab.base}/api/pf/probe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preset: 'own', confirm: true }) });
    assert.equal(own.status, 409);
    // The client-dev-local preset is its own 409 until its settings exist.
    const local = await fetch(`${lab.base}/api/pf/probe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preset: 'client-dev-local', confirm: true }) });
    assert.equal(local.status, 409);
    assert.match((await local.json()).error, /client_dev_local_not_configured/);
    assert.equal((await fetch(`${lab.base}/client-dev-local.json`)).status, 404);
  } finally { await lab.close(); }
  const insecure = await start({ PF_BASE_URL: 'http://pf.example:9031' }, () => assert.fail('must not be contacted'));
  try {
    assert.equal((await fetch(`${insecure.base}/api/pf/status`)).status, 400);
    assert.deepEqual(insecure.attempts, []);
  } finally { await insecure.close(); }
});

test('client-dev-local: the preset probes the clone\'s document URL and the lab serves its document', async () => {
  const DOC = 'https://lab.example:5251/client-dev-local.json';
  const REDIRECT = 'https://lab.example:5251/callback';
  const lab = await start({ CIMD_CLIENT_DEV_LOCAL_URL: DOC, CIMD_CLIENT_DEV_LOCAL_REDIRECT: REDIRECT }, (url) => {
    if (url.searchParams.get('client_id') === DOC) return new Response('', { status: 302, headers: { location: `${REDIRECT}?code=c&state=s` } });
    return new Response('Invalid client_id', { status: 400 });
  });
  try {
    const doc = await (await fetch(`${lab.base}/client-dev-local.json`)).json();
    assert.equal(doc.client_id, DOC);
    assert.deepEqual(doc.redirect_uris, [REDIRECT]);
    assert.equal(doc.token_endpoint_auth_method, 'none');
    const config = await (await fetch(`${lab.base}/api/config`)).json();
    assert.equal(config.clientDevLocalConfigured, true);
    assert.equal(config.clientDevLocal.clientId, DOC);
    const probe = await (await fetch(`${lab.base}/api/pf/probe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preset: 'client-dev-local', confirm: true }) })).json();
    assert.equal(probe.verdict, 'accepted');
    assert.equal(probe.location, REDIRECT);
  } finally { await lab.close(); }
});

test('a redirect to the client with an error is not reported as accepted', async () => {
  const lab = await start({}, (url) => new Response('', { status: 302, headers: { location: `https://client.dev/oauth/callback?error=server_error&error_description=${encodeURIComponent('no authentication methods')}&state=x` } }));
  try {
    const body = await (await fetch(`${lab.base}/api/pf/probe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preset: 'client.dev', confirm: true }) })).json();
    assert.equal(body.verdict, 'client-accepted-sign-in-failed');
    assert.deepEqual(body.authError, { error: 'server_error', description: 'no authentication methods' });
  } finally { await lab.close(); }
});

// Rule 19: /api/info + POST /api/mode, and the real pi.flow sign-in routes.
test('rule 19: info reports source mock by default; the switch validates its body; hosted refuses; real without config is 409', async () => {
  const lab = await start();
  try {
    const info = await (await fetch(`${lab.base}/api/info`)).json();
    assert.equal(info.source, 'mock');
    assert.equal(info.realAvailable, false);
    assert.match(info.realFix, /PF_AUTH_CLIENT_ID/);

    const bad = await fetch(`${lab.base}/api/mode`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: 'live' }) });
    assert.equal(bad.status, 400);
    const extra = await fetch(`${lab.base}/api/mode`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: 'mock', extra: 1 }) });
    assert.equal(extra.status, 400);

    const conflict = await fetch(`${lab.base}/api/mode`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: 'real' }) });
    assert.equal(conflict.status, 409);
    assert.match((await conflict.json()).message, /Real mode needs:/);

    const switched = await fetch(`${lab.base}/api/mode`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: 'mock' }) });
    assert.equal(switched.status, 200);
    assert.equal((await switched.json()).source, 'mock');
  } finally { await lab.close(); }
});

test('rule 19: with a full sign-in client real is available, switches, and the sign-in drives a canned pi.flow to a subject', async () => {
  const seen = { states: {}, checks: [], scopes: [], redeemBody: null };
  let flowId = 'flow-test-000001';
  let failCheck = false;
  const lab = await start({
    PF_AUTH_CLIENT_ID: 'client-abc',
    PF_AUTH_CLIENT_SECRET: 'secret-xyz',
    PF_AUTH_REDIRECT_URI: 'http://127.0.0.1:1/callback',
  }, (target, init) => {
    const path = target.pathname;
    const json = (status, body, cookies = []) => {
      const response = new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      for (const cookie of cookies) response.headers.append('set-cookie', cookie);
      return response;
    };
    if (path === '/.well-known/openid-configuration') return json(200, { issuer: PF, authorization_endpoint: `${PF}/as/authorization.oauth2`, token_endpoint: `${PF}/as/token.oauth2` });
    if (path === '/as/authorization.oauth2') {
      seen.states[target.searchParams.get('state')] = flowId;
      seen.scopes.push(target.searchParams.get('scope'));
      seen.authorize = { responseMode: target.searchParams.get('response_mode'), responseType: target.searchParams.get('response_type'), clientId: target.searchParams.get('client_id'), redirectUri: target.searchParams.get('redirect_uri'), nonce: target.searchParams.get('nonce'), challengeMethod: target.searchParams.get('code_challenge_method'), challenge: target.searchParams.get('code_challenge'), redirect: init.redirect };
      return json(200, { id: flowId, status: 'USERNAME_PASSWORD_REQUIRED', _links: { checkUsernamePassword: { href: `${PF}/pf-ws/authn/flows/${flowId}` }, self: { href: `${PF}/pf-ws/authn/flows/${flowId}` } } }, ['ST=st-1; Path=/; HttpOnly', 'PF.FLOW=flow-cookie; Path=/; HttpOnly']);
    }
    if (path === `/pf-ws/authn/flows/${flowId}`) {
      const headers = Object.fromEntries(Object.entries(init.headers).map(([name, value]) => [name.toLowerCase(), value]));
      seen.checks.push({ headers, body: JSON.parse(init.body) });
      if (failCheck) return json(400, { details: [{ code: 'CREDENTIAL_VALIDATION_FAILED' }] });
      const runState = Object.entries(seen.states).reverse().find(([, f]) => f === flowId)?.[0] ?? null;
      return json(200, { status: 'COMPLETED', authorizeResponse: { code: 'code-ok', state: runState } });
    }
    if (path === '/as/token.oauth2') {
      seen.redeemBody = init.body ? String(init.body) : null;
      const claims = Buffer.from(JSON.stringify({ sub: 'jdoe', preferred_username: 'jdoe', aud: 'client-abc' })).toString('base64url');
      return json(200, { access_token: `header.${claims}.sig`, token_type: 'Bearer' });
    }
    return json(404, {});
  });
  try {
    const info = await (await fetch(`${lab.base}/api/info`)).json();
    assert.equal(info.realAvailable, true);
    const switched = await fetch(`${lab.base}/api/mode`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: 'real' }) });
    assert.equal(switched.status, 200);
    assert.equal((await switched.json()).source, 'real');

    const start1 = await fetch(`${lab.base}/api/auth/real/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(start1.status, 200);
    const opening = await start1.json();
    assert.equal(opening.status, 'USERNAME_PASSWORD_REQUIRED');
    assert.deepEqual(opening.actions, ['checkUsernamePassword']);
    assert.deepEqual(seen.authorize, { responseMode: 'pi.flow', responseType: 'code', clientId: 'client-abc', redirectUri: 'http://127.0.0.1:1/callback', nonce: seen.authorize.nonce, challengeMethod: 'S256', challenge: seen.authorize.challenge, redirect: 'manual' });
    assert.ok(seen.authorize.nonce && seen.authorize.challenge);
    assert.equal(seen.scopes[0], 'openid profile');
    failCheck = true;
    const refused = await fetch(`${lab.base}/api/auth/real/credentials`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'jdoe', password: 'wrong' }) });
    assert.equal(refused.status, 401);
    assert.equal((await refused.json()).error, 'credentials_refused');

    // The PingFederate standard: the SAME run takes corrected credentials, so a typo discards no flow or cookies.
    failCheck = false;
    const ok = await fetch(`${lab.base}/api/auth/real/credentials`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'jdoe', password: 'correct' }) });
    assert.equal(ok.status, 200);
    const done = await ok.json();
    assert.equal(done.ok, true);
    assert.equal(done.subject, 'jdoe');
    assert.equal(done.sub, 'jdoe');
    assert.equal(seen.checks.length, 2);
    for (const [index, check] of seen.checks.entries()) {
      assert.equal(check.headers['content-type'], 'application/vnd.pingidentity.checkUsernamePassword+json');
      assert.equal(check.headers.accept, 'application/json');
      assert.equal(check.headers['x-xsrf-header'], 'PingFederate');
      assert.equal(check.headers.cookie, 'ST=st-1; PF.FLOW=flow-cookie');
      assert.equal(check.headers.authorization, undefined);
      assert.deepEqual(check.body, { username: 'jdoe', password: index === 0 ? 'wrong' : 'correct' });
    }
    assert.match(String(seen.redeemBody), /grant_type=authorization_code/);
    assert.match(String(seen.redeemBody), /code_verifier=/);
    assert.match(String(seen.redeemBody), /code=code-ok/);
    assert.doesNotMatch(JSON.stringify(done), /flow-test|code-ok|secret-xyz|st-1|correct|Bearer/);

    // Explicitly empty scope means a restricted PF client's default scope, not an unconditional OpenID scope.
    const emptyLogin = createPiFlowLogin({ cfg: { pfBase: PF, pfAuthClientId: 'client-abc', pfAuthClientSecret: 'secret-xyz', pfAuthRedirectUri: 'http://127.0.0.1:1/callback', pfAuthScope: '' }, fetchImpl: (url) => {
      const target = new URL(url);
      const body = target.pathname === '/.well-known/openid-configuration'
        ? { authorization_endpoint: `${PF}/as/authorization.oauth2`, token_endpoint: `${PF}/as/token.oauth2` }
        : { id: flowId, status: 'USERNAME_PASSWORD_REQUIRED', _links: { checkUsernamePassword: { href: `${PF}/pf-ws/authn/flows/${flowId}` } } };
      if (target.pathname === '/as/authorization.oauth2') seen.scopes.push(target.searchParams.get('scope'));
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    } });
    await emptyLogin.start();
    assert.equal(seen.scopes[1], null);
  } finally { await lab.close(); }
});

test('a configured PF path prefix is used for credential and continuation links, never for an off-prefix supplied link', async () => {
  const prefixed = `${PF}/tenant`;
  const calls = [];
  const fetchImpl = (url, init) => {
    const target = new URL(url);
    calls.push({ path: target.pathname, type: init?.headers?.['Content-Type'], cookie: init?.headers?.Cookie });
    const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    if (target.pathname === '/tenant/.well-known/openid-configuration') return json({ authorization_endpoint: `${prefixed}/as/authorization.oauth2`, token_endpoint: `${prefixed}/as/token.oauth2` });
    if (target.pathname === '/tenant/as/authorization.oauth2') return json({ id: 'flow-prefix-01', status: 'USERNAME_PASSWORD_REQUIRED' });
    if (target.pathname === '/tenant/pf-ws/authn/flows/flow-prefix-01') {
      if (init.headers['Content-Type'] === 'application/vnd.pingidentity.checkUsernamePassword+json') {
        return new Response(JSON.stringify({ status: 'MFA_COMPLETED', _links: { continueAuthentication: { href: `${prefixed}/pf-ws/authn/flows/flow-prefix-01` } } }), { status: 200, headers: { 'content-type': 'application/json', 'set-cookie': 'PF.FLOW=continued; Path=/; HttpOnly' } });
      }
      return json({ status: 'COMPLETED', authorizeResponse: { code: 'code-prefixed' } });
    }
    if (target.pathname === '/tenant/as/token.oauth2') {
      const claims = Buffer.from(JSON.stringify({ sub: 'person' })).toString('base64url');
      return json({ access_token: `header.${claims}.sig` });
    }
    return json({});
  };
  const login = createPiFlowLogin({ cfg: { pfBase: prefixed, pfAuthClientId: 'client', pfAuthClientSecret: 'secret', pfAuthRedirectUri: 'http://127.0.0.1:1/callback' }, fetchImpl });
  const run = await login.start();
  run.state = undefined;
  await login.submit(run, { username: 'person', password: 'not-echoed' });
  assert.deepEqual(calls.map((call) => call.path), ['/tenant/.well-known/openid-configuration', '/tenant/as/authorization.oauth2', '/tenant/pf-ws/authn/flows/flow-prefix-01', '/tenant/pf-ws/authn/flows/flow-prefix-01', '/tenant/as/token.oauth2']);
  assert.equal(calls[3].cookie, 'PF.FLOW=continued');
  const hostile = createPiFlowLogin({ cfg: { pfBase: prefixed }, fetchImpl });
  await assert.rejects(hostile.submit({ ...run, expiresAt: Date.now() + 1000, flow: { _links: { checkUsernamePassword: { href: `${PF}/pf-ws/authn/flows/other-flow` } } } }, { username: 'person', password: 'not-echoed' }), (error) => error.code === 'piflow_endpoint_refused');
});

test('an expired or missing pi.flow tells the browser to start again; discovery cannot direct sign-in to another origin', async () => {
  const expired = createPiFlowLogin({ cfg: {}, fetchImpl: () => assert.fail('an expired run makes no request'), now: () => 1000 });
  await assert.rejects(expired.submit({ kind: 'piflow', expiresAt: 999 }, { username: 'person', password: 'not-echoed' }), (error) => error.status === 409 && error.restartFlow === true && error.code === 'run_expired');
  await assert.rejects(expired.submit(null, { username: 'person', password: 'not-echoed' }), (error) => error.status === 409 && error.restartFlow === true && error.code === 'no_run');
  const offOrigin = createPiFlowLogin({ cfg: { pfBase: PF }, fetchImpl: () => new Response(JSON.stringify({ authorization_endpoint: 'https://other.invalid/as/authorize', token_endpoint: `${PF}/as/token.oauth2` }), { headers: { 'content-type': 'application/json' } }) });
  await assert.rejects(offOrigin.start(), (error) => error.code === 'pf_discovery_failed' && error.message === 'PingFederate discovery named an endpoint outside PF_BASE_URL');
});

test('pi.flow transport failures name the failed hop, redact internals, and keep the flow for a transient credential failure', async () => {
  const configured = { PF_AUTH_CLIENT_ID: 'client', PF_AUTH_CLIENT_SECRET: 'secret', PF_AUTH_REDIRECT_URI: 'http://127.0.0.1:1/callback' };
  const discovery = await start(configured, () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'SELF_SIGNED_CERT_IN_CHAIN', message: 'host secret and path private' } }); });
  try {
    const response = await fetch(`${discovery.base}/api/auth/real/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(response.status, 502);
    const body = await response.json();
    assert.equal(body.error, 'pf_discovery_failed');
    assert.match(body.message, /discovery.*certificate/i);
    assert.doesNotMatch(body.message, /private|fetch failed/);
  } finally { await discovery.close(); }

  let checks = 0;
  const lab = await start(configured, (target) => {
    const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
    if (target.pathname === '/.well-known/openid-configuration') return reply(200, { authorization_endpoint: `${PF}/as/authorization.oauth2`, token_endpoint: `${PF}/as/token.oauth2` });
    if (target.pathname === '/as/authorization.oauth2') return reply(200, { id: 'flow-retry-001', status: 'USERNAME_PASSWORD_REQUIRED', _links: { checkUsernamePassword: {} } });
    if (target.pathname === '/pf-ws/authn/flows/flow-retry-001') {
      checks += 1;
      if (checks === 1) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
      return reply(200, { status: 'COMPLETED', authorizeResponse: { code: 'code' } });
    }
    if (target.pathname === '/as/token.oauth2') throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ETIMEDOUT' } });
    throw new Error('unexpected PF path');
  });
  try {
    assert.equal((await fetch(`${lab.base}/api/auth/real/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 200);
    const transient = await fetch(`${lab.base}/api/auth/real/credentials`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'user', password: 'not-echoed' }) });
    assert.equal(transient.status, 502);
    const transientBody = await transient.json();
    assert.equal(transientBody.error, 'pf_credential_check_failed');
    assert.match(transientBody.message, /credential check.*connection/i);
    const token = await fetch(`${lab.base}/api/auth/real/credentials`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'user', password: 'not-echoed' }) });
    assert.equal(token.status, 502);
    const tokenBody = await token.json();
    assert.equal(tokenBody.error, 'pf_token_failed');
    assert.match(tokenBody.message, /token redemption.*timed out/i);
  } finally { await lab.close(); }
});
