import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent } from '@testing-library/react';
import App from '../App.jsx';

afterEach(cleanup);

beforeEach(() => {
  sessionStorage.setItem('cimd-mode-seen-mock', '1');
  sessionStorage.setItem('cimd-mode-seen-real', '1');
  globalThis.chatTries = 0;
  globalThis.fetch = vi.fn(async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : null;
    if (url === '/api/chat/meta') return { ok: false, status: 503, headers: new Headers(), json: async () => ({}) };
    if (url === '/api/chat' && body?.message === 'What is CIMD?') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'CIMD is an Internet-Draft, not an RFC.', run: { ok: true, headline: 'CIMD draft · local guide' }, steps: [] }) };
    if (url === '/api/chat' && body?.message === 'Evidence please') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: 'mock', reply: 'The lab refused this request.', run: { ok: false, headline: 'refused', detail: 'lab response' }, steps: [{ title: '<img src=x onerror=alert(1)>', label: 'CHECKED\u202e', detail: 'Control: \u0000 \\(not HTML\\)' }] }) };
    if (url === '/api/chat' && body?.message === 'Slow response') return new Promise(resolve => setTimeout(() => resolve({ ok: true, status: 200, headers: new Headers(), json: async () => ({ reply: 'Late reply', run: null }) }), 150));
    if (url === '/api/chat' && body?.message === 'Try again') {
      globalThis.chatTries = (globalThis.chatTries ?? 0) + 1;
      if (globalThis.chatTries === 1) return { ok: false, status: 502, headers: new Headers(), json: async () => ({ message: 'The tester could not complete.' }) };
      return { ok: true, status: 200, headers: new Headers(), json: async () => ({ reply: 'Recovered', run: null }) };
    }
    if (url === '/api/info') return { ok: true, status: 200, json: async () => ({ source: 'mock', realAvailable: true }) };
    if (url === '/api/mode') return { ok: true, status: 200, json: async () => ({ source: 'real' }) };
    if (url === '/api/auth/real/config') return { ok: true, status: 200, json: async () => ({ available: true }) };
    if (url === '/api/config') return { ok: true, status: 200, json: async () => ({ customer: { name: 'CIMD Lab' } }) };
    return { ok: true, status: 200, json: async () => ({}) };
  });
});

describe('CIMD Agent chat integration', () => {
  it('lands on chat, works without meta, keeps controls and ordinary tabs', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(screen.getByRole('tab', { name: 'Agent chat', selected: true })).toBeInTheDocument();
    expect(screen.getAllByRole('tab')).toHaveLength(7);
    expect(screen.getByTestId('chat-mode-chip')).toHaveTextContent('SIMULATED');
    expect(screen.getByTestId('chat-note')).toHaveTextContent('No LLM');
    await user.click(screen.getByRole('button', { name: 'What is CIMD?' }));
    await waitFor(() => expect(screen.getByTestId('chat-log')).toHaveTextContent('not an RFC'));
    await user.click(screen.getByRole('button', { name: 'Start over' }));
    expect(screen.queryAllByTestId('chat-msg-agent')).toHaveLength(0);
    expect(screen.queryByTestId('chat-evidence')).not.toBeInTheDocument();
    expect(screen.getByTestId('chat-send')).not.toHaveClass('primary');
    await user.click(screen.getByRole('tab', { name: 'Learn' }));
    await screen.findByRole('heading', { name: 'What CIMD is' });
  });

  it('renders bounded evidence and escaped characters as inert text, not a command or markup', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByTestId('chat-input');
    await user.type(input, 'Evidence please');
    await user.click(screen.getByTestId('chat-send'));
    expect(await screen.findByTestId('chat-evidence')).toBeInTheDocument();
    expect(screen.getByTestId('chat-run')).toHaveTextContent('refused');
    await user.click(screen.getByText('Evidence from this run (1)'));
    expect(screen.getByTestId('chat-evidence')).toHaveTextContent('\\u0000');
    expect(screen.getByTestId('chat-evidence')).toHaveTextContent('\\u202e');
    expect(document.querySelector('.chat-local-evidence img')).toBeNull();
    expect(screen.getByTestId('chat-run')).toHaveTextContent('lab response');
  });

  it('retries a failed prompt explicitly, and clears the conversation on Start over', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByTestId('chat-input');
    await user.type(input, 'Try again');
    await user.click(screen.getByTestId('chat-send'));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not complete');
    // The byte-pinned shared component gives its fixed generic failure message; the lab alert carries
    // the endpoint's actionable recovery without changing that vendored contract.
    // The panel is recreated after the failure to clear its private busy flag; the visible alert has
    // the actionable error and Retry still drives the same onSend result contract.
    expect(screen.getByTestId('chat-msg-agent')).toHaveTextContent('The chat failed.');
    const retry = screen.getByRole('button', { name: 'Retry the last request' });
    await waitFor(() => expect(retry).toBeEnabled());
    await user.click(retry);
    await waitFor(() => expect(screen.getByTestId('chat-input')).toHaveValue('Try again'));
    await user.click(screen.getByTestId('chat-send'));
    await waitFor(() => expect(screen.getByTestId('chat-log')).toHaveTextContent('Recovered'));
    expect(globalThis.chatTries).toBe(2);
    await user.click(screen.getByRole('button', { name: 'Start over' }));
    expect(screen.queryAllByTestId('chat-msg-agent')).toHaveLength(0);
    expect(screen.queryByText('Recovered')).not.toBeInTheDocument();
    expect(screen.getByTestId('chat-input')).toHaveValue('');
  });

  it('lets the pinned panel serialize duplicate Send events while its request is in flight', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByTestId('chat-input');
    await user.type(input, 'Slow response');
    fireEvent.submit(input.form);
    expect(screen.getByTestId('chat-busy')).toBeInTheDocument();
    fireEvent.submit(input.form);
    await user.click(screen.getByRole('button', { name: 'Start over' }));
    await waitFor(() => expect(screen.queryByText('Late reply')).not.toBeInTheDocument());
    expect(globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/chat' && JSON.parse(init.body).message === 'Slow response')).toHaveLength(1);
    expect(screen.getByTestId('chat-input')).toHaveValue('');
  });

  it('Real changes the label, shows the unconfigured limitation, and cannot imply a model ran', async () => {
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-real')).toBeEnabled());
    await user.click(screen.getByTestId('mode-real'));
    await waitFor(() => expect(screen.getByTestId('chat-real-fallback')).toHaveTextContent('no model credential'));
    expect(screen.getByTestId('chat-real-fallback')).toHaveTextContent('CIMD_ANTHROPIC_API_KEY');
    expect(screen.getByTestId('chat-note')).toHaveTextContent('does not enable an LLM');
    expect(screen.getByTestId('chat-mode-chip')).toHaveTextContent('SCRIPTED LOCAL');
    expect(screen.getByTestId('sign-in')).toBeInTheDocument();
  });
});
