import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import App, { TABS } from '../App.jsx';
import { CHAT_LEADS, viewHasOwnPrimary } from '../AgentCompanion.jsx';
import { MOCK_TABLE } from '../../../server/src/gateway-sim-table.js';
import { CLAIMS, TAGS, NOT_STATED, WHY, SLIDE, BANNER_TEXT } from '../../../server/src/gateway-sim-claims.js';
import { DEFAULTS, LIMITS, DOCUMENTS, FAILURE_POLICIES, METADATA_TAGS } from '../../../server/src/gateway-sim.js';

// UI standard (STANDALONE-UI-PATTERNS.md sections 1 and 9): one shell bar; exactly one primary button per view state.
const json = (data, status = 200) => Promise.resolve({ ok: status < 400, status, json: async () => data });
const SIM_INFO = { schema: 'cimd-gateway-sim/1', banner: BANNER_TEXT, slide: SLIDE, tags: TAGS, claims: CLAIMS, notStated: NOT_STATED, why: WHY, defaults: DEFAULTS, limits: LIMITS, documents: DOCUMENTS, failurePolicies: FAILURE_POLICIES, metadataTags: METADATA_TAGS };

let info;
let realConfig;
let calls;
beforeEach(() => {
  window.location.hash = '#console';
  sessionStorage.setItem('agentRun.console:cimd-details', JSON.stringify('console'));
  // The independent shared mode-modal tests cover it; this suite is for the sign-in dialog.
  sessionStorage.setItem('cimd-mode-seen-real', '1');
  sessionStorage.setItem('cimd-mode-seen-mock', '1');
  calls = [];
  info = { source: 'mock', mode: 'mock', realAvailable: false };
  realConfig = { available: false };
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    calls.push({ url, method: init?.method });
    if (url === '/api/info') return json(info);
    if (url === '/api/auth/real/config') return json(realConfig);
    if (url === '/api/auth/real/start') return json({ ok: true });
    if (url === '/api/auth/real/credentials') return json({ subject: 'tester@example.invalid' });
    if (url === '/api/config') return json({ pfBase: 'https://pf.invalid:9031', ownClientIdConfigured: false, clientDev: { clientId: 'https://client.dev/oauth/metadata.json' }, customer: { name: 'CIMD Lab', tagline: 'Client ID metadata documents, both directions' } });
    if (url === '/api/gateway-sim/info') return json(SIM_INFO);
    if (url === '/api/gateway-sim/mock') return json(MOCK_TABLE);
    return json({ ok: true });
  }));
});

const primaries = () => screen.queryAllByRole('button').filter((b) => b.classList.contains('primary'));
const open = async (user, name) => { await user.click(screen.getByRole('tab', { name })); };

