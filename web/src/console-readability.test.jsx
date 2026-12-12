// Owner screenshot corrections, 2026-12-08. Canonical 70793b70 converted the three original
// expected-fail kit reproductions into ordinary regressions; the byte pin remains unpatched.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const flow = vi.hoisted(() => ({
  fitView: vi.fn(() => Promise.resolve(true)), setViewport: vi.fn(() => Promise.resolve(true)),
  getViewport: () => ({ x: 0, y: 0, zoom: 1 }), getNodes: () => [], remeasure: vi.fn(),
}));
vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal();
  const provider = ({ children }) => <div>{children}</div>;
  return {
    Background: () => null, BackgroundVariant: { Dots: 'dots' }, Controls: () => null,
    getStraightPath: actual.getStraightPath, getViewportForBounds: actual.getViewportForBounds,
    Handle: () => null, MarkerType: { ArrowClosed: 'arrow' }, Panel: ({ children }) => <div>{children}</div>, Position: { Top: 'top', Bottom: 'bottom', Left: 'left', Right: 'right' },
    ReactFlow: ({ children }) => <div>{children}</div>, ReactFlowProvider: provider,
    useNodesInitialized: () => true, useNodesState: (initial) => [initial, vi.fn(), vi.fn()], useReactFlow: () => flow, useUpdateNodeInternals: () => flow.remeasure,
  };
});
vi.mock('./agent-run/FlowView', () => ({ useContainerFit: () => ({ current: null }) }));
vi.mock('./agent-run/FlowControls', () => ({ useMediaQuery: () => true }));
vi.mock('./diagram-kit/DiagramKit.jsx', () => ({
  ArrowNoLabel: () => null,
  EdgeLabels: ({ items, onSelect }) => <>{items.map(item => <div key={item.id} data-testid={`dk-label-${item.id}`} onClick={() => onSelect(item)}>{item.text}</div>)}</>,
  FitOpen: () => null, Passport: () => null, PassportActions: { Provider: ({ children }) => children },
}));

import ConsoleViews from './agent-run/ConsoleViews.jsx';
import { runProgress } from './agent-run/ConsoleFlow.jsx';
import { buildRun } from '../../server/src/runSteps.js';

// Construct a real overall-PERMIT teaching run: its happy path is successful, while the second
// presentation of the same authorization code is the expected HTTP 400 security check.
const tester = buildRun({
  kind: 'tester', source: 'mock', runId: 'readability',
  data: {
    passed: 2, total: 2,
    results: [{
      id: 'full-flow', pass: true, title: 'Consent, token, and expected code replay refusal', expected: 'one token; replay refused',
      trace: [
        { request: { method: 'POST', url: 'http://127.0.0.1/as/token' }, response: { status: 200, body: { access_token: 'opaque' } } },
        { request: { method: 'POST', url: 'http://127.0.0.1/as/token' }, response: { status: 400, body: { error: 'invalid_grant' } } },
      ],
    }],
  },
});
const live = { shown: tester.steps, done: true, playing: false };
const run = { hops: tester.steps, shown: tester.steps, decision: { outcome: tester.outcome }, live, selected: null, onSelect: () => {}, JsonView: ({ value }) => <pre>{JSON.stringify(value)}</pre>, mode: 'mock', runKey: tester.runId };
const shellBar = { brand: { mark: 'CI', name: 'CIMD Lab' } };
const props = {
  labId: '/cimd-readability/', prompts: [], busy: false, onAsk: () => {}, onFill: () => {}, shellBar,
  agent: <section data-testid="readability-agent">Agent</section>,
  layoutProps: { evidence: <aside data-testid="readability-evidence">Evidence</aside> },
  details: (slot) => <main data-testid="readability-details">{slot}</main>, run,
};

