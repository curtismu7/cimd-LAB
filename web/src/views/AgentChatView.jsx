import { useCallback, useEffect, useRef, useState } from 'react';
import useAgentChat from '../useAgentChat.js';
import { createPortal, flushSync } from 'react-dom';

import ChatPanel from '../chat-agent/ChatPanel.jsx';

import { visible } from '../safeText';

export const CHAT_NOTE = {
  mock: 'SCRIPTED LAB GUIDE. No LLM is called. Run the existing loopback tester, explicitly probe PingFederate, or use the local gateway simulation. Its answers never claim completed sign-in, token exchange, or a real MCP gateway.',
  real: 'SCRIPTED LOCAL GUIDE. The header’s Real mode changes PingFederate sign-in only. Choose the local guide below to keep running lab workflows; no optional LLM or live MCP gateway is enabled.',
};
export const STARTERS = [
  'PingFederate setup and workflow',
  'Run the teaching-server tester',
  'Simulate CIMD gateway registration',
  'Run a PingFederate CIMD probe',
  'What is CIMD?',
  'Compare CIMD with dynamic client registration',
];


// Standalone tests/uses retain the local store; production always supplies its one App-owned store.
function StandaloneAgentChatView(props) {
  const chat = useAgentChat({ resetKey: props.resetKey, source: props.source });
  return <ChatView {...props} chat={chat} />;
}
export default function AgentChatView(props) {
  return props.chat ? <ChatView {...props} /> : <StandaloneAgentChatView {...props} />;
}

