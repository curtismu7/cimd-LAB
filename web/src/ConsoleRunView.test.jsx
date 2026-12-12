import { useCallback, useEffect, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ConsoleRunView from './ConsoleRunView.jsx';
import { buildRun } from '../../server/src/runSteps.js';
import { useRevealedHops } from './agent-run/useRevealedHops.js';
import { guideSteps } from './views/guideSteps.js';
import useAgentChat from './useAgentChat.js';
import { api } from './api.js';
import { runProgress } from './agent-run/ConsoleFlow.jsx';
import { refusalOf } from './agent-run/ConsoleViews.jsx';
import StepDetailPanel from './evidence/StepDetailPanel.jsx';
import RunRecord, { outcomeOf } from './evidence/RunRecord.jsx';
import ShellBar from './console-shell/ShellBar.jsx';
import { useRunDetails } from './views/runDetailsController.js';

vi.mock('./api.js', () => ({ api: { chatMeta: vi.fn(), chat: vi.fn() } }));
vi.mock('./agent-run/FlowControls.jsx', async importOriginal => ({ ...(await importOriginal()), useMediaQuery: () => true }));

afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });
beforeEach(() => {
  sessionStorage.clear(); localStorage.clear();
  api.chatMeta.mockResolvedValue({ ok: true, data: {} });
  api.chat.mockResolvedValue({ ok: true, data: { reply: 'A local result', run: { ok: true, headline: 'local guide' }, steps: [{ title: 'Returned local step', label: 'local guide', detail: 'The exact recorded detail' }] } });
});

const shellBar = { brand: { mark: 'CI', name: 'CIMD Lab' } };

function ExplicitDecision() {
  const active = buildRun({
    kind: 'tester', source: 'mock', runId: 'permit-with-expected-refusal',
    data: { passed: 1, total: 1, results: [{ id: 'full-flow', pass: true, title: 'Expected replay refusal', expected: 'refused', trace: [{ request: { method: 'POST', url: 'http://127.0.0.1/as/token' }, response: { status: 400, body: { error: 'invalid_grant' } } }] }] },
  });
  const hops = active.steps;
  const live = useRevealedHops({ hops, runKey: active.runId });
  return <ConsoleRunView chat={{ turns: [], busy: false, guideEnabled: true, source: 'mock' }} shellBar={shellBar}
    run={{ active, hops, live, selected: null, selectedTurnId: null }}
    destination="console" onSend={async () => null} />;
}

it('the wired active overall PERMIT outranks its expected refused hop', () => {
  render(<ExplicitDecision />);
  expect(screen.getByTestId('console-progress-status')).toHaveAttribute('data-state', 'complete');
  expect(screen.getByTestId('console-progress-status')).toHaveTextContent('Run complete');
  expect(screen.getByTestId('console-trace-1')).toBeInTheDocument();
  expect(screen.getByTestId('now-line')).toHaveAttribute('data-state', 'done');
  expect(screen.getByTestId('now-line')).not.toHaveTextContent('Stopped');
  expect(screen.getByTestId('console-trace-1')).toHaveAttribute('data-verdict', 'deny');
  expect(screen.queryByTestId('console-refusal')).not.toBeInTheDocument(); // expected hop refusal is not the overall run outcome
});

function DecisionFixture({ outcome = 'DENY', kind = 'tester' }) {
  const permitted = buildRun({
    kind: 'tester', source: 'mock', runId: 'decision-fixture',
    data: { passed: 1, total: 1, results: [{ id: 'full-flow', pass: true, title: 'Expected replay refusal', expected: 'refused', trace: [{ request: { method: 'POST', url: 'http://127.0.0.1/as/token' }, response: { status: 400, body: { error: 'invalid_grant' } } }] }] },
  });
  const probe = buildRun({ kind: 'pf-probe', source: 'real', runId: 'pf-graph', data: { verdict: 'unreachable', request: 'https://pf.invalid:9031/as/authorize?client_id=fixture', reachable: false } });
  const active = kind === 'pf-probe' ? probe : { ...permitted, outcome, decision: { ...permitted.decision, outcome } };
  const live = useRevealedHops({ hops: active.steps, runKey: active.runId });
  return <ConsoleRunView chat={{ turns: [], busy: false, guideEnabled: true, source: active.source }} shellBar={shellBar}
    run={{ active, hops: active.steps, live, selected: null, selectedTurnId: null }}
    destination="console" onSend={async () => null} />;
}