describe('app shell', () => {
  it('one shell bar holds the app brand and controls, followed by the tablist and page (no banner)', async () => {
    window.location.hash = '#console';
    sessionStorage.setItem('agentRun.console:cimd-details', JSON.stringify('console'));
    const { container } = render(<App />);
    await screen.findByRole('heading', { name: 'CIMD · Client identity without secrets' });
    expect(screen.getByRole('tab', { name: 'Console', selected: true })).toBeInTheDocument();
    const bar = container.querySelector('header.shell-bar');
    // The pinned Console intro and its persistent Agent + Evidence layout own their own headers.
    expect(container.querySelectorAll('header.shell-bar')).toHaveLength(1);
    expect(bar.querySelector('.shell-brand')).toHaveAttribute('title', 'Ping Identity');
    expect(container.querySelector('[role="tablist"]')).not.toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: 'Learn' }));
    await screen.findByRole('heading', { name: 'What CIMD is' });
    const ordinaryBar = container.querySelector('header.shell-bar');
    expect(ordinaryBar.querySelector('h1')).toHaveTextContent('CIMD Lab');
    expect(ordinaryBar.querySelector('[role="tablist"]')).not.toBeNull();
    expect([...container.querySelectorAll('header.shell-bar')].filter(node => !node.closest('[hidden]'))).toHaveLength(1);
    const activeBar = ordinaryBar;
    expect(activeBar.querySelector('.shell-right')).toContainElement(screen.getByRole('button', { name: 'Reset the lab' }));
    expect(activeBar.querySelector('.shell-right')).toContainElement(screen.getAllByTestId('presenter').find((node) => ordinaryBar.contains(node)));
    expect(activeBar.querySelector('.shell-right')).toContainElement(screen.getAllByTestId('view-menu').find((node) => ordinaryBar.contains(node)));
    const page = container.querySelector('.page');
    expect(page.querySelector('.banner')).toBeNull();
    expect(page.querySelector('.page-region').firstElementChild).toHaveAttribute('data-testid', 'mode');
    expect(page.querySelector('main')).not.toBeNull();
  });

  it('the Mock / Real toggle sits in the shell bar once the server has answered', async () => {
    info = { source: 'mock', mode: 'mock', realAvailable: true };
    const { container } = render(<App />);
    const modeSeg = await screen.findByTestId('mode-seg');
    expect(container.querySelector('.shell-right')).toContainElement(modeSeg);
    expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true');
  });

  it('Real uses the PF-standard dialog from the header, with cancel/reopen, cleared password and named retry errors', async () => {
    const user = userEvent.setup();
    info = { source: 'real', mode: 'real', realAvailable: true };
    realConfig = { available: true };
    const { container } = render(<App />);
    const headerSignIn = await screen.findByTestId('sign-in');
    expect(container.querySelector('header.shell-bar')).toContainElement(headerSignIn);
    expect(container.querySelector('.shell-signin')).toBeNull();
    await user.click(headerSignIn);
    const form = await screen.findByRole('form', { name: 'Sign-in form' });
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Welcome back');
    expect(dialog).toHaveTextContent('PingFederate pi.flow');
    expect(form).toHaveTextContent('Authentication API');
    const password = screen.getByLabelText('Password');
    await waitFor(() => expect(screen.getByLabelText('Username')).toHaveFocus());
    expect(within(dialog).getByRole('button', { name: 'Sign in' })).toHaveClass('primary');
    await user.type(screen.getByLabelText('Username'), 'person@example.invalid');
    await user.type(password, 'not-echoed');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }));
    await screen.findByTestId('who');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.filter((c) => c.url === '/api/auth/real/start')).toHaveLength(1);
    expect(calls.find((c) => c.url === '/api/auth/real/credentials')).toMatchObject({ method: 'POST' });
  });

  it('a credential refusal retains the dialog, clears the password, and does not open a second flow on retry', async () => {
    const user = userEvent.setup();
    info = { source: 'real', mode: 'real', realAvailable: true };
    realConfig = { available: true };
    let failed = false;
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      calls.push({ url, method: init?.method });
      if (url === '/api/info') return json(info);
      if (url === '/api/config') return json({ customer: { name: 'CIMD Lab' } });
      if (url === '/api/auth/real/config') return json(realConfig);
      if (url === '/api/auth/real/start') return json({ ok: true, status: 'USERNAME_PASSWORD_REQUIRED', actions: ['checkUsernamePassword'] });
      if (url === '/api/auth/real/credentials') {
        if (!failed) { failed = true; return json({ error: 'credentials_refused' }, 401); }
        return json({ ok: true, subject: 'tester@example.invalid' });
      }
      return json({ ok: true });
    }));
    render(<App />);
    await user.click(await screen.findByTestId('sign-in'));
    await user.type(await screen.findByLabelText('Username'), 'tester');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('PingFederate refused the username or password. Try again.');
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(screen.getByLabelText('Password')).toHaveFocus();
    await user.type(screen.getByLabelText('Password'), 'correct');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }));
    await screen.findByTestId('who');
    expect(calls.filter((c) => c.url === '/api/auth/real/credentials')).toHaveLength(2);
    expect(calls.filter((c) => c.url === '/api/auth/real/start')).toHaveLength(1);
  });

  it('a transient credential-check failure retains the same flow and password focus for retry', async () => {
    const user = userEvent.setup();
    info = { source: 'real', mode: 'real', realAvailable: true };
    realConfig = { available: true };
    let failed = false;
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      calls.push({ url, method: init?.method });
      if (url === '/api/info') return json(info);
      if (url === '/api/config') return json({ customer: { name: 'CIMD Lab' } });
      if (url === '/api/auth/real/config') return json(realConfig);
      if (url === '/api/auth/real/start') return json({ ok: true, status: 'USERNAME_PASSWORD_REQUIRED' });
      if (url === '/api/auth/real/credentials') {
        if (!failed) { failed = true; return json({ error: 'pf_credential_check_failed', message: 'PingFederate credential check: the connection did not complete; check PF_BASE_URL, the network and TLS' }, 502); }
        return json({ ok: true, subject: 'tester@example.invalid' });
      }
      return json({ ok: true });
    }));
    render(<App />);
    await user.click(await screen.findByTestId('sign-in'));
    await user.type(await screen.findByLabelText('Username'), 'tester');
    await user.type(screen.getByLabelText('Password'), 'first');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('credential check');
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(screen.getByLabelText('Password')).toHaveFocus();
    await user.type(screen.getByLabelText('Password'), 'second');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }));
    await screen.findByTestId('who');
    expect(calls.filter((c) => c.url === '/api/auth/real/start')).toHaveLength(1);
    expect(calls.filter((c) => c.url === '/api/auth/real/credentials')).toHaveLength(2);
  });

  it('a second click during sign-in cannot issue another credential check', async () => {
    const user = userEvent.setup();
    info = { source: 'real', mode: 'real', realAvailable: true };
    realConfig = { available: true };
    let finish;
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      calls.push({ url, method: init?.method });
      if (url === '/api/info') return json(info);
      if (url === '/api/config') return json({ customer: { name: 'CIMD Lab' } });
      if (url === '/api/auth/real/config') return json(realConfig);
      if (url === '/api/auth/real/start') return json({ ok: true, status: 'USERNAME_PASSWORD_REQUIRED' });
      if (url === '/api/auth/real/credentials') return new Promise((resolve) => { finish = () => resolve(json({ ok: true, subject: 'tester@example.invalid' })); });
      return json({ ok: true });
    }));
    render(<App />);
    await user.click(await screen.findByTestId('sign-in'));
    await user.type(await screen.findByLabelText('Username'), 'tester');
    await user.type(screen.getByLabelText('Password'), 'not-echoed');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }));
    const pending = await screen.findByRole('button', { name: 'Signing in' });
    expect(pending).toBeDisabled();
    await user.click(pending);
    expect(calls.filter((c) => c.url === '/api/auth/real/credentials')).toHaveLength(1);
    finish();
    await screen.findByTestId('who');
  });

  it.each([
    { code: 'flow_gone', status: 409, message: 'PingFederate no longer knows this flow' },
    { code: 'no_run', status: 409, message: 'start the sign-in first' },
    { code: 'signing_refused', status: 401, message: 'PingFederate refused the sign-in' },
  ])('a server-named $code starts a new flow before the next credentials are posted', async ({ code, status, message }) => {
    const user = userEvent.setup();
    info = { source: 'real', mode: 'real', realAvailable: true };
    realConfig = { available: true };
    let expired = false;
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      calls.push({ url, method: init?.method });
      if (url === '/api/info') return json(info);
      if (url === '/api/config') return json({ customer: { name: 'CIMD Lab' } });
      if (url === '/api/auth/real/config') return json(realConfig);
      if (url === '/api/auth/real/start') return json({ ok: true, status: 'USERNAME_PASSWORD_REQUIRED' });
      if (url === '/api/auth/real/credentials') {
        if (!expired) { expired = true; return json({ error: code, message, restartFlow: true }, status); }
        return json({ ok: true, subject: 'tester@example.invalid' });
      }
      return json({ ok: true });
    }));
    render(<App />);
    await user.click(await screen.findByTestId('sign-in'));
    await user.type(await screen.findByLabelText('Username'), 'tester');
    await user.type(screen.getByLabelText('Password'), 'first');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByLabelText('Username')).toHaveValue('tester');
    await user.type(screen.getByLabelText('Password'), 'corrected');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }));
    await screen.findByTestId('who');
    expect(calls.filter((c) => c.url === '/api/auth/real/start')).toHaveLength(2);
    expect(calls.filter((c) => c.url === '/api/auth/real/credentials')).toHaveLength(2);
  });

  it('Cancel closes without starting a flow; reopening restores the PF dialog', async () => {
    const user = userEvent.setup();
    info = { source: 'real', mode: 'real', realAvailable: true };
    realConfig = { available: true };
    render(<App />);
    await user.click(await screen.findByTestId('sign-in'));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.filter((c) => c.url === '/api/auth/real/start')).toHaveLength(0);
    await user.click(screen.getByTestId('sign-in'));
    await screen.findByRole('form', { name: 'Sign-in form' });
  });
});

