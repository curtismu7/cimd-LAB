import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AgentConsole, { guideHops } from './AgentConsole.jsx';

import { refusalOf } from './agent-run/ConsoleViews.jsx';
import StepDetailPanel from './evidence/StepDetailPanel.jsx';
import RunRecord, { outcomeOf } from './evidence/RunRecord.jsx';
import { LAB_ID } from './AgentConsole.jsx';
import { useCallback, useState } from 'react';
import ShellBar from './console-shell/ShellBar.jsx';

const renderedFlow = vi.hoisted(() => ({ current: null }));
vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, ReactFlow: (props) => { renderedFlow.current = props; return <actual.ReactFlow {...props} />; } };
});

function Lab({ source = 'mock' }) {
  const [header, setHeader] = useState(null);
  // App's onConsoleHeader is stable too: reporting the lifted controls must not re-render this parent into a loop.
  const onViewChange = useCallback((_view, extra) => setHeader(extra), []);
  return <><ShellBar nav={{ items: [{ id: 'chat', label: 'Agent Console' }], current: 'chat' }} extra={header} /><AgentConsole source={source} onViewChange={onViewChange} /></>;
}

function response(data, ok = true) {
  return { ok, json: vi.fn(async () => data), headers: { get: () => null } };
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  window.localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/chat') return response({ reply: 'A local result', run: { ok: true, headline: 'local guide' }, steps: [{ title: 'Returned local step', label: 'local guide', detail: 'The exact recorded detail' }] });
    return response({});
  }));
});

