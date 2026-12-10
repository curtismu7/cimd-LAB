import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import FloatingDialog from './floating-dialog/FloatingDialog.jsx';
import AgentChatView from './views/AgentChatView.jsx';
import ChatSurfacePortal from './ChatSurfacePortal.jsx';

export const CHAT_WIDTH = 'cimd.chat.dock.width';
export const CHAT_FLOAT = 'cimd.chat.floating';
export const DOCK_MIN = 300;
export const DOCK_MAX = 560;
const boundedWidth = (value, viewport = window.innerWidth) => Math.min(DOCK_MAX, Math.max(DOCK_MIN, Math.min(Number(value) || 400, Math.floor((viewport - 370) / 2))));
function read(key, fallback) { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } }
function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia?.('(max-width: 899px)')?.matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.('(max-width: 899px)');
    if (!mq) return undefined;
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return narrow;
}

// FloatingDialog's PopOutPortal has its own React root. Chat instead remains in the application's one
// portal and moves into the same-origin window, preserving its state and event delegation on return.
function ChatPopOut({ onOpen, onReturn, blocked = false }) {
  return <div className="agent-chat-window-controls"><button type="button" onClick={onReturn}>Return to column</button><button type="button" onClick={onOpen}>Pop out to a new window</button>{blocked && <p className="hint" role="status">The browser blocked the pop-out window. Allow pop-ups, or keep using the chat here.</p>}</div>;
}

// Exactly one primary per view (UI standard section 9). Views with no action of their own lead with the chat's Send;
// the others keep their own primary (Simulate, Run probe, Run the tester, Evaluate) and Send stays plain there.
// Both lists are written out so meta check-ui-patterns P9 can prove the per-view gate; a test pins that they split TABS.
export const CHAT_LEADS = ['chat', 'console', 'details', 'stories', 'talk'];
export const viewHasOwnPrimary = (target) => target === 'learn' || target === 'pf' || target === 'lab' || target === 'h2';

