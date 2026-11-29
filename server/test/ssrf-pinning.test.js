import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import dns from 'node:dns';
import { fetchDocument, pinnedFetch, FetchRefused } from '../src/ssrf.js';

// DNS rebinding: the host is checked once, the connection must go to the address that was checked. These tests drive the
// REAL transport (no fetchImpl). The network is replaced one level down: Socket.prototype.connect records each attempt, works out the
// address the stack would connect to (the `lookup` option the request passed, else the process-wide dns.lookup, which these tests make
// answer with an internal address) and then fails the socket. Nothing leaves the machine.
const PUBLIC = '93.184.216.34';
const INTERNAL = '127.0.0.1';

function rebindingNetwork() {
  const attempts = [];
  const originals = { connect: net.Socket.prototype.connect, lookup: dns.lookup };
  // What an unpinned stack resolves when it asks again: the internal address.
  dns.lookup = (host, options, callback) => {
    const cb = typeof options === 'function' ? options : callback;
    const all = typeof options === 'object' && options?.all;
    process.nextTick(() => (all ? cb(null, [{ address: INTERNAL, family: 4 }]) : cb(null, INTERNAL, 4)));
  };
  net.Socket.prototype.connect = function recorded(...args) {
    const options = args[0] && typeof args[0] === 'object' ? args[0] : { port: args[0], host: args[1] };
    const attempt = { host: options.host, port: Number(options.port), servername: options.servername, resolved: [] };
    attempts.push(attempt);
    if (net.isIP(options.host)) attempt.resolved.push(options.host);
    const resolve = options.lookup ?? dns.lookup;
    if (!net.isIP(options.host)) {
      resolve(options.host, { all: true }, (error, list) => { if (!error) attempt.resolved.push(...list.map((entry) => entry.address)); });
    }
    process.nextTick(() => this.destroy(new Error('no network in this test')));
    return this;
  };
  return { attempts, restore: () => { net.Socket.prototype.connect = originals.connect; dns.lookup = originals.lookup; } };
}

async function refusedWith(promise) {
  try { await promise; } catch (error) {
    assert.ok(error instanceof FetchRefused, `unexpected ${error}`);
    return error.check;
  }
  assert.fail('expected a refusal');
}

test('rebinding: the check sees a public address, a second resolution would answer an internal one; the connection goes to the checked address only', async () => {
  const net_ = rebindingNetwork();
  let resolutions = 0;
  // First answer public (the check), every later answer internal: a hostile DNS name.
  const lookup = async () => { resolutions += 1; return [{ address: resolutions === 1 ? PUBLIC : INTERNAL, family: 4 }]; };
  try {
    const check = await refusedWith(fetchDocument('https://rebind.example:8443/c.json', { lookup }));
    assert.equal(check, 'fetch_failed', 'the fake network refuses the socket');
    assert.equal(resolutions, 1, 'the host is resolved once');
    assert.ok(net_.attempts.length >= 1, 'a connection was attempted');
    for (const attempt of net_.attempts) {
      assert.deepEqual(attempt.resolved, [PUBLIC], `connected to ${JSON.stringify(attempt.resolved)}`);
      assert.equal(attempt.port, 8443);
    }
    assert.equal(net_.attempts.some((a) => a.resolved.includes(INTERNAL)), false, 'never the internal address');
  } finally { net_.restore(); }
});

test('TLS server name is the hostname of the client_id; an IP-literal URL sets none', async () => {
  const net_ = rebindingNetwork();
  try {
    await refusedWith(fetchDocument('https://app.example/c.json', { lookup: async () => [{ address: PUBLIC, family: 4 }] }));
    assert.equal(net_.attempts[0].servername, 'app.example');
    assert.equal(net_.attempts[0].host, 'app.example');
    net_.attempts.length = 0;
    await refusedWith(fetchDocument(`https://${PUBLIC}/c.json`));
    assert.ok(!net_.attempts[0].servername, 'no SNI name for an IP literal');
    assert.deepEqual(net_.attempts[0].resolved, [PUBLIC]);
  } finally { net_.restore(); }
});

test('every checked address stays usable (dual-stack), none outside the checked set is', async () => {
  const net_ = rebindingNetwork();
  const checked = [{ address: '2606:4700::1111', family: 6 }, { address: PUBLIC, family: 4 }];
  try {
    await refusedWith(fetchDocument('https://dual.example/c.json', { lookup: async () => checked }));
    const seen = new Set(net_.attempts.flatMap((a) => a.resolved));
    assert.ok(seen.size >= 1);
    for (const address of seen) assert.ok(checked.some((c) => c.address === address), address);
  } finally { net_.restore(); }
});

test('pinnedFetch re-validates what it is given: a private or mixed list never opens a socket', async () => {
  const net_ = rebindingNetwork();
  try {
    const url = new URL('https://app.example/c.json');
    await assert.rejects(pinnedFetch(url, { addresses: [{ address: INTERNAL }] }));
    await assert.rejects(pinnedFetch(url, { addresses: [{ address: PUBLIC }, { address: '10.0.0.7' }] }));
    await assert.rejects(pinnedFetch(url, { addresses: [] }));
    assert.equal(net_.attempts.length, 0);
  } finally { net_.restore(); }
});

