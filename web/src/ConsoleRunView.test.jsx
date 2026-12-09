import { useEffect, useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import ConsoleRunView from './ConsoleRunView.jsx';
import { buildRun } from '../../server/src/runSteps.js';
import { useRevealedHops } from './agent-run/useRevealedHops.js';

afterEach(cleanup);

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
  const live = useRevealedHops({ hops: steps, runKey: active.runId });
  return <ConsoleRunView chat={{ turns: [], busy: false, guideEnabled: true, source: 'mock' }} shellBar={shellBar}
    run={{ active, hops: steps, live, selected: null, selectedTurnId: null }}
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
  return <ConsoleRunView chat={{ turns, busy, guideEnabled: enabled, setGuideEnabled: setEnabled }} shellBar={shellBar}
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
  expect(input).toHaveValue('Simulate CIMD gateway registration refusal');
  await user.clear(input);
  await user.type(input, 'A newer draft survives');
  resolve();
  await waitFor(() => expect(picker).toBeEnabled());
  expect(input).toHaveValue('A newer draft survives');
  expect(sends).toBe(1);
  expect(screen.queryByText('pending')).not.toBeInTheDocument();
});