function AdditionalActor() {
  const active = buildRun({
    kind: 'tester', source: 'mock', runId: 'additional-actor',
    data: { passed: 1, total: 1, results: [{ id: 'full-flow', pass: true, title: 'Expected replay refusal', expected: 'refused', trace: [{ request: { method: 'POST', url: 'http://127.0.0.1/as/token' }, response: { status: 400, body: { error: 'invalid_grant' } } }] }] },
  });
  const steps = [...active.steps, { ...active.steps[0], n: active.steps.length + 1, to: 'second-service' }];
  const enriched = { ...active, steps }; // the same server run can carry an additional generic actor
  const live = useRevealedHops({ hops: steps, runKey: active.runId });
  return <ConsoleRunView chat={{ turns: [], busy: false, guideEnabled: true, source: 'mock' }} shellBar={shellBar}
    run={{ active: enriched, hops: steps, live, selected: null, selectedTurnId: null }}
    destination="console" onSend={async () => null} />;
}

it('retains every additional run actor without fabricating its description', () => {
  render(<AdditionalActor />);
  expect(screen.getByTestId('tp-node-second-service')).toBeInTheDocument();
  expect(screen.getByTestId('tp-node-client')).toHaveTextContent('Its metadata document is fetched');
});

it('describes the two tester actors through the kit-supported lab graph', () => {
  render(<ExplicitDecision />);
  expect(screen.getByTestId('tp-node-client')).toHaveTextContent('CIMD client');
  expect(screen.getByTestId('tp-node-client')).toHaveTextContent('Its metadata document is fetched');
  expect(screen.getByTestId('tp-node-authorization-server')).toHaveTextContent('Teaching authorization server');
});

it('names PingFederate only for the explicit probe run', () => {
  render(<DecisionFixture kind="pf-probe" />);
  expect(screen.getByTestId('tp-node-idp')).toHaveTextContent('PingFederate');
  expect(screen.getByTestId('tp-node-idp')).toHaveTextContent('The explicitly probed server');
  expect(screen.queryByTestId('tp-node-authorization-server')).not.toBeInTheDocument();
});

it('keeps an overall DENY stopped despite an unrelated passing decision record', () => {
  render(<DecisionFixture />);
  expect(screen.getByTestId('now-line')).toHaveAttribute('data-state', 'stopped');
  expect(screen.getByTestId('now-line')).toHaveTextContent('Stopped');
  expect(screen.getByTestId('console-progress-status')).toHaveAttribute('data-state', 'refused');
  expect(screen.getByTestId('console-trace-1')).toHaveAttribute('data-verdict', 'deny');
});

it('leaves an unknown-outcome run with the kit hop-derived stopped line', () => {
  render(<DecisionFixture outcome={null} />);
  expect(screen.getByTestId('now-line')).toHaveAttribute('data-state', 'stopped');
  expect(screen.getByTestId('now-line')).toHaveTextContent('Stopped');
  expect(screen.getByTestId('console-progress-status')).toHaveAttribute('data-state', 'refused');
});