// CIMD-only shell; the byte-pinned ChatPanel and FloatingDialog are not changed. One AgentChatView moves
// between these containers; only Reset/mode and the guide's Start over explicitly replace its conversation.
export default function AgentCompanion({ target, mode, onNavigate, onFreshNavigate, resetKey, source, onObserve, onShowDetails, chat, presentationHidden = false }) {
  const narrow = useNarrow();
  const [closed, setClosed] = useState(false);
  const [floating, setFloating] = useState(() => read(CHAT_FLOAT, null) === '1');
  const [width, setWidth] = useState(() => boundedWidth(read(CHAT_WIDTH, 400)));
  const surfaceRef = useRef(null);
  const inlineRef = useRef(null);
  const dockRef = useRef(null);
  const [floatingHost, setFloatingHost] = useState(null);
  const [popup, setPopup] = useState(null);
  const [blocked, setBlocked] = useState(false);
  const popupRef = useRef(null);
  const popupListeners = useRef(null);
  const returnRef = useRef(null);
  const hidden = useRef(null);
  const inline = target === 'chat' || narrow;
  const isFloating = floating && !inline && !closed;
  const close = () => { setClosed(true); setFloating(false); };
  const float = () => { setClosed(false); setFloating(true); };
  const returnFromPopup = useCallback((toColumn = false, owner = null) => {
    if (owner && popupRef.current !== owner) return;
    popupRef.current?.close();
    popupRef.current = null;
    const current = popupListeners.current;
    popupListeners.current = null;
    if (current) {
      clearInterval(current.poll);
      current.win.removeEventListener('pagehide', current.close);
      current.win.removeEventListener('load', current.rebuild);
      current.doc?.removeEventListener('keydown', current.escape);
    }
    setPopup(null);
    if (toColumn) setFloating(false);
  }, []);
  const returnToColumn = useCallback(() => returnFromPopup(true), [returnFromPopup]);
  returnRef.current = (toColumn = false, owner = null) => returnFromPopup(toColumn, owner);
  const openPopup = useCallback(() => {
    // A popup's own Pop out control replaces it; release the old owner before opening another.
    if (popupRef.current) returnRef.current(false, popupRef.current);
    let win;
    try { win = window.open('', `cimd-agent-${Date.now()}`, 'popup,width=520,height=760'); } catch { /* blocked */ }
    if (!win) { setBlocked(true); return; }
    popupRef.current = win;
    // pagehide can arrive before `closed` flips in a browser; never let an old owner touch its replacement.
    const close = () => { if (popupRef.current === win && win.closed) returnRef.current(false, win); };
    const escape = event => { if (event.key === 'Escape') returnRef.current(false, win); };
    const attach = () => {
      if (win.closed) return;
      const doc = win.document;
      popupListeners.current?.doc?.removeEventListener('keydown', escape);
      doc.title = 'CIMD lab agent';
      doc.documentElement.dataset.theme = document.documentElement.dataset.theme || '';
      doc.documentElement.style.colorScheme = document.documentElement.style.colorScheme;
      doc.body.className = 'agent-chat-popup';
      doc.head.replaceChildren(...[...document.querySelectorAll('link[rel="stylesheet"], style')].map(sheet => doc.importNode(sheet, true)));
      doc.addEventListener('keydown', escape);
      if (popupListeners.current) popupListeners.current.doc = doc;
      setPopup({ window: win, body: doc.body });
    };
    // about:blank can replace its initial document after window.open returns; retain the portal and update its host.
    const rebuild = () => {
      if (win.closed) { returnRef.current(false, win); return; }
      if (!win.document.body.classList.contains('agent-chat-popup')) attach();
    };
    const poll = setInterval(close, 100);
    popupListeners.current = { poll, win, doc: win.document, close, escape, rebuild };
    attach();
    win.addEventListener('pagehide', close);
    win.addEventListener('load', rebuild);
    setBlocked(false);
    win.focus();
  }, []);
  useEffect(() => () => returnRef.current(), []);
  const props = { resetKey, source: source ?? mode, onNavigate, onFreshNavigate, chat, onShowDetails: (value) => { returnFromPopup(true); close(); onShowDetails?.(value); }, onObserve: (value) => { returnFromPopup(true); close(); onObserve(value); } };
  const content = <ChatSurfacePortal ref={surfaceRef}><AgentChatView {...props} sendPrimary={CHAT_LEADS.includes(target)} /></ChatSurfacePortal>;
  const resizing = useRef(null);
  const resizedWidth = useRef(width);
  const endResizeRef = useRef(null);
  const endResize = useCallback(() => {
    if (!resizing.current) return;
    const next = resizedWidth.current;
    resizing.current = null;
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    setWidth(next);
    try { localStorage.setItem(CHAT_WIDTH, String(next)); } catch { /* storage optional */ }
  }, []);
  endResizeRef.current = endResize;
  useLayoutEffect(() => { if (inline) endResize(); }, [inline, endResize]);

  useLayoutEffect(() => {
    const node = surfaceRef.current;
    // Do not use a transient null inline/dock host while unmounting the obsolete floating shell.
    const container = popup?.body ?? (closed ? hidden.current : isFloating ? floatingHost : inline ? inlineRef.current : dockRef.current);
    if (node) node.hidden = closed;
    if (node && container && node.parentNode !== container) container.appendChild(node);
  }, [closed, inline, isFloating, floatingHost, popup]);
  useEffect(() => { if (target === 'chat') setClosed(false); }, [target]);
  useEffect(() => { if (presentationHidden) returnToColumn(); }, [presentationHidden]);
  useEffect(() => {
    if (!popup) return undefined;
    const win = popup.window;
    const close = () => { if (!win.closed) win.close(); };
    window.addEventListener('pagehide', close);
    window.addEventListener('beforeunload', close);
    const theme = new MutationObserver(() => {
      if (!win.closed) {
        win.document.documentElement.dataset.theme = document.documentElement.dataset.theme || '';
        win.document.documentElement.style.colorScheme = document.documentElement.style.colorScheme;
      }
    });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    return () => {
      theme.disconnect();
      window.removeEventListener('pagehide', close);
      window.removeEventListener('beforeunload', close);
    };
  }, [popup]);
  useEffect(() => { if (!isFloating) returnToColumn(); }, [isFloating]);
  useEffect(() => { if (isFloating) return undefined; const fit = () => setWidth(w => boundedWidth(w)); fit(); window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit); }, [isFloating]);
  useEffect(() => { if (inline) setFloating(false); }, [inline]);
  useEffect(() => { try { localStorage.setItem(CHAT_FLOAT, isFloating ? '1' : '0'); } catch { /* storage optional */ } }, [isFloating]);
  useEffect(() => {
    const move = (event) => { if (resizing.current) { resizedWidth.current = boundedWidth(resizing.current.width + resizing.current.x - event.clientX); setWidth(resizedWidth.current); } };
    const end = () => endResizeRef.current();
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => { end(); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); };
  }, []);

  const startResize = (event) => {
    if (inline || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    resizing.current = { width: event.currentTarget.parentElement.getBoundingClientRect().width || width, x: event.clientX };
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'ew-resize';
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic pointer */ }
  };
  const keyboardResize = (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const next = boundedWidth(resizedWidth.current + (event.key === 'ArrowLeft' ? 1 : -1) * (event.shiftKey ? 40 : 10));
    resizedWidth.current = next;
    setWidth(next);
    try { localStorage.setItem(CHAT_WIDTH, String(next)); } catch { /* storage optional */ }
  };
  const resize = <span className="agent-chat-resize" role="separator" aria-label="Resize agent chat" aria-orientation="vertical" tabIndex={0}
    aria-valuemin={DOCK_MIN} aria-valuemax={DOCK_MAX} aria-valuenow={width} onPointerDown={startResize} onKeyDown={keyboardResize} />;

  return <>
    <div ref={hidden} hidden={!closed} />
    <section className="agent-chat-inline" ref={inlineRef} aria-label="Agent chat companion" data-testid="agent-chat-inline" hidden={!inline || closed} />
    {popup && createPortal(<ChatPopOut onOpen={openPopup} onReturn={returnToColumn} blocked={blocked} />, popup.body)}
    <div className="agent-chat-dock-host">
      {isFloating && !popup && <FloatingDialog isOpen onClose={returnToColumn} title="CIMD lab agent" className="agent-chat-floating" ariaLabel="CIMD lab agent"
        defaultWidth={440} defaultHeight={720} minWidth={340} minHeight={400} placement="right" noBackdrop footer={null}
        storageKey="cimd.chat.dialog" singletonKey="cimd-lab-agent" testId="agent-chat-floating" disablePopOut>
        {!popup && <ChatPopOut onOpen={openPopup} onReturn={returnToColumn} blocked={blocked} />}
        <div className="agent-chat-floating-host" ref={setFloatingHost} />
      </FloatingDialog>}
    </div>
    <aside className="agent-chat-dock" ref={dockRef} aria-label="Agent chat companion" style={{ width }} data-testid="agent-chat-dock" hidden={inline || closed || isFloating}>
      <div className="agent-chat-dock-head">
        <span className="agent-chat-drag" role="button" tabIndex={0} title="Undock and move agent chat"
          onPointerDown={(event) => { if (event.button === 0) { event.preventDefault(); float(); } }}
          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); float(); } }}>
          <span className="agent-chat-grip" aria-hidden="true">⠿</span><strong>CIMD lab agent</strong><span className="agent-chat-drag-hint">Undock</span>
        </span>
        <button type="button" className="agent-chat-icon" aria-label="Pop out agent chat" title="Float, then open in a separate window" onClick={float}>↗</button>
        <button type="button" className="agent-chat-icon" aria-label="Close agent chat" title="Close agent chat" onClick={close}>×</button>
      </div>
      {resize}
    </aside>
    {content}
  </>;
}
