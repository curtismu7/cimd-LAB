import { useState } from 'react';
import AgentColumn from '../agent-run/AgentColumn.jsx';
import AgentRunLayout from '../agent-run/AgentRunLayout.jsx';
import EvidenceColumn from '../agent-run/EvidenceColumn.jsx';
import { nowOf } from '../agent-run/nowLine.js';
import JsonView from '../components/JsonPane.jsx';
import { useRunDetails } from './runDetailsController.js';

export const EXPLANATIONS = {
  empty: 'Nothing has run yet. Choose a bounded example in Agent, or use Agent chat. Evidence stays on this same run when you switch views.',
  tokens: 'This lab’s authorization server issues opaque tokens. No JWT is invented or decoded here; the token endpoint’s returned fields remain visible in that step’s details.',
};

export function currentRun(turns, selectedTurnId = null) {
  if (selectedTurnId !== null) {
    const turn = turns.find(candidate => candidate.id === selectedTurnId && !candidate.working);
    // A pending or failed replacement cannot silently present an earlier run as the answer to this prompt.
    if (!turn || !turn.run?.details) return null;
    return { ...turn.run.details, turn, turnId: turn.id };
  }
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const details = turns[i]?.run?.details;
    if (details) return { ...details, turn: turns[i], turnId: turns[i].id };
  }
  return null;
}

export const starterCastFor = (kind) => kind === 'gateway'
  ? [{ id: 'client', label: 'Simulated client' }, { id: 'gateway', label: 'Simulated gateway' }]
  : kind === 'tester'
    ? [{ id: 'client', label: 'Lab tester' }, { id: 'authorization-server', label: 'Teaching authorization server' }]
    : kind === 'pf-probe'
      ? [{ id: 'client', label: 'CIMD client' }, { id: 'idp', label: 'PingFederate' }]
      : kind === 'local-guide'
        ? [{ id: 'page', label: 'Your request' }, { id: 'lab', label: 'CIMD scripted guide' }, { id: 'gateway', label: 'Local gateway simulation' }, { id: 'idp', label: 'PingFederate' }]
        : [{ id: 'client', label: 'Client' }, 'idp', 'gateway'];

function engineNotice(kind, active) {
  if (kind === 'gateway') return 'Gateway: local deterministic simulation only. It has no Real path and makes no network call. Each recorded attempt is shown, including expected refused attempts.';
  if (kind === 'tester') return 'Lab as server: the tester checks expected allowed and refused cases. A REFUSED test hop can be an expected security check; Decision says whether the full consent → code → token sequence completed.';
  if (kind === 'pf-probe') return 'PingFederate: one explicit, confirmed authorize probe. Decision is the lab’s reading of its reply, never a product-reported decision. Unreachable and unclear replies have no ALLOWED/REFUSED decision.';
  return active?.kind === 'local-guide' ? 'Local guide: its returned steps are records, not invented HTTP calls or an authorization decision. Rich lab runs keep their own engine evidence and Decision.' : 'Nothing has run yet; this is not a simulated result.';
}

// The exact supplied active run is shared by Console and Details. No request is made here.
export function RunEvidence({ turns = [], selectedTurnId = null, active, live, selected, onSelect, onOpenChat, onReplay, saveTurns = true }) {
  const hasReplay = Boolean(onReplay) || typeof live.replay === 'function';
  const replay = onReplay ?? (hasReplay ? () => { onSelect(null); live.replay(); } : undefined);
  const noRunNotice = <div className="notice" data-tone="info" data-testid="details-no-run"><p className="notice__body">{selectedTurnId !== null && turns.some(turn => turn.id === selectedTurnId) ? 'This turn has no engine run yet. It may be waiting, may have failed, or may be an explanatory answer. Choose a run example to see actual evidence; earlier turns stay in the conversation.' : 'This conversation has no engine run yet. Ask a CIMD question here, or open Agent chat to run the teaching server, gateway simulation or a confirmed PingFederate probe. The earlier conversation is kept.'}</p></div>;
  return <EvidenceColumn key={active?.turnId ?? selectedTurnId ?? 'empty'} hops={active?.steps ?? []} shown={live.shown} selected={selected} onSelect={onSelect} onCloseDetail={() => onSelect(null)}
    decision={active?.decision ?? null} started={Boolean(active)} working={live.playing} runKey={active?.runId ?? ''}
    onReplay={active && replay ? replay : undefined} onSkip={live.skip} saveTurns={saveTurns && active ? [{ id: active.turnId, you: active.turn.message, text: active.turn.reply }] : []}
    real={active?.source === 'real'} labId="cimd-details" JsonView={JsonView}
    starterCast={starterCastFor(active?.kind)} tokenKinds={{}}
    lead={<>{!active && noRunNotice}<div className="notice" data-tone="info" data-testid="engine-notice"><p className="notice__body">{engineNotice(active?.kind, active)}</p></div></>}
    hint={active?.kind === 'local-guide' ? 'Pick a returned step to see its detail. No API request or token is invented for local instructions.' : 'Click a hop to inspect the actual request/response record.'}
  ><p className="hint" data-testid="token-explanation">{EXPLANATIONS.tokens}</p></EvidenceColumn>;
}