// CIMD's lab-specific result presenter surrounds the byte-pinned shared component. The shared panel
// handles the conversation and busy state; this wrapper owns actions, evidence, Retry and Start over.
function ChatView({ resetKey, source, onObserve, onShowDetails, onNavigate, onFreshNavigate, sendPrimary = false, chat }) {
  const { turns, error, errorTab, lastPrompt, retryPrompt, busy, meta, guideEnabled, setGuideEnabled, send, clear: clearConversation, retry: retryConversation } = chat;
  const [input, setInput] = useState('');
  const draftInput = useRef(null);
  const [panelKey, setPanelKey] = useState(0);
  const sharedForm = useRef(null);
  const sharedInput = useRef(null);
  const [formSlot] = useState(() => document.createElement('div'));
  const viewRef = useRef(null);
  const chatPanelRef = useRef(null);
  const real = source === 'real';

  const clear = () => { clearConversation(); setPanelKey(key => key + 1); setInput(''); };
  useEffect(() => { setPanelKey(key => key + 1); setInput(''); }, [resetKey, real]);



  const navigate = (destination) => {
    if (destination === 'pf' && onFreshNavigate) onFreshNavigate(destination);
    else onNavigate?.(destination);
  };

  const retry = () => {
    setInput(lastPrompt || retryPrompt);
    retryConversation();
    setPanelKey(key => key + 1);
  };

  const sendDraft = useCallback(() => {
    const draft = input.trim();
    const form = sharedForm.current;
    const field = sharedInput.current;
    if (!field || !form || !draft || busy || !guideEnabled) return;
    const prototype = field.ownerDocument.defaultView.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(field, draft);
    flushSync(() => field.dispatchEvent(new Event('input', { bubbles: true })));
    form.requestSubmit();
    setInput('');
  }, [input, busy, guideEnabled]);
  return <div className="view agent-chat-view" ref={viewRef}>
    <section className="agent-chat-intro">
      <h2>What would you like to run?</h2>
      <p>Run Lab as server or the gateway simulation, or explicitly probe PingFederate as server. Choose the tab to select another preset, validate a document, run conformance, or complete Real sign-in.</p>
      <div className="agent-chat-route-controls"><button type="button"  onClick={() => navigate('pf')}>Open PingFederate as server</button><button type="button"  onClick={() => navigate('lab')}>Open Lab as server</button></div>
    </section>
    {createPortal(<div ref={(node) => {
      chatPanelRef.current = node;
      const form = node?.querySelector('.chat-agent__form');
      if (form !== sharedForm.current) {
        sharedForm.current = form;
        sharedInput.current = form?.querySelector('input') ?? null;
      }
      if (form) { form.hidden = true; form.inert = true; form.querySelectorAll('[data-testid]').forEach(field => field.removeAttribute('data-testid')); }
    }}><ChatPanel key={panelKey} mode="mock" meta={meta ?? {}} starters={guideEnabled ? STARTERS : []} note={{ mock: real ? CHAT_NOTE.real : CHAT_NOTE.mock }} chip={{ mock: real ? 'SCRIPTED LOCAL' : 'SIMULATED LAB' }} onSend={guideEnabled ? send : null} /></div>, formSlot)}

    <div className="chat-agent__form-host" ref={(node) => { if (node && formSlot.parentNode !== node) node.appendChild(formSlot); }} />
    {!guideEnabled && <p className="hint" data-testid="chat-real-fallback">{meta ? meta.agent?.reason ?? 'Real chat is not configured; no model credential is present. Use the local guide for lab workflows, or PingFederate as server for Real sign-in.' : 'Real chat is unavailable: no model credential (CIMD_ANTHROPIC_API_KEY) is configured in this lab. Use the local guide for lab workflows, or PingFederate as server for Real sign-in.'} <button type="button" onClick={() => { clear(); setGuideEnabled(true); }}>Use local lab guide</button></p>}
    <form className="chat-agent__form" onSubmit={(event) => { event.preventDefault(); sendDraft(); }}>
      <input ref={draftInput} value={input} onChange={(event) => setInput(event.target.value)} placeholder="Ask in words — for example a run, a fault, a check" aria-label="Message the agent" data-testid="chat-input" maxLength={2000} disabled={busy || !guideEnabled} />
      {/* Send is the view's one primary only where the view has no primary action of its own (sendPrimary, set per tab by AgentCompanion). */}
      {sendPrimary ? (
        <button type="submit" className="primary" disabled={busy || !input.trim() || !guideEnabled} data-testid="chat-send">{busy ? '…' : 'Send'}</button>
      ) : (
        <button type="submit" disabled={busy || !input.trim() || !guideEnabled} data-testid="chat-send">{busy ? '…' : 'Send'}</button>
      )}
    </form>
    {retryPrompt && <p className="hint" role="status">Ready to retry. Review the restored prompt, then use Send to run the request again.</p>}
    <div className="chat-local-controls">
      <button type="button"  onClick={clear} disabled={!turns.length && !busy && !error}>Start over</button>
      {error && <button type="button"  onClick={retry} disabled={busy}>Retry the last request</button>}
      {errorTab && <button type="button" onClick={() => navigate(errorTab)} disabled={busy}>Open {errorTab === 'pf' ? 'PingFederate as server' : errorTab === 'h2' ? 'gateway simulation' : 'Lab as server'}</button>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {turns.map(turn => <section key={turn.id} className="chat-local-evidence" data-testid="chat-evidence" aria-label={`Evidence for: ${turn.message}`}>
      {turn.destination && <button type="button" data-testid="chat-destination" onClick={() => navigate(turn.destination)}>{turn.destination === 'pf' ? 'Open PingFederate as server' : turn.destination === 'lab' ? 'Open Lab as server' : 'Open gateway simulation'}</button>}
      {Array.isArray(turn.steps) && turn.steps.length > 0 && <details>
        <summary>Evidence from this run ({turn.steps.length})</summary>
        <ol>{turn.steps.slice(0, 64).map((step, stepIndex) => <li key={stepIndex}><strong>{visible(step.title ?? '')}</strong> <span className="tag-badge">{visible(step.label ?? '')}</span><p>{visible(step.detail ?? '')}</p></li>)}</ol>
      </details>}
      {turn.run?.details && <button type="button" className="primary" onClick={() => onShowDetails?.(turn)} data-testid="chat-details">Show details</button>}
      {turn.observation?.kind && turn.observation?.runId && <p className="hint">Observability: this chat used the existing <strong>{String(turn.observation.kind)}</strong> endpoint. <button type="button"   onClick={() => onObserve?.(turn.observation)} data-testid="chat-observe">View the record for run {visible(turn.observation.runId)}</button>.</p>}
    </section>)}
    <p className="hint">This is a bounded lab guide, not a general-purpose assistant. Never enter credentials or secrets. Explore the existing tabs for full documents, traces and configuration.</p>
  </div>;
}
