import { useEffect, useLayoutEffect, useRef, useState, useCallback, lazy, Suspense } from 'react';
import { api } from './api.js';
import { applyFontSize } from './console-shell/TopMenu.jsx';
import { storyKey, readView } from './story/StoryToggle.jsx';
import { returnLinkFor } from './return-link/returnTargets.js';
import ShellBar from './console-shell/ShellBar.jsx';
import { StoryBoundary } from './StoryBoundary.jsx';

// Story mode is loaded only when the viewer switches it on, so the page in Demo mode does not pay for it.
const StoryRoot = lazy(() => import('./StoryRoot.jsx'));
export const STORY_PREFIX = 'cimd';
import Learn from './views/Learn.jsx';
import PfView from './views/PfView.jsx';
import LabView from './views/LabView.jsx';
import TalkTrack from './views/TalkTrack.jsx';
import { useStory } from './views/useStory.js';
import TalkTrackDialog from "./talk-track/TalkTrackDialog.jsx";
import HelpDialog from "./help-dialog/HelpDialog.jsx";
import { HELP_SECTIONS } from "./helpContent";
import Stories from './views/Stories.jsx';
import H2View from './views/H2View.jsx';
import VerifyMark from "./components/VerifyMark.jsx";
import { AIRLINE } from './brand/airlineBrand.js';
// Opened from Customer Agent LAB (UC43 routes here): strip + header Back only; no tab or vertical is preselected.
import ReturnLink from "./return-link/ReturnLink.jsx";
import ModeModal from "./mode-modal/ModeModal.jsx";
import PfSignIn from './PfSignIn.jsx';
import { CHAT_LEADS } from './AgentCompanion.jsx';
import RunDetailsView from './views/RunDetailsView.jsx';
import useAgentChat from './useAgentChat.js';
import ConsoleRunView from './ConsoleRunView.jsx';
import { useRunDetails } from './views/runDetailsController.js';

function ChatTab() { return <div className="view"><h2>CIMD lab agent</h2><p>The Stories tab retells this lab for {AIRLINE.name}, alongside its travel, banking and healthcare packs.</p><p>Use the scripted guide to run the teaching server, inspect an explicit PingFederate probe, or explore the gateway simulation.</p></div>; }

export const TABS = [
  { id: 'console', label: 'Console' },
  { id: 'chat', label: 'Agent chat', View: ChatTab },
  { id: 'details', label: 'Details', View: RunDetailsView },
  { id: 'learn', label: 'Learn', View: Learn },
  { id: 'pf', label: 'PingFederate as server', View: PfView },
  { id: 'lab', label: 'Lab as server', View: LabView },
  { id: 'h2', label: 'CIMD on the MCP gateway', View: H2View },
  { id: 'stories', label: 'Stories', View: Stories },
  { id: 'talk', label: 'Talk track', View: TalkTrack },
];

// The Real-or-mock modal (shared mode-modal) replaces the old banner paragraph. This lab is mixed on purpose: direction 1 is always real PingFederate, direction 2 is the
// teaching server, the CIMD-on-the-MCP-gateway tab is a local simulation of a Ping release claim, so the lines say what is real, what is simulated and what is UNVERIFIED. Real (the
// Mock | Real switch) adds a PingFederate sign-in for the person at the page; the hosted copy stays in mock. The per-tab "Mode:" line and the H2 tab's own release banner stay.
export const MODE_LINES = {
  mock: 'Direction 1 calls the real PingFederate in PF_BASE_URL (off when unset); direction 2 is the lab\'s teaching server, which fetches the client_id document you give it. The CIMD on the MCP gateway tab is a local simulation of a Ping release claim, UNVERIFIED on our tenant.',
  real: 'Real adds a PingFederate sign-in (pi.flow), run server-side against the PingFederate in PF_BASE_URL; the lab keeps no token. Direction 2 is still the teaching server, and the CIMD on the MCP gateway tab is still a local simulation, UNVERIFIED on our tenant.',
  hosted: 'Hosted copy: direction 2 is the lab\'s teaching server, which fetches the client_id document you give it; direction 1 uses real PingFederate. State here is ephemeral, lost on restart, and kept per visitor: Reset clears only yours. The CIMD on the MCP gateway tab is a local simulation of a Ping release claim, UNVERIFIED on our tenant.',
};

