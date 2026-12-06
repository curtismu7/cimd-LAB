import { render, screen, act, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, beforeEach, vi } from 'vitest';
import AgentCompanion, { CHAT_FLOAT } from './AgentCompanion.jsx';

const meta = { ok: true, status: 200, json: async () => ({ mode: 'mock' }) };
const pointer = (el, type, x) => act(() => { el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, pointerId: 1 })); });

function popupWindow(initial = document.implementation.createHTMLDocument('')) {
  const events = new EventTarget();
  const win = {
    document: initial, closed: false, focus: vi.fn(),
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    close: vi.fn(function () { this.closed = true; }),
  };
  Object.defineProperty(initial, 'defaultView', { value: window, configurable: true });
  return win;
}

let phone = false;
let mediaListeners;
const media = {
  get matches() { return phone; },
  addEventListener: vi.fn((_, listener) => { mediaListeners.add(listener); }),
  removeEventListener: vi.fn((_, listener) => { mediaListeners.delete(listener); }),
};

describe('CIMD agent companion', () => {
  afterEach(() => vi.useRealTimers());
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    mediaListeners = new Set();
    phone = false;
    vi.stubGlobal('matchMedia', vi.fn(() => media));
    window.innerWidth = 1800;
    window.innerHeight = 1800;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/chat') return { ok: true, status: 200, headers: new Headers(), json: async () => ({ reply: 'Lab result', run: { ok: true, headline: 'done' }, steps: [] }) };
      return meta;
    }));
  });

  it('moves the same chat runtime between inline, column and floating panel and preserves a busy request', async () => {
    const user = userEvent.setup();
    const props = { onNavigate: vi.fn(), onObserve: vi.fn(), resetKey: 0, source: 'mock' };
    const { rerender } = render(<AgentCompanion {...props} target="chat" />);
    const input = screen.getByTestId('chat-input');
    const view = input;
    expect(view.closest('[data-testid="agent-chat-inline"]')).not.toBeNull();
    await user.type(input, 'Unsubmitted question');
    rerender(<AgentCompanion {...props} target="pf" />);
    expect(screen.getByTestId('agent-chat-surface').parentElement).toBe(screen.getByTestId('agent-chat-dock'));
    expect(screen.getByTestId('agent-chat-dock').contains(screen.getByTestId('chat-input'))).toBe(true);
    expect(screen.getByTestId('chat-input')).toHaveValue('Unsubmitted question');
    pointer(screen.getByText('Undock'), 'pointerdown', 10);
    expect(screen.getByRole('dialog', { name: 'CIMD lab agent' })).toBeInTheDocument();
    expect(screen.getByTestId('agent-chat-surface').parentElement).toBe(screen.getByTestId('agent-chat-floating').querySelector('.agent-chat-floating-host'));
    await user.type(screen.getByTestId('chat-input'), ' continued');
    await user.click(screen.getByRole('button', { name: 'Return to column' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('chat-input')).toHaveValue('Unsubmitted question continued');
    expect(screen.getByTestId('chat-input')).toBe(view);
    expect(screen.getAllByTestId('chat-panel')).toHaveLength(1);
    rerender(<AgentCompanion {...props} target="learn" />);
    expect(screen.getByTestId('agent-chat-surface').parentElement).toBe(screen.getByTestId('agent-chat-dock'));
  });

  it('resizes the column by pointer or keyboard and persists it separately from the floating geometry', async () => {
    const user = userEvent.setup();
    render(<AgentCompanion target="lab" source="mock" onNavigate={vi.fn()} onObserve={vi.fn()} resetKey={0} />);
    const aside = screen.getByTestId('agent-chat-dock');
    const handle = screen.getByRole('separator', { name: 'Resize agent chat' });
    aside.getBoundingClientRect = () => ({ width: 400 });
    pointer(handle, 'pointerdown', 1100);
    pointer(window, 'pointermove', 1000);
    pointer(window, 'pointerup', 1000);
    expect(aside).toHaveStyle({ width: '500px' });
    expect(JSON.parse(localStorage.getItem('cimd.chat.dock.width'))).toBe(500);
    await user.click(handle);
    expect(handle).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    await user.keyboard('{Shift>}{ArrowRight}{/Shift}');
    expect(aside).toHaveStyle({ width: '470px' });
    await user.click(screen.getByRole('button', { name: 'Pop out agent chat' }));
    const dlg = screen.getByRole('dialog');
    expect(dlg.style.getPropertyValue('--fd-w')).toBe('440px');
    expect(localStorage.getItem('cimd.chat.dock.width')).toBe('470');
    expect(localStorage.getItem(CHAT_FLOAT)).toBe('1');
  });

  it('keeps one deferred response alive across undock and return', async () => {
    let finish;
    const pending = new Promise((resolve) => { finish = resolve; });
    fetch.mockImplementation(async (url) => url === '/api/chat'
      ? pending
      : meta);
    const user = userEvent.setup();
    const props = { onNavigate: vi.fn(), onObserve: vi.fn(), resetKey: 0, source: 'mock' };
    const { rerender } = render(<AgentCompanion {...props} target="chat" />);
    const original = screen.getByTestId('chat-input');
    await user.click(screen.getByRole('button', { name: 'What is CIMD?' }));
    expect(screen.getByTestId('chat-busy')).toBeInTheDocument();
    expect(original).toBeDisabled();
    rerender(<AgentCompanion {...props} target="pf" />);
    pointer(screen.getByText('Undock'), 'pointerdown', 10);
    expect(screen.getByTestId('chat-busy')).toBeInTheDocument();
    expect(screen.getByTestId('chat-input')).toBe(original);
    finish({ ok: true, status: 200, headers: new Headers(), json: async () => ({ reply: 'Completed after undock', steps: [] }) });
    expect(await screen.findByText('Completed after undock')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Return to column' }));
    expect(screen.getByTestId('chat-input')).toBe(original);
    expect(screen.getByTestId('chat-input')).toBeEnabled();
    expect(screen.getAllByTestId('chat-panel')).toHaveLength(1);
  });

  it('keeps the floating conversation usable when a popup is blocked and uses inline chat on a phone', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('open', vi.fn(() => null));
    const props = { onNavigate: vi.fn(), onObserve: vi.fn(), resetKey: 0, source: 'mock' };
    const { rerender } = render(<AgentCompanion {...props} target="pf" />);
    await user.type(screen.getByTestId('chat-input'), 'Draft survives a blocked popup');
    await user.click(screen.getByRole('button', { name: 'Pop out agent chat' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'CIMD lab agent' })).toBeInTheDocument());
    await user.click(await screen.findByRole('button', { name: 'Pop out to a new window' }));
    expect(screen.getByText(/blocked/i)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'CIMD lab agent' })).toBeInTheDocument();
    expect(screen.getByTestId('chat-input')).toHaveValue('Draft survives a blocked popup');
    phone = true;
    rerender(<AgentCompanion {...props} target="lab" />);
    act(() => { for (const listener of mediaListeners) listener(); });
    await waitFor(() => expect(screen.getByTestId('agent-chat-inline')).not.toHaveAttribute('hidden'));
    expect(screen.getByTestId('agent-chat-inline')).toContainElement(screen.getByTestId('chat-input'));
    expect(screen.queryByRole('separator', { name: 'Resize agent chat' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pop out agent chat' })).not.toBeInTheDocument();
  });

  it('closes without clearing chat, and global Reset replaces the companion', async () => {
    const user = userEvent.setup();
    const props = { onNavigate: vi.fn(), onObserve: vi.fn(), source: 'mock' };
    const { rerender } = render(<AgentCompanion {...props} target="pf" resetKey={0} />);
    await waitFor(() => expect(document.querySelector('[data-testid="agent-chat-surface"]')).not.toHaveAttribute('hidden'));
    await user.click(screen.getByRole('button', { name: 'What is CIMD?' }));
    expect(await screen.findByText('Lab result')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close agent chat' }));
    expect(document.querySelector('[data-testid="agent-chat-surface"]')).toHaveAttribute('hidden');
    rerender(<AgentCompanion {...props} target="chat" resetKey={0} />);
    expect(screen.getByText('Lab result')).toBeInTheDocument();
    rerender(<AgentCompanion {...props} target="chat" resetKey={1} />);
    expect(screen.queryByText('Lab result')).not.toBeInTheDocument();
  });

  it('keeps a busy request through Close and makes its result visible only when Agent chat reopens it', async () => {
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    fetch.mockImplementation(async (url) => url === '/api/chat' ? pending : meta);
    const user = userEvent.setup();
    const props = { onNavigate: vi.fn(), onObserve: vi.fn(), resetKey: 0, source: 'mock' };
    const { rerender } = render(<AgentCompanion {...props} target="pf" />);
    const input = screen.getByTestId('chat-input');
    await user.type(input, 'Wait for this reply');
    await user.click(screen.getByTestId('chat-send'));
    expect(screen.getByTestId('chat-busy')).toBeInTheDocument();
    expect(fetch.mock.calls.filter(([url]) => url === '/api/chat')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Close agent chat' }));
    expect(document.querySelector('[data-testid="agent-chat-surface"]').hidden).toBe(true);
    finish({ ok: true, status: 200, headers: new Headers(), json: async () => ({ reply: 'Reply while closed', steps: [] }) });
    await waitFor(() => expect(screen.queryByTestId('chat-busy')).not.toBeInTheDocument());
    rerender(<AgentCompanion {...props} target="learn" />);
    expect(document.querySelector('[data-testid="agent-chat-surface"]').hidden).toBe(true);
    rerender(<AgentCompanion {...props} target="chat" />);
    expect(await screen.findByText('Reply while closed')).toBeVisible();
    expect(screen.queryByTestId('chat-busy')).not.toBeInTheDocument();
    expect(screen.getByTestId('chat-input')).toBe(input);
    expect(screen.getByTestId('chat-input')).toBeEnabled();
    expect(screen.getAllByTestId('chat-panel')).toHaveLength(1);
    expect(fetch.mock.calls.filter(([url]) => url === '/api/chat')).toHaveLength(1);
  });

  it('closes a popup for an observation handoff and reopens the retained chat only on its tab', async () => {
    fetch.mockImplementation(async (url) => url === '/api/chat'
      ? { ok: true, status: 200, headers: new Headers(), json: async () => ({ reply: 'A completed lab run', steps: [], observation: { kind: 'tester', runId: 'tester-0123456789ab' } }) }
      : meta);
    const user = userEvent.setup();
    const win = popupWindow();
    vi.stubGlobal('open', vi.fn(() => win));
    const props = { onNavigate: vi.fn(), onObserve: vi.fn(), resetKey: 0, source: 'mock' };
    const { rerender } = render(<AgentCompanion {...props} target="chat" />);
    const input = screen.getByTestId('chat-input');
    await user.click(screen.getByRole('button', { name: 'What is CIMD?' }));
    await user.click(await screen.findByTestId('chat-observe'));
    expect(props.onObserve).toHaveBeenCalledWith({ kind: 'tester', runId: 'tester-0123456789ab' });
    rerender(<AgentCompanion {...props} target="lab" />);
    await user.click(screen.getByText('Undock'));
    await user.click(screen.getByRole('button', { name: 'Pop out to a new window' }));
    expect(win.document.querySelector('[data-testid="chat-input"]')).toBe(input);
    await user.click(within(win.document).getByTestId('chat-observe'));
    expect(win.close).toHaveBeenCalled();
    await waitFor(() => expect(document.querySelector('[data-testid="chat-input"]')).toBe(input));
    rerender(<AgentCompanion {...props} target="lab" />);
    expect(document.querySelector('[data-testid="agent-chat-surface"]').hidden).toBe(true);
    rerender(<AgentCompanion {...props} target="chat" />);
    expect(screen.getByTestId('chat-input')).toBe(input);
    expect(screen.getByTestId('chat-input')).toBeVisible();
  });

  it('preserves a Real draft and sends it only after explicit local-guide opt-in', async () => {
    const user = userEvent.setup();
    const props = { onNavigate: vi.fn(), onObserve: vi.fn(), resetKey: 0, mode: 'real' };
    const { rerender } = render(<AgentCompanion {...props} target="chat" />);
    expect(screen.getByTestId('chat-send')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'What is CIMD?' })).not.toBeInTheDocument();
    expect(fetch.mock.calls.filter(([url]) => url === '/api/chat')).toHaveLength(0);
    rerender(<AgentCompanion {...props} target="pf" />);
    await user.click(screen.getByRole('button', { name: 'Use local lab guide' }));
    await user.type(screen.getByTestId('chat-input'), 'What is CIMD?');
    expect(screen.getByTestId('chat-input')).toHaveValue('What is CIMD?');
    expect(fetch.mock.calls.filter(([url]) => url === '/api/chat')).toHaveLength(0);
    await user.click(screen.getByTestId('chat-send'));
    await waitFor(() => expect(fetch.mock.calls.filter(([url]) => url === '/api/chat')).toHaveLength(1));
    const [, request] = fetch.mock.calls.filter(([url]) => url === '/api/chat').at(-1);
    expect(JSON.parse(request.body)).toMatchObject({ message: 'What is CIMD?', localGuide: true });
    expect(await screen.findByText('Lab result')).toBeInTheDocument();
  });

  it('cleans up body styles when an interrupted resize unmounts the companion', async () => {
    const { unmount } = render(<AgentCompanion target="lab" source="mock" onNavigate={vi.fn()} onObserve={vi.fn()} resetKey={0} />);
    const handle = screen.getByRole('separator', { name: 'Resize agent chat' });
    pointer(handle, 'pointerdown', 1100);
    expect(document.body.style.userSelect).toBe('none');
    expect(document.body.style.cursor).toBe('ew-resize');
    unmount();
    expect(document.body.style.userSelect).toBe('');
    expect(document.body.style.cursor).toBe('');
  });

  it('commits the current width and restores body styles if the phone breakpoint interrupts a resize', async () => {
    const props = { onNavigate: vi.fn(), onObserve: vi.fn(), resetKey: 0, source: 'mock' };
    const { rerender } = render(<AgentCompanion {...props} target="lab" />);
    const handle = screen.getByRole('separator', { name: 'Resize agent chat' });
    screen.getByTestId('agent-chat-dock').getBoundingClientRect = () => ({ width: 400 });
    pointer(handle, 'pointerdown', 1100);
    pointer(window, 'pointermove', 1000);
    phone = true;
    rerender(<AgentCompanion {...props} target="lab" />);
    act(() => { for (const listener of mediaListeners) listener(); });
    await waitFor(() => expect(screen.getByTestId('agent-chat-inline')).not.toHaveAttribute('hidden'));
    expect(localStorage.getItem('cimd.chat.dock.width')).toBe('500');
    expect(document.body.style.userSelect).toBe('');
    expect(document.body.style.cursor).toBe('');
  });

  it('ignores stale lifecycle events after the previous popup has returned', async () => {
    const user = userEvent.setup();
    const first = popupWindow();
    const second = popupWindow();
    vi.stubGlobal('open', vi.fn(() => first).mockImplementationOnce(() => first).mockImplementationOnce(() => second));
    render(<AgentCompanion target="pf" source="mock" onNavigate={vi.fn()} onObserve={vi.fn()} resetKey={0} />);
    const input = screen.getByTestId('chat-input');
    await user.type(input, 'Keep the active popup');
    await user.click(screen.getByRole('button', { name: 'Pop out agent chat' }));
    await user.click(screen.getByRole('button', { name: 'Pop out to a new window' }));
    await user.click(within(first.document).getByRole('button', { name: 'Return to column' }));
    await user.click(screen.getByText('Undock', { exact: true }));
    await user.click(screen.getByRole('button', { name: 'Pop out to a new window' }));
    first.closed = true;
    act(() => { first.dispatchEvent(new Event('pagehide')); });
    expect(second.close).not.toHaveBeenCalled();
    expect(second.document.querySelector('[data-testid="chat-input"]')).toBe(input);
    second.closed = true;
    act(() => { second.dispatchEvent(new Event('pagehide')); });
    await waitFor(() => expect(second.close).toHaveBeenCalled());
    expect(screen.getByTestId('chat-input')).toBe(input);
  });

  it('closes and stops listening to the old popup before opening a replacement', async () => {
    const user = userEvent.setup();
    const first = popupWindow();
    const second = popupWindow();
    const firstDocumentListener = vi.spyOn(first.document, 'removeEventListener');
    const firstUnloadListener = vi.spyOn(first, 'removeEventListener');
    const clear = vi.spyOn(globalThis, 'clearInterval');
    vi.stubGlobal('open', vi.fn(() => first).mockImplementationOnce(() => first).mockImplementationOnce(() => second));
    render(<AgentCompanion target="pf" source="mock" onNavigate={vi.fn()} onObserve={vi.fn()} resetKey={0} />);
    const input = screen.getByTestId('chat-input');
    await user.type(input, 'Keep this conversation in the replacement');
    await user.click(screen.getByRole('button', { name: 'Pop out agent chat' }));
    await user.click(screen.getByRole('button', { name: 'Pop out to a new window' }));
    await user.click(within(first.document).getByRole('button', { name: 'Pop out to a new window' }));
    expect(first.close).toHaveBeenCalled();
    expect(first.closed).toBe(true);
    expect(firstDocumentListener).toHaveBeenCalledWith('keydown', expect.any(Function));
    expect(firstUnloadListener).toHaveBeenCalledWith('pagehide', expect.any(Function));
    expect(firstUnloadListener).toHaveBeenCalledWith('load', expect.any(Function));
    const oldPoll = clear.mock.calls.at(-1)?.[0];
    expect(oldPoll).toBeDefined();
    clear.mockClear();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 250)); });
    expect(clear).not.toHaveBeenCalledWith(oldPoll);
    first.closed = false;
    act(() => { first.dispatchEvent(new Event('pagehide')); });
    expect(second.close).not.toHaveBeenCalled();
    expect(second.document.querySelector('[data-testid="chat-input"]')).toBe(input);
    expect(second.document.querySelector('[data-testid="chat-input"]')).toHaveValue('Keep this conversation in the replacement');
  });

  // Chromium pagehide/replacement timing is covered by the native production-build browser gate.

  it('ignores another shared dialog placeholder and returns only when its own popup closes', async () => {
    const user = userEvent.setup();
    const doc = document.implementation.createHTMLDocument('');
    const win = popupWindow(doc);
    doc.body.innerHTML = '<div id="fd-root"></div>';
    vi.stubGlobal('open', vi.fn(() => win));
    render(<AgentCompanion target="pf" source="mock" onNavigate={vi.fn()} onObserve={vi.fn()} resetKey={0} />);
    await user.click(screen.getByRole('button', { name: 'Pop out agent chat' }));
    const unrelated = document.createElement('div');
    unrelated.dataset.testid = 'fd-placeholder';
    unrelated.textContent = 'Help is open in a separate window';
    document.body.append(unrelated);
    await user.click(screen.getByRole('button', { name: 'Pop out to a new window' }));
    await user.click(within(doc).getByRole('button', { name: 'Return to column' }));
    await waitFor(() => expect(doc.querySelector('[data-testid="chat-input"]')).toBeNull());
    expect(screen.getByText('Help is open in a separate window')).toBe(unrelated);
    await waitFor(() => expect(screen.getByTestId('agent-chat-dock')).not.toHaveAttribute('hidden'));
    unrelated.remove();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Return to column' })).not.toBeInTheDocument());
  });

  it('returns from pop-out to the column without duplicating or clearing the conversation', async () => {
    const user = userEvent.setup();
    const doc = document.implementation.createHTMLDocument('');
    const win = popupWindow(doc);
    doc.body.innerHTML = '<div id="fd-root"></div>'; doc.head.innerHTML = '';
    vi.stubGlobal('open', vi.fn(() => win));
    render(<AgentCompanion target="pf" source="mock" onNavigate={vi.fn()} onObserve={vi.fn()} resetKey={0} />);
    const input = screen.getByTestId('chat-input');
    await user.type(input, 'Keep this draft');
    await user.click(screen.getByRole('button', { name: 'Pop out agent chat' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'CIMD lab agent' })).toBeInTheDocument());
    await user.click(await screen.findByRole('button', { name: 'Pop out to a new window' }));
    expect(screen.queryByTestId('agent-chat-floating')).not.toBeInTheDocument();
    expect(within(doc).getByRole('button', { name: 'Return to column' })).toBeInTheDocument();
    expect(doc.querySelector('[data-testid="chat-input"]')).toHaveValue('Keep this draft');
    expect(doc.querySelector('[data-testid="chat-input"]')).toBe(input);
    await user.type(doc.querySelector('[data-testid="chat-input"]'), ' edited in popup');
    await user.click(doc.querySelector('[data-testid="chat-send"]'));
    expect(await within(doc).findByText('Lab result')).toBeInTheDocument();
    await user.click(within(doc).getByRole('button', { name: 'Return to column' }));
    expect(win.close).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('chat-input')).toBeVisible());
    expect(screen.getByTestId('chat-input')).toBe(input);
    expect(screen.getByTestId('chat-input')).toHaveValue('');
    await user.type(screen.getByTestId('chat-input'), 'Draft after returning');
    await user.keyboard('{ArrowLeft}');
    await user.click(screen.getByRole('separator', { name: 'Resize agent chat' }));
    expect(screen.getByTestId('chat-input')).toHaveValue('Draft after returning');
    expect(screen.getByTestId('agent-chat-surface').ownerDocument).toBe(document);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Return to column' })).not.toBeInTheDocument());
    expect(document.querySelectorAll('[data-testid="chat-panel"]')).toHaveLength(1);
  });

  it('keeps native close ownership after the popup destroys its controls', async () => {
    const user = userEvent.setup();
    const win = popupWindow();
    vi.stubGlobal('open', vi.fn(() => win));
    render(<AgentCompanion target="pf" source="mock" onNavigate={vi.fn()} onObserve={vi.fn()} resetKey={0} />);
    const input = screen.getByTestId('chat-input');
    await user.type(input, 'Draft survives native close');
    await user.click(screen.getByRole('button', { name: 'Pop out agent chat' }));
    await user.click(screen.getByRole('button', { name: 'Pop out to a new window' }));
    win.closed = true;
    await waitFor(() => expect(win.close).toHaveBeenCalled(), { timeout: 2000 });
    expect(screen.getByTestId('chat-input')).toBe(input);
    expect(screen.getByTestId('chat-input')).toHaveValue('Draft survives native close');
    expect(screen.getByTestId('agent-chat-floating')).toBeVisible();
    expect(screen.getByTestId('agent-chat-dock')).toHaveAttribute('hidden');
  });

  it('does not mistake a pending about:blank lifecycle for a native close', async () => {
    const user = userEvent.setup();
    const win = popupWindow();
    vi.stubGlobal('open', vi.fn(() => win));
    render(<AgentCompanion target="pf" source="mock" onNavigate={vi.fn()} onObserve={vi.fn()} resetKey={0} />);
    const input = screen.getByTestId('chat-input');
    await user.type(input, 'Keep the popup open');
    await user.click(screen.getByRole('button', { name: 'Pop out agent chat' }));
    await user.click(screen.getByRole('button', { name: 'Pop out to a new window' }));
    expect(win.close).not.toHaveBeenCalled();
    const replacement = document.implementation.createHTMLDocument('');
    Object.defineProperty(replacement, 'defaultView', { value: window, configurable: true });
    win.document = replacement;
    act(() => { win.dispatchEvent(new Event('load')); });
    expect(replacement.querySelector('[data-testid="chat-input"]')).toBe(input);
    expect(win.close).not.toHaveBeenCalled();
  });

  it('rebuilds a replaced popup document and keeps the original surface', async () => {
    const user = userEvent.setup();
    const first = document.implementation.createHTMLDocument('');
    const win = popupWindow(first);
    vi.stubGlobal('open', vi.fn(() => win));
    render(<AgentCompanion target="pf" source="mock" onNavigate={vi.fn()} onObserve={vi.fn()} resetKey={0} />);
    const input = screen.getByTestId('chat-input');
    await user.type(input, 'Draft survives replacement');
    await user.click(screen.getByRole('button', { name: 'Pop out agent chat' }));
    await user.click(screen.getByRole('button', { name: 'Pop out to a new window' }));
    const replacement = document.implementation.createHTMLDocument('');
    Object.defineProperty(replacement, 'defaultView', { value: window, configurable: true });
    win.document = replacement;
    act(() => { win.dispatchEvent(new Event('load')); });
    expect(replacement.querySelector('[data-testid="chat-input"]')).toBe(input);
    expect(replacement.querySelector('[data-testid="chat-input"]')).toHaveValue('Draft survives replacement');
    expect(win.close).not.toHaveBeenCalled();
    await user.click(within(replacement).getByRole('button', { name: 'Return to column' }));
    expect(screen.getByTestId('chat-input')).toBe(input);
  });

  it('synchronizes popup theme and closes it when the opener unloads', async () => {
    const user = userEvent.setup();
    const win = popupWindow();
    vi.stubGlobal('open', vi.fn(() => win));
    render(<AgentCompanion target="pf" source="mock" onNavigate={vi.fn()} onObserve={vi.fn()} resetKey={0} />);
    await user.click(screen.getByRole('button', { name: 'Pop out agent chat' }));
    await user.click(screen.getByRole('button', { name: 'Pop out to a new window' }));
    act(() => {
      document.documentElement.dataset.theme = 'light';
      document.documentElement.style.colorScheme = 'light';
    });
    await waitFor(() => expect(win.document.documentElement.dataset.theme).toBe('light'));
    expect(win.document.documentElement.style.colorScheme).toBe('light');
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
    expect(win.close).toHaveBeenCalled();
  });
});