function UnfinishedRun() {
  const active = buildRun({
    kind: 'tester', source: 'mock', runId: 'unfinished',
    data: { passed: 1, total: 1, results: [{ id: 'full-flow', pass: true, title: 'Expected replay refusal', expected: 'refused', trace: [{ request: { method: 'POST', url: 'http://127.0.0.1/as/token' }, response: { status: 400, body: { error: 'invalid_grant' } } }] }] },
  });
  useRevealedHops({ hops: active.steps, runKey: active.runId });
  const unfinished = { shown: active.steps, total: active.steps.length, revealed: active.steps.length, last: active.steps.at(-1), done: false, playing: false };
  return <ConsoleRunView chat={{ turns: [], busy: false, guideEnabled: true, source: 'mock' }} shellBar={shellBar}
    run={{ active, hops: active.steps, live: unfinished, selected: null, selectedTurnId: null }}
    destination="console" onSend={async () => null} />;
}

it('does not announce completion while a PERMIT run is unfinished', () => {
  render(<UnfinishedRun />);
  expect(screen.getByTestId('now-line')).toHaveAttribute('data-state', 'paused');
  expect(screen.getByTestId('now-line')).toHaveTextContent('Paused');
  expect(screen.getByTestId('now-line')).not.toHaveTextContent('Overall run complete');
  expect(screen.getByTestId('console-progress-status')).toHaveAttribute('data-state', 'complete');
});

function PendingPicker({ onResolve, onSend }) {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState([]);
  const live = useRevealedHops({ hops: [], runKey: 'empty' });
  useEffect(() => { if (busy) onResolve(() => { setBusy(false); setTurns([]); }); }, [busy, onResolve]);
  return <ConsoleRunView chat={{ turns, busy, source: enabled ? 'mock' : 'real', guideEnabled: enabled, setGuideEnabled: setEnabled, clear: () => { setTurns([]); setBusy(false); } }} shellBar={shellBar}
    run={{ active: null, hops: [], live, selected: null, selectedTurnId: null }}
    destination="details" onSend={() => { onSend(); setTurns([{ id: 'pending', message: 'pending', working: true }]); setBusy(true); return new Promise(done => { onResolve(() => { setBusy(false); done(null); }); }); }}
    onOpenChat={() => {}} onDestinationChange={() => {}} onReset={() => {}} resetKey={0} />;
}

it('does not reuse a pending request or erase its draft when the picker and local-guide fallback change in one event', async () => {
  const user = userEvent.setup();
  let resolve;
  let sends = 0;
  render(<PendingPicker onResolve={done => { resolve = done; }} onSend={() => { sends += 1; }} />);
  await user.click(screen.getByTestId('extra-view-switch'));
  const input = document.getElementById('cimd-details-composer');
  await user.type(input, 'Keep this earlier draft');
  const picker = screen.getByTestId('wtt-select');
  expect(picker).toBeDisabled();
  const guide = screen.getByRole('button', { name: 'Use local lab guide' });
  guide.addEventListener('click', () => fireEvent.change(picker, { target: { value: 'cimd-refusal' } }), { once: true });
  await user.click(guide);
  await user.selectOptions(picker, 'cimd-refusal');
  await screen.findByLabelText('Working on it…');
  expect(input).toHaveValue('');
  await user.clear(input);
  await user.type(input, 'A newer draft survives');
  resolve();
  await waitFor(() => expect(picker).toBeEnabled());
  expect(input).toHaveValue('A newer draft survives');
  expect(sends).toBe(1);
  expect(screen.queryByText('pending')).not.toBeInTheDocument();
});

