import { useEffect, useRef, useState } from 'react';
import ChatPanel from '../chat-agent/ChatPanel.jsx';
import { api } from '../api.js';
import { visible } from '../safeText';

export const CHAT_NOTE = {
  mock: 'SIMULATED guide. No LLM is called. Supported prompts run the existing loopback teaching-server tester or the local gateway simulation; explanations are fixed draft-based text.',
  real: 'SCRIPTED LOCAL GUIDE. Real only adds PingFederate sign-in; it does not enable an LLM or a real MCP gateway. Chat is unavailable without a separately configured model.',
};
export const STARTERS = [
  'What is CIMD?',
  'Compare CIMD with dynamic client registration',
  'Run the teaching-server tester',
  'Simulate CIMD gateway registration',
];

// CIMD's lab-specific result presenter surrounds the byte-pinned shared component. The shared panel
// handles the conversation and busy state; this wrapper owns evidence, Retry, and Start over. An
// operation is never restarted implicitly: repeated Send, a late response, and mode changes are inert.
export default function AgentChatView({ resetKey, source, onObserve }) {
  const [meta, setMeta] = useState(null);
  const [turns, setTurns] = useState([]);
  const [error, setError] = useState(null);
  const [lastPrompt, setLastPrompt] = useState(null);
  const [retryPrompt, setRetryPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [panelKey, setPanelKey] = useState(0);
  const pending = useRef(null);
  const abort = useRef(null);
  useEffect(() => () => { abort.current?.abort(); }, []);
  const generation = useRef(0);
  const viewRef = useRef(null);
  const real = source === 'real';

  useEffect(() => {
    let live = true;
    api.chatMeta().then(result => { if (live && result.ok) setMeta(result.data); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    generation.current += 1;
    abort.current?.abort();
    pending.current = null;
    setPanelKey(key => key + 1);
    setTurns([]);
    setError(null);
    setLastPrompt(null);
    setRetryPrompt('');
    setBusy(false);
  }, [resetKey, real]);

  useEffect(() => {
    if (!retryPrompt) return;
    const input = viewRef.current?.querySelector('[data-testid="chat-input"]');
    if (!input) return;
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, retryPrompt);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, [panelKey, retryPrompt]);

  const clear = () => {
    generation.current += 1;
    abort.current?.abort();
    pending.current = null;
    setPanelKey(key => key + 1);
    setTurns([]);
    setError(null);
    setLastPrompt(null);
    setRetryPrompt('');
    setBusy(false);
  };

  const retry = () => {
    // Recreate a clean shared panel with the failed prompt ready in its input, ready for explicit
    // Send. This drops its private failed message as well as the wrapper's recovery state.
    const prompt = lastPrompt;
    generation.current += 1;
    abort.current?.abort();
    pending.current = null;
    setPanelKey(key => key + 1);
    setTurns([]);
    setError(null);
    setLastPrompt(null);
    setRetryPrompt(prompt);
    setBusy(false);
  };

  const send = (message) => {
    if (pending.current) return pending.current;
    const id = generation.current;
    const request = (async () => {
      setBusy(true);
      setLastPrompt(message);
      setError(null);
      abort.current = new AbortController();
      const result = await api.chat(message, [], abort.current.signal);
      if (id !== generation.current) return null;
      if (!result.ok) {
        setError(result.data?.message || 'The lab did not answer. No action is claimed; retry or use another tab.');
        return null;
      }
      const data = result.data ?? {};
      if (typeof data.reply !== 'string') {
        setError('The lab returned an incomplete response. No action is claimed; retry or use an existing tab.');
        return null;
      }
      setTurns(previous => [...previous.slice(-39), { message, ...data }]);
      return { text: data.reply, run: data.run ?? null };
    })().catch(() => {
      if (id === generation.current) setError('The lab did not answer. No action is claimed; retry or use an existing tab.');
      return null;
    }).finally(() => {
      if (id === generation.current) { setBusy(false); pending.current = null; }
    });
    pending.current = request;
    return request;
  };

  return <div className="view agent-chat-view" ref={viewRef}>
    <section className="agent-chat-intro">
      <h2>What would you like to learn?</h2>
      <p>Start with a concept, then see the lab run it. CIMD puts the client’s metadata at an HTTPS document URL; the agent gateway example remains a simulation.</p>
    </section>
    <ChatPanel key={panelKey} mode={real ? 'real' : 'mock'} meta={meta ?? {}} starters={STARTERS} note={CHAT_NOTE} chip={{ mock: 'SIMULATED', real: 'SCRIPTED LOCAL' }} onSend={real ? null : send} />
    {retryPrompt && <p className="hint" role="status">Ready to retry. Review the restored prompt, then use Send to run the request again.</p>}
    <div className="chat-local-controls">
      <button type="button" onClick={clear} disabled={!turns.length && !busy && !error}>Start over</button>
      {error && <button type="button" onClick={retry} disabled={busy}>Retry the last request</button>}
    </div>
    {real && <p className="hint" data-testid="chat-real-fallback">{meta ? meta.agent?.reason ?? 'Real chat is not configured; no model credential is present. Set CIMD_ANTHROPIC_API_KEY to enable it separately. Use Mock chat for the fixed guide, or PingFederate as server for Real sign-in.' : 'Real chat is unavailable: no model credential is configured in this lab. Set CIMD_ANTHROPIC_API_KEY to enable it separately. Use Mock chat for the fixed guide, or PingFederate as server for Real sign-in.'}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {turns.map((turn, index) => <section key={`${index}-${turn.message}`} className="chat-local-evidence" data-testid="chat-evidence" aria-label={`Evidence for: ${turn.message}`}>
      {Array.isArray(turn.steps) && turn.steps.length > 0 && <details>
        <summary>Evidence from this run ({turn.steps.length})</summary>
        <ol>{turn.steps.slice(0, 64).map((step, stepIndex) => <li key={stepIndex}><strong>{visible(step.title ?? '')}</strong> <span className="tag-badge">{visible(step.label ?? '')}</span><p>{visible(step.detail ?? '')}</p></li>)}</ol>
      </details>}
      {turn.observation?.kind && turn.observation?.runId && <p className="hint">Observability: this chat used the existing <strong>{String(turn.observation.kind)}</strong> endpoint. <button type="button" onClick={() => onObserve(turn.observation)} data-testid="chat-observe">View the record for run {visible(turn.observation.runId)}</button>{turn.observation.kind === 'h2' ? ' in Live (local engine).' : '.'}</p>}
    </section>)}
    <p className="hint">This is a bounded teaching guide, not a general-purpose assistant. Never enter credentials or secrets. Explore the existing tabs for full documents, traces and configuration.</p>
  </div>;
}