export const MODE_PF = 'Mode: real PingFederate (direction 1) and the lab\'s teaching server (direction 2)';
export const MODE_H2 = 'Mode: local simulation of a Ping release claim (Mock or Live, chosen on this tab); not PingFederate, not the Ping gateway';

function readStored(key) { try { return localStorage.getItem(key); } catch { return null; } }
function writeStored(key, value) { try { localStorage.setItem(key, value); } catch { /* storage may be blocked */ } }

export default function App() {
  const [tab, setTab] = useState(() => { try { return new URLSearchParams(window.location.search).has('details') ? 'details' : 'console'; } catch { return 'console'; } });
  const [presenter, setPresenter] = useState(false);
  const [theme, setTheme] = useState(() => readStored('cimd-theme') ?? 'auto');
  const [fontStep, setFontStep] = useState(() => { try { const f = localStorage.getItem('cimd.font'); return ['S','M','L'].includes(f) ? f : 'M'; } catch { return 'M'; } });
  const [resetKey, setResetKey] = useState(0);
  const [chatResetKey, setChatResetKey] = useState(0);
  const [selectedTurnId, setSelectedTurnId] = useState(null);
  const [animatedRunId, setAnimatedRunId] = useState(null);
  const [, setDetailsRevision] = useState(0); // retained for existing reset wiring
  const [observation, setObservation] = useState(null);
  const [freshNavigation, setFreshNavigation] = useState(0);
  const [, setChatRevision] = useState(0); // retained for existing reset wiring
  const [consoleHeader, setConsoleHeader] = useState(null);
  const onConsoleHeader = useCallback((_view, extra) => setConsoleHeader(extra), []);
  const [resetNote, setResetNote] = useState('');
  const [hosted, setHosted] = useState(false);
  const [configDone, setConfigDone] = useState(false); // hosted is only known once /api/config has answered
  const [info, setInfo] = useState(null);
  const chat = useAgentChat({ resetKey: chatResetKey, source: info?.source });
  const [config, setConfig] = useState(null);
  const [realAuth, setRealAuth] = useState({ checked: false, available: false, subject: null });
  const [signInOpen, setSignInOpen] = useState(false);
  const [customer, setCustomer] = useState({ name: 'CIMD Lab', tagline: '' });
  const [vertical, setVertical] = useState(null);
  const [talkOpen, setTalkOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [storyOn, setStoryOn] = useState(() => readView(STORY_PREFIX) === 'story');
  const { story: talkStory } = useStory(vertical);
  const talkSteps = (() => {
    if (!talkStory) return [];
    const steps = []; let n = 0;
    for (const t of talkStory.intro) { n += 1; steps.push({ id: `i${n}`, title: 'Intro', say: t }); }
    for (const t of talkStory.talkTrack ?? []) { n += 1; steps.push({ id: `t${n}`, title: t.title ?? 'Step', say: t.say ?? t }); }
    return steps;
  })();

  useEffect(() => {
    setSelectedTurnId(null);
    setAnimatedRunId(null);
  }, [chatResetKey, info?.source]);

  useEffect(() => {
    let live = true;
    api.info().then((r) => { if (live && r.ok) setInfo(r.data); });
    api.realAuthConfig().then((r) => { if (live) setRealAuth((x) => ({ ...x, checked: true, available: r.ok && r.data?.available === true })); });
    api.config().then((r) => {
      if (!live) return;
      setConfigDone(true);
      if (!r.ok) return;
      if (r.data?.mode === 'hosted') setHosted(true);
      const c = r.data?.customer;
      if (c && typeof c.name === 'string') setCustomer(c);
      if (typeof c?.vertical === 'string') setVertical((v) => v ?? c.vertical);
      setConfig(r.data);
    });
    return () => { live = false; };
  }, []);

  // Branding from the server's validated customer config. Only a #rrggbb value is ever set as a colour. The page's own colours come from the shared
  // stylesheet; the customer's accent is used only as a decorative edge of the brand in the shell bar (--cust-accent-dark, the variant for the dark bar).
  useEffect(() => {
    const root = document.documentElement.style;
    const hex = /^#[0-9a-f]{6}$/i;
    const apply = (name, value) => { if (typeof value === 'string' && hex.test(value)) root.setProperty(name, value); else root.removeProperty(name); };
    apply('--cust-accent', customer.accent);
    apply('--cust-accent-dark', customer.accentDark);
    if (customer.name) document.title = customer.name;
  }, [customer]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme);
    writeStored('cimd-theme', theme);
  }, [theme]);
  useEffect(() => { applyFontSize(fontStep); try { localStorage.setItem('cimd.font', fontStep); } catch {} }, [fontStep]);

  // P toggles presenter mode, Esc leaves it. Keys with a modifier (browser and OS shortcuts), auto-repeat, and keys typed into a field or a
  // composition are ignored, so typing "p" in the client_id box never switches the page.
  useEffect(() => {
    const onKey = (event) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
      if (event.key === 'p' || event.key === 'P') setPresenter((p) => !p);
      else if (event.key === 'Escape') setPresenter(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const reset = async () => {
    setObservation(null); // a one-shot run-id handoff never survives Reset
    const r = await api.reset();
    setResetKey((k) => k + 1);
    // A failed server reset restores diagrams only; do not discard an otherwise usable conversation.
    if (r.ok) { setChatRevision((key) => key + 1); setChatResetKey((key) => key + 1); setDetailsRevision((key) => key + 1); setSelectedTurnId(null); setAnimatedRunId(null); }
    setResetNote(r.ok ? 'Reset: server state cleared and diagram positions restored.' : 'Diagram positions restored; the server reset call failed.');
    try { window.dispatchEvent(new CustomEvent('cimd:reset')); } catch { /* no window events */ }
  };
  // Exit in the Story bar: back to Demo, remembered, and ?story=1 dropped from the address so a reload stays in Demo.
  const leaveStory = () => {
    writeStored(storyKey(STORY_PREFIX), 'demo');
    try { const u = new URL(window.location.href); if (u.searchParams.has('story')) { u.searchParams.delete('story'); window.history.replaceState(null, '', u); } } catch { /* no address to tidy */ }
    setStoryOn(false);
  };
  // A run-id handoff is one shot. Opening its target keeps it for the target's mount; any other tab
  // consumes it instead of later applying a tester id to the gateway, or an old run to a new visit.
  const selectTab = (next) => {
    const kind = next === 'h2' ? 'h2' : next === 'lab' ? 'tester' : next === 'pf' ? 'probe' : null;
    if (next === 'pf') setFreshNavigation(key => key + 1);
    setObservation(current => next === 'pf' ? { kind: 'probe', runId: null } : current?.kind === kind ? { ...current } : null);
    if (next === 'console') {
      const turn = chat.turns[chat.turns.length - 1];
      setSelectedTurnId(turn?.id ?? null); setAnimatedRunId(turn?.run?.details?.runId ?? null);
      try { sessionStorage.setItem('agentRun.console:cimd-details', JSON.stringify('console')); } catch { /* this page only */ }
    }
    if (next === 'details') {
      const turn = chat.turns[chat.turns.length - 1];
      setSelectedTurnId(turn?.id ?? null);
      // The kit's startConsoleViewOf already honors ?details=1; no URL rewrite is necessary.
      setAnimatedRunId(turn?.run?.details?.runId ?? null);
      try { sessionStorage.setItem('agentRun.console:cimd-details', JSON.stringify('details')); } catch { /* this page only */ }
    }
    setTab(next);
  };
  const showDetails = (turn = null) => { // retained for the shared run-link adapter
    setSelectedTurnId(turn?.id ?? null);
    setAnimatedRunId(turn?.run?.details?.runId ?? null);
    setObservation(null);
    // The kit's destination switch preserves the same mounted agent and composer.
    try { sessionStorage.setItem('agentRun.console:cimd-details', JSON.stringify('details')); } catch { /* this page only */ }
    setTab('details');
  };
  const selectPendingTurn = useCallback((turnId) => {
    setSelectedTurnId(turnId);
    setAnimatedRunId(null);
  }, []);
  const [detailsSelected, setDetailsSelected] = useState(null);
  const run = useRunDetails({ turns: chat.turns, selectedTurnId, animatedRunId });
  const sendFromDetails = async (message) => {
    setDetailsSelected(null);
    const answer = await chat.send(message, { onPending: selectPendingTurn, retainFailure: true, afterClear: chat.turns.length === 0 });
    if (answer) {
      setSelectedTurnId(answer.turnId);
      setAnimatedRunId(answer.run?.details?.runId ?? null);
    }
    return answer;
  };
  const observe = (next) => {
    setObservation(next ? { ...next } : null);
    setTab({ h2: 'h2', tester: 'lab', probe: 'pf' }[next.kind] ?? 'console');
  };
  const Active = tab === 'console' || tab === 'details' ? null : TABS.find((t) => t.id === tab)?.View ?? null;
  const changeMode = async (next) => {
    const r = await api.setMode(next);
    if (r.ok) {
      setInfo((x) => ({ ...x, source: r.data?.source ?? next, mode: r.data?.source ?? next }));
      if (next === 'real') setSignInOpen(true);
      else { setSignInOpen(false); setRealAuth((x) => ({ ...x, subject: null })); }
    }
  };

  const shellBar = {
    brand: { mark: 'CG', name: customer.name },
    postman: { repo: 'curtismu7/cimd-lab', slug: 'cimd-lab' },
    mode: info && configDone && !hosted && tab !== 'h2' ? { value: info.source === 'real' ? 'real' : 'mock', onChange: changeMode, realAvailable: info.realAvailable !== false } : undefined,
    showSignIn: !presenter && info?.source === 'real' && realAuth.checked && realAuth.available,
    signedIn: { subject: realAuth.subject, onSignIn: () => setSignInOpen(true), onSignOut: () => { setRealAuth((x) => ({ ...x, subject: null })); setSignInOpen(false); } },
    theme: { value: theme, onChange: setTheme },
    fontSize: { value: fontStep, onChange: setFontStep },
    present: { active: presenter, onToggle: () => setPresenter((p) => !p), label: 'Presenter mode (P)' },
    talkTrack: { active: talkOpen, onToggle: () => setTalkOpen((v) => !v) },
    help: { onClick: () => setHelpOpen(true), title: 'What this lab is, and what is simulated' },
    onReset: !presenter ? reset : undefined,
    demoStory: { value: storyOn ? 'story' : 'demo', onChange: next => { writeStored(storyKey(STORY_PREFIX), next); setStoryOn(next === 'story'); } },
    returnTo: !presenter ? returnLinkFor('cimd') : null,
    shelf: true,
    extra: !presenter ? {
      node: <><VerifyMark id="cimd-lab" />{['console', 'details'].includes(tab) ? consoleHeader?.node : null}</>,
      sheet: <><VerifyMark id="cimd-lab" />{['console', 'details'].includes(tab) ? consoleHeader?.sheet : null}</>,
    } : undefined,
    nav: { items: TABS, current: tab, onSelect: selectTab },
  };
  const consoleHome = useRef(null);
  const workflowSlot = useRef(null);
  const agentHost = useRef(null);
  const workflowChat = ['stories', 'talk'].includes(tab);
  const consoleTab = ['console', 'details'].includes(tab);
  const placeAgent = useCallback(({ host }) => {
    agentHost.current = host;
    if (!host) return;
    const target = tab === 'console' || tab === 'details' ? consoleHome.current?.querySelector('[data-testid="ca-agent-slot"]') : workflowChat ? workflowSlot.current : host.parentElement;
    target?.append(host);
    host.style.display = target && !presenter && (consoleTab || workflowChat) ? 'contents' : 'none';
    if (target && !presenter && (consoleTab || workflowChat)) host.removeAttribute('aria-hidden');
    else host.setAttribute('aria-hidden', 'true');
  }, [tab, workflowChat, presenter, consoleTab]);
  useLayoutEffect(() => {
    // The portal commits after its slot's ref callback. On the next parent layout,
    // find that same host (including after a slot was replaced by navigation).
    const host = agentHost.current ?? consoleHome.current?.querySelector('.ca-agent-host');
    if (host) placeAgent({ host });
  });
  const consoleView = <ConsoleRunView chat={{ ...chat, source: info?.source }} run={{ ...run, selectedTurnId, selected: detailsSelected, onSelect: setDetailsSelected, onReplay: () => { setDetailsSelected(null); run.live.replay(); } }} shellBar={shellBar} onSend={sendFromDetails} onShowDetails={showDetails} onOpenChat={() => { try { sessionStorage.setItem('agentRun.console:cimd-details', JSON.stringify('console')); } catch {} setTab('console'); }} onObserve={observe} onNavigate={selectTab} resetMessage={resetNote} onReset={reset} resetKey={chatResetKey} destination={tab} onDestinationChange={setTab} onViewChange={onConsoleHeader} agentSlotRef={placeAgent} />;
  return (
    <div className={`app${presenter ? ' presenter' : ''}`}>
      <ShellBar {...shellBar} />
      <div className={consoleTab ? 'console-shell-page' : 'workflow-agent'} hidden={!consoleTab}>
        {tab === 'console' && <ReturnLink app="cimd" />}
        <div ref={consoleHome}>{consoleView}</div>
      </div>
      {!presenter && info?.source === 'real' && realAuth.checked && realAuth.available && !realAuth.subject && (
        <PfSignIn open={signInOpen} onClose={() => setSignInOpen(false)} onSignedIn={(data) => { setRealAuth((x) => ({ ...x, subject: data.subject ?? null })); setSignInOpen(false); }} />
      )}
      {/* aria-label turns the page div into a landmark for the mode line and tagline (axe "region");
          the <main> inside stays top-level, so use a generic region, not a second main. */}
      {!consoleTab && <div className="page">
        <div role="region" aria-label="CIMD Lab content" className="page-region">
          <ReturnLink app="cimd" />
          <p className="mode" data-testid="mode">{tab === 'h2' ? MODE_H2 : MODE_PF}</p>
          {customer.tagline ? <p className="tagline">{customer.tagline}</p> : null}
        </div>
        {!presenter && info && info.source === 'real' && realAuth.subject && (
          <p className="banner" role="status">Signed in as <strong>{realAuth.subject}</strong> through real PingFederate pi.flow.</p>
        )}
        <p className="sr-only" role="status">{resetNote}</p>
        {/* The labelled main is a navigated page, not a tabpanel; the shell's links use aria-current="page". */}
        <div className="app-workspace">
          <main aria-label={TABS.find(item => item.id === tab).label}>
            <Active key={tab === 'pf' && !observation ? `pf-fresh-${freshNavigation}` : tab === 'pf' && observation?.kind === 'probe' ? `${observation.runId ?? 'fresh'}-${freshNavigation}` : undefined} resetKey={resetKey} presenter={presenter} vertical={vertical} setVertical={setVertical} source={info?.source} observation={observation} onObserve={observe} />
          </main>
          <div className="app-workspace-companion" hidden={!workflowChat || presenter}>
            <aside aria-label="Agent chat companion" ref={workflowSlot} />
            {tab === 'chat' && CHAT_LEADS.includes(tab) ? <p className="hint">Use the Console for the scripted guide and run evidence.</p> : null}
          </div>
        </div>
      </div>}
      <ModeModal mode={info && configDone ? (info.source === 'real' ? 'real' : 'mock') : null} lines={{ ...MODE_LINES, mock: hosted ? MODE_LINES.hosted : MODE_LINES.mock }} suppress={storyOn} storageKey="cimd-mode" />
      <TalkTrackDialog isOpen={talkOpen} onClose={() => setTalkOpen(false)} talk={talkSteps} />
      <HelpDialog isOpen={helpOpen} onClose={() => setHelpOpen(false)} sections={HELP_SECTIONS} docsUrl='https://github.com/curtismu7/cimd-LAB#readme' />
      {storyOn && !presenter ? (
        <StoryBoundary onExit={leaveStory}>
          <Suspense fallback={null}>
            <StoryRoot onExit={leaveStory} prefix={STORY_PREFIX} />
          </Suspense>
        </StoryBoundary>
      ) : null}
    </div>
  );
}