function GuideLab({ source = 'mock', onNavigate = vi.fn(), onObserve = vi.fn(), onReset = vi.fn(), onShowDetails }) {
  const chat = useAgentChat({ source });
  const [selectedTurnId, setSelectedTurnId] = useState(null);
  const [destination, setDestination] = useState('console');
  const [header, setHeader] = useState(null);
  const onViewChange = useCallback((_view, extra) => setHeader(extra), []);
  const run = useRunDetails({ turns: chat.turns, selectedTurnId });
  return <div className="app"><ShellBar onReset={onReset} nav={{ items: [{ id: 'console', label: 'Console' }], current: 'console' }} extra={header} />
    <ConsoleRunView chat={{ ...chat, source }} run={{ ...run, selectedTurnId }} shellBar={shellBar} externalHeader
      onViewChange={onViewChange} onSend={async message => { const result = await chat.send(message, { retainFailure: true }); if (result) setSelectedTurnId(result.turnId); return result; }}
      onShowDetails={onShowDetails ?? (turn => { setSelectedTurnId(turn.id); setDestination('details'); })}
      onOpenChat={() => {}} onNavigate={onNavigate} onObserve={onObserve} onReset={onReset} destination={destination} onDestinationChange={setDestination}
      agentSlotRef={({ host }) => { host.style.display = 'contents'; host.removeAttribute('aria-hidden'); }} /></div>;
}

