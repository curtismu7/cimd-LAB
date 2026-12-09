import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ConsoleViews, { nextConsoleStep } from './agent-run/ConsoleViews.jsx';
import AgentColumn from './agent-run/AgentColumn.jsx';
import { nowOf } from './agent-run/nowLine.js';
import JsonView from './components/JsonPane.jsx';
import { CHAT_NOTE, STARTERS } from './views/AgentChatView.jsx';
import { DetailsConsole, RunEvidence } from './views/RunDetailsView.jsx';

const PROMPTS = [
  ...STARTERS.map((text, i) => ({ id: `cimd-${i}`, text, category: i < 4 ? 'Run in this lab' : 'Learn about CIMD' })),
  { id: 'cimd-refusal', text: 'Simulate CIMD gateway registration refusal', category: 'Run in this lab' },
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
};

export const CONSOLE_INTRO = {
  title: 'CIMD · Client identity without secrets',
  summary: 'Run the teaching server, simulate a gateway decision, or explicitly probe PingFederate; inspect only the response the lab actually records.',
  steps: [
    { label: 'Choose a bounded example', text: 'A preset fills Chat and sends it at once. A typed message waits for Send; no credentials or visitor URL is accepted.' },
    { label: 'The lab follows one route', text: 'The local guide answers a CIMD question, runs the teaching server, simulates a gateway, or performs the confirmed PingFederate probe.' },
    { label: 'Real and simulated stay distinct', text: 'The teaching server is local and the gateway is a deterministic simulation. PingFederate support is read only from its actual response.' },
    { label: 'Inspect the exact run', text: 'Activity and Active Tokens follow this run. Show details opens the same conversation, Decision and five evidence views without re-running.' },
  ],
  apis: [
    { term: 'Client ID Metadata Document', description: 'The client publishes HTTPS JSON whose URL is its client_id. CIMD is an Internet-Draft, not an RFC.', example: 'GET https://client.dev/oauth/metadata.json' },
    { term: 'Teaching authorization server', description: 'The local tester checks consent, code and opaque-token responses; it is not a product.', example: 'http://127.0.0.1/as/authorize' },
    { term: 'Explicit PingFederate probe', description: 'The companion asks the existing route for its fixed client.dev probe. Unreachable and unclear responses remain honest.', example: 'PingFederate base URL from the lab’s own configuration' },
  ],
  step: (hop) => hop.kind === 'gateway-check' ? 'Local simulation: this recorded check does not contact a gateway.' : undefined,
};

