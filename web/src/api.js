// Same-origin calls to the lab's own server. Never any other host.
async function call(method, path, body, signal) {
  try {
    const response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    let data = null;
    try { data = await response.json(); } catch { /* empty or non-JSON body */ }
    // X-Run-Id: the run this call began (tester, probe, Live evaluate); absent when the call began none.
    return { ok: response.ok, status: response.status, data, runId: response.headers?.get?.('x-run-id') ?? null };
  } catch {
    return { ok: false, status: 0, data: { error: 'network_error', message: 'The lab server did not answer. Check that it is running, then try again.' } };
  }
}
export const api = {
  config: () => call('GET', '/api/config'),
  chatMeta: () => call('GET', '/api/chat/meta'),
  chat: (message, history, signal, localGuide = false) => call('POST', '/api/chat', { message, history, ...(localGuide ? { localGuide: true } : {}) }, signal),
  info: () => call('GET', '/api/info'),
  setMode: (source) => call('POST', '/api/mode', { source }),
  realAuthConfig: () => call('GET', '/api/auth/real/config'),
  realAuthStart: () => call('POST', '/api/auth/real/start', {}),
  realAuthCredentials: (body) => call('POST', '/api/auth/real/credentials', body),
  pfStatus: () => call('GET', '/api/pf/status'),
  pfProbe: (preset) => call('POST', '/api/pf/probe', { preset, confirm: true }),
  pfConformance: () => call('POST', '/api/pf/conformance', { confirm: true }),
  validate: (document) => call('POST', '/api/validate', { document }),
  gatewaySimInfo: () => call('GET', '/api/gateway-sim/info'),
  gatewaySimMock: () => call('GET', '/api/gateway-sim/mock'),
  gatewaySimEvaluate: (input) => call('POST', '/api/gateway-sim/evaluate', input),
  tester: () => call('POST', '/api/tester/run'),
  runObservability: (kind, runId) => call('GET', `/api/run-observability/${encodeURIComponent(kind)}${runId ? `?run=${encodeURIComponent(runId)}` : ''}`),
  stories: () => call('GET', '/api/stories'),
  story: (vertical) => call('GET', `/api/stories/${encodeURIComponent(vertical)}`),
  reset: () => call('POST', '/api/reset'),
};