describe('exactly one primary button per view state', () => {
  it('Learn: Simulate on the comparison topic; the other topics have no primary action', async () => {
    const user = userEvent.setup();
    render(<App />);
    await open(user, 'Learn');
    await screen.findByRole('heading', { name: 'What CIMD is' });
    expect(primaries()).toHaveLength(0);
    await user.click(screen.getByRole('tab', { name: 'DCR versus CIMD' }));
    expect(primaries().map((b) => b.textContent)).toEqual(['Simulate']);
  });

  it('PingFederate as server: Run probe (Simulate, Run conformance and Validate are plain)', async () => {
    const user = userEvent.setup();
    render(<App />);
    await open(user, 'PingFederate as server');
    await screen.findByRole('heading', { name: /PingFederate as the authorization server/ });
    expect(primaries().map((b) => b.textContent)).toEqual(['Run probe']);
    for (const name of ['Simulate', 'Run conformance', 'Validate']) expect(screen.getByRole('button', { name })).not.toHaveClass('primary');
  });

  it('Lab as server: Run the tester (Simulate is plain)', async () => {
    const user = userEvent.setup();
    render(<App />);
    await open(user, 'Lab as server');
    await screen.findByRole('heading', { name: /The lab as the authorization server/ });
    expect(primaries().map((b) => b.textContent)).toEqual(['Run the tester']);
    expect(screen.getByRole('button', { name: 'Simulate' })).not.toHaveClass('primary');
  });

  it('CIMD on the MCP gateway: Simulate in Mock, Evaluate in Live, and the diagram stays mounted across the switch', async () => {
    const user = userEvent.setup();
    render(<App />);
    await open(user, 'CIMD on the MCP gateway');
    await screen.findByTestId('mock-table');
    expect(primaries().map((b) => b.textContent)).toEqual(['Simulate']);
    const canvas = screen.getByTestId('diagram-canvas');
    await user.click(screen.getByRole('button', { name: /^Live/ }));
    expect(primaries().map((b) => b.textContent)).toEqual(['Evaluate']);
    expect(screen.getByRole('button', { name: 'Simulate' })).not.toHaveClass('primary');
    expect(screen.getByTestId('diagram-canvas')).toBe(canvas);
    await user.click(screen.getByRole('button', { name: 'Mock' }));
    expect(primaries().map((b) => b.textContent)).toEqual(['Simulate']);
  });

  it('Stories and Talk track have no action of their own, so the chat\'s Send is the one primary', async () => {
    const user = userEvent.setup();
    render(<App />);
    await open(user, 'Stories');
    await screen.findByRole('heading', { name: 'Stories' });
    expect(primaries().map((b) => b.textContent)).toEqual(['Send']);
    await open(user, 'Talk track');
    await screen.findByRole('heading', { name: /talk track/i });
    expect(primaries().map((b) => b.textContent)).toEqual(['Send']);
  });

  it('every ordinary view has one primary owner: the chat\'s Send or the view\'s own action, never both', () => {
    for (const { id } of TABS.filter(({ id }) => !['console', 'details'].includes(id))) expect([id, CHAT_LEADS.includes(id)]).toEqual([id, !viewHasOwnPrimary(id)]);
  });
});

describe('agent chat resize handle', () => {
  // meta check-ui-patterns A2: no outline:none without a replacement focus style; the shared agent-run kit's resize bar
  // (.agentcol-split) uses a 2px var(--focus) ring with a 2px offset.
  it('shows a token focus ring when focused from the keyboard', () => {
    const css = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../app.css'), 'utf8');
    const rules = [...css.matchAll(/\.agent-chat-resize:focus-visible\s*\{([^}]*)\}/g)].map((m) => m[1]);
    expect(rules.length).toBeGreaterThan(0);
    for (const body of rules) expect(body).not.toMatch(/outline\s*:\s*(?:none|0)\b/);
    expect(rules.join(';')).toMatch(/outline\s*:\s*2px solid var\(--focus\)/);
  });
});
