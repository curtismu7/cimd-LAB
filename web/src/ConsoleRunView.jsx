import { useEffect, useRef, useState } from 'react';
import ConsoleViews, { nextConsoleStep } from './agent-run/ConsoleViews.jsx';
import { useMediaQuery } from './agent-run/FlowControls.jsx';
import AgentColumn from './agent-run/AgentColumn.jsx';
import { nowOf } from './agent-run/nowLine.js';
import JsonView from './components/JsonPane.jsx';
import { CHAT_NOTE, STARTERS } from './views/AgentChatView.jsx';
import { DetailsConsole, RunEvidence } from './views/RunDetailsView.jsx';
import { guideSteps } from './views/guideSteps.js';

const PROMPTS = [
  ...STARTERS.map((text, i) => ({ id: `cimd-${i}`, text, category: i < 4 ? 'Run in this lab' : 'Learn about CIMD' })),
  { id: 'cimd-refusal', text: 'Simulate CIMD gateway registration refusal', category: 'Try a case that stops' },
];
const CONSOLE_ACTORS = {
  tester: [
    { id: 'client', label: 'CIMD client', sub: 'Its metadata document is fetched' },
    { id: 'authorization-server', label: 'Teaching authorization server', sub: 'The lab’s local teaching server' },
  ],
  'pf-probe': [
    { id: 'client', label: 'CIMD client', sub: 'Its metadata document is fetched' },
    { id: 'idp', label: 'PingFederate', sub: 'The explicitly probed server' },
  ],
  'local-guide': [
    { id: 'page', label: 'Your request', sub: 'A returned local guide record' },
    { id: 'lab', label: 'CIMD scripted guide', sub: 'Bounded local guide' },
    { id: 'gateway', label: 'Local gateway simulation', sub: 'No live gateway call' },
    { id: 'idp', label: 'PingFederate', sub: 'The explicitly probed server' },
  ],
};

export const CONSOLE_INTRO = {
  title: 'CIMD · Client identity without secrets',
  summary: 'Run a local example or explicitly probe PingFederate; inspect only the recorded response.',
  steps: [
    { label: 'Choose an example', text: 'Presets send at once; typed text waits for Send.' },
    { label: 'Choose a route', text: 'Ask, test, simulate, or probe.' },
    { label: 'Keep evidence honest', text: 'Only responses become evidence. The gateway is simulated.' },
    { label: 'Inspect the run', text: 'Show details opens the same Decision and evidence.' },
  ],
  apis: [
    { term: 'Client ID Metadata Document', description: 'The client publishes HTTPS JSON whose URL is its client_id. CIMD is an Internet-Draft, not an RFC.', example: 'GET https://client.dev/oauth/metadata.json' },
    { term: 'Teaching authorization server', description: 'The local tester checks consent, code and opaque-token responses; it is not a product.', example: 'http://127.0.0.1/as/authorize' },
    { term: 'Explicit PingFederate probe', description: 'The companion asks the existing route for its fixed client.dev probe. Unreachable and unclear responses remain honest.', example: 'PingFederate base URL from the lab’s own configuration' },
  ],
  step: (hop) => hop.kind === 'gateway-check' ? 'Local simulation: this recorded check does not contact a gateway.' : undefined,
};

