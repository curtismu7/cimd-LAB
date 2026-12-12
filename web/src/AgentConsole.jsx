import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AIRLINE } from './brand/airlineBrand.js';
import ConsoleViews from './agent-run/ConsoleViews.jsx';
import AgentColumn from './agent-run/AgentColumn.jsx';
import EvidenceColumn from './agent-run/EvidenceColumn.jsx';
import JsonView from './evidence/JsonView.jsx';
import { api } from './api.js';
import { visible } from './safeText';

export const LAB_ID = '/cimd-lab/';
// Pre-run illustration only: named actors, no hop, request, response, token or claimed outcome.
const GUIDE_FLOW = Object.freeze({
  nodes: [
    { id: 'page', label: 'Your request', group: 'Choose a preset or type' },
    { id: 'lab', label: 'CIMD scripted guide', group: 'Bounded local guide' },
    { id: 'gateway', label: 'Named lab workflow', group: 'Runs only when requested' },
  ],
  edges: [],
});

export const GUIDE_PROMPTS = [
  { id: 'pf', text: 'PingFederate setup and workflow' },
  { id: 'tester', text: 'Run the teaching-server tester' },
  { id: 'gateway', text: 'Simulate CIMD gateway registration' },
  { id: 'probe', text: 'Run a PingFederate CIMD probe' },
  { id: 'what', text: 'What is CIMD?' },
  { id: 'compare', text: 'Compare CIMD with dynamic client registration' },
];

// Existing integration tests and assistive-technology landmarks retain their
// names even though the shared Console owns the UI. These are not a second chat.
const actorFor = (result) => result.observation?.kind === 'probe' ? 'PingFederate' : result.observation?.kind === 'h2' ? 'Local gateway simulation' : 'CIMD lab';
export function guideStatus({ busy, turn, source }) {
  if (busy) return 'running';
  if (turn?.failed) return 'failed';
  // Returned run outcome wins: a failed tester expectation is not a gateway refusal.
  if (turn?.run?.ok === false) return turn.observation?.kind === 'h2' || turn.run.detail === 'rejected' ? 'refused' : 'failed';
  if (turn) return 'done';
  return source ? 'ready' : 'loading';
}

// CIMD's guide returns its own steps, not the policy/token/call chain of a general MCP agent.
// Preserve their exact words and status, and never infer permission, a token or an API call.
export function guideDecision(turn) {
  if (!turn || turn.working) return null;
  // A completed tester records its expected denied hop and still passes overall.
  if (!turn.failed && turn.observation?.kind !== 'h2' && turn.run?.ok !== false) {
    if (turn.observation?.kind === 'probe' && turn.run?.detail !== 'accepted') return { outcome: 'DENY', text: 'The probe did not complete successfully.' };
    return { outcome: 'PERMIT', text: 'The local guide completed. Each step retains its own recorded result.' };
  }
  if (guideStatus({ turn }) === 'refused') return { outcome: 'DENY', text: 'The lab refused this run.' };
  return { outcome: 'FAILED', text: 'The local guide or tester did not complete successfully.' };
}

// Repeated generic checks share geometry, not evidence. Each supplied route is
// matched to its real returned record and grouped by the immutable supplier.
export function guideGraph(result) {
  if (result?.observation?.kind !== 'tester') return GUIDE_FLOW;
  const hops = guideHops(result);
  if (!hops.length) return GUIDE_FLOW;
  return {
    nodes: [
      ...GUIDE_FLOW.nodes,
      { id: 'CIMD lab', label: 'CIMD lab', group: 'Runs the loopback tests', sub: ['Runs the loopback tests', 'Returns a result for each named check'] },
    ],
    edges: hops.map(hop => ({ id: `h${hop.n}`, source: hop.from, target: hop.to, label: 'Lab checks' })),
  };
}

