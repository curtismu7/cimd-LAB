import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, within } from '@testing-library/react';
import App from '../App.jsx';
import { mockRecord } from '../run-observability/fixtures.js';
import { CLAIMS, TAGS, NOT_STATED, WHY, SLIDE, BANNER_TEXT } from '../../../server/src/gateway-sim-claims.js';
import { DEFAULTS, LIMITS, DOCUMENTS, FAILURE_POLICIES, METADATA_TAGS } from '../../../server/src/gateway-sim.js';
import { AIRLINE } from '../brand/airlineBrand.js';

afterEach(cleanup);

beforeEach(() => {
  sessionStorage.setItem('cimd-mode-seen-mock', '1');
  sessionStorage.setItem('cimd-mode-seen-real', '1');
  globalThis.chatTries = 0;
  globalThis.uiRealMode = false;
  globalThis.deferredDetails = null;
  globalThis.failDetailsRequest = false;
  globalThis.fetch = vi.fn(async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : null;
    if (String(url).startsWith('/api/run-observability/')) {
      const stale = String(url).includes('run=tester-000000000000') || String(url).includes('run=tester-stale');
      const record = String(url).startsWith('/api/run-observability/h2') ? { ...mockRecord, runId: 'h2-0123456789ab', rows: [{ ...mockRecord.rows[0], id: 'gateway', layer: 'gateway', product: 'gateway simulation', outcome: 'refused', message: 'Stopped: the local simulation refused the request.' }], coverage: { ...mockRecord.coverage, person: 'not-logged', agent: 'not-logged', authorize: 'not-logged', privilege: 'not-logged', gateway: 'simulated', resource: 'not-logged' }, summary: { ...mockRecord.summary, allowed: 0, refused: 1, blocked: 0, info: 0 } } : mockRecord;
      return { ok: true, status: 200, headers: new Headers(), json: async () => ({ record: stale ? null : record, offered: true, message: stale ? 'The requested tester run is no longer available in this mode. It may have been reset or evicted; start a new run to see its record.' : undefined }) };
    }
    if (url === '/api/gateway-sim/info') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ schema: 'cimd-gateway-sim/1', banner: BANNER_TEXT, slide: SLIDE, tags: TAGS, claims: CLAIMS, notStated: NOT_STATED, why: WHY, defaults: DEFAULTS, limits: LIMITS, documents: DOCUMENTS, failurePolicies: FAILURE_POLICIES, metadataTags: METADATA_TAGS }) };
    if (url === '/api/gateway-sim/mock') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ scenarios: [] }) };
    if (url === '/api/chat/meta') return { ok: false, status: 503, headers: new Headers(), json: async () => ({}) };
    if (url === '/api/chat' && body?.message === 'What is CIMD?' && body.localGuide !== true && globalThis.uiRealMode) return { ok: false, status: 503, headers: new Headers(), json: async () => ({ error: 'agent_not_configured', message: 'Real chat is not configured. Choose the explicit local guide.' }) };
    if (url === '/api/chat' && body?.message === 'What is CIMD?') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'CIMD is an Internet-Draft, not an RFC.', run: { ok: true, headline: 'CIMD draft · local guide' }, steps: [] }) };
    if (url === '/api/chat' && body?.message === 'Evidence please') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'The lab refused this request.', run: { ok: false, headline: 'refused', detail: 'lab response' }, steps: [{ title: '<img src=x onerror=alert(1)>', label: 'CHECKED\u202e', detail: 'Control: \u0000 \\(not HTML\\)' }] }) };
    if (url === '/api/chat' && (body?.message === 'Show the record' || body?.message === 'Show stale record')) return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'The existing tester completed.', observation: { kind: 'tester', runId: body.message === 'Show stale record' ? 'tester-000000000000' : 'tester-0123456789ab' }, run: null, steps: [] }) };
    if (url === '/api/chat' && body?.message === 'Show gateway record') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'The local gateway simulation completed.', observation: { kind: 'h2', runId: 'h2-0123456789ab' }, run: null, steps: [] }) };
    if (url === '/api/chat' && body?.message === 'Show probe record') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'PingFederate answered.', observation: { kind: 'probe', runId: 'probe-0123456789ab' }, run: null, steps: [] }) };
    if (url === '/api/chat' && body?.message === 'Run the teaching-server tester') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'The first tester run completed.', run: { ok: true, headline: 'Chosen run', details: { schema: 'cimd-run/1', kind: 'tester', source: 'mock', runId: 'tester-chosen', outcome: 'PERMIT', decision: { outcome: 'PERMIT', text: 'The selected tester run completed.' }, steps: [{ n: 1, id: 'tester-chosen-1', kind: 'authorize-decision', from: 'client', to: 'idp', title: 'Chosen tester response', label: 'GET · response', verdict: 'ok', request: { method: 'GET', url: 'http://127.0.0.1/as/authorize' }, response: { status: 200, body: { run: 'chosen' } } }] } }, steps: [] }) };
    if (url === '/api/chat' && ['Simulate CIMD gateway registration', 'Simulate CIMD gateway registration refusal'].includes(body?.message)) {
      if (globalThis.failDetailsRequest) return { ok: false, status: 503, headers: new Headers(), json: async () => ({ message: 'Replacement request failed.' }) };
      if (globalThis.deferredDetails) return new Promise(resolve => { globalThis.deferredDetails.resolve = resolve; });
      return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'The later gateway run refused registration.', run: { ok: false, headline: 'Later run', details: { schema: 'cimd-run/1', kind: 'gateway', source: 'mock', runId: 'gateway-later', outcome: 'DENY', decision: { outcome: 'DENY', text: 'The later simulated gateway run refused registration.' }, steps: [{ n: 1, id: 'gateway-later-1', kind: 'gateway-check', from: 'client', to: 'gateway', title: 'Later gateway refusal', label: 'REFUSED · simulation', verdict: 'deny', request: { method: null, url: null }, response: { status: null, body: 'refused by the simulation' } }] } }, steps: [] }) };
    }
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