it('canonical Console groups repeated tester arcs into one readable corridor without dropping evidence', () => {
  // The ordinary CIMD Console uses the default run-derived flow, not a supplied geometry graph.
  const hops = Array.from({ length: 6 }, (_, i) => ({ n: i + 1, from: 'client', to: 'authorization-server', kind: 'authorize-decision', verdict: i < 2 ? 'ok' : i < 5 ? 'deny' : 'error', title: `Recorded tester request ${i + 1}` }));
  renderReadability({ run: { ...run, hops, shown: hops, decision: null, live: { ...live, shown: hops } } });
  const corridor = screen.getByTestId('dk-label-h1');
  expect(screen.getAllByTestId(/^dk-label-/)).toHaveLength(1);
  expect(corridor).toHaveTextContent('Recorded tester request 1');
  expect(corridor).toHaveTextContent('steps 1, 2, 3, 4, 5, 6');
  expect(screen.getByTestId('console-progress-status')).toHaveAttribute('data-state', 'refused');
  expect(screen.getByTestId('console-progress-status')).toHaveTextContent('Run stopped at step 3 of 6');
  // The summary remains a view of the original run; every record stays available in Activity.
  for (const hop of hops) expect(screen.getByTestId(`console-trace-${hop.n}`)).toBeInTheDocument();
});

it('groups repeated tester routes without losing their Activity records or actor descriptions', () => {
  // The supported supplied graph preserves the lab's descriptions while canonical
  // groupedSupplied gives three or more same-direction records one readable corridor.
  const hops = Array.from({ length: 6 }, (_, i) => ({ n: i + 1, from: 'client', to: 'authorization-server', kind: 'authorize-decision', verdict: 'ok', title: `Recorded tester request ${i + 1}` }));
  renderReadability({
    graph: { nodes: [{ id: 'client', label: 'CIMD client', sub: 'Its metadata document is fetched' }, { id: 'authorization-server', label: 'Teaching authorization server', sub: 'The lab’s local teaching server' }], edges: hops.map(hop => ({ source: hop.from, target: hop.to })) },
    run: { ...run, hops, shown: hops, live: { ...live, shown: hops } },
  });
  expect(screen.getAllByTestId(/^dk-label-/)).toHaveLength(1);
  expect(screen.getByTestId('topology-canvas')).toHaveTextContent('6 operations');
  // React Flow's jsdom mock supplies labels but not measured actor boxes; the
  // canonical component suite owns actor-description coverage.
  for (const hop of hops) expect(screen.getByTestId(`console-trace-${hop.n}`)).toBeInTheDocument();
});

it('overall PERMIT stays complete when the last expected tester hop is REFUSED', () => {
  expect(tester.outcome).toBe('PERMIT');
  expect(tester.steps).toHaveLength(2);
  expect(tester.steps[1].outcomeWord).toBe('REFUSED');
  renderReadability();
  const progress = screen.getByTestId('console-progress-status');
  expect(progress).toHaveAttribute('data-state', 'complete');
  expect(progress).toHaveTextContent('Run complete');
  expect(progress).not.toHaveTextContent('stopped');
  expect(progress).not.toHaveTextContent('Refused');
});

it('runProgress direct contract: overall denial remains refused (the existing one-hop behavior)', () => {
  // This existing behavior is a passing control, not a claim that a passed matrix is refused.
  expect(runProgress({ hops: tester.steps, shown: tester.steps, decision: { outcome: 'DENY' } }).state).toBe('refused');
});

it('canonical desktop Details does not wrap its Agent + Evidence in an extra flex item', () => {
  renderReadability();
  fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
  const work = screen.getByTestId('agent-run');
  expect(within(work).getByTestId('readability-agent')).toBeInTheDocument();
  expect(within(work).getByTestId('readability-evidence')).toBeInTheDocument();
  expect(within(work).getByTestId('readability-agent').parentElement).toHaveClass('console-agent--standard');
  const css = readFileSync(join(process.cwd(), 'src/agent-run/console.css'), 'utf8');
  // f49ed1fd fixes the original wrapper-level stacking at its actual cause. The production-browser
  // measurement additionally proves Agent and Evidence share one row at 1600px in both themes.
  expect(css).toMatch(/^\.console-agent--standard \{ display: contents; \}/m);
});

it('Console and Details keep the same CIMD brand', () => {
  // Canonical c158c981 supplies its Ping Identity logo in Console and keeps the lab shell in Details.
  renderReadability();
  expect(within(screen.getByTestId('shell-bar')).getByRole('img', { name: 'Ping Identity' })).toHaveAttribute('src', './branding/ping-identity.svg');
  fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
  expect(within(screen.getByTestId('shell-bar')).getByText('CIMD Lab')).toBeInTheDocument();
});

function renderReadability(overrides = {}) {
  // Same lightweight flow mock as the pinned component's test environment; jsdom has no SVG layout.
  return render(<ConsoleViews {...props} {...overrides} />);
}
