import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent } from '@testing-library/react';
import App from '../App.jsx';
import { mockRecord } from '../run-observability/fixtures.js';
import { CLAIMS, TAGS, NOT_STATED, WHY, SLIDE, BANNER_TEXT } from '../../../server/src/gateway-sim-claims.js';
import { DEFAULTS, LIMITS, DOCUMENTS, FAILURE_POLICIES, METADATA_TAGS } from '../../../server/src/gateway-sim.js';
import { buildRun } from '../../../server/src/runSteps.js';

const TESTER_RUN = { passed: 1, total: 1, results: [{ id: 'full-flow', pass: true, title: 'The teaching server completed', expected: 'permitted', trace: [{ request: { method: 'GET', url: 'http://127.0.0.1/as/authorize' }, response: { status: 200, body: { ok: true } } }] }] };
const testerDetails = () => buildRun({ kind: 'tester', source: 'mock', runId: `tester-${globalThis.chatCalls}`, data: TESTER_RUN });


afterEach(cleanup);

beforeEach(() => {
  sessionStorage.setItem('cimd-mode-seen-mock', '1');
  sessionStorage.setItem('cimd-mode-seen-real', '1');
  sessionStorage.removeItem('agentRun.console:/cimd-lab/');
  sessionStorage.setItem('agentRun.console:/cimd-lab/', '"console"');
  localStorage.setItem('cimd.font', 'M');
  globalThis.chatTries = 0;
  globalThis.chatCalls = 0;
  globalThis.uiRealMode = false;
  globalThis.fetch = vi.fn(async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : null;
    if (url === '/api/chat') globalThis.chatCalls += 1;
    if (String(url).startsWith('/api/run-observability/')) {
      const stale = String(url).includes('run=tester-000000000000') || String(url).includes('run=tester-stale');
      const record = String(url).startsWith('/api/run-observability/h2') ? { ...mockRecord, runId: 'h2-0123456789ab', rows: [{ ...mockRecord.rows[0], id: 'gateway', layer: 'gateway', product: 'gateway simulation', outcome: 'refused', message: 'Stopped: the local simulation refused the request.' }], coverage: { ...mockRecord.coverage, person: 'not-logged', agent: 'not-logged', authorize: 'not-logged', privilege: 'not-logged', gateway: 'simulated', resource: 'not-logged' }, summary: { ...mockRecord.summary, allowed: 0, refused: 1, blocked: 0, info: 0 } } : mockRecord;
      return { ok: true, status: 200, headers: new Headers(), json: async () => ({ record: stale ? null : record, offered: true, message: stale ? 'The requested tester run is no longer available in this mode. It may have been reset or evicted; start a new run to see its record.' : undefined }) };
    }
    if (url === '/api/gateway-sim/info') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ schema: 'cimd-gateway-sim/1', banner: BANNER_TEXT, slide: SLIDE, tags: TAGS, claims: CLAIMS, notStated: NOT_STATED, why: WHY, defaults: DEFAULTS, limits: LIMITS, documents: DOCUMENTS, failurePolicies: FAILURE_POLICIES, metadataTags: METADATA_TAGS }) };
    if (url === '/api/gateway-sim/mock') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ scenarios: [] }) };
    if (url === '/api/chat/meta') return { ok: false, status: 503, headers: new Headers(), json: async () => ({}) };
    if (url === '/api/chat' && body?.message === 'What is CIMD?' && body.localGuide !== true && globalThis.uiRealMode) return { ok: false, status: 503, headers: new Headers(), json: async () => ({ error: 'agent_not_configured', message: 'Real chat is not configured. Choose the explicit local guide.' }) };
    if (url === '/api/chat' && ['Run the teaching-server tester', 'Simulate CIMD gateway registration', 'Simulate CIMD gateway registration refusal', 'Run a PingFederate CIMD probe'].includes(body?.message)) return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'The lab completed this request.', run: { ok: true, kind: 'tester', headline: 'Teaching server · all matched', details: testerDetails() }, steps: [] }) };
    if (url === '/api/chat' && body?.message === 'What is CIMD?' && globalThis.chatBlockedOnce) {
      globalThis.chatBlockedOnce = false;
      return new Promise(() => {});
    }
    if (url === '/api/chat' && body?.message === 'What is CIMD?') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'CIMD is an Internet-Draft, not an RFC.', run: { ok: true, headline: 'CIMD draft · local guide' }, steps: [] }) };
    if (url === '/api/chat' && body?.message === 'Evidence please') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'The lab failed this request.', run: { ok: false, headline: 'failed', detail: 'lab response' }, steps: [{ title: '<img src=x onerror=alert(1)>', label: 'CHECKED\u202e', detail: 'Control: \u0000 \\(not HTML\\)', ok: false, source: 'lab' }] }) };
    if (url === '/api/chat' && (body?.message === 'Show the record' || body?.message === 'Show stale record')) return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'The existing tester completed.', observation: { kind: 'tester', runId: body.message === 'Show stale record' ? 'tester-000000000000' : 'tester-0123456789ab' }, run: null, steps: [] }) };
    if (url === '/api/chat' && body?.message === 'Show gateway record') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'The local gateway simulation completed.', observation: { kind: 'h2', runId: 'h2-0123456789ab' }, run: null, steps: [] }) };
  if (url === '/api/chat' && body?.message === 'Show probe record') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'PingFederate answered.', observation: { kind: 'probe', runId: 'probe-0123456789ab' }, run: null, steps: [] }) };
    if (url === '/api/chat' && body?.message === 'Slow response') return new Promise(resolve => setTimeout(() => resolve({ ok: true, status: 200, headers: new Headers(), json: async () => ({ reply: 'Late reply', run: null }) }), 150));
    if (url === '/api/chat' && body?.message === 'Try again') {
      globalThis.chatTries = (globalThis.chatTries ?? 0) + 1;
      if (globalThis.chatTries === 1) return { ok: false, status: 502, headers: new Headers(), json: async () => ({ message: 'The tester could not complete.' }) };
      return { ok: true, status: 200, headers: new Headers(), json: async () => ({ reply: 'Recovered', run: null }) };
    }
    if (url === '/api/pf/status') return { ok: true, status: 200, json: async () => ({ reachable: true, status: 200 }) };
    if (url === '/api/pf/probe') return { ok: true, status: 200, headers: new Headers({ 'X-Run-Id': 'probe-0123456789ab' }), json: async () => ({ reachable: true, status: 400, verdict: 'rejected', request: 'https://pf.example/as/authorize', excerpt: 'Earlier probe' }) };
    if (url === '/api/info') return { ok: true, status: 200, json: async () => ({ source: 'mock', realAvailable: true }) };
    if (url === '/api/mode') { globalThis.uiRealMode = body?.source === 'real'; return { ok: true, status: 200, json: async () => ({ source: globalThis.uiRealMode ? 'real' : 'mock' }) }; }
    if (url === '/api/auth/real/config') return { ok: true, status: 200, json: async () => ({ available: true }) };
    if (url === '/api/config') return { ok: true, status: 200, json: async () => ({ customer: { name: 'CIMD Lab' }, pfBase: 'https://pf.example', clientDev: { clientId: 'https://client.dev/oauth/metadata.json' } }) };
    return { ok: true, status: 200, json: async () => ({}) };
  });
});