// One host, shared State and one run controller. ConsoleViews itself owns Console ↔ Show details.
export default function ConsoleRunView({ chat, run, shellBar, onSend, onShowDetails, onOpenChat, onReset, resetKey, destination, onDestinationChange, onViewChange, agentSlotRef, onObserve, onNavigate, resetMessage = '' }) {
  const [draft, setDraft] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);
  const phone = useMediaQuery('(max-width: 600px)');
  const latest = chat.turns.at(-1);
  const { active: engineActive, live: engineLive } = run;
  const localActive = latest && !latest.working && guideSteps(latest).length ? { ...latest, turn: latest, turnId: latest.id, outcome: latest.run?.details?.outcome ?? (latest.run?.ok === false ? latest.observation?.kind === 'h2' || latest.run.detail === 'rejected' ? 'DENY' : 'ERROR' : undefined), kind: latest.observation?.kind === 'tester' ? 'tester' : 'local-guide', steps: guideSteps(latest), runId: latest.run?.details?.runId ?? `local-${latest.id}` } : null;
  const active = engineActive?.steps?.length || !localActive ? engineActive : localActive;
  const live = active === engineActive ? engineLive : { shown: active?.steps ?? [], total: active?.steps.length ?? 0, revealed: active?.steps.length ?? 0, last: active?.steps?.at(-1), done: true, playing: false, held: false };
  const hops = active?.steps ?? [];
  const turns = chat.turns.map(turn => ({ id: turn.id, you: turn.message, text: turn.reply, working: turn.working, who: turn.run?.headline, outcome: turn.run?.details?.outcome ?? (turn.run?.ok === false ? turn.observation?.kind === 'h2' || turn.run.detail === 'rejected' ? 'DENY' : 'ERROR' : undefined), steps: turn.id === active?.turnId ? live.shown : turn.run?.details?.steps ?? (turn.id === latest?.id ? active?.steps : guideSteps(turn)), extra: <div className="chat-local-evidence" data-testid="chat-evidence" aria-label={`Evidence for: ${turn.message}`}>
    {turn.destination && <button type="button" data-testid="chat-destination" onClick={() => onNavigate?.(turn.destination)}>{turn.destination === 'pf' ? 'Open PingFederate as server' : turn.destination === 'lab' ? 'Open Lab as server' : 'Open gateway simulation'}</button>}
    {!turn.working && turn.run?.details && <button type="button" data-testid="chat-details" onClick={() => onShowDetails?.(turn)}>Show details</button>}
    {turn.observation?.kind && turn.observation.runId && <p className="hint">Observability: this chat used the existing <strong>{String(turn.observation.kind)}</strong> endpoint. <button type="button" data-testid="chat-observe" onClick={() => onObserve?.(turn.observation)}>View the record for run {String(turn.observation.runId)}</button>.</p>}
  </div> }));
  const step = nextConsoleStep({ hops, live });
  const pendingMessage = useRef(null); // the kit re-renders its picker disabled after this event; also close that event's duplicate gap
  useEffect(() => { if (!chat.turns.length) pendingMessage.current = null; }, [chat.turns.length]);
  const send = async (message) => {
    if (pendingMessage.current) return null;
    const prompt = String(message).trim();
    pendingMessage.current = prompt;
    try {
      // The submitted draft is consumed at once; failure text remains in that turn's Retry action.
      setDraft(current => current.trim() === prompt ? '' : current);
      const answer = await onSend(prompt);
      return answer;
    } finally {
      pendingMessage.current = null;
    }
  };
  const fillAndSend = (text) => {
    if (pendingMessage.current || chat.busy || !chat.guideEnabled) return;
    // FlushSync is owned by the pinned Console preset button, not this picker; fill synchronously here.
    setDraft(text);
    void send(text);
  };
  const destinations = useRef(null);
  // The App finds the one kit-owned host in its own layout lifecycle. No ref-callback
  // state updates, MutationObserver or second agent tree are needed in this adapter.

  const suppliedNodes = CONSOLE_ACTORS[active?.kind];
  const actorDescriptions = new Map((suppliedNodes ?? []).map(node => [node.id, node]));
  const graph = suppliedNodes ? {
    nodes: [...new Set(hops.flatMap(hop => [hop.from, hop.to]).filter(Boolean))].map(id => actorDescriptions.get(id) ?? { id }),
    edges: hops.filter(hop => hop.from !== hop.to && hop.verdict !== 'skip').map(hop => ({ source: hop.from, target: hop.to })),
  } : undefined;
  const now = nowOf(live);
  // An expected refused test case remains refused on its own hop, not a stopped overall run.
  const agentNow = now?.state === 'stopped' && active?.outcome === 'PERMIT' && live.done
    ? { ...now, state: 'done', word: 'Done', text: 'Complete; expected refusals stay on their hops', announce: 'Done: overall run complete; expected individual refusals remain visible' }
    : now;
  useEffect(() => { setDraft(''); }, [resetKey, chat.source]);
  // AgentSlot reports the attached host. The App moves that same node into
  // Stories/Talk track's companion column without a second chat owner.
  // The App's external links command the kit-owned destination switch in the lifted header.
  useEffect(() => {
    const root = destinations.current?.closest('.app') ?? destinations.current;
    const current = destinations.current?.querySelector('.ca-view')?.dataset.caView;
    if (['console', 'details'].includes(destination) && current && current !== destination) {
      // Clicking the hidden desktop control closes the phone sheet before Reset.
      const sheet = root?.querySelector('[data-testid="menu-sheet"]');
      root?.querySelector(sheet ? '[data-testid="extra-view-switch-sheet"]' : '[data-testid="extra-view-switch"]')?.click();
    }
  }, [destination]);
  // The local App tab follows the kit's destination buttons in the external shell.
  useEffect(() => {
    const root = destinations.current?.closest('.app') ?? destinations.current;
    const follow = (event) => {
      const button = event.target.closest?.('[data-testid="extra-view-switch"], [data-testid="extra-view-switch-sheet"]');
      if (button) onDestinationChange?.(button.textContent === 'Show details' ? 'details' : 'console');
    };
    root?.addEventListener('click', follow, true);
    return () => root?.removeEventListener('click', follow, true);
  }, [onDestinationChange]);
  const modeNote = <><span data-testid="chat-mode-chip">{!chat.source ? 'CHECKING MODE' : chat.source === 'real' ? 'SCRIPTED LOCAL' : 'SIMULATED LAB'}</span> <span data-testid="chat-note" data-mode={chat.source ?? 'loading'}>{!chat.source ? 'Checking the lab mode; no request has been sent.' : chat.source === 'real' ? CHAT_NOTE.real : CHAT_NOTE.mock}<span className="sr-only">No optional LLM is enabled.</span></span></>;
  // The canonical kit has one stopped-state tag (Refused); the lab's turn keeps ERROR
  // distinct from DENY instead of silently falling back to the kit's Ready default.
  const status = chat.busy ? 'running' : latest?.failed || latest?.run?.ok === false ? 'refused' : active ? 'done' : chat.source ? 'ready' : 'idle';
  // App owns the asynchronous Reset result. A synchronous false prevents the kit's second
  // reset bridge; do not also pass layoutProps.onStartOver, which clears the draft early.
  const resetOnce = () => { void onReset?.(); return false; };
  return <div ref={destinations}><ConsoleViews externalHeader={typeof onViewChange === 'function'} onViewChange={onViewChange} labId="cimd-details" prompts={PROMPTS} usedPrompts={chat.turns.map(t => t.message)} busy={chat.busy || !chat.source || !chat.guideEnabled} onFill={setDraft} onAsk={send}
    shellBar={{ ...shellBar, onReset: resetOnce }} graph={graph} run={{ hops, shown: live.shown, decision: active?.outcome ? { outcome: active.outcome } : null, showRefusal: !(active?.kind === 'tester' && active?.outcome === 'PERMIT' && live.done), selected: run.selected, onSelect: run.onSelect, live, runKey: active?.runId ?? 'empty', JsonView, mode: chat.source === 'real' ? 'real' : 'mock' }} intro={CONSOLE_INTRO}
    agent={<AgentColumn agent={{ initials: 'CG', name: 'CIMD scripted guide' }} status={status} live={live} now={agentNow} turns={turns} scrollKey={turns.map(t => t.working ? 1 : 0).join('')}
      starter={{ title: 'Ask the bounded CIMD guide', blurb: 'Choose a preset to fill and send at once, or type a question and press Send. Only a run’s actual response becomes evidence.' }}
      composer={{ kind: 'chat', inputId: 'cimd-details-composer', value: draft, onChange: setDraft, onSubmit: () => send(draft), running: chat.busy || !chat.guideEnabled, disabled: !chat.guideEnabled, maxLength: 2000, placeholder: 'Choose a CIMD example; no credentials or URLs', history: turns.map(t => t.you), step: { disabled: !step, onStep: () => { if (step) live.stepForward(); }, title: 'Reveal one entry from the current run; sends nothing' } }}
      picker={{ label: 'Run a lab example', groups: [
        { label: 'Run a lab example', items: PROMPTS.filter(prompt => prompt.category === 'Run in this lab' && !prompt.text.endsWith(' refusal')).map(prompt => ({ ...prompt, onPick: () => fillAndSend(prompt.text) })) },
        { label: 'Learn about CIMD', items: PROMPTS.filter(prompt => prompt.category === 'Learn about CIMD').map(prompt => ({ ...prompt, onPick: () => fillAndSend(prompt.text) })) },
        { label: 'Try a case that stops', items: PROMPTS.filter(prompt => prompt.text.startsWith('Simulate ')).map(prompt => ({ ...prompt, onPick: () => fillAndSend(prompt.text) })) },
      ] }}
      foot={<div className="cimd-console-guide">{phone ? <details open={guideOpen} onToggle={event => setGuideOpen(event.currentTarget.open)}><summary data-testid="chat-guide-toggle" aria-label="About this simulated local guide">SIMULATED LAB · Local guide</summary><div>{modeNote}</div></details> : <p>{modeNote}</p>}{chat.error && <p role="alert" data-testid="chat-error">{chat.error} <button type="button" data-testid="chat-retry" disabled={chat.busy} onClick={() => { const prompt = chat.lastPrompt; chat.retry(); setDraft(prompt ?? ''); }}>Retry the last request</button></p>}{chat.retryPrompt && <p className="hint" role="status">Ready to retry. Review the restored prompt, then use Send to run the request again.</p>}{chat.errorTab && <button type="button" onClick={() => onNavigate?.(chat.errorTab)} disabled={chat.busy}>Open {chat.errorTab === 'pf' ? 'PingFederate as server' : chat.errorTab === 'h2' ? 'gateway simulation' : 'Lab as server'}</button>}{(chat.turns.length || chat.busy || chat.error) && <button type="button" data-testid="chat-start-over" onClick={() => { chat.clear(); setDraft(''); }}>Start over</button>}<span className="sr-only" data-testid="chat-busy">{chat.busy ? 'Working on it…' : ''}</span><p className="sr-only" role="status" aria-live="polite">{resetMessage}</p>{chat.source && !chat.guideEnabled && <p data-testid="chat-real-fallback">{chat.meta?.agent?.reason ?? 'Real chat is unavailable: no model credential (CIMD_ANTHROPIC_API_KEY) is configured in this lab. Use the local guide for lab workflows, or PingFederate as server for Real sign-in.'} <button type="button" onClick={() => { chat.clear(); setDraft(''); chat.setGuideEnabled(true); }}>Use local lab guide</button></p>}</div>} />}
    layoutProps={{ evidence: <RunEvidence turns={chat.turns} selectedTurnId={run.selectedTurnId} active={active} live={live} selected={run.selected} onSelect={run.onSelect} onOpenChat={onOpenChat} onReplay={active && typeof live.replay === 'function' ? run.onReplay : undefined} saveTurns={Boolean(active)} /> }}
    details={(slot) => <DetailsConsole slot={slot} onOpenChat={() => onDestinationChange?.('console')} runId={active?.runId} />} /></div>;
}