describe('CIMD Console → Agent + Evidence', () => {
  it('keeps an unknown initial mode gated until discovery explicitly enables Mock', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<AgentConsole />);
    expect(screen.getByTestId('chat-note')).toHaveTextContent('Checking the lab mode');
    expect(screen.getByTestId('composer-send')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('console-prompt-what')).toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByTestId('console-prompt-what'));
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    expect(document.activeElement).toBe(screen.getByTestId('console-prompt-what'));
    await user.type(screen.getByTestId('composer-input'), 'What is CIMD?');
    expect(screen.getByTestId('composer-send')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByTestId('chat-real-fallback')).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
    rerender(<AgentConsole source="real" />);
    expect(screen.getByTestId('chat-real-fallback')).toBeInTheDocument();
    expect(screen.getByTestId('console-prompt-what')).toHaveAttribute('aria-disabled', 'true');
    rerender(<AgentConsole source="real" />);
    expect(screen.getByTestId('chat-real-fallback')).toBeInTheDocument();
    expect(screen.getByTestId('console-prompt-what')).toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByTestId('console-prompt-what'));
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    expect(fetch).not.toHaveBeenCalled();
    rerender(<AgentConsole source="mock" />);
    await user.click(screen.getByTestId('console-prompt-what'));
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('A local result');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('does not turn ordinary completed navigation or working turns into approval holds', async () => {
    const user = userEvent.setup();
    render(<Lab />);
    expect(screen.getByTestId('agent-status')).toHaveTextContent('Ready');
    await user.click(screen.getByTestId('console-prompt-what'));
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('A local result');
    await user.click(screen.getByRole('button', { name: 'Fold the agent' }));
    expect(screen.getByTestId('agent-fold')).toHaveTextContent('Done');
    expect(screen.getByTestId('agent-fold')).not.toHaveTextContent('Answer needed');
    expect(screen.getByTestId('agent-fold')).not.toHaveTextContent('Held');
    await user.click(screen.getByRole('button', { name: /Show the agent/ }));
  });

  it('distinguishes failed assertions and transport errors from a returned gateway refusal', async () => {
    const user = userEvent.setup();
    fetch.mockResolvedValueOnce(response({ reply: 'One expectation failed.', run: { ok: false }, steps: [{ title: 'Mismatch', ok: false, source: 'lab' }] }));
    const f = render(<Lab />);
    await user.click(screen.getByTestId('console-prompt-tester'));
    expect(await screen.findByTestId('agent-status')).toHaveTextContent('Failed');
    expect(screen.getByTestId('console-progress-status')).toHaveTextContent('Run stopped at step 1 of 1 · Failed');
    expect(screen.getByTestId('console-progress-status')).not.toHaveTextContent('Refused');
    expect(screen.getByTestId('agent-status')).not.toHaveTextContent('Refused');
    f.unmount();
    fetch.mockResolvedValueOnce(response({ message: 'The tester could not complete.' }, false));
    render(<Lab />);
    await user.type(screen.getByTestId('composer-input'), 'Try again');
    await user.click(screen.getByTestId('composer-send'));
    expect(await screen.findByTestId('agent-status')).toHaveTextContent('Failed');
    expect(screen.getByTestId('console-empty-run')).toHaveTextContent('no request has run');
    expect(screen.getByTestId('agent-status')).not.toHaveTextContent('Refused');
  });

  it('groups all repeated local-guide records while an expected refusal stays secondary to overall completion', async () => {
    const user = userEvent.setup();
    const steps = Array.from({ length: 15 }, (_, index) => ({ title: `Local expectation ${index + 1}`, ok: true, source: 'lab', expectedRefusal: index === 2, detail: index === 2 ? 'Expected and received HTTP 400' : 'The expected result matched' }));
    fetch.mockResolvedValueOnce(response({ reply: '15 of 15 expected results matched.', run: { ok: true }, observation: { kind: 'tester', runId: 'tester-expected-refusal' }, steps }));
    render(<Lab />);
    await user.click(screen.getByTestId('console-prompt-tester'));
    expect(await screen.findByTestId('console-progress-status')).toHaveAttribute('data-outcome', 'PERMIT');
    expect(screen.getByTestId('console-progress-status')).toHaveTextContent('Run complete · 15 of 15 steps');
    expect(screen.getByTestId('console-trace-3')).toHaveAttribute('data-verdict', 'deny');
    expect(screen.getByTestId('console-refusal')).toHaveAttribute('data-expected', 'true');
    expect(screen.getByTestId('console-refusal')).toHaveTextContent('Expected refusal matched the returned lab response.');
    expect(screen.getByTestId('topology-canvas')).toBeInTheDocument();
    expect(renderedFlow.current.edges).toHaveLength(1);
    expect(renderedFlow.current.edges[0]).toMatchObject({ id: 'h1', source: 'lab', target: 'CIMD lab' });
    // This real React Flow renderer intentionally paints no measured arrow in
    // zero-size JSDOM; inspect its exact model. Browser geometry is separate.
    const labels = renderedFlow.current.children.flatMap(child => child?.props?.items || []);
    expect(labels).toHaveLength(1);
    expect(labels[0]).toMatchObject({ id: 'h1', text: 'Lab checks · steps 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15' });
    expect(renderedFlow.current.nodes.map(node => node.id)).toEqual(['page', 'lab', 'gateway', 'CIMD lab']);
    expect(renderedFlow.current.nodes.map(node => node.data.label)).toEqual(['Your request', 'CIMD scripted guide', 'Named lab workflow', 'CIMD lab']);
  });

  it('preserves each returned outcome and distinguishes simulated, local and real evidence', () => {
    const refused = guideHops({ run: { ok: false }, observation: { kind: 'h2' }, steps: [
      { title: 'Discovery returned', ok: true, source: 'mock' },
      { title: 'Registration refused', ok: false, source: 'mock', detail: 'No fallback matched' },
    ] });
    expect(refused.map(({ verdict, source }) => ({ verdict, source }))).toEqual([{ verdict: 'ok', source: 'mock' }, { verdict: 'deny', source: 'mock' }]);
    const { container } = render(<StepDetailPanel hops={refused} selected={1} onSelect={() => {}} onClose={() => {}} labId={LAB_ID} />);
    expect(container).toHaveTextContent('done');
    expect(container).not.toHaveTextContent('denied');
    expect(refusalOf(refused).hop.title).toBe('Registration refused');
    const tester = guideHops({ steps: [{ title: 'Failing expectation', ok: false, source: 'lab', detail: 'Expected match; got different' }] });
    expect(tester[0]).toMatchObject({ verdict: 'error', source: 'lab' });
    expect(outcomeOf(tester[0], tester)).toEqual(['Failed', 'bad']);
    const recorded = guideHops({ steps: [{ title: 'Matching expectation', ok: true, source: 'lab', detail: 'Expected match; got match' }] });
    expect(outcomeOf(recorded[0], recorded)).toEqual(['Recorded', 'info']);
    const expected = guideHops({ run: { ok: true }, observation: { kind: 'tester' }, steps: [{ title: 'Matching expected refusal', ok: true, expectedRefusal: true, source: 'lab', detail: 'Expected and received HTTP 400' }] });
    expect(expected[0]).toMatchObject({ verdict: 'deny', source: 'lab', decision: { outcome: 'deny', reasons: ['Expected refusal matched the returned lab response.'] } });
    expect(refusalOf(expected).reason).toBe('Expected refusal matched the returned lab response.');
    expect(outcomeOf(expected[0], expected)).toEqual(['Refused', 'bad']);
    render(<RunRecord hops={guideHops({ steps: [{ title: 'Matching expectation', ok: true }, { title: 'Failing expectation', ok: false }] })} />);
    expect(screen.getByTestId('run-record').querySelector('.rr__src')).toHaveTextContent('Local lab');
    expect(screen.getByTestId('run-record')).not.toHaveTextContent('Real');
    expect(screen.getByRole('row', { name: /Matching expectation/ })).toHaveTextContent('Recorded');
    expect(screen.getByRole('row', { name: /Failing expectation/ })).toHaveTextContent('Failed');
    const probe = guideHops({ observation: { kind: 'probe' }, steps: [{ title: 'Returned response', source: 'real', response: { status: 400 } }] });
    expect(outcomeOf(probe[0], probe)).toEqual(['Refused', 'bad']);
    expect(probe[0]).toMatchObject({ source: 'real', response: { status: 400 } });
    expect(outcomeOf(guideHops({ steps: [{ title: 'Local instructions' }] })[0], [])).toEqual(['Recorded', 'info']);
  });


  it('keeps a returned PF rejection Refused without mislabelling other probe results as refusals', async () => {
    const user = userEvent.setup();
    fetch.mockResolvedValueOnce(response({ reply: 'PingFederate rejected the client.', run: { ok: false, detail: 'rejected' }, observation: { kind: 'probe', runId: 'probe-rejected' }, steps: [{ title: 'Authorize response', ok: false, verdict: 'rejected', response: { status: 400 }, source: 'real' }] }));
    const { unmount } = render(<Lab />);
    await user.click(screen.getByTestId('console-prompt-probe'));
    expect(await screen.findByTestId('agent-status')).toHaveTextContent('Refused');
    expect(screen.getByTestId('console-progress-status')).toHaveTextContent('Run stopped at step 1 of 1 · Refused');
    expect(screen.getByTestId('console-progress-status')).not.toHaveTextContent('Complete');
    unmount();
    for (const verdict of ['unreachable', 'unclear', 'client-accepted-sign-in-failed']) {
      fetch.mockResolvedValueOnce(response({ reply: `Returned ${verdict}.`, run: { ok: false, detail: verdict }, observation: { kind: 'probe' }, steps: [{ title: 'Authorize response', verdict, source: 'real' }] }));
      const separate = render(<Lab />);
      await user.click(screen.getByTestId('console-prompt-probe'));
      expect(await screen.findByTestId('agent-status')).toHaveTextContent('Failed');
      expect(screen.getByTestId('console-progress-status')).toHaveTextContent('Overall run: Failed');
      expect(screen.getByTestId('console-progress-status')).not.toHaveTextContent('Refused');
      expect(screen.getByTestId('agent-status')).not.toHaveTextContent('Refused');
      separate.unmount();
    }
  });

  it('opens the four-panel Console without making a guide request, and retains its preset rail on Details', async () => {
    const { unmount } = render(<Lab />);
    expect(await screen.findByTestId('console-view')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Request flow' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Chat' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Preset prompts' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Agent activity' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Active Tokens' })).toBeInTheDocument();
    expect(document.querySelectorAll('.console-journey > li')).toHaveLength(4);
    expect(document.querySelector('.console-api-guide')).not.toHaveAttribute('open');
    expect(screen.queryByTestId('evidence-column')).not.toBeInTheDocument();
    expect(screen.getByTestId('console-prompt-what')).toBeInTheDocument();
    expect(screen.getByTestId('wtt-select')).toBeInTheDocument(); // kept in the DOM for compatibility, but visually owned solely by Preset prompts
    expect(screen.queryByTestId('verdict-banner')).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalledWith('/api/chat', expect.anything());
    unmount();
    render(<Lab />);
    expect(screen.getByTestId('console-prompt-what')).toBeInTheDocument();
  });

  it('sends once, shows the exact reply and step, retains it in Details, and never infers PERMIT or tokens', async () => {
    const user = userEvent.setup();
    render(<Lab />);
    const input = screen.getByTestId('composer-input');
    await user.type(input, 'What is CIMD?');
    expect(input).toHaveValue('What is CIMD?');
    await user.click(screen.getByTestId('composer-send'));
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('A local result');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/api/chat', expect.objectContaining({ body: JSON.stringify({ message: 'What is CIMD?', history: [], localGuide: true }) }));
    expect(screen.getByRole('button', { name: /^Expand step 1:/ })).toBeInTheDocument();
    expect(screen.queryByTestId('verdict-banner')).not.toBeInTheDocument();
    expect(screen.getByTestId('console-trace-1')).toHaveTextContent('Returned local step');
    await user.click(screen.getByTestId('extra-view-switch'));
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('A local result');
    expect(screen.getByTestId('evidence-column')).toHaveAttribute('aria-label', 'Evidence');
    await user.click(screen.getByTestId('extra-view-switch'));
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('A local result');
    // A used preset remains visibly highlighted across the same mounted Conversation.
    expect(screen.getByTestId('console-prompt-what')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('console-prompt-pf')).toHaveAttribute('aria-pressed', 'false');
    expect(sessionStorage.getItem('agentRun.console:/cimd-lab/')).toBe('"console"');
  });

  it('marks a refusal in the shared supporting trace without claiming permission', async () => {
    const user = userEvent.setup();
    fetch.mockImplementationOnce(async () => response({ reply: 'The gateway refused registration.', run: { ok: false, headline: 'refused' }, observation: { kind: 'h2', runId: 'r1' }, steps: [{ title: 'Registration refused', label: 'local simulation', detail: 'No fallback matched' }] }));
    render(<Lab />);
    await user.click(screen.getByTestId('console-prompt-gateway'));
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('The gateway refused registration.');
    expect(screen.getByTestId('agent-status')).toHaveTextContent('Refused');
    expect(screen.getByTestId('console-progress-status')).not.toHaveTextContent('Failed');
    expect(screen.queryByTestId('verdict-banner')).not.toBeInTheDocument();
    const trace = screen.getByRole('region', { name: 'Agent activity' });
    expect(within(trace).getByRole('button', { name: /^Expand step 1:/ })).toBeInTheDocument();
    expect(within(trace).queryByText('PERMIT')).not.toBeInTheDocument();
    expect(screen.getByTestId('chat-observe')).toBeInTheDocument();
  });

  it('clears the conversation, aborts, and cannot be redrawn by a late configured hold result', async () => {
    const user = userEvent.setup();
    let request;
    let signal;
    fetch.mockImplementationOnce((url, options) => { signal = options.signal; return new Promise(resolve => { request = () => resolve(response({ json: async () => ({ reply: 'Hold recorded.', steps: [{ title: 'PF probe not configured', label: 'hold', detail: 'Probe not started' }] }) })); }); });
    render(<Lab />);
    await user.click(screen.getByTestId('console-prompt-probe'));
    await user.click(screen.getByTestId('start-over'));
    expect(signal.aborted).toBe(true);
    expect(screen.queryByTestId('turn')).not.toBeInTheDocument();
    await act(async () => request());
    expect(screen.queryByTestId('turn')).not.toBeInTheDocument();
    expect(screen.queryByText('Hold recorded.')).not.toBeInTheDocument();
    const hops = guideHops({ steps: [{ title: 'PF probe not configured', label: 'hold', detail: 'Probe not started' }] });
    expect(hops[0].verdict).toBe('info');
    expect(hops[0].obligation).toContain('no action is complete');
  });

  it('keeps Console view and Details on one mounted agent across selection and view switches', async () => {
    const user = userEvent.setup();
    render(<Lab />);
    await user.click(screen.getByTestId('console-prompt-gateway'));
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('A local result');
    await user.click(screen.getByRole('button', { name: /^Expand step 1:/ }));
    await user.click(screen.getByTestId('extra-view-switch'));
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('A local result');
    expect(screen.getByTestId('evidence-column')).toHaveAttribute('aria-label', 'Evidence');
    await user.click(screen.getByTestId('start-over'));
    expect(screen.queryByTestId('turn')).not.toBeInTheDocument();
    expect(screen.getByTestId('evidence-column')).toHaveAttribute('aria-label', 'Evidence');
    await user.click(screen.getByTestId('extra-view-switch'));
    expect(screen.getByTestId('console-view')).toBeInTheDocument();
    expect(screen.queryByTestId('evidence-column')).not.toBeInTheDocument();
  });

  it('fills the composer and auto-submits a preset exactly once, then leaves it highlighted but repeatable', async () => {
    const user = userEvent.setup();
    render(<Lab />);
    await user.click(screen.getByTestId('console-prompt-what'));
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('A local result');
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    expect(screen.getByTestId('console-prompt-what')).toHaveAttribute('aria-pressed', 'true');
    expect(fetch).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId('console-prompt-what'));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  });

  it('publishes a preset into the controlled composer before one dispatch, without a second Send', async () => {
    const user = userEvent.setup();
    let filledAtRequest;
    let resolveChat;
    fetch.mockImplementationOnce(() => {
      filledAtRequest = document.querySelector('#composer-input')?.value;
      return new Promise(resolve => { resolveChat = resolve; });
    });
    render(<AgentConsole source="mock" />);
    await user.click(screen.getByTestId('console-prompt-what'));
    expect(filledAtRequest).toBe('What is CIMD?');
    expect(await screen.findByTestId('turn')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => resolveChat(response({ reply: 'A local result', run: { ok: true } })));
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('A local result');
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    await user.click(screen.getByTestId('composer-send'));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('lifts one header and restores the failed prompt for an explicit retry', async () => {
    const user = userEvent.setup();
    render(<Lab />);
    await waitFor(() => expect(screen.getByTestId('wtt-select')).not.toBeDisabled());
    fetch.mockResolvedValueOnce(response({ message: 'The tester could not complete.' }, false));
    await user.type(screen.getByTestId('composer-input'), 'Try again');
    expect(screen.getByTestId('composer-input')).toHaveValue('Try again');
    await user.click(screen.getByTestId('composer-send'));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('The tester could not complete.');
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    expect(await screen.findByRole('alert')).toHaveTextContent('The tester could not complete.');
    await user.click(screen.getByTestId('chat-retry'));
    expect(screen.getByTestId('composer-input')).toHaveValue('Try again');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId('composer-send'));
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('A local result');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(screen.getAllByTestId('shell-bar')).toHaveLength(1);
  });

  it('retains the destination on an API error rather than a successful empty run', async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    fetch.mockImplementationOnce(async () => response({ error: 'pf_not_configured', message: 'PF is not configured', destination: 'pf' }, false));
    render(<AgentConsole source="mock" onNavigate={onNavigate} />);
    await user.click(screen.getByTestId('console-prompt-probe'));
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('PF is not configured');
    expect(screen.getByTestId('console-empty-run')).toHaveTextContent('no request has run');
    expect(screen.getByTestId('tp-node-lab')).toHaveTextContent('CIMD scripted guide');
    expect(screen.getByTestId('console-diagram-canvas')).not.toHaveTextContent('PENDING');
    expect(screen.queryByTestId('verdict-banner')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('chat-destination'));
    expect(onNavigate).toHaveBeenCalledWith('pf');
  });
});