// The loopback fixture exception, through the real transport and a real local server.
async function labServer(handler) {
  const hits = [];
  const server = http.createServer((req, res) => { hits.push({ host: req.headers.host, accept: req.headers.accept, connection: req.headers.connection, url: req.url }); handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { hits, port, origin: `http://127.0.0.1:${port}`, close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }) };
}
const json = (res, body, status = 200, type = 'application/json') => { res.writeHead(status, { 'content-type': type }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };

test('real transport, loopback fixture: document fetched, Host and Accept sent, connection not kept', async () => {
  const lab = await labServer((req, res) => json(res, { ok: 1 }));
  try {
    const doc = await fetchDocument(`${lab.origin}/fixtures/f.json?x=1`, { allowLoopback: true, loopbackOrigin: lab.origin });
    assert.deepEqual(doc, { ok: 1 });
    assert.deepEqual(lab.hits, [{ host: `127.0.0.1:${lab.port}`, accept: 'application/json', connection: 'close', url: '/fixtures/f.json?x=1' }]);
  } finally { await lab.close(); }
});

test('pinnedFetch connects to the pinned address and keeps the URL name in the Host header (the name is never resolved)', async () => {
  const lab = await labServer((req, res) => json(res, { ok: 1 }));
  try {
    const response = await pinnedFetch(new URL(`http://name-that-does-not-resolve.invalid:${lab.port}/fixtures/x`), { addresses: [{ address: INTERNAL }], allowPrivate: true });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: 1 });
    assert.equal(lab.hits[0].host, `name-that-does-not-resolve.invalid:${lab.port}`);
  } finally { await lab.close(); }
});

test('real transport keeps every response rule: redirect, status, content type, size, bad JSON, no body', async () => {
  const routes = {
    '/fixtures/redirect': (req, res) => { res.writeHead(302, { location: 'http://169.254.169.254/' }); res.end(); },
    '/fixtures/missing': (req, res) => json(res, {}, 404),
    '/fixtures/text': (req, res) => json(res, 'hi', 200, 'text/plain'),
    '/fixtures/bad': (req, res) => json(res, '{ nope'),
    '/fixtures/big': (req, res) => json(res, { pad: 'x'.repeat(6000) }),
    '/fixtures/empty': (req, res) => { res.writeHead(204); res.end(); },
    '/fixtures/good': (req, res) => json(res, { ok: 1 }),
  };
  const lab = await labServer((req, res) => routes[req.url](req, res));
  const run = (path) => refusedWith(fetchDocument(`${lab.origin}${path}`, { allowLoopback: true, loopbackOrigin: lab.origin }));
  try {
    assert.equal(await run('/fixtures/redirect'), 'redirected');
    assert.equal(await run('/fixtures/missing'), 'fetch_status');
    assert.equal(await run('/fixtures/text'), 'not_json');
    assert.equal(await run('/fixtures/bad'), 'not_json');
    assert.equal(await run('/fixtures/big'), 'too_large');
    assert.equal(await run('/fixtures/empty'), 'fetch_status');
    assert.deepEqual(await fetchDocument(`${lab.origin}/fixtures/good`, { allowLoopback: true, loopbackOrigin: lab.origin }), { ok: 1 });
    assert.equal(lab.hits.every((hit) => !hit.url.includes('169.254')), true, 'a redirect is never followed');
    assert.equal(lab.hits.length, 7);
  } finally { await lab.close(); }
});

test('real transport keeps the 5 second timeout: a server that never answers, and one that stalls mid-body', async () => {
  const lab = await labServer((req, res) => {
    if (req.url.endsWith('/silent')) return; // no response at all
    res.writeHead(200, { 'content-type': 'application/json' });
    res.write('{"a":'); // then nothing
  });
  const opts = { allowLoopback: true, loopbackOrigin: lab.origin, timeoutMs: 300 };
  try {
    const started = Date.now();
    assert.equal(await refusedWith(fetchDocument(`${lab.origin}/fixtures/silent`, opts)), 'fetch_failed');
    assert.equal(await refusedWith(fetchDocument(`${lab.origin}/fixtures/stall`, opts)), 'fetch_failed');
    assert.ok(Date.now() - started < 3000);
  } finally { await lab.close(); }
});

test('the global fetch is never the transport: passing it (as createApp does by default) still pins', async () => {
  const net_ = rebindingNetwork();
  try {
    const check = await refusedWith(fetchDocument('https://rebind.example/c.json', { fetchImpl: globalThis.fetch, lookup: async () => [{ address: PUBLIC, family: 4 }] }));
    assert.equal(check, 'fetch_failed');
    assert.ok(net_.attempts.length >= 1);
    for (const attempt of net_.attempts) assert.deepEqual(attempt.resolved, [PUBLIC]);
  } finally { net_.restore(); }
});