export function guideHops(result) {
  const tester = result?.observation?.kind === 'tester';
  return (Array.isArray(result?.steps) ? result.steps : []).filter(step => step && typeof step === 'object').map((step, index) => ({
    n: index + 1,
    from: 'page',
    to: actorFor(result),
    title: visible(step.title ?? 'Local guide step'),
    label: visible(step.label ?? 'local guide'),
    detail: visible(step.detail ?? ''),
    note: step.detail ? visible(step.detail) : undefined,
    kind: 'local-guide',
    verdict: step.ok === true ? tester && step.expectedRefusal === true ? 'deny' : 'ok' : step.ok === false ? ['h2', 'probe'].includes(result.observation?.kind) ? 'deny' : 'error' : step.verdict === 'rejected' && result.observation?.kind === 'probe' ? 'deny' : 'info',
    // The tester uses the authored Lab checks routes; other guides retain the
    // idle named actors without fabricating request evidence.
    ...(tester ? { from: 'lab', to: 'CIMD lab' } : {}),
    ...(tester && step.ok === true && step.expectedRefusal === true ? { decision: { outcome: 'deny', reasons: ['Expected refusal matched the returned lab response.'] } } : {}),
    source: step.source === 'real' ? 'real' : step.source === 'mock' ? 'mock' : 'lab',
    ...(step.response && typeof step.response === 'object' ? { response: step.response } : {}),
    // An unconfigured probe's hold is a record of that unavailable configuration, never approval to continue.
    ...(typeof step.label === 'string' && /hold/i.test(step.label) ? { obligation: 'Hold: no action is complete. Use the linked lab tab to configure or explicitly retry.' } : {}),
  }));
}

function TurnActions({ turn, onNavigate, onObserve }) {
  if (!turn) return null;
  const destination = turn.destination;
  return <>
    {destination && <button type="button" data-testid="chat-destination" onClick={() => onNavigate?.(destination)}>{destination === 'pf' ? 'Open PingFederate as server' : destination === 'lab' ? 'Open Lab as server' : 'Open gateway simulation'}</button>}
    {turn.observation?.kind && turn.observation.runId && <p className="hint">Observability: this chat used the existing <strong>{visible(turn.observation.kind)}</strong> endpoint. <button type="button" onClick={() => onObserve?.(turn.observation)} data-testid="chat-observe">View the record for run {visible(turn.observation.runId)}</button>.</p>}
  </>;
}