describe('retained Console regressions through the one chat store', () => {
  it('shows the exact rich decision in Details instead of discarding it', async () => {
    const user = userEvent.setup();
    const rich = buildRun({ kind: 'tester', source: 'mock', runId: 'rich-decision', data: { passed: 1, total: 1, results: [{ id: 'full-flow', pass: true, title: 'Complete', trace: [{ request: { method: 'POST', url: 'http://127.0.0.1/as/token' }, response: { status: 200, body: { access_token: 'opaque' } } }] }] } });
    api.chat.mockResolvedValueOnce({ ok: true, data: { reply: 'Tester complete.', run: { ok: true, headline: 'Lab test', details: rich } } });
    render(<GuideLab />);
    await user.click(screen.getByTestId('console-prompt-cimd-0'));
    await waitFor(() => expect(api.chat).toHaveBeenCalledTimes(1), { timeout: 2500 });
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('Tester complete.');
    await user.click(screen.getByTestId('extra-view-switch'));
    expect(await screen.findByTestId('verdict-banner')).toHaveTextContent('ALLOWED');
    expect(screen.getByTestId('verdict-banner')).toHaveTextContent(rich.decision.text);
    expect(api.chat).toHaveBeenCalledTimes(1);
  });

  it('follows the real phone destination control back to Console and leaves Reset usable', async () => {
    const user = userEvent.setup();
    const onReset = vi.fn();
    render(<GuideLab onReset={onReset} />);
    await user.click(screen.getByTestId('menu-button'));
    await user.click(screen.getByTestId('extra-view-switch-sheet'));
    expect(await screen.findByTestId('agent-status')).toBeInTheDocument();
    // The lab's genuine Details action drives the same external App navigation.
    await user.click(screen.getByRole('button', { name: 'Show run controls' }));
    expect(screen.queryByTestId('agent-status')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('menu-button'));
    await user.click(screen.getByTestId('sheet-reset'));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('discloses the simulated local guide on the phone and keeps the shared Reset as its Start over', async () => {
    // Vitest loads no CSS; browser acceptance checks the lab-owned hide-at-600px rule.
    render(<GuideLab />);
    const disclosure = screen.getByTestId('chat-guide-toggle');
    expect(disclosure.parentElement).not.toHaveAttribute('open');
    disclosure.click();
    expect(disclosure.parentElement).toHaveAttribute('open');
    expect(disclosure.parentElement).toHaveTextContent('SCRIPTED LAB GUIDE. No LLM is called.');
    expect(disclosure.parentElement).toHaveTextContent('No optional LLM');
    cleanup();
    const user = userEvent.setup();
    render(<GuideLab />);
    api.chat.mockResolvedValueOnce({ ok: true, data: { reply: 'A local result' } });
    await user.type(screen.getByTestId('composer-input'), 'What is CIMD?');
    await user.click(screen.getByTestId('composer-send'));
    expect(await screen.findByTestId('chat-start-over')).toBeInTheDocument();
    await user.click(screen.getByTestId('menu-button'));
    expect(screen.getByTestId('sheet-reset')).toBeVisible();
  });

  it('does not offer a broken local-guide Replay and exports that guide’s question and answer', async () => {
    const user = userEvent.setup();
    render(<GuideLab />);
    await user.type(screen.getByTestId('composer-input'), 'What is CIMD?');
    await user.click(screen.getByTestId('composer-send'));
    await screen.findByTestId('turn-answer-text');
    await user.click(screen.getByTestId('extra-view-switch'));
    expect(await screen.findByTestId('engine-notice')).toHaveTextContent('returned steps are records');
    expect(screen.queryByTestId('replay-run')).toBeNull();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const blobs = [];
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = blob => { blobs.push(blob); return 'blob:local-guide'; };
    URL.revokeObjectURL = vi.fn();
    try {
      await user.click(screen.getByTestId('save-run'));
      const saved = JSON.parse(await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsText(blobs[0]); }));
      expect(saved.turns).toEqual([expect.objectContaining({ you: 'What is CIMD?', text: 'A local result' })]);
    } finally {
      click.mockRestore();
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it('opens an earlier rich conversation run without sending another chat request', async () => {
    const user = userEvent.setup();
    const first = buildRun({ kind: 'tester', source: 'mock', runId: 'earlier-rich', data: { passed: 1, total: 1, results: [{ id: 'full-flow', pass: true, title: 'Earlier token exchange', trace: [{ request: { method: 'POST', url: 'http://127.0.0.1/as/token' }, response: { status: 200, body: { access_token: 'opaque' } } }] }] } });
    const second = buildRun({ kind: 'gateway', source: 'mock', runId: 'latest-rich', data: { summary: { outcome: 'refused', reason: 'expected' }, results: [{ title: 'Refused', verdict: 'refused' }] } });
    api.chat.mockResolvedValueOnce({ ok: true, data: { reply: 'Earlier tester.', run: { ok: true, details: first } } })
      .mockResolvedValueOnce({ ok: true, data: { reply: 'Latest gateway.', run: { ok: false, details: second } } });
    render(<GuideLab />);
    await user.click(screen.getByTestId('console-prompt-cimd-0'));
    await waitFor(() => expect(api.chat).toHaveBeenCalledTimes(1), { timeout: 2500 });
    await screen.findByText('Earlier tester.');
    await user.click(screen.getByTestId('console-prompt-cimd-1'));
    await waitFor(() => expect(api.chat).toHaveBeenCalledTimes(2), { timeout: 2500 });
    await screen.findByText('Latest gateway.');
    const firstEvidence = screen.getAllByTestId('chat-evidence').find(node => node.getAttribute('aria-label') === 'Evidence for: PingFederate setup and workflow');
    await user.click(within(firstEvidence).getByRole('button', { name: 'Show details' }));
    expect(await screen.findByTestId('evidence-column')).toHaveTextContent('Earlier token exchange');
    expect(document.querySelector('.cimd-details-view')).toHaveAttribute('data-run-id', 'earlier-rich');
    expect(screen.getByTestId('verdict-banner')).toHaveTextContent('ALLOWED');
    expect(api.chat).toHaveBeenCalledTimes(2);
  });

  const showDetails = async (user) => {
    if (!screen.queryByTestId('agent-status')) await user.click(screen.getByTestId('extra-view-switch'));
    return screen.findByTestId('agent-status');
  };

  it('gates an unknown initial mode and enables presets only after Mock discovery', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<GuideLab source={null} />);
    expect(screen.getByTestId('chat-note')).toHaveTextContent('Checking the lab mode');
    expect(screen.getByTestId('composer-send')).toHaveAttribute('aria-disabled', 'true');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'Learn about CIMD');
    expect(screen.getByTestId('console-prompt-cimd-4')).toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByTestId('console-prompt-cimd-4'));
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    await user.type(screen.getByTestId('composer-input'), 'What is CIMD?');
    expect(screen.getByTestId('composer-send')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByTestId('chat-real-fallback')).not.toBeInTheDocument();
    expect(api.chat).not.toHaveBeenCalled();
    await act(async () => rerender(<GuideLab source="real" />));
    expect(screen.getByTestId('chat-real-fallback')).toBeInTheDocument();
    expect(screen.getByTestId('console-prompt-cimd-4')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('composer-input')).toHaveValue(''); // Real source change starts a clean conversation
    rerender(<GuideLab source="mock" />);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'Learn about CIMD');
    await user.click(screen.getByTestId('console-prompt-cimd-4'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'Learn about CIMD');
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('A local result');
    expect(api.chat).toHaveBeenCalledTimes(1);
  });

  it('sends one exact request, clears the draft, retains evidence and used presets across Details', async () => {
    const user = userEvent.setup();
    render(<GuideLab />);
    const input = screen.getByTestId('composer-input');
    await user.type(input, 'What is CIMD?');
    await user.click(screen.getByTestId('composer-send'));
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('A local result');
    expect(input).toHaveValue('');
    expect(api.chat).toHaveBeenCalledWith('What is CIMD?', [], expect.any(AbortSignal), true);
    expect(screen.getByTestId('console-trace-1')).toHaveTextContent('Returned local step');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'Learn about CIMD');
    const composer = input;
    await user.click(screen.getByTestId('console-prompt-cimd-4'));
    await waitFor(() => expect(api.chat).toHaveBeenCalledTimes(2), { timeout: 2500 });
    expect(await screen.findAllByTestId('turn-answer-text')).toHaveLength(2);
    expect(screen.getAllByTestId('turn-answer-text').every(answer => answer.textContent === 'A local result')).toBe(true);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'Run in this lab');
    expect(screen.getByTestId('console-prompt-cimd-0')).toHaveAttribute('aria-pressed', 'false');
    await user.click(screen.getByTestId('extra-view-switch'));
    expect(screen.getAllByTestId('turn-answer-text')).toHaveLength(2);
    expect(screen.getByTestId('evidence-column')).toHaveAttribute('aria-label', 'Evidence');
    await user.click(screen.getByTestId('extra-view-switch'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'Learn about CIMD');
    expect(screen.getByTestId('composer-input')).toBe(composer);
    expect(screen.getByTestId('console-prompt-cimd-4')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByTestId('shell-bar')).toHaveLength(1);
  });

  it('restores a failed prompt only on explicit Retry, then sends it only on Send', async () => {
    const user = userEvent.setup();
    render(<GuideLab />);
    api.chat.mockResolvedValueOnce({ ok: false, data: { message: 'The tester could not complete.' } });
    await user.type(screen.getByTestId('composer-input'), 'Try again');
    await user.click(screen.getByTestId('composer-send'));
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('Run failed: The tester could not complete.');
    expect(await screen.findByRole('alert')).toHaveTextContent('The tester could not complete.');
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    await user.click(screen.getByTestId('extra-view-switch'));
    expect(screen.getByTestId('agent-status')).toHaveTextContent('Refused');
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('Run failed: The tester could not complete.');
    expect(screen.getByTestId('turn-answer')).not.toHaveTextContent('DENY');
    await user.click(screen.getByTestId('chat-retry'));
    expect(screen.getByTestId('composer-input')).toHaveValue('Try again');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(api.chat).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId('composer-send'));
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('A local result');
    expect(api.chat).toHaveBeenCalledTimes(2);
  });

  it('retains an actionable destination on an API error without fabricating a run', async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    api.chat.mockResolvedValueOnce({ ok: false, data: { error: 'pf_not_configured', message: 'PF is not configured', destination: 'pf' } });
    render(<GuideLab onNavigate={onNavigate} />);
    await user.click(screen.getByTestId('console-prompt-cimd-3'));
    await waitFor(() => expect(api.chat).toHaveBeenCalledTimes(1), { timeout: 2500 });
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent('PF is not configured');
    expect(screen.getByTestId('console-empty-run')).toHaveTextContent('Ask the agent a question');
    await user.click(screen.getByTestId('chat-destination'));
    expect(onNavigate).toHaveBeenCalledWith('pf');
  });

  it('aborts Start over and never redraws a late configured hold result', async () => {
    const user = userEvent.setup();
    let resolve;
    api.chat.mockImplementationOnce((_message, _history, signal) => new Promise(done => { resolve = () => { signal.addEventListener?.('abort', () => {}); done({ ok: true, data: { reply: 'Hold recorded.', steps: [{ title: 'PF probe not configured', label: 'hold', detail: 'Probe not started' }] } }); }; }));
    render(<GuideLab />);
    await user.click(screen.getByTestId('console-prompt-cimd-3'));
    await waitFor(() => expect(api.chat).toHaveBeenCalledTimes(1), { timeout: 2500 });
    await user.click(screen.getByTestId('chat-start-over'));
    expect(api.chat.mock.calls[0][2].aborted).toBe(true);
    expect(screen.queryByTestId('turn')).not.toBeInTheDocument();
    await act(async () => resolve());
    expect(screen.queryByTestId('turn')).not.toBeInTheDocument();
    expect(screen.queryByText('Hold recorded.')).not.toBeInTheDocument();
    const hops = guideSteps({ steps: [{ title: 'PF probe not configured', label: 'hold', detail: 'Probe not started' }] });
    expect(hops[0].verdict).toBe('info');
    expect(hops[0].obligation).toContain('no action is complete');
  });

  it('distinguishes failure and a returned refusal in agent status and evidence', async () => {
    const user = userEvent.setup();
    api.chat.mockResolvedValueOnce({ ok: true, data: { reply: 'One expectation failed.', run: { ok: false }, steps: [{ title: 'Mismatch', ok: false, source: 'lab' }] } });
    const first = render(<GuideLab />);
    await user.click(screen.getByTestId('console-prompt-cimd-1'));
    await waitFor(() => expect(api.chat).toHaveBeenCalledTimes(1), { timeout: 2500 });
    expect(await showDetails(user)).toHaveTextContent('Refused');
    expect(screen.getByTestId('turn-answer')).toHaveTextContent('ERROR');
    expect(screen.getByTestId('turn-answer')).not.toHaveTextContent('DENY');
    expect(runProgress({ hops: guideSteps({ run: { ok: false }, steps: [{ title: 'Mismatch', ok: false, source: 'lab' }] }), shown: guideSteps({ run: { ok: false }, steps: [{ title: 'Mismatch', ok: false, source: 'lab' }] }) })).toMatchObject({ state: 'refused' }); // kit calls every stopped run Refused; the turn keeps ERROR rather than DENY
    await user.click(screen.getByTestId('extra-view-switch'));
    api.chat.mockResolvedValueOnce({ ok: true, data: { reply: 'The gateway refused registration.', run: { ok: false }, observation: { kind: 'h2', runId: 'r1' }, steps: [{ title: 'Registration refused', label: 'local simulation', detail: 'No fallback matched' }] } });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'Try a case that stops');
    await user.click(screen.getByTestId('console-prompt-cimd-refusal'));
    await waitFor(() => expect(screen.getAllByTestId('turn-answer-text').at(-1)).toHaveTextContent('The gateway refused registration.'));
    await user.click(screen.getByTestId('extra-view-switch'));
    expect(await screen.findByTestId('agent-status')).toHaveTextContent('Refused');
    expect(screen.getAllByTestId('turn-answer').at(-1)).toHaveTextContent('DENY');
    expect(screen.getByTestId('chat-observe')).toBeInTheDocument();
    expect(screen.queryByTestId('verdict-banner')).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Evidence' })).queryByText('PERMIT')).not.toBeInTheDocument();
  });

  it('keeps a returned PF rejection Refused without mislabelling other probe verdicts', () => {
    const rejected = { run: { ok: false, detail: 'rejected' }, observation: { kind: 'probe' }, steps: [{ title: 'Authorize response', verdict: 'rejected', source: 'real' }] };
    expect(guideSteps(rejected)[0].verdict).toBe('deny');
    for (const verdict of ['unreachable', 'unclear', 'client-accepted-sign-in-failed']) expect(guideSteps({ ...rejected, run: { ok: false, detail: verdict }, steps: [{ title: 'Authorize response', verdict, source: 'real' }] })[0].verdict).toBe('info');
  });

  it('preserves local outcomes, Recorded/Local lab wording and hold semantics', () => {
    const refused = guideSteps({ run: { ok: false }, observation: { kind: 'h2' }, steps: [{ title: 'Discovery returned', ok: true, source: 'mock' }, { title: 'Registration refused', ok: false, source: 'mock', detail: 'No fallback matched' }] });
    expect(refused.map(({ verdict, source }) => ({ verdict, source }))).toEqual([{ verdict: 'ok', source: 'mock' }, { verdict: 'deny', source: 'mock' }]);
    const { container } = render(<StepDetailPanel hops={refused} selected={1} onSelect={() => {}} onClose={() => {}} labId="cimd-details" />);
    expect(container).toHaveTextContent('done');
    expect(refusalOf(refused).hop.title).toBe('Registration refused');
    const tester = guideSteps({ steps: [{ title: 'Failing expectation', ok: false, source: 'lab' }] });
    expect(outcomeOf(tester[0], tester)).toEqual(['Failed', 'bad']);
    const recorded = guideSteps({ steps: [{ title: 'Matching expectation', ok: true, source: 'lab' }, { title: 'Failing expectation', ok: false }] });
    render(<RunRecord hops={recorded} />);
    expect(screen.getByTestId('run-record').querySelector('.rr__src')).toHaveTextContent('Local lab');
    expect(screen.getByRole('row', { name: /Matching expectation/ })).toHaveTextContent('Recorded');
    expect(screen.getByRole('row', { name: /Failing expectation/ })).toHaveTextContent('Failed');
    expect(outcomeOf(guideSteps({ observation: { kind: 'probe' }, steps: [{ title: 'Returned response', source: 'real', response: { status: 400 } }] })[0], [])).toEqual(['Refused', 'bad']);
  });

  it('marks client acceptance followed by failed sign-in as no overall outcome, not Allowed', () => {
    const hops = guideSteps({ observation: { kind: 'probe', runId: 'failed-sign-in' }, run: null, steps: [{ title: 'Sign-in failed', ok: false, verdict: 'client-accepted-sign-in-failed', response: { status: 302 } }] });
    expect(outcomeOf(hops[0], hops)[0]).toBe('Recorded');
  });

  it('marks an unclear returned probe redirect as Recorded, not Allowed', () => {
    const hops = guideSteps({ observation: { kind: 'probe', runId: 'unclear-probe' }, run: null, steps: [{ title: 'Unclear response', verdict: 'unclear', response: { status: 302 } }] });
    expect(outcomeOf(hops[0], hops)[0]).toBe('Recorded');
  });

  it('opens the four-panel Console with no guide request and no artificial approval', () => {
    render(<GuideLab />);
    expect(screen.getByRole('region', { name: 'Request flow' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Chat' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Preset prompts' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Agent activity' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Active Tokens' })).toBeInTheDocument();
    expect(document.querySelectorAll('.console-journey > li')).toHaveLength(4);
    expect(document.querySelector('.console-api-guide')).not.toHaveAttribute('open');
    expect(screen.queryByTestId('evidence-column')).not.toBeInTheDocument();
    expect(api.chat).not.toHaveBeenCalled();
  });
});