describe('CIMD Agent chat integration', () => {
  it('lands on the Console, works without meta, keeps controls and ordinary tabs', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(screen.getByTestId('nav-console')).toHaveAttribute('aria-current', 'page');
    expect(within(screen.getByRole('navigation', { name: 'Lab sections' })).getAllByRole('link')).toHaveLength(9);
    expect(await screen.findByTestId('mode-seg')).toHaveTextContent('Mock');
    expect(screen.getByTestId('chat-note')).toHaveTextContent('No optional LLM');
    await waitFor(() => expect(screen.getByTestId('wtt-select')).not.toBeDisabled());
    await user.selectOptions(screen.getByTestId('wtt-select'), 'cimd-4');
    await waitFor(() => expect(screen.getByTestId('turns')).toHaveTextContent('not an RFC'));
    await user.click(screen.getByTestId('chat-start-over'));
    expect(screen.queryAllByTestId('turn-answer')).toHaveLength(0);
    expect(screen.getByTestId('console-empty-run')).toHaveTextContent('Ask the agent a question');
    expect(screen.getByTestId('composer-send')).toHaveClass('primary'); // the chat tab has no other action: Send is its one primary
    await user.click(screen.getByTestId('nav-learn'));
    await screen.findByRole('heading', { name: 'What CIMD is' });
  });

  it('renders bounded evidence and escaped characters as inert text, not a command or markup', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByTestId('composer-input');
    await user.type(input, 'Evidence please');
    await user.click(screen.getByTestId('composer-send'));
    expect(screen.getByRole('region', { name: 'Agent activity' })).toHaveTextContent('<img src=x onerror=alert(1)>');
    await user.click(screen.getByRole('button', { name: 'Expand step 1' }));
    // The compact trace reveals its exact returned detail in place; there is no
    // Additional detail section because this local step returns no richer record.
    expect(screen.getByTestId('console-trace-1')).toHaveTextContent('Control:');
    await user.click(screen.getByRole('button', { name: 'Show details' }));
    expect(await screen.findByTestId('evidence-column')).toHaveTextContent('1 of 1 hops');
    expect(screen.getByTestId('now-line')).toHaveAttribute('data-state', 'stopped');
    await user.click(screen.getByTestId('evtab-sequence'));
    await user.click(screen.getByRole('button', { name: /^Step 1 ·/ }));
    const panel = screen.getByRole('region', { name: 'Step 1 detail' });
    expect(panel).toHaveTextContent('\\u0000');
    expect(panel).toHaveTextContent('\\u202e');
    expect(document.querySelector('.evcol img[src="x"]')).toBeNull();
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('The lab failed this request.');
  });

  it('retries a failed prompt explicitly, and clears the conversation on Start over', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByTestId('composer-input');
    await user.type(input, 'Try again');
    await user.click(screen.getByTestId('composer-send'));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not complete');
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('The tester could not complete.');
    const retry = screen.getByTestId('chat-retry');
    await waitFor(() => expect(retry).toBeEnabled());
    await user.click(retry);
    await waitFor(() => expect(screen.getByTestId('composer-input')).toHaveValue('Try again'));
    await user.click(screen.getByTestId('composer-send'));
    await waitFor(() => expect(screen.getByTestId('turns')).toHaveTextContent('Recovered'));
    expect(globalThis.chatTries).toBe(2);
    await user.click(screen.getByTestId('chat-start-over'));
    expect(screen.queryAllByTestId('turn-answer')).toHaveLength(0);
    expect(screen.queryByText('Recovered')).not.toBeInTheDocument();
    expect(screen.getByTestId('composer-input')).toHaveValue('');
  });

  it('lets the pinned panel serialize duplicate Send events while its request is in flight', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByTestId('composer-input');
    await user.type(input, 'Slow response');
    fireEvent.submit(input.form);
    expect(screen.getByTestId('composer-input')).toBeInTheDocument();
    fireEvent.submit(input.form);
    await user.click(screen.getByTestId('chat-start-over'));
    await waitFor(() => expect(screen.queryByText('Late reply')).not.toBeInTheDocument());
    expect(globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Slow response')).toHaveLength(1);
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    const [, request] = globalThis.fetch.mock.calls.find(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Slow response');
    expect(request.signal.aborted).toBe(true);
  });

  it('accepts a new local-guide Send after a mode change abandons a pending request', async () => {
    const user = userEvent.setup();
    globalThis.chatBlockedOnce = true;
    render(<App />);
    const input = await screen.findByTestId('composer-input');
    await user.type(input, 'What is CIMD?');
    fireEvent.submit(input.form);
    await waitFor(() => expect(globalThis.fetch.mock.calls.filter(([url]) => url === '/api/chat')).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('mode-real')).toBeEnabled());
    await user.click(screen.getByTestId('mode-real'));
    const fallback = await screen.findByTestId('chat-real-fallback');
    await user.click(within(fallback).getByRole('button', { name: 'Use local lab guide' }));
    expect(input).toHaveValue('');
    await user.type(input, 'What is CIMD?');
    await user.click(screen.getByTestId('composer-send'));
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('not an RFC');
    expect(globalThis.fetch.mock.calls.filter(([url]) => url === '/api/chat')).toHaveLength(2);
  });

  it('keeps a busy chat alive on ordinary tab changes and aborts only when the mode changes', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByTestId('composer-input');
    await user.type(input, 'Slow response');
    await user.click(screen.getByTestId('composer-send'));
    await screen.findByTestId('composer-input');
    await user.click(screen.getByTestId('nav-learn'));
    await waitFor(() => expect(screen.getByTestId('nav-learn')).toHaveAttribute('aria-current', 'page'));
    await waitFor(() => expect(globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Slow response')).toHaveLength(1));
    const [, request] = globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Slow response').at(-1);
    expect(request.signal.aborted).toBe(false);
    expect(screen.getByTestId('composer-input')).not.toBeVisible();
    expect(screen.getByRole('main', { name: 'Learn' })).toBeInTheDocument();
    await user.click(screen.getByTestId('nav-console'));
    await waitFor(() => expect(screen.getByTestId('composer-input')).toBeVisible());
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    await screen.findByText('Late reply');
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('Late reply');

    await user.click(screen.getByTestId('nav-chat'));
    await waitFor(() => expect(screen.getByTestId('nav-chat')).toHaveAttribute('aria-current', 'page'));
    await user.type(await screen.findByTestId('composer-input'), 'Slow response');
    await user.click(screen.getByTestId('composer-send'));
    await waitFor(() => expect(screen.getByTestId('chat-busy')).toBeEmptyDOMElement());
    await waitFor(() => expect(globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Slow response')).toHaveLength(2));
    await waitFor(() => expect(screen.getByTestId('mode-real')).toBeEnabled());
    await user.click(screen.getByTestId('mode-real'));
    const [, modeRequest] = globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Slow response')[1];
    expect(modeRequest.signal.aborted).toBe(true);
    expect(screen.getByTestId('mode-seg')).toHaveTextContent('Real');
  });

  it('opens the exact chat-created run instead of the latest tester record', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByTestId('composer-input');
    await user.type(input, 'Show the record');
    await user.click(screen.getByTestId('composer-send'));
    await user.click(await screen.findByTestId('chat-observe'));
    expect(await screen.findByTestId('ro-table')).toBeInTheDocument();
    expect(screen.getByTestId('nav-lab')).toBeInTheDocument();
    expect(globalThis.fetch.mock.calls.some(([url]) => url === '/api/run-observability/tester?run=tester-0123456789ab')).toBe(true);
    expect(globalThis.fetch.mock.calls.some(([url]) => url === '/api/run-observability/tester')).toBe(false);
    // Returning to the gateway view is ordinary navigation: it must never reuse the tester's id.
    await user.click(screen.getByTestId('nav-h2'));
    await screen.findByTestId('claims-table');
    await waitFor(() => expect(screen.getByTestId('nav-h2')).toHaveAttribute('aria-current', 'page'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Mock', exact: true })).toHaveAttribute('aria-pressed', 'true'));
    await user.click(screen.getByRole('button', { name: /^Live/ }));
    await screen.findByTestId('run-record-h2');
    await screen.findByRole('heading', { name: 'Client identity without secrets — CIMD on the MCP gateway' });
    await waitFor(() => expect(globalThis.fetch.mock.calls.some(([url]) => url === '/api/run-observability/h2')).toBe(true));
    expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).startsWith('/api/run-observability/h2?')).map(([url]) => url)).not.toContain('/api/run-observability/h2?run=tester-0123456789ab');
    expect(globalThis.fetch.mock.calls.some(([url]) => url === '/api/run-observability/h2')).toBe(true);
  });

  it('says when the requested run is stale instead of recommending an unrelated run', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByTestId('nav-lab'));
    await screen.findByTestId('run-record-tester');
    // A retained observation id survives a later exact lookup even if that record was since evicted.
    await user.click(screen.getByTestId('nav-chat'));
    await user.type(screen.getByTestId('composer-input'), 'Show stale record');
    await user.click(screen.getByTestId('composer-send'));
    const observations = await screen.findAllByTestId('chat-observe');
    await user.click(observations.at(-1));
    expect(await screen.findByTestId('run-record-message')).toHaveTextContent('requested tester run is no longer available');
  });

  it('opens a gateway chat record in Live at the exact run', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByTestId('composer-input');
    await user.type(input, 'Show gateway record');
    await user.click(screen.getByTestId('composer-send'));
    await user.click(await screen.findByTestId('chat-observe'));
    expect(await screen.findByTestId('ro-table')).toBeInTheDocument();
    expect(screen.getByTestId('nav-h2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Live/, pressed: true })).toBeInTheDocument();
    expect(globalThis.fetch.mock.calls.some(([url]) => url === '/api/run-observability/h2?run=h2-0123456789ab')).toBe(true);
    await user.click(screen.getByTestId('nav-lab'));
    await screen.findByTestId('ro-table');
    expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).startsWith('/api/run-observability/tester?')).map(([url]) => url)).not.toContain('/api/run-observability/tester?run=h2-0123456789ab');
    expect(globalThis.fetch.mock.calls.some(([url]) => url === '/api/run-observability/tester')).toBe(true);

    await user.click(screen.getByTestId('nav-h2'));
    await screen.findByTestId('claims-table');
    await user.click(screen.getByRole('button', { name: /^Live/ }));
    await screen.findByTestId('ro-table');
    await user.click(screen.getByTestId('reset'));
    expect(await screen.findByRole('button', { name: 'Mock', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const resetAt = globalThis.fetch.mock.calls.findIndex(([url]) => url === '/api/reset');
    expect(resetAt).toBeGreaterThan(-1);
    expect(globalThis.fetch.mock.calls.slice(resetAt).filter(([url]) => String(url).startsWith('/api/run-observability/h2?run='))).toEqual([]);
  });

  it('retains the same conversation when the server reset fails, then clears it after a successful reset', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByTestId('composer-input');
    await waitFor(() => expect(screen.getByTestId('wtt-select')).not.toBeDisabled());
    await user.selectOptions(screen.getByTestId('wtt-select'), 'cimd-4');
    expect(await screen.findByText('CIMD is an Internet-Draft, not an RFC.')).toBeInTheDocument();
    await user.type(input, 'An unsent draft survives a failed reset');
    let resolveReset;
    globalThis.fetch.mockImplementation((url) => url === '/api/reset'
      ? new Promise(resolve => { resolveReset = resolve; })
      : { ok: true, status: 200, headers: new Headers(), json: async () => ({}) });
    await user.click(screen.getByTestId('reset'));
    resolveReset({ ok: false, status: 503, headers: new Headers(), json: async () => ({}) });
    expect(await screen.findByText('Diagram positions restored; the server reset call failed.')).toBeInTheDocument();
    expect(screen.getByText('CIMD is an Internet-Draft, not an RFC.')).toBeInTheDocument();
    expect(input).toHaveValue('An unsent draft survives a failed reset');
    expect(globalThis.fetch.mock.calls.filter(([url]) => url === '/api/reset')).toHaveLength(1);
    await user.click(screen.getByTestId('reset'));
    resolveReset({ ok: true, status: 200, headers: new Headers(), json: async () => ({}) });
    expect(await screen.findByText('Reset: server state cleared and diagram positions restored.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('CIMD is an Internet-Draft, not an RFC.')).not.toBeInTheDocument());
    expect(screen.queryByText('CIMD is an Internet-Draft, not an RFC.')).not.toBeInTheDocument();
    expect(globalThis.fetch.mock.calls.filter(([url]) => url === '/api/reset')).toHaveLength(2);
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    expect(screen.getByTestId('composer-input')).toBe(input); // the stable composer clears; it is not remounted
  });

  it('ordinary chat navigation starts a fresh registration workflow after an earlier probe', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTestId('nav-pf'));
    const runProbe = screen.getByRole('button', { name: 'Run probe' });
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /I confirm this sends/ })).toBeEnabled());
    await user.click(screen.getByRole('checkbox', { name: /I confirm this sends/ }));
    expect(runProbe).toBeEnabled();
    await user.click(runProbe);
    expect(await screen.findByTestId('verdict-value')).toHaveTextContent('rejected');
    await user.click(screen.getByTestId('nav-pf'));
    expect(screen.getByTestId('nav-pf')).toBeInTheDocument();
    expect(screen.queryByTestId('verdict')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('ro-table')).not.toBeInTheDocument());
    expect(globalThis.fetch.mock.calls.filter(([url]) => url === '/api/pf/probe')).toHaveLength(1);
  });

  it('reselecting PingFederate starts fresh instead of retaining an exact probe handoff', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(await screen.findByTestId('composer-input'), 'Show probe record');
    await user.click(screen.getByTestId('composer-send'));
    await user.click(await screen.findByTestId('chat-observe'));
    expect(await screen.findByTestId('ro-table')).toBeInTheDocument();
    await user.click(screen.getByTestId('nav-pf'));
    await screen.findByTestId('config');
    expect(screen.queryByTestId('ro-table')).not.toBeInTheDocument();
    const probes = globalThis.fetch.mock.calls.filter(([url]) => String(url).startsWith('/api/run-observability/probe?'));
    expect(probes).toHaveLength(1);
    expect(probes[0][0]).toBe('/api/run-observability/probe?run=probe-0123456789ab');
  });

  it('Real changes the label, requires local-guide opt-in, and cannot imply a model ran', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTestId('wtt-select');
    await waitFor(() => expect(screen.getByTestId('wtt-select')).not.toBeDisabled());
    await user.selectOptions(screen.getByTestId('wtt-select'), 'cimd-4');
    await waitFor(() => expect(screen.getByTestId('turns')).toHaveTextContent('not an RFC'));
    await waitFor(() => expect(screen.getByTestId('mode-real')).toBeEnabled());
    await user.click(screen.getByTestId('mode-real'));
    await waitFor(() => expect(screen.getByTestId('chat-real-fallback')).toHaveTextContent('no model credential'));
    expect(screen.getByTestId('chat-real-fallback')).toHaveTextContent('CIMD_ANTHROPIC_API_KEY');
    expect(screen.getByTestId('chat-note')).toHaveTextContent('No optional LLM');
    expect(screen.getByTestId('chat-note')).toHaveAttribute('data-mode', 'real');
    expect(screen.getByTestId('sign-in')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('CIMD is an Internet-Draft, not an RFC.')).not.toBeInTheDocument());
    expect(screen.queryAllByTestId('turn-answer')).toHaveLength(0);
    expect(screen.queryByTestId('agent-status')).toBeNull(); // Console's no-run state is the empty-run prompt.
    await user.click(screen.getByRole('button', { name: 'Use local lab guide' }));
    expect(screen.queryByTestId('agent-status')).toBeNull(); // Console uses its progress status, not Details' tag.
    await user.type(screen.getByTestId('composer-input'), 'What is CIMD?');
    await user.click(screen.getByTestId('composer-send'));
    await waitFor(() => expect(screen.getByTestId('turns')).toHaveTextContent('not an RFC'));
    const calls = globalThis.fetch.mock.calls.filter(([url]) => url === '/api/chat');
    expect(JSON.parse(calls.at(-1)[1].body)).toMatchObject({ localGuide: true, message: 'What is CIMD?' });
    expect(screen.getByTestId('chat-note')).toHaveAttribute('data-mode', 'real');
  });

  it('keeps the same chat and pending request when Present hides and restores the companion', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByTestId('composer-input');
    await user.type(input, 'Slow response');
    await user.click(screen.getByTestId('composer-send'));
    await screen.findByTestId('composer-input');
    await user.click(screen.getByTestId('presenter'));
    const [, request] = globalThis.fetch.mock.calls.find(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Slow response');
    expect(request.signal.aborted).toBe(false);
    expect(screen.getByTestId('composer-input')).toBe(input);
    expect(screen.getByTestId('composer-input')).not.toBeVisible();
    expect(document.querySelector('.ca-agent-host')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('region', { name: 'Agent' })).toBeNull();
    await user.click(screen.getByTestId('presenter'));
    await screen.findByText('Late reply');
    expect(screen.getByTestId('composer-input')).toBe(input);
    expect(screen.getAllByTestId('agent-column')).toHaveLength(1);
  });
});
