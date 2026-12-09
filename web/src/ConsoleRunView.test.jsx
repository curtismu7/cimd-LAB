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