export default function AgentConsole({ source, resetKey, onNavigate, onObserve, resetMessage = '', onViewChange, agentSlotRef = null, agentLocation = 'console', hideAgent = false }) {
  const [turns, setTurns] = useState([]);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  // The composer stays controlled across conversation and mode transitions.
  // Unknown initial mode is not Mock: wait for /api/info before enabling a local request.
  const [guideEnabled, setGuideEnabled] = useState(source === 'mock' || source === 'lab');
  const [selected, setSelected] = useState(null);
  const generation = useRef(0);
  const abort = useRef(null);
  const pending = useRef(false);
  const history = useRef([]);
  const lastMessage = useRef('');
  const current = turns.at(-1);
  const hops = guideHops(current);
  const runKey = current?.id ?? '';
  // Data is already complete when the server returns it. Details views can select/replay it later.
  const live = { shown: hops, revealed: hops.length, total: hops.length, last: hops.at(-1), done: true, playing: false, held: false };
  const clear = useCallback(() => {
    generation.current += 1;
    abort.current?.abort();
    pending.current = false;
    setTurns([]);
    setBusy(false);
    setSelected(null);
    setDraft('');
    // Do not remount the controlled composer while an ordinary mode sync is in flight.
    history.current = [];
  }, []);
  useEffect(() => { clear(); setGuideEnabled(source === 'mock' || source === 'lab'); }, [clear, resetKey, source]);
  useEffect(() => () => abort.current?.abort(), []);

  const request = async (raw) => {
    const message = String(raw ?? '').trim();
    if (!message || pending.current || !guideEnabled) return;
    const gen = generation.current;
    const id = globalThis.crypto?.randomUUID?.() || `guide-${Date.now()}`;
    history.current.push(message);
    lastMessage.current = message;
    setBusy(true);
    setSelected(null);
    pending.current = true;
    const controller = new AbortController();
    abort.current = controller;
    const optimistic = { id, you: message, working: true, steps: [] };
    setTurns(old => [...old, optimistic]);
    try {
      const result = await api.chat(message, [], controller.signal, true);
      if (gen !== generation.current) return;
      const data = result.data ?? {};
      const reply = result.ok ? data.reply : result.data?.message || 'The lab did not answer. No action is claimed; retry or use another tab.';
      if (typeof reply !== 'string') throw new Error('incomplete chat response');
      const complete = { ...optimistic, working: false, text: visible(reply), failed: !result.ok, steps: data.steps ?? [], destination: data.destination ?? result.data?.destination ?? null, observation: data.observation ?? result.data?.observation ?? null, run: result.ok ? data.run ?? null : { ok: false, headline: result.data?.error ?? 'local guide', detail: reply } };
      setTurns(old => old.map(turn => turn.id === id ? complete : turn));
    } catch {
      if (gen === generation.current) setTurns(old => old.map(turn => turn.id === id ? { ...optimistic, working: false, failed: true, text: 'The lab returned an incomplete response. No action is claimed; retry or use an existing tab.', steps: [], run: { ok: false } } : turn));
    } finally {
      if (gen === generation.current) {
        pending.current = false;
        setBusy(false);
        // A preset remains visible while its one request starts. Do not erase a newer edit or a Reset.
        setDraft(value => value === message ? '' : value);
      }
    }
  };
  // Publish synchronously, then use the existing deduped request exactly once; no delayed resend.
  // Retry explicitly restores the failed request, then still requires another Send.
  const ask = useCallback((message) => {
    flushSync(() => setDraft(message));
    void request(message);
  }, [guideEnabled]);
  const panel = <>
    {source && !guideEnabled && <p className="hint" data-testid="chat-real-fallback">Real chat is unavailable: no model credential (CIMD_ANTHROPIC_API_KEY) is configured in this lab. Use the local guide for lab workflows, or PingFederate as server for Real sign-in. <button type="button" onClick={() => setGuideEnabled(true)}>Use local lab guide</button></p>}
    <p className="hint" data-testid="chat-note" data-mode={source ?? 'loading'}>{source ? 'Bounded local lab guide · no optional LLM.' : 'Checking the lab mode before enabling local-guide requests.'}</p>
    {current?.failed && <p className="notice" role="alert"><span className="notice__body">{current.text} <button type="button" data-testid="chat-retry" onClick={() => { const prompt = lastMessage.current; clear(); setDraft(prompt); }}>Retry the last request</button></span></p>}
    <span className="sr-only" data-testid="chat-busy">{busy ? 'Working on it…' : ''}</span>
    <p className="hint">This is a bounded scripted lab guide, not a general-purpose assistant. Never enter credentials or secrets. Lab decisions here describe its own results, not an authorization PERMIT.</p>
    <TurnActions turn={current} onNavigate={onNavigate} onObserve={onObserve} />
    <p className="sr-only" role="status" aria-live="polite">{resetMessage}</p>
  </>;
  const agent = <AgentColumn
    agent={{ initials: 'CG', name: 'CIMD lab guide', actingFor: 'you' }}
    status={guideStatus({ busy, turn: current, source })}
    starter={{ title: 'What would you like to run?', blurb: 'Run the teaching server or local gateway simulation, inspect an explicit PingFederate probe, or learn about CIMD. The existing tabs keep the full controls and documents.' }}
    turns={turns.map(turn => ({ ...turn, steps: turn.id === current?.id ? hops : guideHops(turn) }))}
    scrollKey={`${turns.length}-${current?.text || ''}`}
    picker={{ heading: 'Try one', label: 'What to type', groups: [{ label: 'Runs and explanations here', items: GUIDE_PROMPTS.map(prompt => ({ ...prompt, onPick: () => ask(prompt.text) })) }] }}
    // Reset clears the controlled draft in place; keep the same mounted composer.
    panel={panel}
    composer={{ kind: 'chat', value: draft, onChange: setDraft, onSubmit: () => { request(draft); setDraft(''); }, running: busy || !guideEnabled, maxLength: 2000, placeholder: 'Ask in words — for example a run, a fault, a check', history: history.current }}
  />;
  const evidence = <EvidenceColumn hops={hops} shown={hops} selected={selected} onSelect={setSelected} onCloseDetail={() => setSelected(null)}
    decision={null} started={Boolean(current?.id)} runKey={runKey} working={busy} JsonView={JsonView} real={false} labId={LAB_ID}
    defaultView="tokens" views={['sequence', 'reel', 'topology', 'tokens', 'flow']}
    starterCast={[{ id: 'page', label: 'Your request' }, { id: 'lab', label: 'CIMD scripted guide' }, { id: 'gateway', label: 'Lab or explicitly probed PingFederate' }]}
    lead={<p className="hint">Guide results, labelled by their returned source. An empty or local run has no verdict. Only steps actually returned by CIMD appear.</p>}
    hint="Pick a returned step to see its detail. No API request or token is invented for local instructions." />;
  const intro = {
    title: 'CIMD Agent Console',
    summary: <>Work with the scripted CIMD guide and inspect each returned step.<span data-testid="chat-intro">The Stories tab retells this lab for {AIRLINE.name}, alongside its travel, banking and healthcare packs.</span></>,
    steps: [
      { label: 'Choose a guide request', text: 'Pick a preset to fill and send the existing bounded guide, or type a request and press Send.' },
      { label: 'Run only the named guide', text: 'The teaching tester and local gateway remain in this lab; a PingFederate probe still requires its own configuration and confirmation.' },
      { label: 'Inspect the returned steps', text: 'Activity and Details show only the guide’s reply and returned records, including a refusal or configuration hold.' },
      { label: 'Continue the same guide', text: 'Show details, open an existing workflow or return here without losing the conversation. Real sign-in stays in the header.' },
    ],
    apis: [
      { term: 'Direction 1: PingFederate as server', description: 'The existing explicit authorize probe returns PingFederate’s verdict, not a completed sign-in or token exchange.', example: 'GET https://pf.example/.well-known/oauth-authorization-server\nGET https://pf.example/as/authorize?response_type=code&client_id=https://client.example/oauth/metadata.json' },
      { term: 'Direction 2: the lab as server', description: 'The existing loopback tester fetches the metadata document you name and tests the teaching server. These example hosts are illustrations, not requests made on load.', example: 'GET https://client.example/oauth/metadata.json\nGET https://lab.example/as/authorize?response_type=code&client_id=https://client.example/oauth/metadata.json' },
      { term: 'CIMD on the MCP gateway', description: 'A local simulation, not a connection to the Ping MCP gateway. Its exact run and returned registration/refusal appear here.', example: 'GET https://gateway.example/.well-known/oauth-authorization-server\nGET https://client.example/oauth/metadata.json' },
    ],
    step: hop => hop.detail || hop.label,
  };
  return <ConsoleViews agentSlotRef={agentSlotRef} agentLocation={agentLocation} hideAgent={hideAgent} labId={LAB_ID} prompts={GUIDE_PROMPTS} usedPrompts={history.current} busy={busy} promptsEnabled={guideEnabled} onAsk={ask} externalHeader onViewChange={onViewChange} agent={agent}
    layoutProps={{ evidence, labId: LAB_ID, onStartOver: clear }} graph={!hops.length || current?.observation?.kind === 'tester' ? guideGraph(current) : undefined} run={{ hops, shown: hops, live, selected, onSelect: setSelected, runKey, JsonView, mode: source ?? 'mock', decision: guideDecision(current) }} intro={intro}
    details={(slot) => <main className="ca-page" aria-label="Agent and evidence details"><h1 className="sr-only">CIMD Agent + Evidence</h1>{slot}</main>} />;
}
