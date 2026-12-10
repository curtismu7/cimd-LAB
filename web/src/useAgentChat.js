import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

// One browser-owned conversation for the existing guide and the read-only Details view.
// The server supplies complete runs; a pending turn never presents earlier evidence as its own.
export default function useAgentChat({ resetKey = 0, source } = {}) {
  const [turns, setTurns] = useState([]);
  const [error, setError] = useState(null);
  const [errorTab, setErrorTab] = useState(null);
  const [lastPrompt, setLastPrompt] = useState(null);
  const [retryPrompt, setRetryPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [meta, setMeta] = useState(null);
  const [guideEnabled, setGuideEnabled] = useState(source === 'mock' || source === 'lab');
  const pending = useRef(null);
  const abort = useRef(null);
  const generation = useRef(0);

  useEffect(() => {
    let live = true;
    api.chatMeta().then(result => { if (live && result.ok) setMeta(result.data); });
    return () => { live = false; };
  }, []);

  useEffect(() => () => { abort.current?.abort(); }, []);

  const clear = () => {
    generation.current += 1;
    abort.current?.abort();
    pending.current = null;
    setTurns([]);
    setError(null);
    setErrorTab(null);
    setLastPrompt(null);
    setRetryPrompt('');
    setBusy(false);
  };
  useEffect(() => { clear(); setGuideEnabled(source === 'mock' || source === 'lab'); }, [resetKey, source]);

  // Retry restores a draft; only the visitor's next explicit Send runs it again.
  const retry = () => {
    const prompt = lastPrompt;
    clear();
    setRetryPrompt(prompt);
  };

  const send = (raw, { onPending, retainFailure = false, afterClear = false } = {}) => {
    if (pending.current && !afterClear) return pending.current;
    if (pending.current) {
      // clear() has abandoned this request, even if an adapter does not settle its promise.
      generation.current += 1;
      abort.current?.abort();
      pending.current = null;
    }
    const message = String(raw ?? '').trim();
    if (!message || !guideEnabled) return Promise.resolve(null);
    setRetryPrompt('');
    const id = generation.current;
    const turnId = `${id}-${Date.now()}-${message.length}`;
    const request = (async () => {
      setBusy(true);
      setLastPrompt(message);
      setError(null);
      setErrorTab(null);
      setTurns(previous => [...previous.slice(-39), { id: turnId, message, working: true }]);
      onPending?.(turnId);
      abort.current = new AbortController();
      const result = await api.chat(message, [], abort.current.signal, guideEnabled);
      if (id !== generation.current) return null;
      if (!result.ok) {
        const errorMessage = result.data?.message || 'The lab did not answer. No action is claimed; retry or use another tab.';
        setError(errorMessage);
        if (['pf', 'lab', 'h2'].includes(result.data?.destination)) setErrorTab(result.data.destination);
        setTurns(previous => retainFailure ? previous.map(turn => turn.id === turnId ? { ...turn, ...(result.data?.destination ? { destination: result.data.destination } : {}), reply: `Run failed: ${errorMessage}`, failed: true, working: false } : turn) : previous.filter(turn => turn.id !== turnId));
        setLastPrompt(message);
        return null;
      }
      const data = result.data ?? {};
      if (typeof data.reply !== 'string') {
        const errorMessage = 'The lab returned an incomplete response. No action is claimed; retry or use an existing tab.';
        setError(errorMessage);
        setTurns(previous => retainFailure ? previous.map(turn => turn.id === turnId ? { ...turn, reply: `Run failed: ${errorMessage}`, failed: true, working: false } : turn) : previous.filter(turn => turn.id !== turnId));
        return null;
      }
      setTurns(previous => previous.map(turn => turn.id === turnId ? { id: turnId, message, ...data, working: false } : turn));
      return { text: data.reply, run: data.run ?? null, turnId };
    })().catch(() => {
      if (id === generation.current) {
        const errorMessage = 'The lab did not answer. No action is claimed; retry or use an existing tab.';
        setError(errorMessage);
        setTurns(previous => retainFailure ? previous.map(turn => turn.id === turnId ? { ...turn, reply: `Run failed: ${errorMessage}`, failed: true, working: false } : turn) : previous.filter(turn => turn.id !== turnId));
      }
      return null;
    }).finally(() => {
      if (id === generation.current) { setBusy(false); pending.current = null; }
    });
    pending.current = request;
    return request;
  };

  return { turns, error, errorTab, lastPrompt, retryPrompt, busy, meta, guideEnabled, setGuideEnabled, send, clear, retry };
}
