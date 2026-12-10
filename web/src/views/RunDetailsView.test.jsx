import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RunDetailsView, { RunEvidence } from './RunDetailsView.jsx';

const details = (overrides = {}) => ({
  schema: 'cimd-run/1', kind: 'tester', source: 'mock', runId: 'tester-run-one', outcome: 'PERMIT',
  decision: { outcome: 'PERMIT', text: 'The lab’s own tester completed consent and code exchange.' },
  steps: [
    { n: 1, id: 'hop-one', kind: 'authorize-decision', from: 'client', to: 'authorization-server', title: 'A valid client is accepted', label: 'GET · expected lab response', verdict: 'ok', request: { method: 'GET', url: 'http://127.0.0.1/as/authorize?client_id=https://client.example/oauth/client.json' }, response: { status: 200, body: { pending: 'test-pending' } } },
    { n: 2, id: 'hop-two', kind: 'client-refused', from: 'client', to: 'authorization-server', title: 'A private client address is refused', label: 'GET · expected lab response', verdict: 'deny', request: { method: 'GET', url: 'http://127.0.0.1/as/authorize?client_id=https://10.0.0.5/client.json' }, response: { status: 400, body: { error: 'invalid_client', check: 'private_host' } } },
  ],
  ...overrides,
});

export const runTurn = (message = 'Run the teaching-server tester', runDetails = details()) => ({ id: 1, message, reply: 'The loopback teaching-server tester finished.', run: { headline: 'Teaching server · lab response', details: runDetails }, steps: [] });

beforeEach(() => { document.documentElement.dataset.theme = 'light'; });
afterEach(cleanup);

describe('shared Details run view', () => {
  it('starts with an honest empty state and all five evidence views', async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    render(<RunDetailsView onOpenChat={open} onStartOver={vi.fn()} />);
    expect(screen.getByText('Nothing has run yet; this is not a simulated result.')).toBeInTheDocument();
    for (const view of ['sequence', 'reel', 'topology', 'tokens', 'flow']) expect(screen.getByTestId(`evtab-${view}`)).toBeInTheDocument();
    expect(screen.queryByTestId('verdict-banner')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open Agent chat to choose a run' }));
    expect(open).toHaveBeenCalled();
  });

  it('renders the exact supplied run, Decision and step detail without executing it again', async () => {
    const user = userEvent.setup();
    render(<RunDetailsView turns={[runTurn()]} onStartOver={vi.fn()} />);
    expect(screen.getByTestId('verdict-banner')).toHaveTextContent('ALLOWED');
    expect(screen.getByTestId('verdict-banner')).toHaveTextContent('The lab’s own tester');
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('loopback teaching-server tester');
    expect(screen.getByTestId('row-2')).toHaveTextContent('A private client address is refused');
    expect(screen.getByLabelText('Evidence')).toBeInTheDocument();
    expect(screen.getByLabelText('Agent')).toBeInTheDocument();
    expect(document.querySelector('.cimd-details-view')).toHaveAttribute('data-run-id', 'tester-run-one');
    await user.click(screen.getByTestId('row-1'));
    expect(await screen.findByTestId('step-detail')).toHaveTextContent('https://client.example/oauth/client.json');
    await user.click(screen.getByTestId('evtab-tokens'));
    expect(screen.getByTestId('tokens-empty')).toBeInTheDocument();
    expect(screen.getByTestId('token-explanation')).toHaveTextContent('opaque tokens');
  });

  it('marks a real probe as real, leaves unreachable without an ALLOWED/REFUSED decision, and records gateway limitations', async () => {
    render(<><RunDetailsView turns={[runTurn('Run a PingFederate CIMD probe', details({ kind: 'pf-probe', source: 'real', runId: 'probe-one', outcome: null, decision: null, steps: [{ ...details().steps[0], source: 'real', verdict: 'error', title: 'PingFederate did not answer', response: { status: null, body: { verdict: 'unreachable' } } }] }))]} /><RunDetailsView turns={[runTurn('Simulate CIMD gateway registration', details({ kind: 'gateway', runId: 'h2-one', outcome: 'DENY', decision: { outcome: 'DENY', text: 'The simulation refused registration. It has no Real path.' } }))]} /></>);
    const notices = screen.getAllByTestId('engine-notice');
    expect(notices[0]).toHaveTextContent('one explicit, confirmed authorize probe');
    expect(notices[1]).toHaveTextContent('no Real path');
    expect(screen.getByTestId('verdict-banner')).toHaveTextContent('REFUSED');
  });

  it('opens the selected turn, never a newer run, and does not borrow evidence for a non-run reply', () => {
    const old = runTurn('Run the teaching-server tester', details({ runId: 'chosen-run' }));
    const later = { ...runTurn('Simulate CIMD gateway registration', details({ kind: 'gateway', runId: 'later-run' })), id: 2, reply: 'The simulation refused registration.' };
    const explanatory = { id: 3, message: 'What is CIMD?', reply: 'CIMD is an Internet-Draft.', run: null };
    const { rerender } = render(<RunDetailsView turns={[old, later, explanatory]} selectedTurnId={1} onStartOver={vi.fn()} />);
    expect(screen.getByTestId('verdict-banner')).toHaveTextContent('lab’s own tester');
    expect(screen.getAllByTestId('turn-answer-text')[0]).toHaveTextContent('The loopback teaching-server tester finished.');
    rerender(<RunDetailsView turns={[old, later, explanatory]} selectedTurnId={3} onStartOver={vi.fn()} />);
    expect(screen.getByTestId('details-no-run')).toHaveTextContent('explanatory answer');
    expect(screen.queryByTestId('verdict-banner')).toBeNull();
    expect(screen.queryAllByTestId('row-1')).toHaveLength(0);
  });

  it('never displays a previous run against a pending replacement', () => {
    const previous = runTurn();
    const pending = { id: 2, message: 'Run the teaching-server tester', working: true };
    render(<RunDetailsView turns={[previous, pending]} selectedTurnId={2} onStartOver={vi.fn()} />);
    expect(screen.getByTestId('details-no-run')).toHaveTextContent('waiting');
    expect(screen.queryByTestId('verdict-banner')).toBeNull();
  });

  it('does not offer a broken Replay for a completed local guide and exports its question and answer', async () => {
    const user = userEvent.setup();
    const turn = runTurn('What is CIMD?', details({ kind: 'local-guide', outcome: null, decision: null }));
    turn.reply = 'Client ID Metadata Document is an Internet-Draft.';
    const active = { ...turn.run.details, turn, turnId: turn.id };
    const live = { shown: active.steps, done: true, playing: false };
    render(<RunEvidence turns={[turn]} active={active} live={live} selected={null} onSelect={vi.fn()} />);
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
      expect(saved.turns).toEqual([expect.objectContaining({ you: 'What is CIMD?', text: turn.reply })]);
    } finally {
      click.mockRestore();
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it('uses the same conversation for Send and Start over rather than a separate run engine', async () => {
    const send = vi.fn();
    const start = vi.fn();
    const user = userEvent.setup();
    render(<RunDetailsView turns={[runTurn()]} onSend={send} onStartOver={start} layoutStartOver={start} />);
    await user.type(screen.getByLabelText('Message the agent'), 'Compare CIMD with dynamic client registration{enter}');
    expect(send).toHaveBeenCalledWith('Compare CIMD with dynamic client registration');
    window.dispatchEvent(new CustomEvent('lab:top-menu-reset'));
    await waitFor(() => expect(start).toHaveBeenCalled());
  });
});