// One host, shared State and one run controller. ConsoleViews itself owns Console ↔ Show details.
export default function ConsoleRunView({ chat, run, shellBar, onSend, onOpenChat, onReset, resetKey, destination, onDestinationChange, navigation }) {
  const [draft, setDraft] = useState('');
  const [navigationHost, setNavigationHost] = useState(null);
  const { active, live } = run;
  const turns = chat.turns.map(turn => ({ id: turn.id, you: turn.message, text: turn.reply, working: turn.working, who: turn.run?.headline, outcome: turn.run?.details?.outcome ?? undefined, steps: turn.id === active?.turnId ? live.shown : turn.run?.details?.steps ?? [] }));
  const step = nextConsoleStep({ hops: run.hops, live });
  const pendingMessage = useRef(null); // the kit re-renders its picker disabled after this event; also close that event's duplicate gap
  const send = async (message) => {
    if (pendingMessage.current) return null;
    const prompt = String(message).trim();
    pendingMessage.current = prompt;
    try {
      const answer = await onSend(prompt);
      // A successful preset clears the exact filled prompt, never a visitor's newer pending edit.
      if (answer) setDraft(current => current.trim() === prompt ? '' : current);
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
  useLayoutEffect(() => {
    const root = destinations.current;
    const header = root?.querySelector(':scope > [data-testid="shell-bar"]');
    const body = root?.querySelector(':scope > .ca-view');
    if (!header || !body || !navigation) return undefined;
    const host = document.createElement('div');
    host.className = 'cimd-console-navigation';
    host.style.display = 'contents';
    root.insertBefore(host, body);
    setNavigationHost(host);
    return () => { setNavigationHost(null); host.remove(); };
  }, [Boolean(navigation)]);
  const suppliedNodes = CONSOLE_ACTORS[active?.kind];
  const actorDescriptions = new Map((suppliedNodes ?? []).map(node => [node.id, node]));
  const graph = suppliedNodes ? {
    nodes: [...new Set(run.hops.flatMap(hop => [hop.from, hop.to]).filter(Boolean))].map(id => actorDescriptions.get(id) ?? { id }),
    edges: run.hops.filter(hop => hop.from !== hop.to && hop.verdict !== 'skip').map(hop => ({ source: hop.from, target: hop.to })),
  } : undefined;
  const now = nowOf(live);
  // An expected refused test case remains refused on its own hop, not a stopped overall run.
  const agentNow = now?.state === 'stopped' && active?.outcome === 'PERMIT' && live.done
    ? { ...now, state: 'done', word: 'Done', text: 'Overall run complete; expected individual refusals remain visible', announce: 'Done: overall run complete; expected individual refusals remain visible' }
    : now;
  useEffect(() => { setDraft(''); }, [resetKey]);
  // Destination tracking stays on this single wrapper.
  // The App's tabs command the same kit-owned destination switch as its own buttons. No
  // remount, storage reseed, second layout or second chat controller is involved.
  useEffect(() => {
    const current = destinations.current?.querySelector('.ca-view')?.dataset.caView;
    if (['console', 'details'].includes(destination) && current && current !== destination) {
      destinations.current?.querySelector('[data-testid="extra-view-switch"]')?.click();
    }
  }, [destination]);
  // The local App tab follows the kit's own destination buttons; their original handlers run first.
  useEffect(() => {
    const root = destinations.current;
    const follow = (event) => {
      const button = event.target.closest?.('[data-testid="extra-view-switch"], [data-testid="extra-view-switch-sheet"]');
      if (button) onDestinationChange?.(button.textContent === 'Show details' ? 'details' : 'console');
    };
    root?.addEventListener('click', follow, true);
    return () => root?.removeEventListener('click', follow, true);
  }, [onDestinationChange]);
  return <div ref={destinations}>{navigationHost && navigation ? createPortal(navigation, navigationHost) : null}<ConsoleViews labId="cimd-details" prompts={PROMPTS} usedPrompts={chat.turns.map(t => t.message)} busy={chat.busy || !chat.guideEnabled} onFill={setDraft} onAsk={send}
    shellBar={{ ...shellBar, onReset }} graph={graph} run={{ hops: run.hops, shown: live.shown, decision: active?.outcome ? { outcome: active.outcome } : null, selected: run.selected, onSelect: run.onSelect, live, runKey: active?.runId ?? 'empty', JsonView, mode: chat.source === 'real' ? 'real' : 'mock' }} intro={CONSOLE_INTRO}
    agent={<AgentColumn agent={{ initials: 'CG', name: 'CIMD scripted guide' }} status={chat.busy ? 'running' : active?.outcome === 'DENY' ? 'refused' : active ? 'done' : 'ready'} live={live} now={agentNow} turns={turns} scrollKey={turns.map(t => t.working ? 1 : 0).join('')}
      starter={{ title: 'Ask the bounded CIMD guide', blurb: 'Choose a preset to fill and send at once, or type a question and press Send. Only a run’s actual response becomes evidence.' }}
      composer={{ kind: 'chat', inputId: 'cimd-details-composer', value: draft, onChange: setDraft, onSubmit: () => send(draft), running: chat.busy || !chat.guideEnabled, disabled: !chat.guideEnabled, maxLength: 2000, placeholder: 'Choose a CIMD example; no credentials or URLs', history: turns.map(t => t.you), step: { disabled: !step, onStep: () => { if (step) live.stepForward(); }, title: 'Reveal one entry from the current run; sends nothing' } }}
      picker={{ label: 'Run a lab example', groups: [
        { label: 'Run a lab example', items: PROMPTS.filter(prompt => prompt.category === 'Run in this lab' && !prompt.text.endsWith(' refusal')).map(prompt => ({ ...prompt, onPick: () => fillAndSend(prompt.text) })) },
        { label: 'Try a case that stops', items: PROMPTS.filter(prompt => prompt.text.startsWith('Simulate ')).map(prompt => ({ ...prompt, onPick: () => fillAndSend(prompt.text) })) },
      ] }}
      foot={<div className="cimd-console-guide"><span data-testid="chat-mode-chip">{chat.source === 'real' ? 'SCRIPTED LOCAL' : 'SIMULATED LAB'}</span><p data-testid="chat-note">{chat.source === 'real' ? CHAT_NOTE.real : CHAT_NOTE.mock}</p>{chat.error && <p role="alert">{chat.error}</p>}{!chat.guideEnabled && <p data-testid="chat-real-fallback">{chat.meta?.agent?.reason ?? 'Real chat is unavailable: no model credential (CIMD_ANTHROPIC_API_KEY) is configured in this lab. Use the local guide for lab workflows, or PingFederate as server for Real sign-in.'} <button type="button" onClick={() => chat.setGuideEnabled(true)}>Use local lab guide</button></p>}</div>} />}
    layoutProps={{ onStartOver: null, evidence: <RunEvidence turns={chat.turns} selectedTurnId={run.selectedTurnId} active={active} live={live} selected={run.selected} onSelect={run.onSelect} onOpenChat={onOpenChat} onReplay={run.onReplay} /> }}
    details={(slot) => <DetailsConsole slot={slot} onOpenChat={onOpenChat} runId={active?.runId} />} /></div>;
}