// ConsoleViews owns the AgentRunLayout and its persistent host is the App-owned panel.
export function DetailsConsole({ slot, onOpenChat, runId = '' }) {
  return <main className="view cimd-details-view" data-run-id={runId}>
    <div className="cimd-details-heading">
      <div><h2>Run details</h2><p>Actual engine responses, not a second run. All five evidence views and Decision describe the selected conversation turn.</p></div>
      <button type="button" onClick={onOpenChat}>Show run controls</button>
    </div>
    {slot}
  </main>;
}

export default function RunDetailsView({ turns = [], selectedTurnId = null, onSend, layoutStartOver, onOpenChat, resetKey, animatedRunId = null }) {
  const { active, live } = useRunDetails({ turns, selectedTurnId, animatedRunId });
  const [selected, setSelected] = useState(null);
  const openChat = () => onOpenChat?.();
  const starter = <section className="cimd-details-starter card" aria-label="How to run CIMD evidence">
    <h3>One conversation, the same run in every evidence view</h3>
    <p>{EXPLANATIONS.empty}</p>
    <p>The teaching server and gateway are local; a PingFederate probe is explicit and reports only its response. The gateway simulation has no Real path.</p>
    <button type="button" onClick={openChat}>Open Agent chat to choose a run</button>
  </section>;
  const agentTurns = turns.map(turn => ({ id: turn.id, you: turn.message, text: turn.reply, working: turn.working, who: turn.run?.headline, outcome: turn.run?.details?.outcome ?? undefined, steps: turn.id === active?.turnId ? live.shown : turn.run?.details?.steps ?? [] }));
  return <div className="view cimd-details-view" data-reset={resetKey} data-run-id={active?.runId ?? ''}>
    <div className="cimd-details-heading">
      <div><h2>Run details</h2><p>Actual engine responses, not a second run. All five evidence views and Decision describe the selected conversation turn.</p></div>
      <button type="button" onClick={openChat}>Show run controls</button>
    </div>
    <div><AgentRunLayout labId="cimd-details" onStartOver={layoutStartOver ?? null}
      agent={<AgentColumn agent={{ initials: 'CG', name: 'CIMD scripted guide' }}
        status={active ? active.outcome === 'DENY' ? 'refused' : 'done' : 'idle'} now={nowOf(live)} starter={starter} live={live} turns={agentTurns}
        composer={{ kind: 'chat', inputId: 'cimd-details-composer', placeholder: 'Choose a CIMD example; no credentials or URLs', onSubmit: (message) => { setSelected(null); onSend?.(message); }, multiLine: false }}
        chips={{ label: 'Run a lab example', items: [
          { id: 'tester', text: 'Run the teaching-server tester', onPick: () => onSend?.('Run the teaching-server tester') },
          { id: 'gateway', text: 'Simulate CIMD gateway registration refusal', onPick: () => onSend?.('Simulate CIMD gateway registration refusal') },
          { id: 'probe', text: 'Run a PingFederate CIMD probe', onPick: () => onSend?.('Run a PingFederate CIMD probe') },
        ] }} />}
      evidence={<RunEvidence turns={turns} selectedTurnId={selectedTurnId} active={active} live={live} selected={selected} onSelect={setSelected} />} />
    </div>
  </div>;
}
