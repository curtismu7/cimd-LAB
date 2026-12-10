import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createHost, buildSteps } from './storyWiring.js';
import { STEPS, scriptKeys } from './storyScript.js';
import StoryRoot from './StoryRoot.jsx';
import App from './App.jsx';
import { createOverlay } from './story/overlay.js';
import { createStory } from './story/engine.js';
import { CLAIMS, TAGS, NOT_STATED, WHY, SLIDE, BANNER_TEXT } from '../../server/src/gateway-sim-claims.js';
import { DEFAULTS, LIMITS, DOCUMENTS, FAILURE_POLICIES, METADATA_TAGS } from '../../server/src/gateway-sim.js';
import { MOCK_TABLE } from '../../server/src/gateway-sim-table.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Wiring tests: the host listens for the page's run events, presses the page's own buttons, switches tabs, and a bubble whose target
// is missing is skipped by the engine (the parity test pins the wording to the script; the pin test lives in the server tests).

const captions = {};
const repoRoot = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const loadParser = async () => {
  // the same parser the server uses (vendored captions.js is plain JS; read it as text and import it as a data URL)
  const parserSrc = readFileSync(repoRoot('../../server/src/story/captions.js'), 'utf8');
  return import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(parserSrc, 'utf8').toString('base64')}`);
};
const fetchStory = async () => {
  const { parseCaptions } = await loadParser();
  const raw = readFileSync(repoRoot('../../story/captions.md'), 'utf8');
  return parseCaptions(raw);
};

const start = () => ({ starts: 0, ends: 0 });
const end = (ok = true) => new CustomEvent('cimd:run-end', { detail: { ok } });

beforeEach(() => { document.body.innerHTML = ''; });
afterEach(() => cleanup());

describe('story host', () => {
  it('counts a run from the page events and tells a waiter when it ends', async () => {
    const host = createHost();
    const m = host.mark();
    expect(host.runInFlight()).toBe(false);
    act(() => { window.dispatchEvent(new CustomEvent('cimd:run-start')); });
    expect(host.runInFlight()).toBe(true);
    expect(host.runStarted(m)).toBe(true);
    const waited = host.waitForRun(m, 1000);
    act(() => { window.dispatchEvent(end(true)); });
    await expect(waited).resolves.toEqual({ ok: true });
    expect(host.runInFlight()).toBe(false);
    host.dispose();
  });

  it('a failed run resolves with the failure reason', async () => {
    const host = createHost();
    const m = host.mark();
    act(() => { window.dispatchEvent(new CustomEvent('cimd:run-start')); });
    const waited = host.waitForRun(m, 1000);
    act(() => { window.dispatchEvent(end(false)); });
    const r = await waited;
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/run failed/i);
    host.dispose();
  });

  it('a reset tells a waiting step instead of leaving it hanging', async () => {
    const host = createHost();
    const m = host.mark();
    act(() => { window.dispatchEvent(new CustomEvent('cimd:run-start')); });
    const waited = host.waitForRun(m, 10000);
    act(() => { window.dispatchEvent(new CustomEvent('cimd:reset')); });
    const r = await waited;
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/reset/i);
    host.dispose();
  });

  it('onRun fires on every start and end, and unsubscribes', () => {
    const host = createHost();
    const seen = [];
    const off = host.onRun(() => seen.push(1));
    act(() => { window.dispatchEvent(new CustomEvent('cimd:run-start')); });
    act(() => { window.dispatchEvent(end()); });
    expect(seen.length).toBe(2);
    off();
    act(() => { window.dispatchEvent(new CustomEvent('cimd:run-start')); });
    expect(seen.length).toBe(2);
    host.dispose();
  });

  it('send presses the step\'s own button with an untrusted click', async () => {
    document.body.innerHTML = '<button type="button" class="go">Run the tester</button>';
    const host = createHost();
    const clicked = vi.fn();
    document.querySelector('.go').addEventListener('click', clicked);
    await host.send({ press: { selector: '.go' } });
    expect(clicked).toHaveBeenCalledTimes(1);
    host.dispose();
  });

  it('send waits for a button that is still rendering, then presses it', async () => {
    document.body.innerHTML = '';
    const host = createHost();
    const clicked = vi.fn();
    setTimeout(() => {
      document.body.innerHTML = '<button type="button" class="late">Go</button>';
      document.querySelector('.late').addEventListener('click', clicked);
    }, 400);
    await host.send({ press: { selector: '.late' } });
    expect(clicked).toHaveBeenCalledTimes(1);
    host.dispose();
  });

  it('send refuses when the button never appears', async () => {
    document.body.innerHTML = '<button type="button" class="go" disabled>Run the tester</button>';
    const host = createHost();
    await expect(host.send({ press: { selector: '.go' } })).rejects.toThrow(/not available/);
    await expect(host.send({})).rejects.toThrow(/no button/);
    host.dispose();
  });

  it('switchTab clicks the page tab only when it is not already selected', () => {
    document.body.innerHTML = '<nav aria-label="Lab sections"><a data-testid="nav-learn" aria-current="page">Learn</a><a data-testid="nav-lab">Lab</a></nav>';
    const host = createHost();
    host.switchTab('learn');
    const lab = document.querySelector('[data-testid="nav-lab"]');
    lab.addEventListener('click', () => lab.setAttribute('aria-current', 'page'));
    host.switchTab('lab');
    expect(lab.getAttribute('aria-current')).toBe('page');
    host.dispose();
  });
});

describe('story steps', () => {
  it('the parity test passes: every caption key has a step and the reverse', async () => {
    const { parity } = await loadParser();
    const caps = await fetchStory();
    expect(parity(caps, scriptKeys(), { allowUnused: [] })).toEqual([]);
  });

  it('every prompt step pre-fills nothing but carries its button', () => {
    const host = createHost();
    const steps = buildSteps({ captions: {}, host });
    for (const s of steps.filter((x) => x.press)) {
      expect(s.prompt.press).toBe(s.press.selector);
      expect(s.prefill).toBeUndefined();
    }
    host.dispose();
  });

  it('a bubble whose target is missing resolves to a target function returning null (the engine skips it)', () => {
    const host = createHost();
    const steps = buildSteps({ captions: {}, host });
    const labDone = steps.find((s) => s.key === 'lab_done');
    expect(labDone.target()).toBeNull();
    document.body.innerHTML = '<p data-testid="summary">7 of 12 passed</p>';
    expect(labDone.target()).not.toBeNull();
    host.dispose();
  });

  it('the pf_intro bubble points at the conformance card, which is always on the tab', () => {
    const host = createHost();
    const steps = buildSteps({ captions: {}, host });
    const pf = steps.find((s) => s.key === 'pf_intro');
    expect(pf.target()).toBeNull();
    document.body.innerHTML = '<section data-testid="pf-conformance"><h3>Conformance run</h3></section>';
    expect(pf.target()).not.toBeNull();
    host.dispose();
  });

  it('the first Learn bubble returns to its own topic when Back needs it, without an unnecessary click', async () => {
    const host = createHost();
    const steps = buildSteps({ captions: {}, host });
    const intro = steps.find((s) => s.key === 'learn_intro');
    document.body.innerHTML = '<button id="learn-tab-what" aria-selected="false">What CIMD is</button>';
    const tab = document.getElementById('learn-tab-what');
    const clicked = vi.fn();
    tab.addEventListener('click', () => { clicked(); tab.setAttribute('aria-selected', 'true'); });
    await intro.before();
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(tab.getAttribute('aria-selected')).toBe('true');
    await intro.before();
    expect(clicked).toHaveBeenCalledTimes(1);
    host.dispose();
  });

  it('the Learn math bubble selects the second topic through the page tab only when needed', async () => {
    const host = createHost();
    const steps = buildSteps({ captions: {}, host });
    const math = steps.find((s) => s.key === 'learn_math');
    const clicked = vi.fn();
    document.body.innerHTML = '<button id="learn-tab-problem" aria-selected="false">Registration problem</button>';
    const tab = document.getElementById('learn-tab-problem');
    tab.addEventListener('click', () => { clicked(); tab.setAttribute('aria-selected', 'true'); });
    await math.before();
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(tab.getAttribute('aria-selected')).toBe('true');
    await math.before();
    expect(clicked).toHaveBeenCalledTimes(1);
    host.dispose();
  });

  it('the liveMode before-switch clicks Live only when Mock is selected', async () => {
    const host = createHost();
    const steps = buildSteps({ captions: {}, host });
    const h2prompt = steps.find((s) => s.key === 'h2_prompt');
    document.body.innerHTML = '<div role="group" aria-label="Mode for this tab"><button aria-pressed="true">Mock</button><button aria-pressed="false">Live (local engine)</button></div>';
    const buttons = [...document.querySelectorAll('[role=group] button')];
    buttons[1].addEventListener('click', () => buttons[1].setAttribute('aria-pressed', 'true'));
    await h2prompt.before();
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
    await h2prompt.before();   // already live: no second click needed, no throw
    host.dispose();
  });
});

describe('Learn tabs with the real App and Story engine', () => {
  const storyAt = async (story, key) => {
    await waitFor(() => expect(story.state()).toMatchObject({ active: true, status: 'showing', key }));
  };
  const selectedTopic = (name) => waitFor(() => expect(screen.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true'));

  it('advances, goes Back, replays and restarts through the real nested tabs and bubble targets', async () => {
    const user = userEvent.setup();
    sessionStorage.setItem('cimd-mode-seen-mock', '1');
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 80, top: 160, right: 620, bottom: 440, width: 540, height: 280, x: 80, y: 160 });
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/info') return { ok: true, status: 200, json: async () => ({ source: 'mock', realAvailable: false }) };
      if (url === '/api/auth/real/config') return { ok: true, status: 200, json: async () => ({ available: false }) };
      if (url === '/api/config') return { ok: true, status: 200, json: async () => ({ customer: { name: 'CIMD Lab' } }) };
      if (url === '/api/gateway-sim/info') return { ok: true, status: 200, json: async () => ({ schema: 'cimd-gateway-sim/1', banner: BANNER_TEXT, slide: SLIDE, tags: TAGS, claims: CLAIMS, notStated: NOT_STATED, why: WHY, defaults: DEFAULTS, limits: LIMITS, documents: DOCUMENTS, failurePolicies: FAILURE_POLICIES, metadataTags: METADATA_TAGS }) };
      if (url === '/api/gateway-sim/mock') return { ok: true, status: 200, json: async () => MOCK_TABLE };
      return { ok: true, status: 200, json: async () => ({}) };
    }));
    const { unmount } = render(<App />);
    await user.click(screen.getByRole('link', { name: 'Learn' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Sources' })).toBeInTheDocument());
    await user.click(screen.getByRole('link', { name: 'CIMD on the MCP gateway' }));
    const caps = await fetchStory();
    const host = createHost({ settleMs: 0 });
    const overlay = createOverlay();
    const story = createStory({ steps: buildSteps({ captions: caps, host }), captions: caps, overlay, host });
    try {
      // Start while the lesson is not mounted: the engine returns through the page's real top-level tabs.
      await act(async () => { await story.start(); });
      await storyAt(story, 'h2_note');
      await act(async () => { await story.next(); });
      await storyAt(story, 'opening');
      await act(async () => { await story.next(); });
      await storyAt(story, 'learn_intro');
      await selectedTopic('What CIMD is');
      expect(document.querySelector('.story-bub h3')).toHaveTextContent(caps.steps.learn_intro.title);

      await act(async () => { await story.next(); });
      await storyAt(story, 'learn_math');
      await selectedTopic('Registration problem');
      expect(screen.getByTestId('registration-math')).toBeInTheDocument();
      // The shared overlay clamps to real geometry; this test supplies visible element rects at its outer level.
      expect(document.querySelector('.story-hl')).not.toBeNull();
      expect(document.querySelector('.story-bub h3')).toHaveTextContent(caps.steps.learn_math.title);
      expect(document.querySelector('.view h2[data-n="1"]')).toBeNull();

      await act(async () => { await story.back(); });
      await storyAt(story, 'learn_intro');
      await selectedTopic('What CIMD is');
      expect(screen.queryByTestId('registration-math')).not.toBeInTheDocument();
      await act(async () => { await story.next(); });
      await storyAt(story, 'learn_math');
      await selectedTopic('Registration problem');

      // Restart with the second topic still selected: the first bubble must restore its own target.
      await act(async () => { await story.start(); });
      await storyAt(story, 'h2_note');
      await act(async () => { await story.next(); });
      await storyAt(story, 'opening');
      await act(async () => { await story.next(); });
      await storyAt(story, 'learn_intro');
      await selectedTopic('What CIMD is');
      expect(screen.queryByTestId('registration-math')).not.toBeInTheDocument();

      await act(async () => { await story.exit(); story.destroy(); host.dispose(); overlay.destroy(); });
    } finally {
      await act(async () => { await story.exit(); story.destroy(); host.dispose(); overlay.destroy(); });
      unmount();
      vi.unstubAllGlobals();
    }
  }, 30000);
});

describe('StoryRoot in the page', () => {
  it('fetches /api/story, starts, and Exit tears the overlay down', async () => {
    const caps = await fetchStory();
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/story') return { ok: true, status: 200, json: async () => ({ ...caps, sourceSha256: 'x'.repeat(64) }) };
      return { ok: false, status: 404, json: async () => ({}) };
    }));
    const onExit = vi.fn();
    render(<StoryRoot onExit={onExit} />);
    await screen.findByTestId('story-bar');
    expect(document.querySelector('.story-bar')).not.toBeNull();
    // Esc exits to Demo: the engine ends and nothing is left behind
    const bar = document.querySelector('.story-bar');
    act(() => { bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    await waitFor(() => expect(onExit).toHaveBeenCalled());
  });
});