const visibleShell = () => within([...document.querySelectorAll('.app > .shell-bar, [data-testid="shell-bar"]')].find(shell => !shell.closest('[hidden]')));
const shellControl = (id) => visibleShell().getByTestId(id);
async function openConsoleDetails(user) {
  await user.click(screen.getByRole('tab', { name: 'Console' }));
  await user.click(screen.getByTestId('extra-view-switch'));
}

describe('CIMD Agent chat integration', () => {
  it('opens Agent chat from Console, works without meta, and keeps controls and ordinary tabs', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    expect(screen.getByRole('tab', { name: 'Agent chat', selected: true })).toBeInTheDocument();
    expect(screen.getByText(`The Stories tab retells this lab for ${AIRLINE.name}, alongside its travel, banking and healthcare packs.`)).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
      'Console', 'Agent chat', 'Details', 'Learn', 'PingFederate as server', 'Lab as server', 'CIMD on the MCP gateway', 'Stories', 'Talk track',
    ]);
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-mode-chip')).toHaveTextContent('SIMULATED');
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-note')).toHaveTextContent('No LLM');
    await user.click(screen.getByRole('button', { name: 'What is CIMD?' }));
    await waitFor(() => expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-log')).toHaveTextContent('not an RFC'));
    await user.click(screen.getByRole('button', { name: 'Start over' }));
    expect(screen.queryAllByTestId('chat-msg-agent')).toHaveLength(0);
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).queryByTestId('chat-evidence')).not.toBeInTheDocument();
    expect(globalThis.fetch.mock.calls.filter(([url]) => url === '/api/chat/meta')).toHaveLength(1);
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-send')).toHaveClass('primary'); // the chat tab has no other action: Send is its one primary
    await user.click(screen.getByRole('tab', { name: 'Learn' }));
    await screen.findByRole('heading', { name: 'What CIMD is' });
  });

  it('renders bounded evidence and escaped characters as inert text, not a command or markup', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    const input = await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-input');
    await user.type(input, 'Evidence please');
    await user.click(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-send'));
    expect(await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-evidence')).toBeInTheDocument();
    expect(screen.getByTestId('chat-run')).toHaveTextContent('refused');
    await user.click(screen.getByText('Evidence from this run (1)'));
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-evidence')).toHaveTextContent('\\u0000');
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-evidence')).toHaveTextContent('\\u202e');
    expect(document.querySelector('.chat-local-evidence img')).toBeNull();
    expect(screen.getByTestId('chat-run')).toHaveTextContent('lab response');
  });

  it('retries a failed prompt explicitly, and clears the conversation on Start over', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    const input = await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-input');
    await user.type(input, 'Try again');
    await user.click(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-send'));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not complete');
    // The byte-pinned shared component gives its fixed generic failure message; the lab alert carries
    // the endpoint's actionable recovery without changing that vendored contract.
    // The panel is recreated after the failure to clear its private busy flag; the visible alert has
    // the actionable error and Retry still drives the same onSend result contract.
    expect(screen.getByTestId('chat-msg-agent')).toHaveTextContent('The chat failed.');
    const retry = screen.getByRole('button', { name: 'Retry the last request' });
    await waitFor(() => expect(retry).toBeEnabled());
    await user.click(retry);
    await waitFor(() => expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-input')).toHaveValue('Try again'));
    await user.click(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-send'));
    await waitFor(() => expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-log')).toHaveTextContent('Recovered'));
    expect(globalThis.chatTries).toBe(2);
    await user.click(screen.getByRole('button', { name: 'Start over' }));
    expect(screen.queryAllByTestId('chat-msg-agent')).toHaveLength(0);
    expect(screen.queryByText('Recovered')).not.toBeInTheDocument();
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-input')).toHaveValue('');
  });

  it('lands on Console, fills and immediately sends a preset once, and keeps its draft and exact run across destinations', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByTestId('console-view')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'CIMD · Client identity without secrets' })).toBeInTheDocument();
    expect(screen.getByTestId('console-empty-run')).toBeInTheDocument();
    await user.click(screen.getByTestId('console-prompt-cimd-refusal'));
    expect(await screen.findByTestId('console-refusal')).toHaveTextContent('Refused at gateway: REFUSED · simulation');
    expect(globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Simulate CIMD gateway registration refusal')).toHaveLength(1);
    await user.click(screen.getByTestId('console-prompt-cimd-1'));
    expect(await screen.findByTestId('console-trace-1')).toHaveTextContent('Chosen tester response');
    expect(globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Run the teaching-server tester')).toHaveLength(1);
    const input = document.getElementById('cimd-details-composer');
    await user.type(input, 'Keep this draft');
    await user.click(screen.getByRole('tab', { name: 'Learn' }));
    await screen.findByRole('heading', { name: 'What CIMD is' });
    await user.click(screen.getByRole('tab', { name: 'Console' }));
    expect(document.getElementById('cimd-details-composer')).toBe(input);
    expect(input).toHaveValue('Keep this draft');
    expect(screen.getAllByTestId('turn-answer-text').at(-1)).toHaveTextContent('The first tester run completed.');
    await user.click(screen.getByTestId('extra-view-switch'));
    expect(screen.getByRole('tab', { name: 'Details', selected: true })).toBeInTheDocument();
    expect(document.getElementById('cimd-details-composer')).toBe(input);
    expect(await screen.findByTestId('verdict-banner')).toHaveTextContent('selected tester run');
    expect(screen.getByTestId('row-1')).toHaveTextContent('Chosen tester response');
    for (const id of ['sequence', 'reel', 'topology', 'tokens', 'flow']) expect(screen.getByTestId(`evtab-${id}`)).toBeInTheDocument();
    expect(globalThis.fetch.mock.calls.filter(([url]) => url === '/api/chat')).toHaveLength(2);
    await user.click(screen.getByRole('tab', { name: 'Details' }));
    expect(screen.getByTestId('row-1')).toHaveTextContent('Chosen tester response');
    expect(document.getElementById('cimd-details-composer')).toHaveValue('Keep this draft');
  });

  it('opens the exact run across two turns without re-executing either engine', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    await user.click(await screen.findByRole('button', { name: 'Run the teaching-server tester' }));
    await user.click(await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-details'));
    expect(await screen.findByTestId('verdict-banner')).toHaveTextContent('selected tester run');
    // The full explanatory notice is readable in the content grid: its paragraph never becomes the 24px icon column.
    expect(screen.getByTestId('engine-notice').querySelector('p')).toHaveClass('notice__body');
    expect(document.querySelector('.agentcol__dock')).not.toBeNull();
    expect(screen.getByTestId('row-1')).toHaveTextContent('Chosen tester response');
    expect(screen.getAllByRole('tab')).toHaveLength(9);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    await user.type(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-input'), 'Simulate CIMD gateway registration');
    await user.click(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-send'));
    await user.click(await within(await screen.findByRole('region', { name: 'Evidence for: Simulate CIMD gateway registration' })).findByTestId('chat-details'));
    expect(await screen.findByTestId('verdict-banner')).toHaveTextContent('REFUSED');
    expect(screen.getByTestId('row-1')).toHaveTextContent('Later gateway refusal');
    const prompts = globalThis.fetch.mock.calls.filter(([url]) => url === '/api/chat').map(([, init]) => JSON.parse(init.body).message);
    expect(prompts).toEqual(['Run the teaching-server tester', 'Simulate CIMD gateway registration']);
  });

  it('keeps the previous run out of Details while a composer replacement is pending and after it fails', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    await user.click(await screen.findByRole('button', { name: 'Run the teaching-server tester' }));
    await user.click(await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-details'));
    expect(document.querySelector('.cimd-details-view')).toHaveAttribute('data-run-id', 'tester-chosen');

    globalThis.deferredDetails = {};
    await user.type(document.getElementById('cimd-details-composer'), 'Simulate CIMD gateway registration{enter}');
    await waitFor(() => expect(document.querySelector('.cimd-details-view')).toHaveAttribute('data-run-id', ''));
    expect(await screen.findByTestId('details-no-run')).toHaveTextContent('waiting');
    expect(document.querySelector('.cimd-details-view')).toHaveAttribute('data-run-id', '');
    expect(screen.queryByTestId('verdict-banner')).toBeNull();
    expect(screen.queryByText('Chosen tester response')).toBeNull();
    const [, pendingRequest] = globalThis.fetch.mock.calls.findLast(([url, init]) => url === '/api/chat');
    expect(pendingRequest.signal.aborted).toBe(false);
    globalThis.deferredDetails.resolve({ ok: true, status: 200, headers: new Headers(), json: async () => ({ reply: 'The later gateway run refused registration.', run: { ok: false, details: { kind: 'gateway', source: 'mock', runId: 'gateway-later', outcome: 'DENY', decision: { outcome: 'DENY', text: 'Refused by the simulation.' }, steps: [] } } }) });
    expect(await screen.findByTestId('verdict-banner')).toHaveTextContent('REFUSED');
    expect(document.querySelector('.cimd-details-view')).toHaveAttribute('data-run-id', 'gateway-later');

    globalThis.deferredDetails = {};
    await user.type(document.getElementById('cimd-details-composer'), 'Simulate CIMD gateway registration{enter}');
    await waitFor(() => expect(document.querySelector('.cimd-details-view')).toHaveAttribute('data-run-id', ''));
    expect(await screen.findByTestId('details-no-run')).toHaveTextContent('waiting');
    globalThis.deferredDetails.resolve({ ok: false, status: 503, headers: new Headers(), json: async () => ({ message: 'Replacement request failed.' }) });
    expect(await screen.findByRole('alert')).toHaveTextContent('Replacement request failed.');
    expect(screen.queryByText('Refused by the simulation.')).toBeNull();
    expect(screen.getByTestId('details-no-run')).toHaveTextContent('waiting');
  });

  it('keeps the pending turn selected for a Details chip and does not expose the old run after failure', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    await user.click(await screen.findByRole('button', { name: 'Run the teaching-server tester' }));
    await user.click(await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-details'));
    globalThis.deferredDetails = {};
    await user.selectOptions(screen.getByTestId('wtt-select'), 'cimd-2');
    await waitFor(() => expect(document.querySelector('.cimd-details-view')).toHaveAttribute('data-run-id', ''));
    expect(await screen.findByTestId('details-no-run')).toHaveTextContent('waiting');
    expect(screen.queryByTestId('verdict-banner')).toBeNull();
    globalThis.deferredDetails.resolve({ ok: false, status: 503, headers: new Headers(), json: async () => ({ message: 'Replacement request failed.' }) });
    expect(await screen.findByRole('alert')).toHaveTextContent('Replacement request failed.');
    expect(screen.queryByText('The selected tester run completed.')).toBeNull();
    expect(screen.getByTestId('details-no-run')).toHaveTextContent('waiting');
  });

  it('preserves Details turns and its pending request after failed Reset, then clears both after successful Reset', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    await user.click(await screen.findByRole('button', { name: 'Run the teaching-server tester' }));
    await user.click(await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-details'));
    globalThis.deferredDetails = {};
    await user.selectOptions(screen.getByTestId('wtt-select'), 'cimd-2');
    await screen.findByLabelText('Working on it…');
    const [, pendingRequest] = globalThis.fetch.mock.calls.findLast(([url, init]) => url === '/api/chat');

    const ordinaryFetch = globalThis.fetch.getMockImplementation();
    let resetOk = false;
    globalThis.fetch.mockImplementation((url, init) => url === '/api/reset'
      ? { ok: resetOk, status: resetOk ? 200 : 503, headers: new Headers(), json: async () => ({}) }
      : ordinaryFetch(url, init));
    await user.click(shellControl('reset'));
    expect(await screen.findByText('Diagram positions restored; the server reset call failed.')).toBeInTheDocument();
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('The first tester run completed.');
    expect(screen.getByLabelText('Working on it…')).toBeInTheDocument();
    expect(document.querySelector('.cimd-details-view')).toHaveAttribute('data-run-id', '');
    expect(screen.queryByTestId('verdict-banner')).toBeNull();
    expect(screen.queryByText('Chosen tester response')).toBeNull();
    expect(pendingRequest.signal.aborted).toBe(false);

    globalThis.deferredDetails.resolve({ ok: true, status: 200, headers: new Headers(), json: async () => ({ reply: 'The replacement completed.', run: { ok: false, details: { kind: 'gateway', runId: 'gateway-later', decision: { outcome: 'DENY', text: 'Refused by the simulation.' }, steps: [] } } }) });
    expect(await screen.findByTestId('verdict-banner')).toHaveTextContent('REFUSED');
    resetOk = true;
    await user.click(shellControl('reset'));
    expect(await screen.findByText('Reset: server state cleared and diagram positions restored.')).toBeInTheDocument();
    expect(screen.queryByTestId('turn-answer-text')).toBeNull();
    expect(screen.getByTestId('details-no-run')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    expect(screen.queryAllByTestId('chat-msg-agent')).toHaveLength(0);
  });

  it('keeps Details empty for an explanatory answer and clears Run evidence on Reset', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    await user.click(await screen.findByRole('button', { name: 'Run the teaching-server tester' }));
    await user.type(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-input'), 'What is CIMD?');
    await user.click(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-send'));
    await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByText('CIMD is an Internet-Draft, not an RFC.');
    await openConsoleDetails(user);

    expect(await screen.findByTestId('details-no-run')).toHaveTextContent('explanatory answer');
    expect(screen.queryByTestId('verdict-banner')).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    await user.click(screen.getAllByTestId('chat-details')[0]);
    expect(await screen.findByTestId('verdict-banner')).toHaveTextContent('ALLOWED');
    await user.click(shellControl('reset'));
    expect(await screen.findByTestId('details-no-run')).toBeInTheDocument();
    expect(screen.queryByTestId('verdict-banner')).toBeNull();
  });

  it('blocks a second preset while a Console request is pending and clears the same run only after Reset succeeds', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTestId('console-view');
    globalThis.deferredDetails = {};
    await user.click(screen.getByTestId('console-prompt-cimd-2'));
    expect(screen.getByLabelText('Working on it…')).toBeInTheDocument();
    expect(screen.getByTestId('console-prompt-cimd-1')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('composer-send')).toHaveAttribute('aria-disabled', 'true');
    const [, request] = globalThis.fetch.mock.calls.findLast(([url]) => url === '/api/chat');
    const ordinaryFetch = globalThis.fetch.getMockImplementation();
    let resetOk = false;
    globalThis.fetch.mockImplementation((url, init) => url === '/api/reset'
      ? { ok: resetOk, status: resetOk ? 200 : 503, headers: new Headers(), json: async () => ({}) }
      : ordinaryFetch(url, init));
    await user.click(shellControl('reset'));
    expect(await screen.findByText('Diagram positions restored; the server reset call failed.')).toBeInTheDocument();
    expect(request.signal.aborted).toBe(false);
    globalThis.deferredDetails.resolve({ ok: true, status: 200, headers: new Headers(), json: async () => ({ reply: 'Refused by the simulation.', run: { ok: false, details: { kind: 'gateway', runId: 'gateway-later', decision: { outcome: 'DENY', text: 'Refused by the simulation.' }, steps: [{ n: 1, id: 'gateway-later-1', kind: 'gateway-check', title: 'Refusal recorded', verdict: 'deny' }] } } }) });
    expect(await screen.findByTestId('console-trace-1')).toHaveTextContent('Refusal recorded');
    resetOk = true;
    await user.click(shellControl('reset'));
    expect(await screen.findByText('Reset: server state cleared and diagram positions restored.')).toBeInTheDocument();
    expect(screen.getByTestId('console-empty-run')).toBeInTheDocument();
    expect(screen.queryByTestId('turn-answer-text')).toBeNull();
    expect(globalThis.fetch.mock.calls.filter(([url]) => url === '/api/chat')).toHaveLength(1);
  });

  it('fills the Details picker like Console and preserves edits made while its selected prompt is pending', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTestId('console-view');
    await user.click(screen.getByTestId('extra-view-switch'));
    const input = document.getElementById('cimd-details-composer');
    await user.type(input, 'Earlier unsent draft');
    globalThis.deferredDetails = {};
    await user.selectOptions(screen.getByTestId('wtt-select'), 'cimd-refusal');
    expect(input).toHaveValue('Simulate CIMD gateway registration refusal');
    await user.clear(input);
    await user.type(input, 'Do not erase this newer draft');
    expect(screen.getByTestId('wtt-select')).toBeDisabled();
    globalThis.deferredDetails.resolve({ ok: true, status: 200, headers: new Headers(), json: async () => ({ reply: 'Refused by the simulation.', run: { ok: false, details: { kind: 'gateway', runId: 'gateway-later', outcome: 'DENY', decision: { outcome: 'DENY', text: 'Refused by the simulation.' }, steps: [] } } }) });
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('Refused by the simulation.');
    expect(input).toHaveValue('Do not erase this newer draft');
    expect(globalThis.fetch.mock.calls.filter(([url]) => url === '/api/chat')).toHaveLength(1);
  });

  it('fills the Details picker like Console and never discards a newer draft when a pending request resolves', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTestId('console-view');
    await user.click(screen.getByTestId('extra-view-switch'));
    await user.selectOptions(screen.getByTestId('wtt-select'), 'cimd-refusal');
    expect(await screen.findByTestId('verdict-banner')).toHaveTextContent('REFUSED');
    expect(document.getElementById('cimd-details-composer')).toHaveValue('');
  });

  it('selects the same explicit gateway refusal from Console and the Details picker', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTestId('console-view');
    await user.click(screen.getByTestId('console-prompt-cimd-refusal'));
    await screen.findByTestId('console-refusal');
    await user.click(screen.getByTestId('extra-view-switch'));
    expect(await screen.findByTestId('verdict-banner')).toHaveTextContent('REFUSED');
    await user.selectOptions(screen.getByTestId('wtt-select'), 'cimd-refusal');
    expect(await screen.findAllByText('The later gateway run refused registration.')).toHaveLength(2);
    expect(document.getElementById('cimd-details-composer')).toHaveValue('');
    expect(await screen.findByTestId('verdict-banner')).toHaveTextContent('REFUSED');
    expect(globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Simulate CIMD gateway registration refusal')).toHaveLength(2);
  });

  it('lets the pinned panel serialize duplicate Send events while its request is in flight', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    const input = await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-input');
    await user.type(input, 'Slow response');
    fireEvent.submit(input.form);
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-busy')).toBeInTheDocument();
    fireEvent.submit(input.form);
    await user.click(screen.getByRole('button', { name: 'Start over' }));
    await waitFor(() => expect(screen.queryByText('Late reply')).not.toBeInTheDocument());
    expect(globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Slow response')).toHaveLength(1);
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-input')).toHaveValue('');
    const [, request] = globalThis.fetch.mock.calls.find(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Slow response');
    expect(request.signal.aborted).toBe(true);
  });

  it('keeps a busy chat alive on ordinary tab changes and aborts only when the mode changes', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    const input = await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-input');
    await user.type(input, 'Slow response');
    await user.click(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-send'));
    await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-busy');
    await user.click(screen.getByRole('tab', { name: 'Learn' }));
    const [, request] = globalThis.fetch.mock.calls.find(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Slow response');
    expect(request.signal.aborted).toBe(false);
    expect(within(document.querySelector('.app')).getByTestId('agent-chat-dock')).toContainElement(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-panel'));
    await screen.findAllByText('Late reply');

    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    await user.type(await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-input'), 'Slow response');
    await user.click(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-send'));
    await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-busy');
    await waitFor(() => expect(shellControl('mode-real')).toBeEnabled());
    await user.click(shellControl('mode-real'));
    const [, modeRequest] = globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Slow response')[1];
    expect(modeRequest.signal.aborted).toBe(true);
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-mode-chip')).toHaveTextContent('SCRIPTED LOCAL');
  });

  it('opens the exact chat-created run instead of the latest tester record', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    const input = await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-input');
    await user.type(input, 'Show the record');
    await user.click(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-send'));
    await user.click(await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-observe'));
    expect(await screen.findByTestId('ro-table')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Lab as server', selected: true })).toBeInTheDocument();
    expect(globalThis.fetch.mock.calls.some(([url]) => url === '/api/run-observability/tester?run=tester-0123456789ab')).toBe(true);
    expect(globalThis.fetch.mock.calls.some(([url]) => url === '/api/run-observability/tester')).toBe(false);
    // Returning to the gateway view is ordinary navigation: it must never reuse the tester's id.
    await user.click(screen.getByRole('tab', { name: 'CIMD on the MCP gateway' }));
    await screen.findByTestId('claims-table');
    expect(screen.getByRole('button', { name: 'Mock', pressed: true })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Live/ }));
    await screen.findByTestId('run-record-h2');
    await waitFor(() => expect(globalThis.fetch.mock.calls.some(([url]) => url === '/api/run-observability/h2')).toBe(true));
    expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).startsWith('/api/run-observability/h2?')).map(([url]) => url)).not.toContain('/api/run-observability/h2?run=tester-0123456789ab');
    expect(globalThis.fetch.mock.calls.some(([url]) => url === '/api/run-observability/h2')).toBe(true);
  });

  it('says when the requested run is stale instead of recommending an unrelated run', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    await user.click(await screen.findByRole('tab', { name: 'Lab as server' }));
    await screen.findByTestId('run-record-tester');
    // A retained observation id survives a later exact lookup even if that record was since evicted.
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    await user.type(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-input'), 'Show stale record');
    await user.click(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-send'));
    await user.click(await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-observe'));
    expect(await screen.findByTestId('run-record-message')).toHaveTextContent('requested tester run is no longer available');
  });

  it('opens a gateway chat record in Live at the exact run', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    const input = await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-input');
    await user.type(input, 'Show gateway record');
    await user.click(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-send'));
    await user.click(await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-observe'));
    expect(await screen.findByTestId('ro-table')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'CIMD on the MCP gateway', selected: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Live/, pressed: true })).toBeInTheDocument();
    expect(globalThis.fetch.mock.calls.some(([url]) => url === '/api/run-observability/h2?run=h2-0123456789ab')).toBe(true);
    await user.click(screen.getByRole('tab', { name: 'Lab as server' }));
    await screen.findByTestId('ro-table');
    expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).startsWith('/api/run-observability/tester?')).map(([url]) => url)).not.toContain('/api/run-observability/tester?run=h2-0123456789ab');
    expect(globalThis.fetch.mock.calls.some(([url]) => url === '/api/run-observability/tester')).toBe(true);

    await user.click(screen.getByRole('tab', { name: 'CIMD on the MCP gateway' }));
    await screen.findByTestId('claims-table');
    await user.click(screen.getByRole('button', { name: /^Live/ }));
    await screen.findByTestId('ro-table');
    await user.click(shellControl('reset'));
    expect(await screen.findByRole('button', { name: 'Mock', pressed: true })).toBeInTheDocument();
    const resetAt = globalThis.fetch.mock.calls.findIndex(([url]) => url === '/api/reset');
    expect(resetAt).toBeGreaterThan(-1);
    expect(globalThis.fetch.mock.calls.slice(resetAt).filter(([url]) => String(url).startsWith('/api/run-observability/h2?run='))).toEqual([]);
  });

  it('retains the same conversation when the server reset fails, then clears it after a successful reset', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    const input = await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-input');
    await user.click(screen.getByRole('button', { name: 'What is CIMD?' }));
    expect((await screen.findAllByText('CIMD is an Internet-Draft, not an RFC.')).length).toBeGreaterThan(0);
    let resolveReset;
    const ordinaryFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => url === '/api/reset'
      ? new Promise(resolve => { resolveReset = resolve; })
      : ordinaryFetch(url, init));
    await user.click(shellControl('reset'));
    resolveReset({ ok: false, status: 503, headers: new Headers(), json: async () => ({}) });
    await user.click(shellControl('reset'));
    expect(await screen.findByText('Diagram positions restored; the server reset call failed.')).toBeInTheDocument();
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByText('CIMD is an Internet-Draft, not an RFC.')).toBeInTheDocument();
    expect(within(document.querySelector('.app')).getByTestId('agent-chat-surface')).toContainElement(input);
    await user.click(shellControl('reset'));
    resolveReset({ ok: true, status: 200, headers: new Headers(), json: async () => ({}) });
    expect(await screen.findByText('Reset: server state cleared and diagram positions restored.')).toBeInTheDocument();
    expect(screen.queryByText('CIMD is an Internet-Draft, not an RFC.')).not.toBeInTheDocument();
    expect(within(document.querySelector('.app')).getByTestId('agent-chat-surface')).not.toContainElement(input);
  });

  it('ordinary chat navigation starts a fresh registration workflow after an earlier probe', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    await user.click(screen.getByRole('tab', { name: 'PingFederate as server' }));
    const runProbe = screen.getByRole('button', { name: 'Run probe' });
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /I confirm this sends/ })).toBeEnabled());
    await user.click(screen.getByRole('checkbox', { name: /I confirm this sends/ }));
    expect(runProbe).toBeEnabled();
    await user.click(runProbe);
    expect(await screen.findByTestId('verdict-value')).toHaveTextContent('rejected');
    await user.click(screen.getByRole('button', { name: 'Open PingFederate as server' }));
    expect(screen.getByRole('tab', { name: 'PingFederate as server', selected: true })).toBeInTheDocument();
    expect(screen.queryByTestId('verdict')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('ro-table')).not.toBeInTheDocument());
    expect(globalThis.fetch.mock.calls.filter(([url]) => url === '/api/pf/probe')).toHaveLength(1);
  });

  it('reselecting PingFederate starts fresh instead of retaining an exact probe handoff', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    await user.type(await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-input'), 'Show probe record');
    await user.click(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-send'));
    await user.click(await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-observe'));
    expect(await screen.findByTestId('ro-table')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'PingFederate as server', selected: true }));
    await screen.findByTestId('config');
    expect(screen.queryByTestId('ro-table')).not.toBeInTheDocument();
    const probes = globalThis.fetch.mock.calls.filter(([url]) => String(url).startsWith('/api/run-observability/probe?'));
    expect(probes).toHaveLength(1);
    expect(probes[0][0]).toBe('/api/run-observability/probe?run=probe-0123456789ab');
  });

  it('Real changes the label, requires local-guide opt-in, and cannot imply a model ran', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    await user.click(screen.getByRole('button', { name: 'What is CIMD?' }));
    await waitFor(() => expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-log')).toHaveTextContent('not an RFC'));
    await waitFor(() => expect(shellControl('mode-real')).toBeEnabled());
    await user.click(shellControl('mode-real'));
    await waitFor(() => expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-real-fallback')).toHaveTextContent('no model credential'));
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-real-fallback')).toHaveTextContent('CIMD_ANTHROPIC_API_KEY');
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-note')).toHaveTextContent('no optional LLM');
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-mode-chip')).toHaveTextContent('SCRIPTED LOCAL');
    expect(shellControl('sign-in')).toBeInTheDocument();
    await waitFor(() => expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-log')).not.toHaveTextContent('not an RFC'));
    await user.click(screen.getByRole('button', { name: 'Use local lab guide' }));
    await user.type(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-input'), 'What is CIMD?');
    await user.click(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-send'));
    await waitFor(() => expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-log')).toHaveTextContent('not an RFC'));
    const calls = globalThis.fetch.mock.calls.filter(([url]) => url === '/api/chat');
    expect(JSON.parse(calls.at(-1)[1].body)).toMatchObject({ localGuide: true, message: 'What is CIMD?' });
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-mode-chip')).toHaveTextContent('SCRIPTED LOCAL');
  });

  it('keeps the same chat and pending request when Present hides and restores the companion', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: 'Agent chat' }));
    const input = await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-input');
    await user.type(input, 'Slow response');
    await user.click(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-send'));
    await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByTestId('chat-busy');
    await user.click(shellControl('presenter'));
    const [, request] = globalThis.fetch.mock.calls.find(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Slow response');
    expect(request.signal.aborted).toBe(false);
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-input')).toBe(input);
    await user.click(shellControl('presenter'));
    await within(document.querySelector('[data-testid="agent-chat-surface"]')).findByText('Late reply');
    expect(within(document.querySelector('[data-testid="agent-chat-surface"]')).getByTestId('chat-input')).toBe(input);
    expect(screen.getAllByTestId('chat-panel')).toHaveLength(1);
  });
});
