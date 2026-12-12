// Console first, then Show details opens the unchanged Agent + Evidence UI
// (docs/specs/2026-12-08-console-then-details.md).
import { StrictMode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import ConsoleViews, { nextConsoleStep, refusalOf, startConsoleViewOf, stackedContentHeight } from "./ConsoleViews";
import { runProgress } from "./ConsoleFlow";
import { AgentSlot } from "./AgentSlot";
import AgentColumn from "./AgentColumn";
import AgentRunLayout from "./AgentRunLayout";
import ShellBar from "../top-menu/ShellBar";
import useAutoStory from "../story/useAutoStory.js";
import { useDiagramHeight } from "./useConsoleWidths";
import TopologyView, { compactConsoleLayout, compactRouteClear, compactSuppliedGraph, consoleLegend, consoleRoute, diagramCaption, fitConsoleRoutes, graphWithRunHops, diagramContentHeight, diagramLabelContentHeight, phoneLabelAt, PHONE_LABELS, routeArrows, consoleLabelPoint, topologyForConsole, ConsoleRouteFit } from "./TopologyView";
import { tokensOf } from "./tokenChain";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToString } from "react-dom/server";
import { STARTUP_GREETING } from "./startupGreeting";

vi.mock("../story/useAutoStory.js", async (load) => {
  const mod = await load();
  return { default: vi.fn(mod.default) };
});

// The fitter verifies its completed viewport write. The default mock mirrors
// that state; a few races replace it with a deferred writer.
const viewport = vi.hoisted(() => ({ x: 0, y: 0, zoom: 1 }));
const rf = vi.hoisted(() => ({ statefulNodes: false, fitView: vi.fn(() => Promise.resolve(true)), setViewport: vi.fn((next) => { Object.assign(viewport, next); return Promise.resolve(true); }), getViewport: () => viewport, getNodes: () => [], remeasure: vi.fn() }));
const flowMoveStart = vi.hoisted(() => ({ current: null }));
const captionMeasure = vi.hoisted(() => ({ current: null }));
const diagramOptions = vi.hoisted(() => ({ current: null }));
vi.mock("./useConsoleWidths", async (load) => {
  const actual = await load();
  return { ...actual, useDiagramHeight: (...args) => { diagramOptions.current = args[1]; return actual.useDiagramHeight(...args); } };
});

const media = vi.hoisted(() => ({ compact: false, phone: false, reduced: true, modal: false, short: false, width: 1180 }));

vi.mock("./useAgentPlacement", async (importOriginal) => {
  const useAgentPlacement = (await importOriginal()).default;
  return { default: (props) => ({ ...useAgentPlacement(props), place: media.modal ? "window" : "dock", modalReason: media.modal ? "Put the agent back before starting over." : "" }) };
});

vi.mock("@xyflow/react", async (importOriginal) => {
  const actual = await importOriginal();
  const React = await import("react");
  const provider = ({ children }) => <div>{children}</div>;
  return {
    Background: () => null, BackgroundVariant: { Dots: "dots" }, Controls: () => <span data-testid="inherited-zoom-controls" />, getBezierPath: actual.getBezierPath, getStraightPath: actual.getStraightPath, getViewportForBounds: actual.getViewportForBounds,
    Handle: () => null, MarkerType: { ArrowClosed: "arrow" }, Panel: ({ children }) => <div>{children}</div>, Position: { Top: "top", Bottom: "bottom", Left: "left", Right: "right" },
    ReactFlow: ({ nodes = [], edges = [], nodeTypes, children, onMoveStart, onNodesChange }) => { flowMoveStart.current = onMoveStart; return <div data-testid="console-topology-mock" onPointerDown={(event) => onMoveStart?.(event)} onDoubleClick={() => { const node = nodes.find((n) => n.id === "agent"); if (node) onNodesChange?.([{ id: "agent", type: "position", dragging: true, position: { x: 311, y: 77 } }]); }}><div><svg>{children}</svg></div><span data-testid="console-edge-classes">{edges.map((e) => `${e.id}:${e.className}`).join(",")}</span><span data-testid="console-nodes">{nodes.map((n) => `${n.id}:${n.position.x},${n.position.y}:${n.data?.state || "seen"}:${n.data?.sub || ""}:${n.data?.refused ? "refused" : ""}:${n.data?.on ? "selected" : ""}`).join(",")}</span><span data-testid="console-edges">{edges.map((e) => `${e.id}:${e.sourceHandle}>${e.targetHandle}:${e.data?.sag || 0}:${e.className || ""}`).join(",")}</span><span data-testid="console-edge-endpoints">{edges.map((e) => `${e.id}:${e.source}>${e.target}`).join(",")}</span><span data-testid="console-edge-styles">{edges.map((e) => `${e.id}:${e.style["--lane"]}:${e.markerEnd?.color || ""}`).join(",")}</span>{nodes.map((n) => { const Node = nodeTypes[n.type]; return <div key={n.id}><Node data={n.data} /></div>; })}</div>; },
    ReactFlowProvider: provider, useNodesInitialized: () => true,
    useNodesState: (initial) => {
      const [nodes, setNodes] = React.useState(initial);
      const onChange = React.useCallback((changes) => setNodes((current) => current.map((node) => {
        const change = changes.find((item) => item.id === node.id);
        return change?.type === "position" && change.position ? { ...node, position: change.position } : node;
      })), []);
      return [nodes, setNodes, onChange];
    }, useReactFlow: () => rf, useUpdateNodeInternals: () => rf.remeasure,
  };
});
vi.mock("../diagram-kit/DiagramKit.jsx", () => ({
  ArrowNoLabel: () => null, EdgeLabels: ({ items, onSelect, onPlacementChange }) => { const publish = onPlacementChange; captionMeasure.current = publish; return <><button type="button" data-testid="diagram-publish-labels" onClick={() => publish?.(new Map([["h1", { x: 95, y: 102, w: 190, h: 34 }], ["h2", { x: 95, y: -40, w: 190, h: 34 }]]))}>measurement fixture</button><button type="button" data-testid="diagram-clear-labels" onClick={() => publish?.(new Map())}>empty measurement fixture</button><button type="button" data-testid="diagram-publish-short-labels" onClick={() => publish?.(new Map([["h1", { x: 95, y: 30, w: 190, h: 34 }], ["h2", { x: 95, y: 80, w: 190, h: 34 }]]))}>later measurement fixture</button><span data-testid="label-endpoints">{items.map((item) => `${item.id}:${item.source}>${item.target}`).join(",")}</span>{items.map((item) => <div key={item.id} data-testid={`dk-label-${item.id}`} data-lane={item.style?.["--lane"]} data-state={item.dim ? "pending" : "complete"} title={item.title} onClick={() => onSelect(item)}>{item.text}</div>)}</>; }, FitOpen: ({ fitView }) => <button type="button" data-testid="passport-close-fit" onClick={() => fitView({ padding: 0.12, maxZoom: 1 })}>Close passport fit</button>,
  Passport: ({ p }) => <pre data-testid="node-passport">{JSON.stringify(p)}</pre>, PassportActions: { Provider: ({ children }) => children },
}));
vi.mock("../diagram-kit/diagramKit.js", async (importOriginal) => ({ ...await importOriginal(), DETOUR_SAG: 44, sidePoint: () => ({ x: 0, y: 0 }) }));
vi.mock("./FlowView", () => ({ useContainerFit: () => ({ current: null }) }));
vi.mock("./FlowControls", () => ({ useMediaQuery: (query) => {
  if (query.includes("max-height")) return media.short;
  if (query.includes("600px")) return media.phone;
  if (query.includes("max-width")) {
    const maximum = Number(query.match(/max-width:\s*(\d+)px/)?.[1]);
    // Override compact cases explicitly, but keep distinct viewport queries distinct.
    return media.compact || (Number.isFinite(maximum) && media.width <= maximum);
  }
  return media.reduced;
} }));

const b64 = (value) => btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const TOKEN = [b64({ alg: "HS256", typ: "JWT" }), b64({ iss: "https://mock.example", aud: "orders", sub: "casey" }), "made-up-signature"].join(".");
const hops = [
  { n: 1, kind: "prompt", from: "browser", to: "agent", verdict: "ok", title: "Ask the agent", mock: true, request: { body: { text: "Where is my order?" } }, response: { body: { text: "Read the Company." } } },
  { n: 2, kind: "sign-in", from: "agent", to: "idp", verdict: "deny", title: "Sign-in refused", mock: true, label: "The test policy requires a different identity.", decision: { by: "Order access policy", reasons: ["The supplied sign-in request is outside the allowed audience."] }, request: { body: { access_token: TOKEN } }, response: { status: 403, body: { error: "access_denied", reason: "Order access policy: audience not allowed" } } },
];
const prompts = [
  { id: "order", text: "Where is my order?", category: "Your order" },
  { id: "unknown", text: "A very unusual request with enough words to wrap on a small screen without leaving the panel", category: "Your order" },
  { id: "refused", text: "Try the refusal", category: "Stopping cases", outcome: "DENY" },
];
const Json = ({ value, label }) => <pre aria-label={label}>{JSON.stringify(value)}</pre>;
function MountedComposer({ onAsk, running = false, fillOnly = false, pickerRef = null }) {
  const [draft, setDraft] = useState("");
  const latest = useRef(draft);
  latest.current = draft;
  return <AgentColumn agent={{ name: "Preset agent" }} composer={{ kind: "chat", running, value: draft, pickerRef, preset: { fillOnly }, onChange: setDraft, onSubmit: () => { onAsk(latest.current); setDraft(""); } }} />;
}
function Agent({ turns, surface = "" }) {
  // The real AgentColumn is tested elsewhere. This stable sentinel proves ConsoleViews never moves it between React trees.
  return <section className={surface} data-testid="one-agent"><input aria-label="Persistent draft" defaultValue="" /><ol>{turns.map((t) => <li key={t.id}>{t.you}: {t.text}</li>)}</ol></section>;
}
const turns = [{ id: "one", you: "Where is my order?", text: "A long answer. ".repeat(30) }];
function fixture(overrides = {}) {
  const { initialWidths, ...propsOverrides } = overrides;
  if (initialWidths) localStorage.setItem("agentRun.console-widths:/console-test/", JSON.stringify(initialWidths));
  const onAsk = vi.fn();
  const stepForward = vi.fn();
  const onSelect = vi.fn();
  const onFill = vi.fn();
  const props = {
    labId: "/console-test/", prompts, busy: false, onAsk, onFill,
    agent: <Agent turns={turns} />, shellBar: { brand: { mark: "CT", name: "Console test" } },
    layoutProps: { onStartOver: vi.fn(), evidence: <aside data-testid="details-evidence">Evidence</aside> }, details: (slot) => <main data-testid="unchanged-details">Unchanged details{slot}</main>,
    run: { hops, shown: hops, live: { shown: hops, done: true, playing: false, stepForward }, selected: null, onSelect, onClose: vi.fn(), JsonView: Json, mode: "mock", runKey: "run-one" },
    ...propsOverrides,
  };
  const viewRun = props.run;
  const stepEnabled = nextConsoleStep({ hops: viewRun.hops, live: viewRun.live });
  const steppedAgent = props.composerStep ? <AgentColumn agent={{ name: "Step agent" }} composer={{ kind: "chat", value: "draft", onChange: vi.fn(), onSubmit: onAsk, step: { disabled: !stepEnabled, onStep: () => { if (stepEnabled) viewRun.live.stepForward(); }, title: stepEnabled ? "Reveal one entry from the current run; sends nothing" : viewRun.live?.held ? "The current step is held; answer its approval before revealing another entry" : "Available while an existing run is paused with another entry to reveal" } }} /> : props.agent;
  delete props.composerStep;
  return { ...props, onAsk, onFill, stepForward, onSelect, result: render(<ConsoleViews {...props} agent={steppedAgent} />) };
}
beforeEach(() => {
  // A picked prompt types itself unless reduced motion is asked for; these tests read an instant fill (chatControls tests the typing).
  vi.stubGlobal("matchMedia", (query) => ({ matches: query.includes("reduced-motion") ? media.reduced : query.includes("max-height") ? media.short : query.includes("600px") ? media.phone : query.includes("max-width") ? media.compact : false, media: query, addEventListener() {}, removeEventListener() {} }));
  localStorage.clear(); sessionStorage.clear(); media.compact = false; media.phone = false; media.reduced = true; media.modal = false; media.short = false; media.width = 1180; rf.statefulNodes = false; flowMoveStart.current = null;
  Object.assign(viewport, { x: 0, y: 0, zoom: 1 });
  rf.fitView.mockClear(); rf.setViewport.mockReset(); rf.setViewport.mockImplementation((next) => { Object.assign(viewport, next); return Promise.resolve(true); }); rf.getViewport = () => viewport; rf.remeasure.mockClear(); rf.getNodes = () => [];
  window.history.replaceState(null, "", "/console-test/");
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("29.1-29.3: one persistent agent, Console default, one shell", () => {
  test("Console uses A2A's light Ping Identity shell; Details keeps the standard brand", () => {
    fixture();
    expect(screen.getByTestId("shell-bar")).toHaveClass("shell-bar--console");
    expect(screen.getByRole("img", { name: "Ping Identity" })).toBeInTheDocument();
    const shellCss = readFileSync(join(process.cwd(), "src/top-menu/top-menu.css"), "utf8");
    // This stays light under dark themes and fixes --on-box locally: the shared dark header cannot leak through.
    expect(shellCss).toMatch(/--on-box: var\(--console-shell-text\);/);
    expect(shellCss).toMatch(/\.shell-bar--console \.top-menu__row \.seg button\[aria-disabled\]:not\(\[aria-disabled="false"\]\) \{ opacity: 1; background: var\(--on-accent\); color: var\(--on-box\); \}/);
    expect(shellCss).toMatch(/\.shell-bar--console \.top-menu__row \.tbtn\s*\{\s*color: var\(--on-box\);/);
    expect(shellCss).not.toMatch(/\.shell-bar--console \.top-menu__row \.seg button\[aria-pressed="true"\] \{ color: var\(--text\);/);
    expect(shellCss).toMatch(/\.shell-bar--console \.top-menu__row \.tbtn \.ic\s*\{\s*color: var\(--on-box\);/);
    expect(readFileSync(join(process.cwd(), "src/top-menu/top-menu.css"), "utf8")).toContain(".shell-bar.shell-bar--std.shell-bar--console");
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(screen.getByTestId("shell-bar")).not.toHaveClass("shell-bar--console");
    expect(screen.queryByRole("img", { name: "Ping Identity" })).toBeNull();
    expect(screen.getByTestId("shell-brand")).toHaveTextContent("Console test");
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(screen.queryByText("Console test")).toBeNull();
    expect(screen.getAllByTestId("shell-bar")).toHaveLength(1);
  });

  test("the empty Console chat greets, resets its draft with the existing handler and keeps Details' explanation", async () => {
    const clear = vi.fn();
    function Chat() {
      const [draft, setDraft] = useState("");
      const [messages, setMessages] = useState([]);
      const starter = { title: "Task-specific fixture", blurb: "Keep this educational explanation." };
      return <ConsoleViews labId="/greeting-console/" prompts={prompts} agent={<AgentColumn agent={{ name: "Console agent" }} turns={messages} starter={starter} composer={{ kind: "chat", value: draft, onChange: setDraft, onSubmit: () => { setMessages([{ id: 1, you: draft, text: "Unchanged answer" }]); setDraft(""); } }} />} shellBar={{ brand: { mark: "CT", name: "Greeting Console" }, onReset: () => { clear(); setMessages([]); } }} layoutProps={{ onStartOver: () => { clear(); setMessages([]); }, evidence: <aside>Evidence</aside> }} details={(slot) => <main>{slot}</main>} run={{ hops: [], shown: [], mode: "mock", JsonView: Json }} />;
    }
    render(<Chat />);
    expect(screen.getByTestId("starters")).toHaveTextContent(STARTUP_GREETING);
    expect(screen.getByTestId("starters")).toHaveTextContent("Keep this educational explanation.");
    const consoleCss = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(consoleCss).toContain(".console-view [data-flow=\"console\"] .agentcol__body:has(.starters) { flex: 0 0 auto; min-height: 0; }");
    expect(consoleCss).toContain(".console-view [data-flow=\"console\"] .agentcol__scroll:has(> .starters) { min-height: 0; }");
    fireEvent.change(screen.getByTestId("composer-input"), { target: { value: "Where is my order?" } });
    fireEvent.click(screen.getByTestId("composer-send"));
    expect(screen.queryByTestId("starters")).toBeNull();
    expect(screen.getByTestId("turn-answer-text")).toHaveTextContent("Unchanged answer");
    fireEvent.click(screen.getByTestId("reset"));
    await waitFor(() => expect(clear).toHaveBeenCalled());
    expect(screen.getByTestId("starters")).toHaveTextContent(STARTUP_GREETING);
    fireEvent.click(screen.getByTestId("extra-view-switch"));
    expect(screen.getByTestId("starters")).toHaveTextContent("Keep this educational explanation.");
  });

  test("Console opens first, query overrides it, and the last view is remembered per lab", () => {
    expect(startConsoleViewOf("/console-test/", undefined, "")).toBe("console");
    expect(startConsoleViewOf("/console-test/", undefined, "?details=1")).toBe("details");
    expect(startConsoleViewOf("/console-test/", undefined, "?story=1")).toBe("details");
    expect(startConsoleViewOf("/console-test/", undefined, "?story=1", true)).toBe("console");
    expect(startConsoleViewOf("/console-test/", undefined, "?story=0")).toBe("console");
    for (const search of ["?classic=1", "?full=1", "?consumer=1", "?site=1"]) expect(startConsoleViewOf("/console-test/", undefined, search)).toBe("console");
    sessionStorage.setItem("agentRun.console:/console-test/", "details");
    expect(startConsoleViewOf("/other-lab/", undefined, "")).toBe("console");
    expect(startConsoleViewOf("/console-test/", undefined, "")).toBe("details");
    for (const env of ["classic", "full", "consumer", "site"]) {
      expect(startConsoleViewOf(`/query-${env}/`, env, "?details")).toBe("details");
      expect(startConsoleViewOf(`/story-${env}/`, env, "?story=1")).toBe("details");
      expect(startConsoleViewOf(`/story-${env}/`, env, "?story=1", true)).toBe("console");
      expect(startConsoleViewOf(`/console-${env}/`, "details", `?${env}`)).toBe("console");
      sessionStorage.setItem(`agentRun.console:/saved-${env}/`, "details");
      expect(startConsoleViewOf(`/saved-${env}/`, env, "")).toBe("details");
    }
    sessionStorage.clear();
    expect(startConsoleViewOf("/console-test/", "classic", "")).toBe("console");
    sessionStorage.setItem("agentRun.console:/console-test/", "classic");
    expect(startConsoleViewOf("/console-test/", undefined, "")).toBe("console");
  });

  test("development StrictMode keeps the one portal host attached and removes it on real unmount", () => {
    const { result, ...props } = fixture();
    result.unmount();
    const view = render(<StrictMode><ConsoleViews {...props} /></StrictMode>);
    const host = document.querySelector(".ca-agent-host");
    expect(host?.parentNode).toBe(screen.getByTestId("ca-agent-slot"));
    expect(screen.getByTestId("one-agent")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Persistent draft"), { target: { value: "survives Strict Effects" } });
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(host?.parentNode).toBe(screen.getByTestId("ca-agent-slot"));
    expect(screen.getByTestId("unchanged-details")).toContainElement(host);
    expect(screen.getByLabelText("Persistent draft")).toHaveValue("survives Strict Effects");
    expect(document.querySelectorAll(".ca-agent-host")).toHaveLength(1);
    cleanup();
    expect(document.querySelector(".ca-agent-host")).toBeNull();
  });

  test("Show details and back preserve the agent and draft; only Details offers the outer Story control", () => {
    const f = fixture({ shellBar: {
      brand: { mark: "CT", name: "Console test" },
      demoStory: { value: "demo", onChange: vi.fn() },
    } });
    const draft = screen.getByLabelText("Persistent draft");
    fireEvent.change(draft, { target: { value: "keep this unfinished draft" } });
    expect(document.querySelector('[data-testid="shell-bar"')).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Classic view" })).toBeNull();
    expect(screen.queryByTestId("story-toggle-demo")).toBeNull();
    expect(screen.queryByText("Not rendered by ConsoleViews.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(screen.getByTestId("unchanged-details")).toBeTruthy();
    expect(screen.getByTestId("story-toggle-demo")).toBeInTheDocument();
    expect(screen.getByLabelText("Persistent draft")).toBe(draft);
    expect(draft.value).toBe("keep this unfinished draft");
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(draft.value).toBe("keep this unfinished draft");
    expect(f.onAsk).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem("agentRun.console:/console-test/"))).toBe("console");
  });

  test("the shared external Console host compacts its phone header without lab ShellBar CSS", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(css).toMatch(/@media \(max-width: 600px\)[\s\S]*\.console-host--console > \.shell-bar\s*\{[^}]*min-height:\s*36px;/);
    expect(css).toMatch(/\.console-host--console > \.shell-bar \.shell-brand,\s*\.console-host--console > \.shell-bar \.shell-bar__nav\s*\{\s*display:\s*none;\s*\}/);
    expect(css).toMatch(/\.console-host--console > \.shell-bar \.top-menu\s*\{[^}]*margin-left:\s*auto;/);
    expect(css).toMatch(/\.console-host--console > \.shell-bar \.top-menu__row\s*\{\s*justify-content:\s*flex-end;\s*\}/);
  });

  test("an external shell preserves its own controls and never nests its emitted destination switches", async () => {
    sessionStorage.setItem("agentRun.console:/external-console/", JSON.stringify("console"));
    function ExternalShell() {
      const [current, setCurrent] = useState({ view: "console", extra: null });
      const [locked, setLocked] = useState(false);
      const onViewChange = useCallback((view, extra, demoStory) => setCurrent({ view, extra, demoStory }), []);
      const labExtra = useMemo(() => ({ node: <button onClick={() => setLocked((v) => !v)}>Lab control {locked ? "locked" : "open"}</button>, sheet: <span>Phone lab control {locked ? "locked" : "open"}</span> }), [locked]);
      const demoStory = { ...current.demoStory, disabledReason: locked ? "Lab workflow locked Story" : undefined };
      return <><ShellBar extra={{ node: <>{labExtra.node}{current.extra?.node}</>, sheet: <>{labExtra.sheet}{current.extra?.sheet}</> }} brand={{ mark: "CT", name: "External Console test" }} demoStory={demoStory} />
        <ConsoleViews externalHeader view={current.view} onViewChange={onViewChange} labId="/external-console/" prompts={[{ id: "refund", text: "refund $120", outcome: "allowed" }]} agent={<Agent turns={[]} />}
          story={{ mode: "mock", modeKnown: true, runHops: () => [], answerHold: () => {}, overrides: null }}
          shellBar={{ brand: { mark: "CT", name: "External Console test" }, demoStory }} layoutProps={{ onStartOver: vi.fn(), evidence: <aside>Evidence</aside> }}
          details={(slot) => <main data-testid="unchanged-details">Unchanged details{slot}</main>} run={{ hops: [], shown: [], mode: "mock", JsonView: Json }} /> </>;
    }
    render(<ExternalShell />);
    expect(document.querySelectorAll('[data-testid="shell-bar"]').length).toBe(1);
    expect(await screen.findByRole("button", { name: "Lab control open" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(screen.getByText("Phone lab control open")).toBeTruthy();
    expect(screen.getByTestId("story-toggle-demo")).toBeInTheDocument();
    screen.getByTestId("extra-view-switch-sheet").focus();
    fireEvent.click(screen.getByTestId("extra-view-switch-sheet"));
    expect(screen.queryByTestId("menu-sheet")).toBeNull();
    expect(screen.getByRole("button", { name: "Menu" })).toHaveFocus();
    expect(await screen.findByTestId("unchanged-details")).toBeTruthy();
    await screen.findByRole("button", { name: "Console view" });
    expect(document.querySelectorAll('[data-testid="shell-bar"]').length).toBe(1);
    expect(screen.queryByRole("button", { name: "Show details" })).toBeNull();
    expect(screen.getByRole("button", { name: "Console view" })).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-toggle-story"));
    expect(screen.getByTestId("story-toggle-story")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getAllByRole("button", { name: "Lab control open" })[0]);
    expect(screen.getByRole("button", { name: "Lab control locked" })).toBeTruthy();
    expect(screen.getByTestId("story-toggle-story")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("story-toggle-story")).toHaveAttribute("title", "Lab workflow locked Story");
    expect(screen.queryByRole("button", { name: "Show details" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    fireEvent.click(screen.getByTestId("extra-view-switch-sheet"));
    expect(screen.queryByTestId("menu-sheet")).toBeNull();
    await screen.findByRole("button", { name: "Show details" });
    expect(screen.queryByRole("button", { name: "Console view" })).toBeNull();
    expect(screen.getByTestId("story-toggle-demo")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Lab control locked" })).toBeTruthy();
  });

  test("the unchanged Details page's AgentSlot receives the persistent agent AND its run layout", () => {
    fixture({ details: <main data-testid="slot-details"><AgentSlot /></main>, layoutProps: { evidence: <aside data-testid="details-evidence">Evidence</aside> } });
    const agent = screen.getByTestId("one-agent");
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    const page = screen.getByTestId("slot-details");
    expect(within(page).getByTestId("one-agent")).toBe(agent);
    expect(within(page).getByTestId("agent-run")).toContainElement(agent);
    expect(within(page).getByTestId("details-evidence")).toBeTruthy();
    expect(within(page).getByTestId("agent-split").getAttribute("aria-label")).toBe("Agent column width");
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(screen.getByTestId("one-agent")).toBe(agent);
  });

  test("legacy element Details wrapper receives one full persistent placement layout", () => {
    const legacy = <main data-testid="legacy-details"><AgentSlot /></main>;
    fixture({ details: legacy });
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(screen.getAllByTestId("agent-run")).toHaveLength(1);
    expect(screen.getAllByTestId("agent-split")).toHaveLength(1);
    expect(screen.getByTestId("details-evidence")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(screen.getAllByTestId("agent-run")).toHaveLength(1);
    expect(screen.queryByTestId("details-evidence")).toBeNull();
  });

  test.each([
    ["at the root", <AgentRunLayout agent={<AgentSlot />} />],
    ["inside a wrapper", <main><AgentRunLayout agent={<AgentSlot />} /></main>],
  ])("an element that already owns a whole layout %s is refused instead of nesting placement controllers", (_where, invalid) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // React reports the expected throw through jsdom's error event as well as
    // console.error. Suppress only this negative fixture's event, not the guard.
    const expected = (event) => {
      if (/must wrap <AgentSlot/.test(event.error?.message || "")) event.preventDefault();
    };
    window.addEventListener("error", expected);
    try {
      expect(() => fixture({ details: invalid })).toThrow(/must wrap <AgentSlot/);
    } finally {
      window.removeEventListener("error", expected);
    }
  });

  test("a saved Details width cannot constrain Console Chat at desktop widths", () => {
    // The sized Details selector has three classes, an attribute and two :not()s. Console must outrank it,
    // including its flex basis; width alone would leave the saved basis constraining the grid item.
    const consoleCss = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, " ");
    const sized = ".console-view .work[data-agent-sized] .agentcol:not(.agentcol--floating):not(.agentcol--window)";
    expect(consoleCss).toContain(`${sized} { flex: 1 1 auto; width: 100%; max-width: 100%;`);
    // The saved docked geometry must not turn a shared floating/windowed agent back into a static block.
    expect(consoleCss).toContain(".console-view .agentcol:not(.agentcol--floating):not(.agentcol--window) { position: static; width: 100%; height: 100%; }");
    expect(consoleCss).not.toMatch(/\.console-view \.agentcol \{ position: static/);
  });

  test("the unsaved Console splits the working row 2 : 3 : 2 between Chat, Agent activity and Token chain", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    fixture();
    expect(document.querySelector(".console-grid").style.gridTemplateColumns)
      .toBe("260px 12px minmax(300px, 0.8fr) minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)");
    expect(screen.getByRole("separator", { name: "Resize Chat and Agent activity" })).toHaveAttribute("aria-valuenow", "319");
    expect(screen.getByRole("separator", { name: "Resize Agent activity and Token chain" })).toHaveAttribute("aria-valuenow", "60");
  });

  test("the unsaved reference uses six tracks, the measured template owns legacy host tracks, and a saved width restores seven", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    // Only a measured desktop is marked; host tablet/phone projections stay in force.
    expect(css).toContain(".console-grid[data-seven-tracks=\"\"] { grid-template-columns: var(--console-columns) !important; }");
    expect(css).toContain(".console-grid[data-seven-tracks=\"\"] > .console-chat { grid-column: 3; }");
    expect(css).toContain(".console-grid[data-seven-tracks=\"\"] > .console-trace { grid-column: var(--console-trace-column, 4); }");
    expect(css).toContain(".console-grid[data-seven-tracks=\"\"] > .console-evidence-splitter { grid-column: -3; }");
    expect(css).toContain(".console-grid[data-seven-tracks=\"\"] > .console-tokens { grid-column: -2; }");
    expect(css).toContain(".console-grid > .console-chat, .console-grid > .console-trace, .console-grid > .console-tokens { border-left: 1px solid var(--console-border); }");
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    fixture();
    const grid = document.querySelector(".console-grid");
    expect(grid.style.gridTemplateColumns).toBe("260px 12px minmax(300px, 0.8fr) minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)");
    expect(grid.querySelectorAll(":scope > section")).toHaveLength(4);
    expect(grid.querySelectorAll(":scope > .console-resize")).toHaveLength(2);
    expect(document.querySelector(".console-resize-spacer")).toBeNull();
    expect(grid.style.getPropertyValue("--console-columns")).toBe(grid.style.gridTemplateColumns);
    expect(grid.style.getPropertyValue("--console-trace-column")).toBe("4");
    cleanup();
    fixture({ initialWidths: { chat: 480, share: 60 } });
    const savedGrid = document.querySelector(".console-grid");
    // Auto-placement would put Agent activity on track four, the 12px reserved gap.
    expect(savedGrid.style.getPropertyValue("--console-trace-column")).toBe("5");
    expect(savedGrid.style.gridTemplateColumns)
      .toBe("260px 12px 480px 12px minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)");
  });

  test("a wide page keeps Agent activity the widest of the three working columns", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(css.match(/\.console-view \{[\s\S]*?max-width: ([^;]+);/)?.[1]).toBe("none");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get() { return this.classList.contains("console-grid") ? 2100 : 0; } });
    fixture();
    expect(document.querySelector(".console-grid").style.gridTemplateColumns)
      .toBe("260px 12px minmax(300px, 0.8fr) minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)");
  });

  test("Chat-only agent overrides never follow its shared host into Details, the phone sheet or outer Story", async () => {
    fixture({ composerStep: true });
    const host = await waitFor(() => {
      const attached = document.querySelector(".console-agent");
      expect(attached).not.toBeNull();
      return attached;
    });
    expect(host).toHaveClass("console-agent");
    expect(host).toHaveAttribute("data-flow", "console");
    const agent = screen.getByTestId("agent-column");
    // AgentSlot moves this same mounted agent outside the page's Console root.
    // The layout it is moved into must carry the scope, and surrender it in Details.
    expect(host.closest(".console-view")).toBe(screen.getByTestId("agent-run"));
    expect(screen.getByTestId("agent-run")).toHaveAttribute("data-flow", "console");
    expect(host.querySelector(".agentcol__dock").matches('[data-flow="console"] *')).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(host.closest(".console-view")).toBeNull();
    expect(screen.getByTestId("agent-run")).toHaveAttribute("data-flow", "details");
    expect(screen.getByTestId("agent-run")).not.toHaveClass("console-view");
    expect(host.querySelector(".agentcol__dock").matches('[data-flow="console"] *')).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(host.closest(".console-view")).toBe(screen.getByTestId("agent-run"));
    expect(host.closest(".work")).toBe(screen.getByTestId("agent-run"));
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, " ");
    const selectors = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1].split(",").map((s) => s.trim()));
    const compact = selectors.filter((s) => s.includes('data-flow="console"'));
    expect(compact.length).toBeGreaterThan(30);
    // The same persistent host matches while Console and surrenders every Chat-only
    // rule in Details; the transparent wrapper and detached controls remain covered.
    expect(compact.every((s) => s.startsWith('[data-flow="console"]') || s.startsWith(".console-view ") || s.startsWith('.console-grid[data-stacked="true"] '))).toBe(true); // includes the moved host, its Chat slot, phone-sheet detach and outer Story
    expect(selectors.filter((s) => /(^|\s)\.console-agent(?:\s|$|[:.[])/.test(s))).toEqual([".console-agent"]);
  });

  test("System dark uses the explicit Dark palette, including nested Chat and evidence", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    const declarations = (selector) => {
      const rule = css.match(new RegExp(`${selector} \\{([^}]+)\\}`));
      expect(rule, `missing ${selector}`).toBeTruthy();
      return rule[1].replace(/\s+/g, " ").trim();
    };
    // Nothing outside the Console changes: System only follows the OS, Light always opts out, Dark always opts in.
    expect(declarations(':root:not\\(\\[data-theme="light"\\]\\) \\.console-view')).toBe(declarations(':root\\[data-theme="dark"\\] \\.console-view'));
    // Actor cards remain white with fixed dark text; only their lanes follow the theme.
    expect(declarations('.console-diagram \\.tp-node\\[data-console="true"\\]'))
      .toContain("--console-actor-fill: #ffffff");
    expect(css).not.toMatch(/:root:not\(\[data-theme="light"\]\) \.console-view \.console-diagram \.tp-node\[data-console="true"\]/);
    expect(css).not.toMatch(/:root\[data-theme="dark"\] \.console-view \.console-diagram \.tp-node\[data-console="true"\]/);
    // Pop-outs live beside the Console so they must read the shell palette, not inherit .console-view aliases.
    const modalPalette = css.match(/\/\* The modal is a sibling[\s\S]*?\.console-modal \{([^}]+)\}/)?.[1].replace(/\s+/g, " ").trim();
    expect(modalPalette).toContain('--console-card: var(--surface)');
    expect(modalPalette).toContain('--console-text: var(--text)');
    expect(css).not.toContain('--console-text: initial');
  });

  test("Console removes Start over and fold controls but Details retains the same persistent agent and recovery controls", () => {
    fixture({ agent: <AgentColumn agent={{ name: "Recovery agent" }} composer={{ kind: "chat", onSubmit: vi.fn() }} /> });
    // jsdom has no ancestor layout or visibility inheritance; read the Console-scoped declaration explicitly.
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(css).toMatch(/\[data-flow="console"][^{]*\.agentcol__startover,\n[\s\S]*?\{ display: none; \}/);
    expect(css).toMatch(/\[data-flow="console"][^{]*\.agentcol__fold \{ display: none; \}/);
    expect(screen.queryByTestId("start-over")).toBeNull();
    expect(screen.queryByTestId("agent-status")).toBeNull();
    expect(screen.getByTestId("agent-column")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(screen.queryByTestId("start-over")).toBeNull(); // current details Start over is the Top Menu Reset
    const fold = screen.getByRole("button", { name: "Fold the agent" });
    expect(fold).toBeVisible();
    fireEvent.click(fold);
    const restore = screen.getByRole("button", { name: /Show the agent — Recovery agent/ });
    expect(restore).toBeInTheDocument();
    const agent = screen.getByTestId("agent-column");
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(screen.getByTestId("agent-column")).toBe(agent);
    expect(agent).not.toHaveAttribute("hidden");
    expect(screen.getByTestId("composer-input")).toBeInTheDocument();
    expect(localStorage.getItem("agent-run.folded:/console-test/")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(screen.getByRole("button", { name: /Show the agent — Recovery agent/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Show the agent — Recovery agent/ }));
    expect(agent).not.toHaveAttribute("hidden");
  });
});

describe("Console optional props, held runs and neutral actors", () => {
  test("omitted prompt, shell and layout props render a usable empty Console", () => {
    const ask = vi.fn();
    expect(() => render(<ConsoleViews labId="optional-console" onAsk={ask} agent={<Agent turns={[]} />} run={{ hops: [], shown: [] }} details={<main />} />)).not.toThrow();
    expect(screen.getByTestId("console-no-prompts")).toHaveTextContent("Type a message in Chat instead.");
    expect(screen.getByTestId("one-agent")).toBeInTheDocument();
  });
  test("a held approval blocks a new preset even when the lab is not busy; answering resumes presets", async () => {
    const held = { ...hops[1], n: 2, verdict: "held", title: "Approval needed" };
    const alreadyRecorded = [hops[0]];
    const asked = vi.fn();
    const f = fixture({ agent: <MountedComposer onAsk={asked} />, busy: false, run: { hops: [...alreadyRecorded, held], shown: [...alreadyRecorded, held], live: { shown: [...alreadyRecorded, held], done: false, playing: false, held: true }, mode: "mock", runKey: "held-run" } });
    const preset = screen.getByTestId("console-prompt-order");
    expect(preset).toHaveAttribute("aria-disabled", "true");
    expect(preset).toHaveAttribute("title", "Answer the pending approval before starting another run");
    fireEvent.click(preset);
    expect(f.onAsk).not.toHaveBeenCalled();
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, shown: alreadyRecorded, live: { ...f.run.live, shown: alreadyRecorded, held: false, unresolvedHeld: true } }} />);
    expect(preset).toHaveAttribute("aria-disabled", "true"); // Step back does not answer the approval
    expect(screen.getByRole("button", { name: "Send", exact: true })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(preset);
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, live: { ...f.run.live, held: false, unresolvedHeld: false } }} />);
    expect(preset).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(preset);
    expect(f.onAsk).not.toHaveBeenCalled();
    expect(preset).toHaveAttribute("title", "Watch the prompt fill before it sends");
    await waitFor(() => expect(asked).toHaveBeenCalledExactlyOnceWith(prompts[0].text));
  });
  test("a recorded historical hold does not block a preset after later evidence answers it", () => {
    const historicalHold = { ...hops[1], n: 2, verdict: "held", title: "Historical approval" };
    const answer = { ...hops[0], n: 3, verdict: "ok", title: "Approval answered" };
    fixture({ run: { hops: [hops[0], historicalHold, answer], shown: [hops[0], historicalHold, answer] } });
    expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("title", "Answer the pending approval before starting another run");
  });
  test("a deferred agent Reset releases the prompt lock", async () => {
    fixture({ agent: null });
    fireEvent.click(screen.getByRole("button", { name: "Reset the lab" }));
    await waitFor(() => expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true"));
  });
  test("an edited composer keeps its Prompt selected", () => {
    function SelectedDraft() {
      const [draft, setDraft] = useState("");
      return <ConsoleViews labId="selected-draft" prompts={prompts} agent={<AgentColumn agent={{ name: "Selected draft" }} composer={{ kind: "chat", value: draft, onChange: setDraft, onSubmit: vi.fn() }} />} run={{ hops: [] }} />;
    }
    render(<SelectedDraft />);
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: prompts[0].text } });
    expect(input).toHaveValue(prompts[0].text);
    expect(screen.getByTestId("console-prompt-order")).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(input, { target: { value: "A different draft" } });
    expect(screen.getByTestId("console-prompt-order")).toHaveAttribute("aria-pressed", "false");
  });


  test("a mocked canvas preserves supplied route ids without proving phone geometry", () => {
    const calls = [
      { n: 1, from: "app", to: "as1", title: "Password grant" },
      { n: 2, from: "app", to: "as1", title: "Token exchange" },
      { n: 3, from: "app", to: "as2", title: "Redeem" },
      { n: 4, from: "as2", to: "app", title: "Access token" },
      { n: 5, from: "app", to: "mcp", title: "Call" },
    ];
    media.compact = true;
    media.phone = true;
    fixture({
      graph: {
        nodes: ["app", "as1", "as2", "mcp"].map((id) => ({ id, label: id, x: id === "app" ? 0 : id === "mcp" ? 1040 : 520, y: id === "app" ? 220 : id === "as1" ? 0 : 440 })),
        edges: calls.map((hop) => ({ id: `h${hop.n}`, source: hop.from, target: hop.to, label: hop.title })),
      },
      run: { hops: calls, shown: calls, live: { shown: calls, done: true, playing: false }, mode: "mock", runKey: "phone-supplied" },
    });
    const rendered = screen.getByTestId("console-nodes").textContent;
    for (const id of ["app", "as1", "as2", "mcp"]) expect(rendered).toContain(`${id}:`);
    expect(rendered).toContain("app:0,220");
    expect(screen.getByTestId("console-edge-classes").textContent.split(",").map((edge) => edge.split(":")[0]).sort()).toEqual(["h1", "h2", "h3", "h4", "h5"]);
    for (const call of calls) expect(screen.getByTestId(`dk-label-h${call.n}`)).toHaveTextContent(call.title);
    expect(screen.getByTestId("console-edges")).toHaveTextContent("h4:");
  });

  test("the ordinary transition keeps the existing balanced phone arrangement", () => {
    expect(compactConsoleLayout(["app", "as1", "as2", "mcp"], true, true, false, 313)).toEqual({ app: { x: 0, y: 0 }, as1: { x: 163, y: 0 }, as2: { x: 163, y: 96 }, mcp: { x: 0, y: 96 } });
  });

  test("the diagram retains its supplied actors in the resizable canvas before a run", () => {
    fixture({ graph: { nodes: [{ id: "agent", label: "Travel agent" }], edges: [] }, run: { hops: [], shown: [], live: { shown: [], done: true, playing: false } } });
    expect(screen.getByTestId("console-diagram-canvas")).toContainElement(screen.getByRole("button", { name: "Travel agent: show details" }));
  });

  test("a supplied graph draws its neutral default before a run, after Start over and across mode changes", () => {
    const graph = {
      nodes: [{ id: "browser", label: "Customer" }, { id: "agent", label: "Travel agent" }, { id: "idp", label: "Sign-in service" }, { id: "api", label: "Trips service" }],
      edges: [
        { id: "legacy-0", source: "browser", target: "agent" },
        { id: "legacy-1", source: "agent", target: "idp" },
        { id: "legacy-2", source: "agent", target: "api" },
      ],
    };
    const f = fixture({ graph, run: { hops: [], shown: [], live: { shown: [], done: true, playing: false }, mode: "mock", runKey: "before" } });
    const expectNeutral = () => {
      expect(screen.queryByTestId("topology-empty")).toBeNull();
      expect(screen.getByTestId("console-empty-run")).toHaveTextContent("Only the steps the run actually reports");
      expect(screen.getByTestId("console-nodes")).toHaveTextContent("browser:0,0:idle");
      expect(screen.getByTestId("console-nodes")).toHaveTextContent("api:720,0:idle");
      expect(screen.getByRole("button", { name: "Travel agent: show details" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Trips service: show details" })).toBeInTheDocument();
      expect(screen.getByTestId("console-edges")).toHaveTextContent("tp-edge tp-edge--console");
      expect(screen.getByTestId("console-edges")).toHaveTextContent("tp-edge--future");
      expect(screen.getByTestId("console-edges")).not.toHaveTextContent(/tp-edge--now|tp-edge--deny/);
      expect(screen.queryByText(/1\. |2\. |Ask$|Push$|Token$/)).toBeNull();
      expect(screen.queryByTestId("console-progress-status")).toBeNull();
      expect(screen.getByTestId("tokens-empty")).toHaveTextContent("No token has been carried yet");
      for (const id of ["0", "1", "2"]) expect(screen.getByTestId(`dk-label-legacy-${id}`)).toHaveAttribute("data-state", "pending");
      expect(screen.getByTestId("console-edges")).not.toHaveTextContent(/undefined/);
      expect(document.querySelectorAll('[data-testid^="dk-label-h"][data-state="complete"]')).toHaveLength(0);
      expect(document.querySelectorAll('[data-testid^="tp-node-"][data-state="deny"]')).toHaveLength(0);
    };
    expectNeutral();
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, runKey: "reset", mode: "real" }} />);
    expectNeutral();
  });

  test("actor-only and self-edge supplied graphs keep every actor neutral before a run", () => {
    for (const edges of [[], [{ source: "agent", target: "agent" }]]) {
      fixture({ graph: { nodes: [{ id: "browser", label: "Customer" }, { id: "agent", label: "One agent" }], edges }, run: { hops: [], shown: [], live: { shown: [], done: true, playing: false }, mode: "mock", runKey: "actors-only" } });
      expect(screen.queryByTestId("topology-empty")).toBeNull();
      expect(screen.getByRole("button", { name: "Customer: show details" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "One agent: show details" })).toBeInTheDocument();
      expect(screen.getByTestId("console-nodes")).toHaveTextContent("browser:0,0:idle");
      expect(screen.getByTestId("console-nodes")).toHaveTextContent("agent:240,0:idle");
      expect(screen.getByTestId("console-edges")).toBeEmptyDOMElement();
      expect(screen.getByTestId("tokens-empty")).toHaveTextContent("No token has been carried yet");
      expect(screen.queryByTestId("console-progress-status")).toBeNull();
      cleanup();
    }
  });

  test("Console actors and pending or revealed routes use the diagram lane palette", () => {
    const graph = {
      nodes: [{ id: "agent", label: "Recovery agent" }, { id: "api", label: "Orders API" }],
      edges: [{ source: "agent", target: "api", id: "ask" }, { source: "api", target: "agent", id: "reply" }],
    };
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    const actor = css.match(/\.console-diagram \.tp-node\[data-console="true"\] \{([^}]+)\}/)?.[1] || "";
    expect(actor).toContain("--console-actor-border: var(--lane");
    expect(actor).toContain("--console-actor-fill: #ffffff");
    expect(actor).toContain("--console-actor-text: #14202c");
    expect(actor).toContain("border: 3px solid var(--console-actor-border)");
    expect(css).toMatch(/\.console-diagram \.tp-node\[data-console="true"\]\[data-lane="agent"\] \{ border-width: 4px; \}/);
    expect(css).toMatch(/@media \(prefers-color-scheme: dark\) \{ :root:not\(\[data-theme="light"\]\) \.console-diagram \.tp-node\[data-console="true"\]\[data-lane="agent"\] \{ border-width: 3px; \} \}/);
    expect(css).toMatch(/:root\[data-theme="dark"\] \.console-diagram \.tp-node\[data-console="true"\]\[data-lane="agent"\] \{ border-width: 3px; \}/);
    expect(css).not.toMatch(/\[data-lane="agent"\] \{ --console-actor-fill/);
    expect(css).not.toMatch(/\.console-diagram \.tp-edge--future[^}]*--lane:\s*var\(--console-unused-edge\)/);
    expect(css).toMatch(/\.console-diagram \.tp-edge--future path, \.console-diagram \.tp-edge--future \.react-flow__edge-path \{ stroke: var\(--lane\); stroke-dasharray: 4 4; \}/);

    fixture({ graph, run: { hops: [], shown: [], live: { shown: [], done: true, playing: false }, mode: "mock", runKey: "pending-lanes" } });
    expect(screen.getByTestId("console-edge-styles")).toHaveTextContent("ask:var(--sq-stroke-agent, var(--lane-agent)):var(--sq-stroke-agent, var(--lane-agent))");
    expect(screen.getByTestId("console-edge-styles")).toHaveTextContent("reply:var(--sq-stroke-api, var(--lane-api)):var(--sq-stroke-api, var(--lane-api))");
    expect(screen.getByTestId("console-edge-classes")).toHaveTextContent("ask:tp-edge tp-edge--console tp-edge--future");
    expect(screen.getByTestId("console-edge-classes")).toHaveTextContent("reply:tp-edge tp-edge--console tp-edge--future");
    expect(screen.queryByTestId("console-progress-status")).toBeNull();
    cleanup();

    const steps = [{ n: 1, from: "agent", to: "api", kind: "request", verdict: "ok", title: "Call" }, { n: 2, from: "api", to: "agent", kind: "response", verdict: "ok", title: "Response" }];
    fixture({ run: { hops: steps, shown: steps, live: { shown: steps, done: true, playing: false }, mode: "mock", runKey: "shown-lanes" } });
    expect(screen.getByTestId("console-edge-classes")).not.toHaveTextContent("tp-edge--future");
    expect(screen.getByTestId("console-edge-styles")).toHaveTextContent("h1:var(--sq-stroke-agent, var(--lane-agent)):var(--sq-stroke-agent, var(--lane-agent))");
    expect(screen.getByTestId("console-edge-styles")).toHaveTextContent("h2:var(--sq-stroke-api, var(--lane-api)):var(--sq-stroke-api, var(--lane-api))");
    cleanup();

    const held = [{ ...steps[0], verdict: "held" }, { ...steps[1], verdict: "deny" }];
    fixture({ run: { hops: held, shown: [], live: { shown: [], done: false, playing: false }, mode: "mock", runKey: "pending-outcome-lanes" } });
    expect(screen.getByTestId("console-edge-classes")).toHaveTextContent("h2:tp-edge tp-edge--console tp-edge--future");
    expect(screen.getByTestId("console-edge-styles")).toHaveTextContent("h1:var(--sq-stroke-agent, var(--lane-agent)):var(--sq-stroke-agent, var(--lane-agent))");
    expect(screen.getByTestId("console-edge-styles")).toHaveTextContent("h2:var(--sq-stroke-api, var(--lane-api)):var(--sq-stroke-api, var(--lane-api))");
    cleanup();

    fixture({ run: { hops: held, shown: held, live: { shown: held, done: true, playing: false }, mode: "mock", runKey: "outcome-lanes" } });
    expect(screen.getByTestId("console-edge-styles")).toHaveTextContent("h1:var(--lane-idp):var(--lane-idp)");
    expect(screen.getByTestId("console-edge-styles")).toHaveTextContent("h2:var(--console-guard):var(--console-guard)");
    expect(readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8")).toMatch(/\.console-diagram \.tp-edge\.tp-edge--deny \.react-flow__edge-path \{ stroke: var\(--console-guard\); \}/);
  });

  test("an expanded failed Activity row outranks the generic expanded-row success color", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    const failed = css.match(/\.console-trace li\[data-verdict="deny"\], \.console-trace li\[data-verdict="error"\]([^{}]*)\{([^}]+)\}/);
    expect(failed).not.toBeNull();
    expect(failed[1]).toContain(', .console-trace__list > li[data-verdict="deny"]:has(details[open]), .console-trace__list > li[data-verdict="error"]:has(details[open]) ');
    expect(failed[2]).toMatch(/border-left-color:\s*var\(--console-guard\)/);
    fixture();
    fireEvent.click(screen.getByRole("button", { name: "Expand step 2" }));
    const row = document.querySelector('.console-trace li[data-verdict="deny"]');
    expect(row.querySelector("details").open).toBe(true);
  });

  test("generic actors use the registry and a supplied graph keeps its domain wording", () => {
    fixture();
    expect(screen.getByRole("button", { name: "Agent: show details" })).toBeInTheDocument();
    expect(within(screen.getByTestId("tp-node-agent")).getByRole("button")).toHaveTextContent("Agent");
    expect(screen.getByTestId("tp-node-agent").getAttribute("data-role")).toBe("The AI agent. It plans the call and asks the back end to run a tool for the customer.");
    expect(screen.queryByRole("button", { name: "Personal agent: show details" })).toBeNull();
    fixture({ run: { hops: [...hops, { n: 3, from: "agent", to: "api", kind: "poppy-session-call", verdict: "ok", title: "Call" }], shown: [], live: { shown: [], done: true, playing: false }, mode: "mock" }, graph: { nodes: [{ id: "browser" }, { id: "agent" }, { id: "api" }], edges: [] } });
    expect(screen.getByRole("button", { name: "Resource server: show details" })).toBeInTheDocument();
    cleanup();
    fixture({ graph: { nodes: [{ id: "browser", label: "Customer" }, { id: "agent", label: "Refund specialist", sub: "Acting for the customer" }, { id: "idp", label: "Sign-in service" }, { id: "api", label: "Orders service" }], edges: [] } });
    expect(screen.getByRole("button", { name: "Customer: show details" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refund specialist: show details" })).toBeInTheDocument();
    expect(within(screen.getByTestId("tp-node-agent")).getByText("Acting for the customer")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Orders service: show details" })).toBeInTheDocument();
  });
  test("the token pop-out forwards the run's expected actor", () => {
    const tokenHops = [{ ...hops[0], response: { body: { access_token: TOKEN } } }];
    const expectAct = vi.fn(() => true);
    fixture({ run: { hops: tokenHops, shown: tokenHops, live: { shown: tokenHops, done: true, playing: false }, selected: null, onSelect: vi.fn(), JsonView: Json, expectAct, mode: "real" } });
    fireEvent.click(screen.getByRole("button", { name: "Pop out token 1" }));
    expect(within(screen.getByRole("dialog")).getByTestId("tokens-detail-act")).toHaveTextContent("No act claim: this token should name the agent acting for the user, and it does not.");
    expect(expectAct).toHaveBeenCalledWith(expect.objectContaining({ id: expect.any(String), raw: TOKEN }));
  });
});

// ConsumerViews' tab memory and Story are not a dependency of ConsoleViews. Keep the topology fit
// adapter and independent component tests covered by the other shared suites.
describe("required Console teaching", () => {
  test("a header, four steps, collapsed API guide and run-backed trace subtitles teach without changing evidence", () => {
    fixture({ intro: {
      title: "Poppy · Your personal agent", summary: "Your agent makes a signed request for you.",
      steps: [{ label: "You ask", text: "Tell Poppy what you need." }, { label: "Poppy calls", text: "The Company receives a signed request." }, { label: "Gateways check", text: "Each request passes policy." }, { label: "You inspect", text: "See the recorded evidence." }],
      apis: [{ term: "poppy.json", description: "The Company’s public connection instructions.", example: "GET https://company.example/.well-known/poppy.json" }, { term: "Poppy-Session", description: "Poppy’s signature on this request." }],
      help: { href: "#why", label: "More about Poppy" },
      step: (hop) => hop.kind === "sign-in" ? "Approve access on the identity provider’s own page." : undefined,
    } });
    expect(screen.getByRole("heading", { name: "Poppy · Your personal agent" })).toBeTruthy();
    expect(screen.getByText("Your agent makes a signed request for you.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "More about Poppy" }).getAttribute("href")).toBe("#why");
    expect(screen.getByText("The Company’s public connection instructions.")).not.toBeVisible();
    fireEvent.click(screen.getByText("Understand the APIs"));
    expect(screen.getByText("GET https://company.example/.well-known/poppy.json")).toBeVisible();
    expect(screen.getByText("The Company’s public connection instructions.")).toBeVisible();
    expect(screen.getByText("Poppy’s signature on this request.")).toBeVisible();
    const row = screen.getByTestId("console-trace-2");
    fireEvent.click(within(row).getByRole("button", { name: "Expand step 2: Approve access on the identity provider’s own page." }));
    fireEvent.click(within(row).getByRole("button", { name: "Response", exact: true }));
    expect(within(row).getByText(/access_denied/)).toBeTruthy();
  });
  test("a mounted composer retains its own editable draft across the filled-then-sent run", () => {
    const ask = vi.fn();
    const f = fixture({ agent: <MountedComposer onAsk={ask} /> });
    expect(f.onAsk).not.toHaveBeenCalled(); // Free typing uses this composer's existing Send engine only.
    fireEvent.change(screen.getByTestId("composer-input"), { target: { value: "My own request" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith("My own request");
    expect(screen.getByTestId("composer-input")).toHaveValue("");
  });

  test("the complete teaching layer has neutral defaults; a preset fills the visible composer then submits once", async () => {
    const ask = vi.fn();
    fixture({ agent: <MountedComposer onAsk={ask} /> });
    expect(screen.getByRole("heading", { name: "Agent Console" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "How the agent works" })).getAllByRole("listitem")).toHaveLength(4);
    expect(screen.getByText("Understand the APIs")).toBeInTheDocument();
    expect(document.querySelector(".console-api-guide").open).toBe(false);
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(ask).not.toHaveBeenCalled();
    expect(screen.getByTestId("composer-input")).toHaveValue("Where is my order?");
    expect(screen.getByTestId("composer-input")).toHaveFocus();
    await waitFor(() => expect(ask).toHaveBeenCalledWith("Where is my order?"));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("composer-input")).toHaveValue("");
    fireEvent.change(screen.getByTestId("composer-input"), { target: { value: "Type my own request" } });
    expect(ask).toHaveBeenCalledTimes(1);
  });
});

describe("compact promise header", () => {
  test("the opt-in promise owns title, visible API disclosure and all four detailed steps without expanding everyday cards", () => {
    fixture({ intro: { promiseHeader: true, title: "Ping Identity sign-in for Claude Code", summary: "The helper receives a person token while the gateway owns its model credential.", steps: [
      {label: "Prepare", text: "Synthetic setup."},{label:"Retrieve", text:"Token lifecycle."},{label:"Verify",text:"Identity checks."},{label:"Inspect",text:"Proof, not claims."},
    ], apis:[{term:"Public device configured",description:"Go helper protocol, not a fabricated tenant request."}] } });
    const header=document.querySelector('.console-intro--promise');
    expect(header).not.toBeNull();
    expect(header).toHaveAttribute('data-promise-header','true');
    expect(header.querySelector('.console-summary').textContent).toContain('gateway');
    expect(header.querySelectorAll(':scope > .console-journey')).toHaveLength(0);
    const details=header.querySelector('.console-api-guide');
    expect(details.open).toBe(false);
    expect(within(details).getByText('Understand the APIs')).toBeVisible();
    fireEvent.click(within(details).getByText('Understand the APIs'));
    const steps=within(details).getByRole('list',{name:'How the agent works'});
    expect(within(steps).getAllByRole('listitem').length).toBe(4);
    expect(details.querySelectorAll('details')).toHaveLength(0);
    expect(details.textContent).toContain('Go helper protocol');
  });
  test("ordinary headers keep the existing Understand the APIs summary and collapsed steps", () => {
    fixture();
    expect(document.querySelector('.console-intro--promise')).toBeNull();
    const guide=document.querySelector('.console-api-guide');
    expect(within(guide).getByText('Understand the APIs')).toBeVisible();
    expect(guide.open).toBe(false);
  });
});

describe("Console route placement", () => {
  test("repeated or supplied phone operations retain automatic collision-avoiding placement", () => {
    const steps = [{ n: 1, kind: "poppy-discovery" }, { n: 2, kind: "poppy-session-call" }, { n: 3, kind: "poppy-session-call" }];
    const first = phoneLabelAt(steps[1], steps, false, true);
    const second = phoneLabelAt(steps[2], steps, false, true);
    expect(first).toBeUndefined();
    expect(second).toBeUndefined();
    expect(phoneLabelAt(steps[1], steps, true, true)).toBeUndefined();
    expect(phoneLabelAt(steps[0], steps, false, true)).toEqual({ x: 208, y: 108 });
    expect(phoneLabelAt(steps[0], steps)).toBeUndefined();
  });

  test("Poppy-only phone detours and actor names are opt-in; generic two-actor routes do not change", () => {
    const reply = { n: 1, kind: "agent-reply", from: "agent", to: "browser" };
    const signIn = { n: 2, kind: "redirect-sign-in", from: "browser", to: "idp" };
    expect(consoleRoute(reply, true, [reply], true)).toEqual({ s: "l", t: "r", straight: true });
    const ordinary = [{ n: 1, kind: "request", from: "agent", to: "browser" }, reply];
    expect(consoleRoute(reply, true, ordinary, true)).toEqual({ s: "l", t: "r", straight: true }); // Existing named route ordering wins.
    expect(consoleRoute(reply, true, [reply], true, true)).toEqual({ s: "l", t: "r", straight: true });
    expect(consoleRoute(signIn, true, [signIn], true, true)).toEqual({ s: "l", t: "l", sag: 20 });
    // Canonical already had these named routes; the flag adds the phone detours, not a new generic map.
    const named = [
      { hop: { n: 3, kind: "poppy-session-call", from: "agent", to: "api" }, route: { s: "r", t: "r", sag: 16 }, poppyRoute: { s: "r", t: "r", sag: 10 } },
      { hop: { n: 4, kind: "par", from: "agent", to: "idp" }, route: { s: "l", t: "r", straight: true } },
    ];
    for (const { hop, route, poppyRoute = route } of named) {
      expect(consoleRoute(hop, true, [hop], true)).toEqual(route);
      expect(consoleRoute(hop, true, [hop], true, true)).toEqual(poppyRoute);
    }
    expect(consoleRoute(reply, true, [reply, signIn], true, true)).toEqual({ s: "l", t: "r", straight: true });
    expect(consoleRoute(ordinary[1], true, ordinary, true)).toEqual({ s: "l", t: "r", straight: true });
    expect(consoleRoute(ordinary[1], true, ordinary, true, true)).toEqual({ s: "l", t: "r", straight: true });
    expect(consoleRoute(signIn, true, [reply, signIn], true, true)).toEqual({ s: "l", t: "l", sag: 20 });
    const generic = [
      { n: 1, kind: "request", from: "agent", to: "api" },
      { n: 2, kind: "response", from: "api", to: "agent" },
      { n: 3, kind: "request", from: "agent", to: "api" },
      { n: 4, kind: "response", from: "api", to: "agent" },
    ];
    for (const steps of [generic, generic.map((hop, index) => ({ ...hop, n: index + 11 }))]) {
      const before = steps.map((hop) => consoleRoute(hop, true, steps));
      expect(steps.map((hop) => consoleRoute(hop, true, steps, false, true))).toEqual(before);
      expect(new Set(before.map((route) => `${route.s}>${route.t}:${route.sag}`)).size).toBe(4);
    }
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(css).toMatch(/@media \(min-width: 1101px\) \{[\s\S]*?\.console-intro \{ display: block;/);
    expect(css).toMatch(/@media \(min-width: 1101px\) \{[\s\S]*?\.console-journey \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/);
    expect(css).not.toMatch(/\.console-(?:intro__head|journey|summary|api-guide) \{\s*grid-area:/);
  });

  test("Poppy's actor captions and phone detours require the ConsoleViews opt-in", () => {
    const steps = [
      { n: 1, kind: "prompt", from: "browser", to: "agent", title: "Ask" },
      { n: 2, kind: "redirect-sign-in", from: "browser", to: "idp", title: "Sign in" },
      { n: 3, kind: "agent-reply", from: "agent", to: "browser", title: "Answer" },
    ];
    const run = { hops: steps, shown: steps, live: { shown: steps, done: true, playing: false }, JsonView: Json, mode: "mock" };
    media.compact = true;
    media.phone = true;
    fixture({ run });
    expect(screen.getByRole("button", { name: "Browser: show details" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "You: show details" })).toBeNull();
    expect(screen.getByTestId("console-edges").textContent).not.toContain("h3:s-t>t-t:68");
    cleanup();
    fixture({ run, poppyFlow: true });
    expect(screen.getAllByTestId("dk-label-h3")[0]).toHaveTextContent("Answer");
    expect(phoneLabelAt(steps[2], steps, false, true)).toEqual({ x: 125, y: 90 });
    expect(screen.getByRole("button", { name: "You: show details" })).toBeInTheDocument();
    expect(screen.getByTestId("tp-node-agent")).toHaveAttribute("data-role", "Poppy · your agent");
    expect(screen.getByTestId("console-edges").textContent).toContain("h2:s-l>t-l:20");
    expect(screen.getByTestId("console-edges").textContent).toContain("h3:s-l>t-r");
  });

  test("the teaching summary is visibly emphasized", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(css).toMatch(/\.console-summary \{[^}]*font-weight: 700;/);
  });

  test("a collapsed stacked evidence panel is 44px without inheriting its sibling's expanded height", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    const compact = css.match(/@media \(max-width: 900px\) \{([\s\S]*?)\n\}/)?.[1] || "";
    expect(compact).toContain('.console-grid:not([data-seven-tracks]) > .console-collapsible[data-collapsed="true"] { height: 44px; }');
    expect(compact).not.toContain('height: max(44px, var(--console-row-height, 44px))');
    expect(css).toContain('.console-grid > .console-collapsible { height: min(var(--console-panel-height, 600px), var(--console-row-height, 600px)); }');
  });

  test("desktop teaching is four across with a separate API-guide row; phone teaching is one column", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    const desktop = css.match(/@media \(min-width: 1101px\) \{([\s\S]*?)\n\}/)?.[1] || "";
    const compact = css.match(/@media \(max-width: 1100px\) \{([\s\S]*?)\n\}/)?.[1] || "";
    expect(desktop).toContain(".console-intro { display: block; margin-bottom: 8px; }");
    expect(desktop).toContain(".console-journey { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px 8px; }");
    expect(desktop).not.toContain("grid-template-areas");
    expect(compact).toContain(".console-journey { grid-template-columns: minmax(0, 1fr); }");
    expect(desktop).toContain("font-size: 0.8125rem");
    expect(css).not.toMatch(/\.console-journey span\s*\{[^}]*display:\s*none/);
  });

  test("the workspace fill stretches the evidence columns without changing their resize baselines", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(css).toContain('.console-grid[data-seven-tracks=""][data-use-fill] > .console-collapsible[data-saved-height="false"]:not(.console-collapsible--collapsed) { height: var(--console-fill-height, var(--console-panel-height, 600px)); }');
    const cssOrder = css.indexOf('.console-collapsible--collapsed > .console-height-resize');
    expect(css.indexOf('[data-saved-height="false"]')).toBeGreaterThan(cssOrder);
    expect(css).toContain('.console-grid > .console-chat { height: 100%; }');
  });
});

describe("Console flow, details and adjustable working widths", () => {
  test("Poppy's approved request-flow geometry requires the opt-in; defaults stay balanced", () => {
    const cast = ["browser", "agent", "idp", "api"];
    expect(compactConsoleLayout(cast, false, false, true)).toEqual({
      browser: { x: 0, y: 0 }, agent: { x: 300, y: 0 }, api: { x: 600, y: 0 }, idp: { x: 225, y: 170 },
    });
    expect(compactConsoleLayout(cast)).toEqual({
      browser: { x: 0, y: 0 }, agent: { x: 240, y: 0 }, idp: { x: 480, y: 0 }, api: { x: 720, y: 0 },
    });
  });

  test("desktop and compact supplied casts use the agreed compact actor geometry", () => {
    const cast = ["browser", "bff", "idp", "gateway", "authorize", "mcp"];
    expect(Object.values(compactConsoleLayout(cast)).map((p) => p.y)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(Object.values(compactConsoleLayout(cast)).map((p) => p.x)).toEqual([0, 240, 480, 720, 960, 1200]);
    expect(Object.values(compactConsoleLayout(cast, true, true)).map((p) => p.y)).toEqual([0, 0, 0, 96, 96, 96]);
    expect(Object.values(compactConsoleLayout(cast, true, true)).map((p) => p.x)).toEqual([0, 100, 200, 200, 100, 0]);
    expect(Object.values(compactConsoleLayout(cast, true)).some((p) => p.y > 0)).toBe(true);
    // Four or fewer non-no-pop-up actors already sit in one row.
    expect(compactConsoleLayout(["browser", "agent", "idp", "api"])).toEqual({
      browser: { x: 0, y: 0 }, agent: { x: 240, y: 0 }, idp: { x: 480, y: 0 }, api: { x: 720, y: 0 },
    });
  });

  // Reset reservations are verified by their painted pixel clearance below,
  // rather than by pinning an internal padding expression.

  test("box outlines and arrows carry their actor colour, before the run too (dashed and faded mean not yet revealed)", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    const src = readFileSync(join(process.cwd(), "src/agent-run/TopologyView.jsx"), "utf8");
    expect(css).toContain('--console-actor-border: var(--lane, var(--console-border))');
    expect(css).toContain('--console-actor-fill: #ffffff');
    expect(css).toMatch(/\.console-diagram \.tp-edge--future path, \.console-diagram \.tp-edge--future \.react-flow__edge-path \{ stroke: var\(--lane\); stroke-dasharray: 4 4; \}/);
    expect(src).toContain('style: { "--lane": stroke }');
    expect(src).not.toContain('"--lane": revealed ? stroke');
  });

  test("the idle explanation overlays the diagram instead of consuming actor height", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(css).toMatch(/\.console-diagram__canvas > \.tp-canvas \{ position: absolute; inset: 0;/);
    expect(css).toMatch(/console-flow-legend \{ position: absolute;/);
    expect(css).toMatch(/\.console-diagram > \.console-empty,\n\.console-diagram__canvas > \.console-empty \{[^}]*margin: 0;/);
  });

  test("the collapsed legend does not intercept the Reset control, while its summary still expands", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(css).toContain(".console-flow-legend:not([open]) { pointer-events: none; }");
    expect(css).toContain(".console-flow-legend:not([open]) > summary { pointer-events: auto; }");
  });

  test("the expanded agent passport stays readable instead of inheriting the collapsed actor width", () => {
    fixture();
    const actor = screen.getByTestId("tp-node-agent");
    fireEvent.click(within(actor).getByRole("button", { name: "Agent: show details" }));
    expect(actor).toHaveClass("dk-open");
    expect(actor.getAttribute("data-role")).toBe("The AI agent. It plans the call and asks the back end to run a tool for the customer.");
    expect(actor).toContainElement(screen.getByTestId("node-passport"));
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    const selector = ".console-diagram .tp-node[data-console=\"true\"].dk-open";
    const desktop = css.match(new RegExp(`${selector.replaceAll("[", "\\[").replaceAll("]", "\\]")} \\{([^}]+)\\}`))?.[1] || "";
    expect(desktop).toContain("width: 300px");
    expect(desktop).toContain("max-width: 300px");
    const phone = css.slice(css.indexOf("@media (max-width: 600px) {")).split("@media (min-width: 1181px)")[0];
    const narrow = phone.match(new RegExp(`${selector.replaceAll("[", "\\[").replaceAll("]", "\\]")} \\{([^}]+)\\}`))?.[1] || "";
    expect(narrow).toContain("max-width: 300px");
    expect(narrow).toContain("padding: 10px 14px");
  });

  test("the legend distinguishes pending and revealed states and adds stopped or held states only from those records", () => {
    expect(consoleLegend([])).toEqual([{ id: "pending", label: "Not yet revealed" }]);
    expect(consoleLegend([hops[0]]).map((item) => item.id)).toEqual(["pending", "complete"]);
    const stopped = { ...hops[1], verdict: "deny" };
    const held = { ...hops[1], verdict: "held" };
    expect(consoleLegend([stopped]).map((item) => item.id)).toContain("refused");
    expect(consoleLegend([held]).map((item) => item.id)).toContain("held");
    expect(consoleLegend([held]).map((item) => item.id)).not.toContain("refused");
    fixture();
    fireEvent.click(screen.getByText("How to read this request flow"));
    const legend = screen.getByLabelText("Request flow legend");
    expect(within(legend).getByText("Not yet revealed")).toHaveAttribute("data-kind", "pending");
    expect(within(legend).getByText("Revealed / completed")).toHaveAttribute("data-kind", "complete");
    expect(within(legend).getByText("Refused")).toHaveAttribute("data-kind", "refused");
    expect(within(legend).queryByText("Approval / waiting")).toBeNull();
  });

  test("generic compact runs keep short labels and distinct measured request/response corridors", () => {
    const steps = [
      { n: 1, kind: "request", from: "agent", to: "mcp", title: "MCP client sends MCP server an MCP message", label: "initialize" },
      { n: 2, kind: "response", from: "mcp", to: "agent", title: "MCP server answers MCP client", label: "Response" },
      { n: 3, kind: "request", from: "agent", to: "mcp", title: "MCP client sends MCP server an MCP message", label: "tools/list" },
      { n: 4, kind: "response", from: "mcp", to: "agent", title: "MCP server answers MCP client", label: "Response" },
      { n: 5, kind: "request", from: "agent", to: "mcp", title: "MCP client sends MCP server an MCP message", label: "tools/call" },
      { n: 6, kind: "response", from: "mcp", to: "agent", title: "MCP server answers MCP client", label: "Response" },
    ];
    expect(steps.map((hop) => diagramCaption(hop, true))).toEqual(["initialize", "Response", "tools/list", "Response", "tools/call", "Response"]);
    expect(diagramCaption({ kind: "sign-in", title: "Consent", label: "alex.morgan lets concierge-agent act for them" })).toBe("Consent");
    expect(diagramCaption({ kind: "request", title: "A meaningful fallback" })).toBe("A meaningful fallback");
    expect(diagramCaption({ kind: "prompt", title: "A long prompt title", label: "Not used" })).toBe("Ask");
    const drawnBeforeSixth = steps.slice(0, 5);
    const routes = steps.map((hop) => consoleRoute(hop, true, steps.slice(0, hop.n)));
    expect(new Set(routes.map((route) => `${route.s}>${route.t}:${route.sag}`)).size).toBe(steps.length);
    // Cloned hops never depend on object identity; an unrevealed seventh hop cannot alter geometry.
    steps.forEach((hop, i) => expect(consoleRoute({ ...hop }, true, [...drawnBeforeSixth, hop])).toEqual(routes[i]));
    expect(consoleRoute(steps[4], true, drawnBeforeSixth)).toEqual(routes[4]);
    const poppy = { n: 1, kind: "poppy-session-call", from: "agent", to: "api", title: "Signed call" };
    expect(consoleRoute(poppy, true, [poppy], false, true)).toEqual({ s: "r", t: "r", sag: 60 });
    for (const route of routes) {
      expect(route.straight).not.toBe(true);
      expect(compactRouteClear(route, { x: 0, y: 0 }, { x: 200, y: 0 }, { width: 150, height: 58.25 }, [{ x: 0, y: 0 }, { x: 200, y: 0 }])).toBe(true);
    }
    expect(consoleRoute({ kind: "request", from: "agent", to: "api" }, true, [])).toBeNull();
    expect(consoleRoute({ kind: "prompt", from: "browser", to: "agent" }, true, [])).toEqual({ s: "r", t: "l", straight: true });
    fixture({ graph: {
      nodes: [{ id: "agent", label: "Acme agent" }, { id: "mcp", label: "Domain server" }],
      edges: [{ source: "agent", target: "mcp", id: "initialize", label: "MCP client sends MCP server an MCP message" }],
    }, run: fixtureRun({ hops: [steps[0]], shown: [steps[0]] }) });
    expect(screen.getByTestId("dk-label-initialize")).toHaveTextContent("MCP client sends MCP server an MCP message");
    expect(screen.getByTestId("dk-label-initialize")).not.toHaveTextContent("initialize");
  });

  test("an 18-hop Console request flow groups repeated directed routes without losing their steps", () => {
    media.compact = true;
    const repeated = Array.from({ length: 18 }, (_, i) => ({
      n: i + 1,
      kind: i % 2 ? "response" : "request",
      from: i % 2 ? "mcp" : "agent",
      to: i % 2 ? "agent" : "mcp",
      verdict: "ok",
      title: i % 2 ? "Tool result" : "Tool call",
    }));
    fixture({ run: fixtureRun({ hops: repeated, shown: repeated }) });
    const renderedEdges = screen.getByTestId("console-edges").textContent.split(",").filter(Boolean);
    expect(renderedEdges).toHaveLength(2);
    expect(screen.getAllByTestId(/^dk-label-/)).toHaveLength(2);
    expect(screen.getByTestId("dk-label-h1")).toHaveTextContent("9 calls · steps 1, 3, 5, 7, 9, 11, 13, 15, 17");
    expect(screen.getByTestId("dk-label-h2")).toHaveTextContent("9 responses · steps 2, 4, 6, 8, 10, 12, 14, 16, 18");
    expect(screen.getByTestId("console-trace-18")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
  });

  test("grouped Console routes keep operation names and pending hops truthful without changing Details", () => {
    media.compact = true;
    const flow = [
      { n: 4, kind: "request", from: "agent", to: "mcp", verdict: "ok", title: "List tools" },
      { n: 7, kind: "request", from: "agent", to: "mcp", verdict: "ok", title: "Call a tool" },
      { n: 9, kind: "request", from: "agent", to: "mcp", verdict: "deny", title: "Check another tool" },
    ];
    fixture({ run: fixtureRun({ hops: flow, shown: flow.slice(0, 1) }) });
    expect(screen.getAllByTestId(/^dk-label-/)).toHaveLength(1);
    expect(screen.getByTestId("dk-label-h4")).toHaveTextContent("List tools");
    expect(screen.getByTestId("dk-label-h4")).toHaveAttribute("data-state", "complete");
    fixture({ run: fixtureRun({ hops: flow, shown: flow }) });
    const labels = screen.getAllByTestId(/^dk-label-h4/);
    expect(labels.at(-1)).toHaveTextContent("List tools / Call a tool / Check another tool · steps 4, 7, 9");
    fireEvent.click(labels.at(-1));
    expect(screen.queryAllByTestId("unchanged-details")).toHaveLength(0);
    expect(screen.getByTestId("console-trace-9")).toBeInTheDocument();
    expect(screen.getAllByTestId("console-edge-classes").at(-1)).toHaveTextContent("h4:");
    expect(screen.getAllByTestId("console-edge-classes").at(-1)).toHaveTextContent("tp-edge--deny");
    expect(labels.at(-1)).toHaveAttribute("data-lane", "var(--console-guard)");
  });

  test.each(["deny", "held"])("grouped routes and labels do not leak an unrevealed first %s verdict", (verdict) => {
    media.compact = true;
    const flow = [
      { n: 1, kind: "request", from: "agent", to: "mcp", verdict, title: "Unrevealed first call" },
      { n: 2, kind: "request", from: "agent", to: "mcp", verdict: "ok", title: "Reserve" },
      { n: 3, kind: "request", from: "agent", to: "mcp", verdict: "ok", title: "Confirm" },
    ];
    fixture({ run: fixtureRun({ hops: flow, shown: flow.slice(1, 2) }) });
    expect(screen.getByTestId("console-edge-classes").textContent).not.toMatch(/tp-edge--(deny|warn)/);
    expect(screen.getByTestId("console-edge-styles").textContent).toBe("h1:var(--sq-stroke-agent, var(--lane-agent)):var(--sq-stroke-agent, var(--lane-agent))");
    expect(screen.getByTestId("dk-label-h1")).toHaveAttribute("data-lane", "var(--sq-stroke-agent, var(--lane-agent))");
    expect(screen.getByTestId("dk-label-h1")).toHaveTextContent("Reserve");
    expect(screen.getByTestId("dk-label-h1")).not.toHaveTextContent("steps 1");
  });

  test("a supplied graph that cannot carry an unrelated returned actor falls back to all evidence routes and keeps its actor descriptions", () => {
    const graph = {
      nodes: [{ id: "app", label: "The protocol app", sub: ["Own supplied role"] }, { id: "as1", label: "Enterprise issuer" }],
      edges: [{ source: "app", target: "as1", label: "The nominal flow" }],
    };
    const calls = Array.from({ length: 4 }, (_, i) => ({ n: i + 1, kind: "sign-in", from: "bff", to: "idp", verdict: i === 3 ? "deny" : "ok", title: i === 3 ? "Refusal returned" : `Recorded protocol call ${i + 1}` }));
    fixture({ graph, run: fixtureRun({ hops: calls, shown: calls }) });
    expect(screen.getByTestId("console-edge-classes")).toHaveTextContent("h1:");
    expect(screen.getByTestId("console-edge-classes")).toHaveTextContent("tp-edge--deny");
    expect(screen.getByTestId("dk-label-hdefault-0")).toHaveTextContent("The nominal flow");
    expect(screen.getByTestId("dk-label-hdefault-0")).toHaveAttribute("data-state", "pending");
    expect(screen.getByTestId("dk-label-h1")).toHaveTextContent("Recorded protocol call 1 / Recorded protocol call 2 / Recorded protocol call 3 / Refusal returned · steps 1, 2, 3, 4");
    expect(screen.getByTestId("dk-label-h1")).toHaveAttribute("data-lane", "var(--console-guard)");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("as1:");
    expect(screen.getByTestId("tp-node-app").getAttribute("data-lane")).toBe("neutral");
    expect(screen.getByTestId("tp-node-bff").getAttribute("data-lane")).toBe("bff");
    expect(screen.getByRole("button", { name: "The protocol app: show details" })).toBeInTheDocument();
    expect(screen.getByTestId("console-trace-4")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("tp-node-bff").querySelector("button"));
    for (const call of calls) expect(screen.getByTestId("node-passport")).toHaveTextContent(call.title);
  });


  test("a generic nine-actor desktop graph keeps nine actors, routes and neutral reference captions", () => {
    const cast = Array.from({ length: 9 }, (_, n) => `actor${n}`);
    const graph = {
      nodes: cast.map((id, n) => ({ id, label: `Supplied actor ${n + 1}` })),
      edges: cast.map((from, n) => ({ id: `h${n + 1}`, source: from, target: cast[(n + 1) % cast.length], label: `Route ${n + 1}` })),
    };
    const positions = compactConsoleLayout(cast, false, false);
    expect(new Set(Object.values(positions).map((point) => point.x))).toEqual(new Set([0, 240, 480, 720, 960]));
    expect(Math.max(...Object.values(positions).map((point) => point.y))).toBe(88);
    const hops = graph.edges.map((edge, n) => ({ n: n + 1, from: edge.source, to: edge.target, title: `Route ${n + 1}` }));
    expect(diagramContentHeight(positions, hops, [], false, false)).toBeLessThanOrEqual(420);
    fixture({ graph, run: { hops, shown: [], live: { shown: [], done: true, playing: false }, runKey: "nine-idle" } });
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("actor1:240,0");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("actor8:240,88:idle");
    expect(screen.getAllByRole("button", { name: /Supplied actor \d: show details/ })).toHaveLength(9);
    expect(Number(screen.getByRole("separator", { name: "Diagram height" }).getAttribute("aria-valuenow"))).toBe(Math.max(240, diagramContentHeight(positions, hops, graph.edges, false, false)));
    expect(screen.getByTestId("console-edge-classes").textContent).not.toMatch(/tp-edge--now|tp-edge--deny/);
    expect(screen.getByTestId("label-endpoints")).toHaveTextContent("h1:actor0>actor1");
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9]) expect(screen.getByTestId(`dk-label-h${n}`)).toHaveAttribute("data-state", "pending").toHaveTextContent(`Route ${n}`);
    expect(document.querySelector(".tp-canvas")).not.toHaveAttribute("data-dense");
  });


  test("a conflicting h<n> edge id cannot attach another route's evidence", () => {
    const graph = {
      nodes: [{ id: "browser" }, { id: "agent" }, { id: "idp" }],
      edges: [{ id: "h1", source: "agent", target: "idp", label: "Auth route" }],
    };
    const first = { n: 1, from: "browser", to: "agent", title: "Ask the agent", request: { body: { text: "Browser question only" } } };
    const second = { n: 2, from: "agent", to: "idp", title: "Sign in", request: { body: { text: "Authorization only" } } };
    fixture({ graph, run: fixtureRun({ hops: [first, second], shown: [first, second] }) });
    expect(screen.getByTestId("dk-label-hdefault-0")).toHaveTextContent("Auth route");
    expect(screen.getByTestId("dk-label-hdefault-0")).not.toHaveTextContent("Ask the agent");
    expect(screen.getByTestId("dk-label-hdefault-0")).toHaveAttribute("data-state", "pending");
    expect(screen.getByTestId("dk-label-h2")).toHaveTextContent("Sign in");
    fireEvent.click(screen.getByRole("button", { name: "Agent: show details" }));
    expect(screen.getByTestId("node-passport")).toHaveTextContent("Browser question only");
    expect(screen.getByTestId("node-passport")).toHaveTextContent("Authorization only");
  });


  test("supplied request and response routes retain separate fitted geometry when their hops join in run order", () => {
    const graph = { nodes: [{ id: "browser" }, { id: "agent" }, { id: "idp" }], edges: [{ source: "agent", target: "idp" }, { source: "idp", target: "agent" }, { source: "browser", target: "agent" }] };
    const returned = [
      { n: 1, kind: "request", from: "agent", to: "idp", verdict: "ok", title: "Request" },
      { n: 2, kind: "response", from: "idp", to: "agent", verdict: "ok", title: "Response" },
    ];
    act(() => { fixture({ graph, run: { hops: returned, shown: returned, live: { shown: returned, done: false, playing: false }, runKey: "return" } }); });
    expect(screen.getByTestId("console-edges").textContent).toContain("hdefault-0:s-r>t-l:0");
    expect(screen.getByTestId("console-edges").textContent).toContain("hdefault-1:s-b>t-b:44");
    expect(screen.getByTestId("dk-label-hdefault-0")).toHaveTextContent("Request");
    expect(screen.getByTestId("dk-label-hdefault-1")).toHaveTextContent("Response");
    const positions = compactConsoleLayout(["agent", "idp", "browser"], false);
    // Three wide actors put the reply on the second row: 96 actor bottom + 44 detour + 36 arrow clearance + 36 padding = 212px.
    expect(diagramContentHeight(positions, [...graphWithRunHops(graph, returned, {}, true).edges].map((edge) => edge.hop ? { ...edge.hop, from: edge.source, to: edge.target } : { from: edge.source, to: edge.target }), [], false)).toBe(212);
  });


  test("returned hops replace neutral graph routes progressively, with aliases affecting geometry only", () => {
    const graph = {
      nodes: [{ id: "mockapi", label: "Sample API" }, { id: "pf", label: "Sample issuer" }, { id: "as", label: "Sample authorization server" }],
      edges: [{ source: "mockapi", target: "pf" }, { source: "mockapi", target: "as" }],
    };
    const first = { n: 1, from: "bff", to: "idp", kind: "code-exchange", verdict: "ok", title: "Exchange" };
    const second = { n: 2, from: "bff", to: "mcp-as", kind: "api-call", verdict: "ok", title: "Call" };
    const f = fixture({ graph, actorAliases: { bff: "mockapi", idp: "pf", "mcp-as": "as" }, run: { hops: [], shown: [], live: { shown: [], done: false, playing: false }, runKey: "idle" } });
    expect(screen.queryAllByTestId(/^dk-label-default-/)).toHaveLength(0);
    expect(screen.getByTestId("console-edge-classes")).toHaveTextContent("hdefault-0");
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, hops: [first, second], shown: [first], live: { shown: [first], done: false, playing: true }, runKey: "actual" }} />);
    expect(screen.getByTestId("dk-label-hdefault-0")).toHaveAttribute("data-state", "complete");
    expect(screen.getByTestId("dk-label-hdefault-1")).toHaveAttribute("data-state", "pending");
    expect(screen.getByTestId("console-edges")).toHaveTextContent("hdefault-0:s-");
    expect(screen.getByTestId("console-edge-endpoints")).toHaveTextContent("hdefault-0:mockapi>pf");
    expect(screen.getByTestId("console-edge-styles")).toHaveTextContent("hdefault-0:var(--sq-stroke-bff, var(--lane-bff)):var(--sq-stroke-bff, var(--lane-bff))");
    expect(screen.getByTestId("dk-label-hdefault-0")).toHaveAttribute("data-lane", "var(--sq-stroke-bff, var(--lane-bff))");
    expect(screen.getByTestId("label-endpoints")).toHaveTextContent("hdefault-0:mockapi>pf");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("mockapi:0,0:seen");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("pf:240,0:seen");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("as:480,0:idle");
    expect(screen.queryByTestId("dk-label-default-0")).toBeNull();
    expect(screen.getByTestId("console-trace-1")).toBeInTheDocument();
    expect(screen.queryByTestId("console-trace-2")).toBeNull();
    const chain = graphWithRunHops({ nodes: [], edges: [{ source: "api", target: "pf" }] }, [first, second], { bff: "api", api: "mockapi", idp: "pf" }, true);
    expect(chain.edges).toHaveLength(2);
    expect(chain.edges[0]).toMatchObject({ source: "api", target: "pf", hop: first });
    const mappedExtra = graphWithRunHops(graph, [first, second], { bff: "mockapi", idp: "pf", "mcp-as": "as" }, true);
    expect(mappedExtra.edges[1]).toMatchObject({ source: "mockapi", target: "as", hop: second });
    const returnedSelfEdge = graphWithRunHops({ nodes: [], edges: [{ source: "bff", target: "bff" }] }, [{ n: 4, from: "bff", to: "bff", verdict: "ok", title: "Self check" }]);
    expect(returnedSelfEdge.edges).toHaveLength(1);
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, hops: [first, second], shown: [first, second], live: { shown: [first, second], done: true, playing: false }, selected: 1, runKey: "actual" }} />);
    expect(screen.getByTestId("console-nodes")).not.toHaveTextContent("idle");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("mockapi:0,0:seen:An actor this lab does not describe.::selected");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("pf:240,0:seen:An actor this lab does not describe.::selected");
    expect(screen.getByTestId("console-trace-2")).toBeInTheDocument();
    const refused = { ...first, verdict: "deny", reason: "Mock policy refused this exchange" };
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, hops: [refused, second], shown: [refused, second], selected: null, runKey: "refused" }} />);
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("mockapi:0,0:seen:An actor this lab does not describe.::");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("pf:240,0:deny:An actor this lab does not describe.:refused");
    expect(screen.getByTestId("console-nodes")).not.toHaveTextContent(/bff|idp:/);
  });


  test("a title-only supplied route keeps its authored neutral caption before a run", () => {
    fixture({ graph: { nodes: [{ id: "agent" }, { id: "api" }], edges: [{ source: "agent", target: "api", title: "Call the protected API" }] }, run: { hops: [], shown: [], live: { shown: [], done: true, playing: false }, runKey: "titled-neutral" } });
    expect(screen.getByTestId("dk-label-hdefault-0")).toHaveTextContent("Call the protected API");
    expect(screen.getByTestId("dk-label-hdefault-0")).toHaveAttribute("data-state", "pending");
  });


  test("an unlabeled supplied route does not expose its returned hop title before reveal", () => {
    const shown = { n: 1, from: "browser", to: "agent", kind: "request", verdict: "ok", title: "Visible question" };
    const returned = { n: 7, from: "agent", to: "api", kind: "request", verdict: "ok", title: "Unrevealed protected operation" };
    const f = fixture({ graph: { nodes: [{ id: "browser" }, { id: "agent" }, { id: "api" }], edges: [{ source: "agent", target: "api" }] }, run: { hops: [shown, returned], shown: [shown], live: { shown: [shown], done: false, playing: true }, runKey: "unlabeled-neutral" }, labId: "route-review-regressions" });
    expect(screen.getByTestId("dk-label-hdefault-0")).toHaveAttribute("data-state", "pending");
    expect(screen.getByTestId("dk-label-hdefault-0")).toBeEmptyDOMElement();
    expect(screen.queryByText("Unrevealed protected operation")).toBeNull();
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Step 1 of 2");
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, shown: [returned], live: { shown: [returned], done: true, playing: false } }} />);
    expect(screen.getByTestId("dk-label-hdefault-0")).toHaveAttribute("data-state", "complete").toHaveTextContent("Unrevealed protected operation");
  });


  test("generic aliases keep grouped routes connected without changing evidence sender colours", () => {
    const flow = [
      { n: 1, kind: "request", from: "bff", to: "mcp-as", verdict: "ok", title: "List tools" },
      { n: 2, kind: "request", from: "bff", to: "mcp-as", verdict: "ok", title: "Call a tool" },
      { n: 3, kind: "request", from: "bff", to: "mcp-as", verdict: "ok", title: "Check another tool" },
    ];
    fixture({ actorAliases: { bff: "mockapi", "mcp-as": "as" }, run: fixtureRun({ hops: flow, shown: flow }) });
    expect(screen.getByTestId("console-edge-endpoints")).toHaveTextContent("h1:mockapi>as");
    expect(screen.getByTestId("console-edges")).toHaveTextContent("h1:s-r>t-l:0");
    expect(screen.getByTestId("label-endpoints")).toHaveTextContent("h1:mockapi>as");
    expect(screen.getByTestId("dk-label-h1")).toHaveTextContent("List tools / Call a tool / Check another tool · steps 1, 2, 3");
    expect(screen.getByTestId("console-edge-styles")).toHaveTextContent("h1:var(--sq-stroke-bff, var(--lane-bff)):var(--sq-stroke-bff, var(--lane-bff))");
    expect(screen.getByTestId("dk-label-h1")).toHaveAttribute("data-lane", "var(--sq-stroke-bff, var(--lane-bff))");
  });


  test("the default diagram height comes from complete generic route bounds and remains adjustable", () => {
    const oneRow = diagramContentHeight(compactConsoleLayout(["agent", "mcp"]), [], []);
    const twoRows = diagramContentHeight(compactConsoleLayout(["browser", "agent", "idp", "api"], true), [], []);
    expect(oneRow).toBeGreaterThanOrEqual(120);
    expect(twoRows).toBeGreaterThan(oneRow);
    expect(diagramContentHeight(compactConsoleLayout(["agent", "mcp"]), [{ from: "agent", to: "mcp" }], [])).toBeLessThanOrEqual(420);
    const { result, ...props } = fixture({ graph: { nodes: [{ id: "agent" }, { id: "mcp" }], edges: [{ source: "agent", target: "mcp" }] }, run: { hops: [], shown: [], live: { shown: [], done: true, playing: false }, runKey: "generic-height" } });
    const height = screen.getByRole("separator", { name: "Diagram height" });
    const supplied = graphWithRunHops({ nodes: [{ id: "agent" }, { id: "mcp" }], edges: [{ id: "hdefault-0", source: "agent", target: "mcp" }] }, [], {}, true).edges;
    const expected = Math.max(240, diagramContentHeight({ agent: { x: 0, y: 0 }, mcp: { x: 240, y: 0 } }, supplied.map((edge) => ({ ...edge.hop, from: edge.source, to: edge.target })), supplied));
    expect(Number(height.getAttribute("aria-valuenow"))).toBe(expected);
    fireEvent.keyDown(height, { key: "ArrowDown" });
    expect(Number(height.getAttribute("aria-valuenow"))).toBe(Math.min(720, expected + 40));
    media.compact = true;
    result.rerender(<ConsoleViews {...props} agent={props.agent} />);
    expect(screen.queryByLabelText("Diagram and Chat workspace")).toBeNull();
    expect(screen.getByRole("region", { name: "Chat" }).compareDocumentPosition(screen.getByRole("region", { name: "Request flow" })) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });


  test("a newly supplied detour route remeasures automatic content height at unchanged actor positions", () => {
    const graph = { nodes: [{ id: "agent" }, { id: "api" }], edges: [{ source: "agent", target: "api" }] };
    const { result, ...props } = fixture({ graph, run: { hops: [], shown: [], live: { shown: [], done: true, playing: false }, runKey: "height" }, labId: "route-review-regressions" });
    const height = () => Number(screen.getByRole("separator", { name: "Diagram height" }).getAttribute("aria-valuenow"));
    expect(height()).toBe(240);
    const first = { n: 9, from: "agent", to: "api", kind: "request", verdict: "ok", title: "Measured returned request" };
    const second = { ...first, n: 10, title: "Measured returned detour" };
    result.rerender(<ConsoleViews {...props} run={{ hops: [first, second], shown: [first, second], live: { shown: [first, second], done: true, playing: false }, runKey: "height" }} />);
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("agent:0,0");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("api:240,0");
    expect(screen.getByTestId("console-edges")).toHaveTextContent("hdefault-0:s-r>t-l:0");
    expect(screen.getByTestId("console-edges")).toHaveTextContent("h10:s-t>t-t:44");
    expect(screen.getByTestId("dk-label-hdefault-0")).toHaveTextContent("Measured returned request");
    expect(diagramContentHeight({ agent: { x: 0, y: 0 }, api: { x: 240, y: 0 } }, [first, second], [])).toBe(196);
    expect(height()).toBe(240);
  });

  test("a mixed-handle supplied route keeps its ordinary bezier and does not invent a bottom detour", () => {
    const positions = { app: { x: 0, y: 0 }, as1: { x: 240, y: 0 } };
    const call = { n: 1, from: "app", to: "as1", verdict: "ok", title: "Mixed handles" };
    const graph = { nodes: [{ id: "app" }, { id: "as1" }], edges: [{ id: "h1", source: "app", target: "as1", sourceHandle: "s-b", targetHandle: "t-r", sag: 44 }] };
    const supplied = graphWithRunHops(graph, [call], {}, true).edges;
    expect(diagramContentHeight(positions, [call], supplied)).toBe(160);
    fixture({ graph, run: fixtureRun({ hops: [call], shown: [call] }) });
    expect(screen.getByTestId("console-edges")).toHaveTextContent("h1:s-b>t-r:44");
  });


  test("a fully matching supplied graph keeps its original three edges and geometry", () => {
    const calls = [1, 2, 3].map((n) => ({ n, from: "app", to: "as1", title: `Matching record ${n}`, verdict: "ok" }));
    const graph = { nodes: [{ id: "app", label: "The protocol app" }, { id: "as1", label: "Enterprise issuer" }], edges: calls.map((hop) => ({ id: `request-${hop.n}`, source: "app", target: "as1", label: `Static ${hop.n}`, sourceHandle: "s-l", targetHandle: "t-r", sag: 70 + hop.n })) };
    const f = fixture({ graph, run: fixtureRun({ hops: calls, shown: calls }) });
    expect(screen.getByTestId("console-edge-classes").textContent.split(",").filter(Boolean)).toHaveLength(1);
    expect(screen.getAllByTestId(/^dk-label-/)).toHaveLength(1);
    expect(screen.getByTestId("console-edge-classes").textContent).toContain("request-1:");
    expect(screen.getByTestId("console-edges").textContent).toContain("request-1:s-l>t-r:71");
    expect(screen.getByTestId("dk-label-request-1")).toHaveTextContent("Static 1 / Static 2 / Static 3 · steps 1, 2, 3");
    for (const call of calls) expect(screen.getByTestId(`console-trace-${call.n}`)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("dk-label-request-1"));
    expect(f.run.onSelect).toHaveBeenCalledWith(1);
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, selected: 2 }} />);
    fireEvent.click(screen.getByRole("button", { name: "The protocol app: show details" }));
    fireEvent.click(screen.getByTestId("passport-close-fit"));
    expect(screen.getByTestId("dk-label-request-1")).toHaveTextContent("Static 1 / Static 2 / Static 3 · steps 1, 2, 3");
    expect(screen.getByTestId("console-edges").textContent).toContain("request-1:s-l>t-r:71");
    media.compact = true; media.phone = true;
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, selected: null }} />);
    expect(screen.getByTestId("dk-label-request-1")).toHaveTextContent("Static 1 / Static 2 / Static 3 · steps 1, 2, 3");
  });

  test("an appended aliased evidence route preserves its original sender in both arrow and caption", () => {
    const graph = { nodes: [{ id: "app", label: "Protocol app" }, { id: "as1", label: "Issuer" }, { id: "other", label: "Other supplied actor" }], edges: [{ source: "app", target: "other", label: "Nominal unrelated route" }] };
    const returned = { n: 1, from: "bff", to: "idp", title: "Original sender evidence", verdict: "ok" };
    fixture({ graph, actorAliases: { bff: "app", idp: "as1" }, run: fixtureRun({ hops: [returned], shown: [returned] }) });
    expect(screen.getByTestId("console-edge-classes").textContent.split(",").filter(Boolean)).toHaveLength(2);
    expect(screen.getByTestId("console-edge-endpoints")).toHaveTextContent("h1:app>as1");
    expect(screen.getByTestId("console-edge-styles")).toHaveTextContent("h1:var(--sq-stroke-bff, var(--lane-bff)):var(--sq-stroke-bff, var(--lane-bff))");
    expect(screen.getByTestId("dk-label-h1")).toHaveAttribute("data-lane", "var(--sq-stroke-bff, var(--lane-bff))").toHaveTextContent("Original sender evidence");
    expect(screen.getByTestId("console-trace-1")).toHaveTextContent("Original sender evidence");
  });

  test("an unmatched run route is retained beside the supplied actor names instead of disappearing", () => {
    fixture({ graph: { nodes: [{ id: "app", label: "Protocol app" }, { id: "as1", label: "Issuer" }], edges: [{ source: "app", target: "as1" }] }, run: fixtureRun({ hops: [hops[1]], shown: [hops[1]] }) });
    expect(screen.getByTestId("console-edge-classes")).toHaveTextContent("h2:");
    expect(screen.getByTestId("console-edge-classes")).toHaveTextContent("tp-edge--deny");
    expect(screen.getByRole("button", { name: "Protocol app: show details" })).toBeInTheDocument();
    expect(screen.getByTestId("console-trace-2")).toHaveTextContent("Sign-in refused");
  });

  test("a differently directed run hop appends evidence without replacing the supplied five-route graph", () => {
    const graph = { nodes: ["app", "as1", "as2", "mcp"].map((id) => ({ id })), edges: [
      { source: "app", target: "as1", label: "Password grant" },
      { source: "app", target: "as1", label: "Token exchange" },
      { source: "app", target: "as2", label: "ID-JAG redemption" },
      { source: "as2", target: "app", label: "Access token" },
      { source: "app", target: "mcp", label: "Resource request" },
    ] };
    const reversed = { n: 1, from: "as2", to: "as1", title: "Introspection response", verdict: "ok" };
    expect(graphWithRunHops(graph, [reversed]).edges).toHaveLength(6);
    const f = fixture({ graph, run: fixtureRun({ hops: [reversed], shown: [reversed] }) });
    expect(screen.getByTestId("console-edge-classes").textContent.split(",").filter(Boolean)).toHaveLength(6);
    expect(screen.getAllByTestId(/^dk-label-/)).toHaveLength(6);
    expect(screen.getByTestId("dk-label-hdefault-3")).toHaveTextContent("Access token");
    expect(screen.getByTestId("dk-label-h1")).toHaveTextContent("Introspection response");
    fireEvent.click(screen.getByTestId("dk-label-hdefault-2"));
    expect(f.run.onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("dk-label-h1"));
    expect(f.run.onSelect).toHaveBeenCalledWith(1);
  });

  test("a phone reflows Poppy's four actors into two aligned rows with bounded call corridors", () => {
    media.compact = true;
    media.phone = true;
    const steps = [
      { n: 1, kind: "prompt", from: "browser", to: "agent", verdict: "ok", title: "Ask" },
      { n: 2, kind: "poppy-discovery", from: "agent", to: "api", verdict: "ok", title: "Discover" },
      { n: 3, kind: "par", from: "agent", to: "idp", verdict: "ok", title: "Push" },
      { n: 4, kind: "redirect-sign-in", from: "browser", to: "idp", verdict: "ok", title: "Sign in" },
      { n: 5, kind: "code-exchange", from: "agent", to: "idp", verdict: "ok", title: "Token" },
      { n: 6, kind: "poppy-session-call", from: "agent", to: "api", verdict: "ok", title: "Signed call" },
      { n: 7, kind: "agent-reply", from: "agent", to: "browser", verdict: "ok", title: "Answer" },
    ];
    fixture({ poppyFlow: true, run: { hops: steps, shown: steps, live: { shown: steps, done: true, playing: false }, selected: null, onSelect: vi.fn(), JsonView: Json, mode: "mock" } });
    expect(compactConsoleLayout(["browser", "agent", "idp", "api"], true, true, true)).toEqual({
      browser: { x: 0, y: 0 }, agent: { x: 140, y: 0 }, idp: { x: 0, y: 150 }, api: { x: 140, y: 150 },
    });
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("browser:0,0");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("agent:140,0");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("idp:0,150");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("api:140,150");
    expect(screen.getByTestId("console-edges")).toHaveTextContent("h2:s-r>t-r:10");
    expect(screen.getByTestId("console-edges")).toHaveTextContent("h6:s-r>t-r:16");
    expect(screen.getByTestId("console-edges")).toHaveTextContent("h7:s-l>t-r");
    expect(screen.queryByTestId("inherited-zoom-controls")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Fit View" })).toHaveLength(1);
    const geometry = compactConsoleLayout(["browser", "agent", "idp", "api"], true, true, true);
    const tablet = compactConsoleLayout(["browser", "agent", "idp", "api"], true, false, true);
    expect(tablet).toEqual({
      browser: { x: 0, y: 0 }, agent: { x: 240, y: 0 }, idp: { x: 0, y: 150 }, api: { x: 240, y: 150 },
    });
    expect(tablet.agent.x - tablet.browser.x).toBeGreaterThanOrEqual(240);
    for (const stepsToCheck of [steps, steps.map((step) => ({ ...step, n: step.n + 7 }))]) {
      for (const hop of stepsToCheck) {
        const route = consoleRoute(hop, true, stepsToCheck, true, true) || { s: "r", t: "l" };
        const actors = Object.values(geometry).map((point) => ({ ...point, width: 140, height: 58.25 }));
        const at = (name) => ({ ...geometry[name], width: 140, height: 58.25 });
        expect(compactRouteClear(route, at(hop.from), at(hop.to), { width: 140, height: 58.25 }, actors), `${hop.kind} must miss every phone actor`).toBe(true);
      }
    }
    expect(phoneLabelAt(steps[2], steps, false, true)).toEqual({ x: 124, y: 116 });
    // The full seven-route loop above rejects route interiors crossing any actor, including
    // unrelated cards and bent endpoints that bounding-box-only fitting would miss.
    const atTablet = (name) => ({ ...tablet[name], width: 150, height: 58.25 });
    expect(compactRouteClear(consoleRoute({ kind: "code-exchange", from: "agent", to: "idp" }, true), atTablet("agent"), atTablet("idp"), { width: 150, height: 58.25 }, Object.values(tablet).map((point) => ({ ...point, width: 150, height: 58.25 }))), "the direct Token corridor is clear").toBe(true);
    expect(consoleRoute({ kind: "prompt", from: "browser", to: "agent" }, true)).toEqual({ s: "r", t: "l", straight: true });
    expect(consoleRoute({ kind: "agent-reply", from: "agent", to: "browser" }, true)).toEqual({ s: "l", t: "r", straight: true });
    expect(consoleRoute({ kind: "par", from: "agent", to: "idp" }, true)).toEqual({ s: "l", t: "r", straight: true });
    expect(consoleRoute({ kind: "code-exchange", from: "agent", to: "idp" }, true, steps)).toEqual({ s: "l", t: "t", straight: true });
  });

  test("the public placeholder evidence option renders its deliberately empty panels", () => {
    fixture({ consoleEvidence: "placeholder" });
    expect(screen.getAllByTestId("console-placeholder")).toHaveLength(2);
    expect(screen.getByRole("region", { name: "Agent activity" })).toHaveAttribute("data-placeholder", "true");
    expect(screen.getByRole("region", { name: "Active Tokens" })).toHaveAttribute("data-placeholder", "true");
    expect(screen.queryByLabelText("1 active tokens")).toBeNull();
    expect(screen.getByRole("region", { name: "Agent run console" }).style.getPropertyValue("--console-row-height")).toBe("96px");
  });

  test("automatic actors follow a new measured grid, but a visitor's dragged actor stays put", () => {
    media.compact = true;
    media.phone = false;
    const canvasObservers = new Set();
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback) { this.callback = callback; this.elements = new Set(); }
      observe(element) {
        this.elements.add(element);
        if (element.dataset?.testid === "topology-canvas") canvasObservers.add(this);
      }
      disconnect() { this.elements.clear(); canvasObservers.delete(this); }
    });
    const resize = () => {
      for (const observer of canvasObservers) observer.callback([...observer.elements].map((target) => ({ target, contentRect: { width: target.clientWidth, height: target.clientHeight } })));
    };
    let measuredWidth = 380;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.dataset?.testid === "topology-canvas" ? measuredWidth : 0; });
    const flow = [
      { n: 1, from: "browser", to: "agent", verdict: "ok", title: "Ask" },
      { n: 2, from: "agent", to: "idp", verdict: "ok", title: "Sign in" },
      { n: 3, from: "idp", to: "mcp", verdict: "ok", title: "Tool" },
      { n: 4, from: "mcp", to: "api", verdict: "ok", title: "Resource" },
    ];
    fixture({ run: fixtureRun({ hops: flow, shown: flow }) });
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("idp:320,88");
    expect(canvasObservers.size).toBe(1);
    measuredWidth = 303;
    act(() => resize());
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("idp:320,88");
    // A visitor's drag retains its arrangement through later automatic reflows.
    fireEvent.doubleClick(screen.getByTestId("console-topology-mock"));
    measuredWidth = 400;
    act(() => resize());
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("agent:311,77");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("idp:320,88");
  });

  test("committed label measurements grow or shrink without replacing actor geometry", () => {
    const placements = new Map([["h1", { x: 95, y: 102, w: 190, h: 34 }], ["h2", { x: 95, y: -40, w: 190, h: 34 }]]);
    expect(diagramLabelContentHeight(120, placements)).toBe(212);
    expect(diagramLabelContentHeight(120, new Map())).toBe(120);
    const flow = [
      { n: 1, from: "agent", to: "mcp", kind: "request", verdict: "ok", title: "initialize" },
      { n: 2, from: "mcp", to: "agent", kind: "response", verdict: "ok", title: "Response" },
    ];
    const onGeometryChange = vi.fn();
    render(<TopologyView hops={flow} shown={flow} selected={null} onSelect={() => {}} fitRoutes futureEdges runKey="label-height" onGeometryChange={onGeometryChange} />);
    fireEvent.click(screen.getByTestId("diagram-publish-labels"));
    expect(onGeometryChange).toHaveBeenLastCalledWith(212);
    fireEvent.click(screen.getByTestId("diagram-publish-short-labels"));
    // The measured corridor may shrink, but never below the 160px canvas floor.
    expect(onGeometryChange).toHaveBeenLastCalledWith(160);
    // An empty callback cannot undo the newest usable measurement or replace
    // its geometry. It is the stale publication case, not a request to shrink.
    fireEvent.click(screen.getByTestId("diagram-clear-labels"));
    expect(onGeometryChange).toHaveBeenLastCalledWith(160);
  });

  test("a taller window fills visually while resize controls retain 560, then the saved height and reset baseline", () => {
    const rect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { return this.classList?.contains("console-grid") ? { top: 500, bottom: 900, left: 0, right: 1400, width: 1400, height: 400, x: 0, y: 500, toJSON() {} } : rect.call(this); };
    const inner = window.innerHeight;
    window.innerHeight = 1200;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1400);
    try {
      fixture();
      act(() => window.dispatchEvent(new Event("resize")));
      const trace = screen.getByRole("separator", { name: "Resize Agent activity height" });
      const tokens = screen.getByRole("separator", { name: "Resize Active Tokens height" });
      const grid = document.querySelector(".console-grid");
      expect(grid.style.getPropertyValue("--console-row-height")).toBe("560px");
      expect(grid.style.getPropertyValue("--console-workspace-height")).toBe("656px");
      expect(grid.style.getPropertyValue("--console-fill-height")).toBe("656px");
      expect(screen.getByRole("region", { name: "Agent activity" })).toHaveAttribute("data-saved-height", "false");
      expect(trace).toHaveAttribute("aria-valuenow", "560");
      expect(tokens).toHaveAttribute("aria-valuenow", "560");
      fireEvent.keyDown(trace, { key: "ArrowUp" });
      expect(trace).toHaveAttribute("aria-valuenow", "520");
      expect(grid.style.getPropertyValue("--console-row-height")).toBe("560px");
      fireEvent.doubleClick(trace);
      expect(trace).toHaveAttribute("aria-valuenow", "560");
      expect(grid.style.getPropertyValue("--console-row-height")).toBe("560px");
      expect(grid.style.getPropertyValue("--console-fill-height")).toBe("656px");
      expect(grid.style.getPropertyValue("--console-workspace-height")).toBe("656px");
      expect(screen.getByRole("region", { name: "Agent activity" })).toHaveAttribute("data-saved-height", "false");
      fireEvent.keyDown(trace, { key: "ArrowUp" });
      expect(screen.getByRole("region", { name: "Agent activity" })).toHaveAttribute("data-saved-height", "true");
      expect(grid.style.getPropertyValue("--console-workspace-height")).toBe("656px");
    } finally {
      Element.prototype.getBoundingClientRect = rect;
      window.innerHeight = inner;
    }
  });

  test.each([
    { top: 800, viewport: 1000, expected: 156 },
    { top: 100, viewport: 1100, expected: 956 },
  ])("available-bottom fill is not clamped to the nominal evidence floor or manual-resize cap: %j", ({ top, viewport, expected }) => {
    const rect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { return this.classList?.contains("console-grid") ? { top, bottom: 400, left: 0, right: 1400, width: 1400, height: 400, x: 0, y: top, toJSON() {} } : rect.call(this); };
    const inner = window.innerHeight;
    window.innerHeight = viewport;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.dataset?.testid === "topology-canvas" ? 0 : 1400; });
    try {
      fixture();
      act(() => window.dispatchEvent(new Event("resize")));
      const grid = document.querySelector(".console-grid");
      expect(grid.style.getPropertyValue("--console-fill-height")).toBe(`${expected}px`);
      expect(grid.style.getPropertyValue("--console-workspace-height")).toBe(`${expected}px`);
      expect(screen.getByRole("region", { name: "Agent activity" })).toHaveAttribute("data-saved-height", "false");
      expect(screen.getByRole("separator", { name: "Resize Agent activity height" })).toHaveAttribute("aria-valuenow", "560");
    } finally {
      Element.prototype.getBoundingClientRect = rect;
      window.innerHeight = inner;
    }
  });

  test("a saved evidence height survives a shorter fill; a collapsed panel stays 44px", () => {
    localStorage.setItem("agentRun.console-height:/console-test/:Agent activity", "700");
    const rect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { return this.classList?.contains("console-grid") ? { top: 700, bottom: 900, left: 0, right: 1400, width: 1400, height: 200, x: 0, y: 700, toJSON() {} } : rect.call(this); };
    const inner = window.innerHeight;
    window.innerHeight = 900;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1400);
    try {
      fixture();
      act(() => window.dispatchEvent(new Event("resize")));
      const grid = document.querySelector(".console-grid");
      expect(grid.style.getPropertyValue("--console-fill-height")).toBe("156px");
      expect(grid.style.getPropertyValue("--console-workspace-height")).toBe("700px");
      expect(screen.getByRole("region", { name: "Agent activity" })).toHaveAttribute("data-saved-height", "true");
      const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
      expect(css).toContain('.console-grid[data-seven-tracks=""] > .console-collapsible[data-saved-height="true"]:not(.console-collapsible--collapsed) { height: var(--console-panel-height, 600px); }');
      fireEvent.click(screen.getByRole("button", { name: "Collapse Agent activity" }));
      expect(grid.style.getPropertyValue("--console-fill-height")).toBe("156px");
      expect(grid.style.getPropertyValue("--console-workspace-height")).toBe("156px");
      expect(screen.getByRole("region", { name: "Active Tokens" })).toHaveAttribute("data-saved-height", "false");
      expect(grid).toHaveAttribute("data-use-fill");
      expect(screen.getByRole("region", { name: "Agent activity" })).toHaveAttribute("data-collapsed", "true");
      expect(css.indexOf('.console-grid > .console-collapsible.console-collapsible--collapsed')).toBeLessThan(css.indexOf('[data-saved-height="true"]'));
      expect(css).toContain(':not(.console-collapsible--collapsed)');
    } finally {
      Element.prototype.getBoundingClientRect = rect;
      window.innerHeight = inner;
    }
  });

  test("while a run is pending and nothing has arrived, both evidence panels show the dancing Ping mark; entries replace it", () => {
    fixture({ busy: true, run: { hops: [], shown: [] } });
    const trace = () => document.querySelector(".console-trace"), tokens = () => document.querySelector(".console-tokens");
    expect(within(trace()).getByTestId("ping-spinner")).toHaveAccessibleName("Agent activity is on its way…");
    expect(within(tokens()).getByTestId("ping-spinner")).toHaveAccessibleName("Token chain is on its way…");
    cleanup();
    fixture({ busy: false, run: { hops: [], shown: [] } });
    expect(within(trace()).queryByTestId("ping-spinner")).toBeNull();
    expect(within(tokens()).queryByTestId("ping-spinner")).toBeNull();
  });

  test("the desktop diagram and Chat leave room for the composer while narrower views retain reading space", () => {
    // jsdom has no layout: make this first fixture explicitly wide, like its production desktop counterpart.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1180 : 0; });
    fixture();
    expect(screen.getByRole("separator", { name: "Diagram height" })).toHaveAttribute("aria-valuenow", "240");
    expect(document.querySelector(".console-grid").style.getPropertyValue("--console-workspace-height")).toBe("560px");
    media.compact = true;
    cleanup();
    media.phone = true;
    fixture();
    // An ordinary auto Console keeps main's 200px phone reading baseline;
    // supplied routed graphs and live Poppy measure their full content.
    expect(screen.getByRole("separator", { name: "Diagram height" })).toHaveAttribute("aria-valuenow", "200");
    expect(screen.getByRole("separator", { name: "Resize Agent activity height" })).toHaveAttribute("aria-valuenow", "600");
  });

  test("an unchanged initial measurement still applies the first desktop template", () => {
    // Deliberately below the desktop threshold: the initializer alone must not accidentally pass this regression.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1180 : 0; });
    let notify;
    vi.stubGlobal("ResizeObserver", class { constructor(callback) { notify = callback; } observe() {} disconnect() {} });
    fixture();
    const grid = document.querySelector(".console-grid");
    expect(grid).toHaveAttribute("data-seven-tracks");
    expect(grid.style.gridTemplateColumns).toBe("260px 12px minmax(300px, 0.8fr) minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)");
    // The original symptom must exist before and after an identical size notification.
    act(() => { notify([]); });
    expect(grid).toHaveAttribute("data-seven-tracks");
    expect(grid.style.gridTemplateColumns).toBe("260px 12px minmax(300px, 0.8fr) minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)");
  });

  test("a saved 240px Chat retains its established desktop boundary while the unsaved row uses its own", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 976 : 0; });
    localStorage.setItem("agentRun.console-widths:/console-test/", JSON.stringify({ chat: 240, share: 60 }));
    fixture();
    await waitFor(() => expect(document.querySelector(".console-grid")).toHaveAttribute("data-seven-tracks"));
    expect(screen.getByRole("separator", { name: "Resize Chat and Agent activity" })).toHaveAttribute("aria-valuenow", "240");
  });

  test("a direct resize through compact and stacked layouts keeps only row resizing active", async () => {
    const measured = { width: 1180 };
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? measured.width : 0; });
    // The suite supplies the media query through its FlowControls mock; exercise resizing through its window fallback.
    vi.stubGlobal("ResizeObserver", undefined);
    const resize = vi.spyOn(window, "addEventListener");
    const listener = () => resize.mock.calls.filter(([name, fn]) => name === "resize" && String(fn).includes("setTotal")).at(-1)?.[1]?.();
    media.compact = false;
    fixture();
    const chat = screen.getByRole("separator", { name: "Resize Chat and Agent activity" });
    const evidence = screen.getByRole("separator", { name: "Resize Agent activity and Token chain" });
    expect(document.querySelector(".console-grid")).toHaveAttribute("data-seven-tracks");
    expect(chat).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(chat, { key: "Home" });
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).chat).toBe(240);

    measured.width = 1068;
    await act(async () => { listener(); });
    await waitFor(() => expect(document.querySelector(".console-grid")).toHaveAttribute("data-seven-tracks"));
    expect(chat).toHaveAttribute("tabindex", "0");
    expect(evidence).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(chat, { key: "ArrowRight" });
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).chat).toBe(264);

    measured.width = 1034;
    media.compact = true;
    await act(async () => { listener(); });
    await waitFor(() => expect(chat).toHaveAttribute("tabindex", "-1"));
    expect(evidence).toHaveAttribute("tabindex", "-1");
    fireEvent.keyDown(chat, { key: "ArrowLeft" });
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).chat).toBe(264);
    media.compact = false;
  });

  test.each([[900, true], [901, false], [1024, false], [1100, false]])("the viewport compact boundary is 900px: %ipx stacked=%s", async (width, stacked) => {
    // Keep a container whose floors fit; vary only the viewport media query.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1180 : 0; });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () { return { width: this.classList.contains("console-grid") ? 1180 : 0 }; });
    media.width = width;
    fixture();
    const grid = document.querySelector(".console-grid");
    if (stacked) expect(grid).toHaveAttribute("data-stacked", "true");
    else expect(grid).not.toHaveAttribute("data-stacked");
    for (const name of ["Resize Chat and Agent activity", "Resize Agent activity and Token chain"]) {
      expect(screen.getByRole("separator", { name, hidden: true })).toHaveAttribute("tabindex", stacked ? "-1" : "0");
    }
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "console.css"), "utf8");
    expect(css).toContain("@media (max-width: 900px)");
    const sizing = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "useConsoleWidths.js"), "utf8");
    expect(sizing).toContain('const stacked = useMediaQuery("(max-width: 900px)")');
    expect(sizing).toContain('const compactDefaults = useMediaQuery("(max-width: 1100px)")');
  });

  test("an unsaved row stacks until its 300px Chat and both evidence floors fit beside the 260px rail", async () => {
    const measured = { width: 1000 };
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? measured.width : 0; });
    vi.stubGlobal("ResizeObserver", undefined);
    const resize = vi.spyOn(window, "addEventListener");
    fixture();
    await waitFor(() => expect(document.querySelector(".console-grid")).not.toHaveAttribute("data-seven-tracks"));
    await waitFor(() => expect(screen.getByRole("separator", { name: "Resize Agent activity and Token chain", hidden: true })).toHaveAttribute("tabindex", "-1"));
    measured.width = 1024;
    await act(async () => { resize.mock.calls.filter(([name, fn]) => name === "resize" && String(fn).includes("setTotal")).at(-1)?.[1]?.(); });
    await waitFor(() => expect(document.querySelector(".console-grid")).toHaveAttribute("data-seven-tracks"));
    expect(screen.getByRole("separator", { name: "Resize Agent activity and Token chain" })).toHaveAttribute("tabindex", "0");
  });

  test("a narrow measured grid stacks its panels even when its viewport is wide", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1000 : 0; });
    media.compact = false;
    fixture();
    const grid = document.querySelector(".console-grid");
    await waitFor(() => expect(grid).toHaveAttribute("data-stacked", "true"));
    expect(grid).not.toHaveAttribute("data-seven-tracks");
    // This fixture is the geometry contract: Chrome asserts its actual final
    // bounding boxes. Keep the source invariant here too; jsdom cannot lay it out.
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "console.css"), "utf8");
    const stacked = css.slice(css.indexOf('.console-grid.console-card[data-stacked="true"] { grid-auto-rows'), css.indexOf("@media (max-width: 900px)"));
    expect(stacked).toContain("height: auto");
    expect(stacked).toContain("grid-template-rows: none");
    expect(stacked).toContain("overflow: visible");
    expect(stacked).toContain("grid-auto-rows: min-content");
    expect(stacked).toContain('.console-grid[data-stacked="true"] > .console-collapsible[data-collapsed="true"] { height: 44px; }');
    expect(stacked).not.toContain("height: max(44px");
    fireEvent.click(screen.getByRole("button", { name: "Collapse Agent activity" }));
    expect(screen.getByRole("region", { name: "Agent activity" })).toHaveAttribute("data-collapsed", "true");
    expect(screen.getByRole("button", { name: "Expand Agent activity" })).toBeInTheDocument();
    for (const name of ["Chat", "Agent activity", "Active Tokens"]) expect(screen.getByRole("region", { name })).toBeInTheDocument();
  });

  test("a long stacked approval scrolls inside its own bounded dock row", () => {
    // Chromium covers the real pointer hit: JSDOM cannot expose a 44px row with
    // overflowing approval text hiding its controls. Keep the geometry contract.
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "console.css"), "utf8");
    const start = css.indexOf('.console-grid[data-stacked="true"] [data-flow="console"] .agentcol__dock {');
    const dock = css.slice(start, css.indexOf(".agentcol__now", start));
    expect(dock).toContain("grid-template-rows: none");
    expect(dock).toContain("grid-auto-rows: minmax(44px, max-content)");
    expect(dock).toContain("scrollbar-gutter: stable");
    expect(dock).toContain("max-height: var(--console-dock-height, none)");
    expect(dock).toContain("overflow-y: auto");
    expect(dock).toMatch(/\.agentcol__beat, \.console-grid\[data-stacked="true"\] \[data-flow="console"\] \.agentcol__panel \{[^}]*min-height: 44px; max-height: 160px; overflow-y: auto;/);
  });

  test.each([1024, 1030, 1035, 1036])("an unsaved %ipx row keeps rightward keyboard and pointer resizing directional at the boundary", async (width) => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? width : 0; });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () {
      return {
        width: this.classList.contains("console-grid") ? width : 0,
        height: this.classList.contains("console-chat__head") ? 27 : 0,
      };
    });
    fixture();
    const grid = document.querySelector(".console-grid");
    await waitFor(() => expect(grid).toHaveAttribute("data-seven-tracks"));
    const chat = screen.getByRole("separator", { name: "Resize Chat and Agent activity" });
    const before = Number(chat.getAttribute("aria-valuenow"));
    const activeMaximum = width - 260 - 24 - 440;
    expect(before).toBe(300);
    expect(chat).toHaveAttribute("aria-valuemax", String(activeMaximum));
    chat.setPointerCapture = vi.fn();
    fireEvent.keyDown(chat, { key: "ArrowRight" });
    const afterKeyboard = JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/"))?.chat ?? 300;
    const displayed = Number(chat.getAttribute("aria-valuenow"));
    expect(afterKeyboard).toBeGreaterThanOrEqual(before);
    expect(displayed).toBeGreaterThanOrEqual(before);
    expect(displayed).toBeLessThanOrEqual(Number(chat.getAttribute("aria-valuemax")));
    expect(grid).toHaveAttribute("data-seven-tracks");
    const beforePointer = displayed;
    fireEvent.pointerDown(chat, { button: 0, detail: 1, pointerId: 1, clientX: 0 });
    fireEvent.pointerMove(window, { clientX: 100, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 100, pointerId: 1 });
    expect(Number(chat.getAttribute("aria-valuenow"))).toBeGreaterThanOrEqual(beforePointer);
    expect(Number(chat.getAttribute("aria-valuenow"))).toBeLessThanOrEqual(Number(chat.getAttribute("aria-valuemax")));
  });

  test("an evidence arrow step clamps to its physical minimum instead of refusing to move", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    localStorage.setItem("agentRun.console-widths:/console-test/", JSON.stringify({ chat: null, share: 32.4 }));
    fixture();
    const boundary = screen.getByRole("separator", { name: "Resize Agent activity and Token chain" });
    const previous = Number(boundary.getAttribute("aria-valuenow"));
    fireEvent.keyDown(boundary, { key: "ArrowLeft" });
    const saved = JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).share;
    expect(saved).toBeGreaterThanOrEqual(Number(boundary.getAttribute("aria-valuemin")));
    expect(saved).toBeLessThan(previous);
    expect(Number(boundary.getAttribute("aria-valuenow"))).toBeCloseTo(saved, 8);
  });

  test("End on an already saved Chat uses the same maximum as pointer resizing", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    localStorage.setItem("agentRun.console-widths:/console-test/", JSON.stringify({ chat: 500, share: 60 }));
    fixture();
    const chat = screen.getByRole("separator", { name: "Resize Chat and Agent activity" });
    expect(chat).toHaveAttribute("aria-valuemax", "664");
    fireEvent.keyDown(chat, { key: "End" });
    await waitFor(() => expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).chat).toBe(664));
    expect(chat).toHaveAttribute("aria-valuenow", "664");
  });

  test("a narrower compact row keeps its panels and both splitters active", () => {
    media.compact = false;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1068 : 0; });
    fixture();
    expect(document.querySelector(".console-grid")).toHaveAttribute("data-seven-tracks");
    // At 1068px the default is 300 / 264 / 220 (54.545 : 45.455 evidence).
    expect(document.querySelector(".console-grid").style.gridTemplateColumns).toBe("260px 12px minmax(300px, 0.8fr) minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)");
    const boundary = screen.getByRole("separator", { name: "Resize Agent activity and Token chain" });
    expect(Number(boundary.getAttribute("aria-valuenow"))).toBeCloseTo(600 / 11);
    expect(Number(boundary.getAttribute("aria-valuemin"))).toBeCloseTo(5500 / 121);
    // Token chain's 220px floor already holds the physical maximum: a rightward
    // step stops honestly; a leftward step starts at the rendered ratio, not 60%.
    expect(Number(boundary.getAttribute("aria-valuemax"))).toBeCloseTo(600 / 11);
    fireEvent.keyDown(boundary, { key: "ArrowRight" });
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).share).toBe(54.55);
    expect(Number(boundary.getAttribute("aria-valuenow"))).toBeCloseTo(600 / 11);
    fireEvent.keyDown(boundary, { key: "ArrowLeft" });
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).share).toBe(49.55);
    expect(Number(boundary.getAttribute("aria-valuenow"))).toBeCloseTo(49.55);
    fireEvent.keyDown(boundary, { key: "ArrowLeft" });
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).share).toBeCloseTo(500 / 11);
    expect(Number(boundary.getAttribute("aria-valuenow"))).toBeCloseTo(500 / 11);
    const evidenceFractions = () => Array.from(document.querySelector(".console-grid").style.gridTemplateColumns.matchAll(/minmax\(220px, ([\d.]+)fr\)/g), ([, value]) => Number(value));
    fireEvent.keyDown(boundary, { key: "Home" });
    let fractions = evidenceFractions();
    expect(fractions[0]).toBeCloseTo(10 / 11);
    expect(fractions[1]).toBeCloseTo(12 / 11);
    fireEvent.keyDown(boundary, { key: "End" });
    fractions = evidenceFractions();
    expect(fractions[0]).toBeCloseTo(12 / 11);
    expect(fractions[1]).toBeCloseTo(10 / 11);
    expect(screen.getByRole("separator", { name: "Resize Chat and Agent activity" })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("separator", { name: "Resize Agent activity and Token chain" })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("region", { name: "Chat" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Agent activity" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Active Tokens" })).toBeInTheDocument();
  });

  test("stacked content removes the explicit tracks and disables both splitters", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1034 : 0; });
    media.compact = true;
    fixture();
    expect(document.querySelector(".console-grid")).not.toHaveAttribute("data-seven-tracks");
    expect(screen.getByRole("separator", { name: "Resize Chat and Agent activity", hidden: true })).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("separator", { name: "Resize Agent activity and Token chain", hidden: true })).toHaveAttribute("tabindex", "-1");
  });

  test("saved widths and a legacy Activity/Token split survive a remount", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 2000 : 0; });
    localStorage.setItem("agentRun.console-widths:/console-test/", JSON.stringify({ chat: 240, share: 63 }));
    const f = fixture();
    expect(screen.getByRole("separator", { name: "Resize Chat and Agent activity" })).toHaveAttribute("aria-valuenow", "240");
    fireEvent.keyDown(screen.getByRole("separator", { name: "Resize Agent activity and Token chain" }), { key: "ArrowRight" });
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).share).toBe(68);
    f.result.unmount();
    fixture();
    expect(screen.getByRole("separator", { name: "Resize Chat and Agent activity" })).toHaveAttribute("aria-valuenow", "240");
    expect(document.querySelector(".console-grid").style.gridTemplateColumns).toContain("260px 12px 240px 12px");
    cleanup();
    localStorage.setItem("agentRun.console-widths:/console-test/", JSON.stringify({ chat: 520, share: 68 }));
    fixture();
    expect(screen.getByRole("separator", { name: "Resize Chat and Agent activity" })).toHaveAttribute("aria-valuenow", "520");
    cleanup();
    localStorage.setItem("agentRun.console-widths:/console-test/", JSON.stringify({ chat: 500, trace: 360, tokens: 240 }));
    fixture();
    expect(screen.getByRole("separator", { name: "Resize Chat and Agent activity" })).toHaveAttribute("aria-valuenow", "500");
    expect(screen.getByRole("separator", { name: "Resize Agent activity and Token chain" })).toHaveAttribute("aria-valuenow", "60");
  });

  test("collapse controls point at the panel body they disclose", () => {
    fixture();
    const toggle = screen.getByRole("button", { name: "Collapse Agent activity" });
    expect(document.getElementById(toggle.getAttribute("aria-controls"))).toHaveClass("console-panel-body");
    fireEvent.click(toggle);
    const expand = screen.getByRole("button", { name: "Expand Agent activity" });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    expect(expand).not.toHaveAttribute("aria-controls");
    fireEvent.click(expand);
    expect(screen.getByRole("button", { name: "Collapse Agent activity" })).toHaveAttribute("aria-controls", "console-panel-agent-activity");
  });
  test("React Flow hop labels and states come from the run, and only a revealed card selects its evidence", () => {
    const f = fixture({ run: { hops, shown: [hops[0]], live: { shown: [hops[0]], done: false, playing: false }, selected: 1, onSelect: vi.fn(), JsonView: Json, mode: "mock" } });
    expect(screen.getAllByTestId(/dk-label-h/)).toHaveLength(2);
    expect(screen.getByTestId("dk-label-h1")).toHaveAttribute("data-state", "complete");
    expect(screen.getByTestId("dk-label-h2")).toHaveAttribute("data-state", "pending");
    expect(screen.queryByRole("progressbar", { name: "Request progress" })).toBeNull();
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Step 1 of 2 · Up next: Sign-in refused");
    expect(screen.getByTestId("topology-canvas")).toBeInTheDocument();
    expect(within(screen.getByTestId("dk-label-h2")).queryByRole("button")).toBeNull(); // An unrevealed route has no actionable label.
    expect(f.onSelect?.mock?.calls || []).toHaveLength(0);
    expect(f.run.onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("dk-label-h1"));
    expect(f.run.onSelect).toHaveBeenCalledWith(1);
  });

  test("progress distinguishes a completed run from a refused one without inventing a hop", () => {
    const successful = [{ ...hops[0], verdict: "ok" }];
    const f = fixture({ run: { hops: successful, shown: successful, live: { shown: successful, done: true, playing: false }, JsonView: Json, mode: "mock" } });
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Run complete · 1 of 1 steps · Complete");
    f.result.unmount();
    fixture();
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Run stopped at step 2 of 2 · Refused");
  });

  test("an issuer wait reports Waiting for you, never complete", () => {
    const waiting = [hops[0], { ...hops[1], verdict: "obligation" }];
    fixture({ run: { hops: waiting, shown: waiting, live: { shown: waiting, done: false, playing: false }, JsonView: Json, mode: "real" } });
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Step 2 of 2 · Waiting for you");
  });

  test("a future hold does not pre-announce an approval wait", () => {
    const futureHeld = [hops[0], { ...hops[1], verdict: "held" }];
    fixture({ run: { hops: futureHeld, shown: [futureHeld[0]], live: { shown: [futureHeld[0]], done: false, playing: false }, JsonView: Json, mode: "mock" } });
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Up next: Sign-in refused");
    expect(screen.getByTestId("console-progress-status")).not.toHaveTextContent("Waiting");
  });

  test("Console hides Show each step but Details retains the switch and conversation host", () => {
    const f = fixture({ agent: <AgentColumn agent={{ name: "Named agent" }} composer={{ kind: "chat", onSubmit: vi.fn() }} /> });
    const agent = screen.getByTestId("agent-column");
    expect(screen.queryByRole("switch", { name: "Show each step" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(screen.getByRole("switch", { name: "Show each step" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "Show each step" }));
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(screen.getByTestId("agent-column")).toBe(agent);
    expect(screen.queryByRole("switch", { name: "Show each step" })).toBeNull();
    expect(f.onAsk).not.toHaveBeenCalled();
  });

  test("Chat and the shared evidence splitter resize from the keyboard; Preset prompts does not", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    const f = fixture();
    // A2A's pattern has one control between the two evidence panels, without a reserved unsaved gap.
    await waitFor(() => expect(document.querySelector(".console-grid").style.gridTemplateColumns).toBe("260px 12px minmax(300px, 0.8fr) minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)"));
    const chat = screen.getByRole("separator", { name: "Resize Chat and Agent activity" });
    const evidence = screen.getByRole("separator", { name: "Resize Agent activity and Token chain" });
    expect(screen.getAllByRole("separator").filter((e) => e.classList.contains("console-resize"))).toHaveLength(2);
    expect(document.querySelector(".console-prompts + .console-resize + .console-chat + .console-trace")).not.toBeNull();
    expect(document.querySelector(".console-trace + .console-evidence-splitter + .console-tokens")).not.toBeNull();
    fireEvent.keyDown(evidence, { key: "ArrowRight" });
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).share).toBe(65);
    expect(document.querySelector(".console-grid").style.gridTemplateColumns).toContain("minmax(220px, 1.3fr) 12px minmax(220px, 0.7fr)");
    expect(evidence).toHaveAttribute("aria-valuetext", "65% Agent activity, 35% Token chain");
    fireEvent.keyDown(evidence, { key: "Home" });
    expect(Number(evidence.getAttribute("aria-valuenow"))).toBeCloseTo(Number(evidence.getAttribute("aria-valuemin")), 8);
    fireEvent.keyDown(evidence, { key: "End" });
    expect(Number(evidence.getAttribute("aria-valuenow"))).toBeCloseTo(Number(evidence.getAttribute("aria-valuemax")), 8);
    fireEvent.doubleClick(evidence);
    expect(evidence).toHaveAttribute("aria-valuenow", "60");
    expect(f.onAsk).not.toHaveBeenCalled();
    fireEvent.keyDown(chat, { key: "End" });
    expect(Number(chat.getAttribute("aria-valuenow")) + 260 + 220 + 220 + 36).toBeLessThanOrEqual(1400);
  });

  test("the Chat separator sets Chat's exact width and persists it without resizing the prompt rail", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    fixture();
    const splitter = screen.getByRole("separator", { name: "Resize Chat and Agent activity" });
    fireEvent.keyDown(splitter, { key: "Home" });
    expect(document.querySelector(".console-grid").style.gridTemplateColumns)
      .toBe("260px 12px 240px 12px minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)");
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).chat).toBe(240);
    fireEvent.keyDown(splitter, { key: "ArrowRight", shiftKey: true });
    expect(splitter).toHaveAttribute("aria-valuenow", "336");
    expect(document.querySelector(".console-grid").style.gridTemplateColumns).toContain("260px 12px 336px 12px");
    expect(localStorage.getItem("agentRun.console-widths:/console-test/")).toContain('"chat":336');
    fireEvent.doubleClick(splitter);
    expect(document.querySelector(".console-grid").style.gridTemplateColumns).toContain("minmax(300px, 0.8fr)");
  });

  test("like A2A, the evidence separator follows its pointer and trades space between both panels", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    const realComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, ...args) => {
      const styles = realComputedStyle(element, ...args);
      return element.classList.contains("console-grid") ? new Proxy(styles, { get: (target, property) => property === "gridTemplateColumns" ? "260px 12px 300px 480px 12px 336px" : Reflect.get(target, property, target) }) : styles;
    });
    const f = fixture();
    const splitter = screen.getByRole("separator", { name: "Resize Agent activity and Token chain" });
    splitter.setPointerCapture = vi.fn();
    fireEvent(splitter, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100 }));
    // A2A listens on the window: a captured drag keeps working after it leaves the handle.
    fireEvent(window, new MouseEvent("pointermove", { bubbles: true, clientX: 152 }));
    fireEvent.pointerUp(window);
    // The measured initial tracks are 58.82 : 41.18; +52px makes 532 / 284 (65.2 : 34.8).
    expect(splitter).toHaveAttribute("aria-valuenow", "65.2");
    expect(splitter).toHaveAttribute("aria-valuetext", "65.2% Agent activity, 34.8% Token chain");
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).share).toBe(65.2);
    fireEvent(splitter, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100 }));
    // Bounds come from the unsaved row's margin and floor-redistributed Chat, not the incoming mock tracks.
    // One unsaved separator is reserved for Chat; the other is excluded from the 800px evidence region.
    fireEvent(window, new MouseEvent("pointermove", { bubbles: true, clientX: -1000 }));
    fireEvent.pointerUp(window);
    expect(Number(splitter.getAttribute("aria-valuenow"))).toBeCloseTo(Number(splitter.getAttribute("aria-valuemin")), 8);
    expect(Number(splitter.getAttribute("aria-valuenow"))).toBeCloseTo(220 / (1116 - (1116 * 2 / 7)) * 100);
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).share).toBeCloseTo(27.598);
    fireEvent.doubleClick(splitter);
    expect(splitter).toHaveAttribute("aria-valuenow", "60");
    expect(f.onAsk).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("Activity and Active tokens resize vertically by keyboard and pointer, persist separately and collapse safely", () => {
    let measureWidth;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback) { this.callback = callback; this.elements = new Set(); }
      observe(element) {
        this.elements.add(element);
        if (element.classList.contains("console-grid")) measureWidth = () => this.callback([{ target: element, contentRect: { width: element.clientWidth } }]);
      }
      disconnect() { this.elements.clear(); }
    });
    localStorage.setItem("agentRun.console-height:/console-test/:Agent activity", "500");
    localStorage.setItem("agentRun.console-height:/console-test/:Active Tokens", "500");
    const f = fixture();
    const grid = document.querySelector(".console-grid");
    Object.defineProperty(grid, "clientWidth", { configurable: true, value: 1180 });
    // Deliver this grid's own border-box measurement to its observer.
    const gridRect = grid.getBoundingClientRect.bind(grid);
    grid.getBoundingClientRect = () => ({ ...gridRect(), width: 1180 });
    act(() => measureWidth());
    const trace = screen.getByRole("separator", { name: "Resize Agent activity height" });
    const tokens = screen.getByRole("separator", { name: "Resize Active Tokens height" });
    expect(trace).toHaveAttribute("aria-valuenow", "500");
    fireEvent.keyDown(trace, { key: "ArrowUp" });
    expect(trace).toHaveAttribute("aria-valuenow", "460");
    // Two independently resizable panels still share the actual larger row.
    expect(grid.style.getPropertyValue("--console-row-height")).toBe("500px");
    expect(screen.getByRole("region", { name: "Agent activity" }).style.getPropertyValue("--console-panel-height")).toBe("460px");
    expect(screen.getByRole("region", { name: "Active Tokens" }).style.getPropertyValue("--console-panel-height")).toBe("500px");
    expect(localStorage.getItem("agentRun.console-height:/console-test/:Agent activity")).toBe("460");
    fireEvent.keyDown(tokens, { key: "End" });
    expect(tokens).toHaveAttribute("aria-valuenow", "900");
    expect(grid.style.getPropertyValue("--console-row-height")).toBe("900px");
    fireEvent.keyDown(tokens, { key: "Home" });
    expect(tokens).toHaveAttribute("aria-valuenow", "200");
    expect(grid.style.getPropertyValue("--console-row-height")).toBe("460px");
    expect(screen.getByRole("region", { name: "Active Tokens" }).style.getPropertyValue("--console-panel-height")).toBe("200px");
    expect(screen.getByRole("region", { name: "Agent activity" }).style.getPropertyValue("--console-panel-height")).toBe("460px");
    trace.setPointerCapture = vi.fn();
    fireEvent(trace, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientY: 100 }));
    fireEvent(window, new MouseEvent("pointermove", { bubbles: true, clientY: 180 }));
    fireEvent.pointerUp(window);
    expect(trace).toHaveAttribute("aria-valuenow", "540");
    expect(grid.style.getPropertyValue("--console-row-height")).toBe("540px");
    expect(screen.getByRole("region", { name: "Agent activity" }).style.getPropertyValue("--console-panel-height")).toBe("540px");
    expect(screen.getByRole("region", { name: "Active Tokens" }).style.getPropertyValue("--console-panel-height")).toBe("200px");
    fireEvent.doubleClick(trace);
    expect(trace).toHaveAttribute("aria-valuenow", "560");
    expect(grid.style.getPropertyValue("--console-row-height")).toBe("560px");
    expect(screen.getByRole("region", { name: "Agent activity" }).style.getPropertyValue("--console-panel-height")).toBe("560px");
    fireEvent.keyDown(trace, { key: "ArrowUp" });
    expect(trace).toHaveAttribute("aria-valuenow", "520");
    fireEvent.click(screen.getByRole("button", { name: "Collapse Agent activity" }));
    expect(trace).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("one-agent")).toBeInTheDocument();
    fireEvent.keyDown(trace, { key: "ArrowDown" });
    expect(trace).toHaveAttribute("aria-valuenow", "520");
    fireEvent.click(screen.getByRole("button", { name: "Collapse Active Tokens" }));
    expect(grid.style.getPropertyValue("--console-row-height")).toBe("44px");
    expect(grid.style.getPropertyValue("--console-workspace-height")).toBe("44px");
    expect(screen.getByRole("region", { name: "Agent activity" }).getAttribute("data-collapsed")).toBe("true");
    expect(screen.getByRole("region", { name: "Active Tokens" }).getAttribute("data-collapsed")).toBe("true");
    expect(screen.getByRole("button", { name: "Expand Agent activity" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand Active Tokens" })).toBeInTheDocument();
    expect(f.onAsk).not.toHaveBeenCalled();
  });

  test("oversized parked content scrolls in its own slot without a fixed dock cap clipping Send or Jump to latest", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    const base = readFileSync(join(process.cwd(), "src/agent-run/agent-run.css"), "utf8");
    // Keep the generic bounded dock for standalone agents and pop-out windows;
    // exclude only the two Console host shapes (which are not dock ancestors).
    expect(base).toContain('.agentcol__dock:not([data-flow="console"] *)');
    expect(base).not.toMatch(/(^|\n)\s*\.agentcol__dock \{[^}]*max-height/);
    const workspace = css.match(/^\.console-grid \{([^}]*)\}/m)?.[1] || "";
    expect(workspace).toMatch(/height: var\(--console-workspace-height, var\(--console-row-height, 600px\)\)/);
    const rule = css.match(/\.console-view \[data-flow="console"\] \.agentcol__dock \{([^}]*)\}/)?.[1] || "";
    const body = css.match(/\.console-view \[data-flow="console"\] \.agentcol__body \{([^}]*)\}/)?.[1] || "";
    const parked = css.match(/\.console-view \[data-flow="console"\] \.agentcol__beat, \.console-view \[data-flow="console"\] \.agentcol__panel \{([^}]*)\}/)?.[1] || "";
    // Only the parked content is capped and scrollable. The dock itself must not
    // clip the absolutely anchored jump pill (#1143; Console standard section 2).
    expect(rule).toMatch(/display: flex/);
    expect(rule).toMatch(/flex: 0 1 auto/);
    // No clipped overflow or fixed dock maximum: Jump to latest stays visible (#1143).
    expect(rule).not.toMatch(/(?:^|;)\s*max-height:\s*(?!none)/);
    expect(rule).not.toMatch(/(?:^|;)\s*overflow(?:-x|-y)?:\s*(?!visible)/);
    expect(body).toMatch(/flex: 1 1 min\(10rem, 20%\)/);
    expect(body).toMatch(/overflow-anchor: none/);
    expect(body).toMatch(/min-height: 0/);
    expect(parked).toMatch(/flex: 0 1 auto/);
    expect(parked).toMatch(/min-height: 0/);
    expect(parked).toMatch(/max-height: min\(20rem, var\(--console-workspace-height, var\(--console-row-height, 37\.5rem\)\)\)/);
    expect(parked).toMatch(/overflow-y: auto/);
    // A real content box is required: the old 0%/zero-basis tracks kept overflowing
    // unscrollable buttons across Conversation, evidence and the next phone card.
    expect(parked).not.toMatch(/flex:\s*0\s+0\s+auto/);
    const scroll = css.match(/\.console-view \[data-flow="console"\] \.agentcol__scroll \{([^}]*)\}/)?.[1] || "";
    expect(scroll).toMatch(/flex: 1 1 auto/);
    expect(scroll).toMatch(/min-height: 0/);
  });

  test("a tall stacked approval preserves the measured 76px Conversation row", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    const compact = css.slice(css.indexOf('.console-grid[data-stacked="true"] > .console-resize { display: none; }'), css.indexOf("/* Actor surfaces stay opaque"));
    // Production at 375px: two earlier answers plus a tall elicitation shrank this
    // transcript to 31px while the already-scrollable approval dock consumed the 320px cap.
    // Reserve the 76px content allowance plus 20px vertical padding on BOTH the
    // allocated flex body and its real scroll child. A zero-minimum column keeps
    // the bounded dock inside Chat; its independently scrollable approval/panel
    // regions retain readable minima without shrinking the composer out of view.
    // The dock uses its clipped border box for measurement, so oversized content
    // cannot feed a smaller height back into Chat sizing.
    const body = compact.match(/\.console-grid\[data-stacked="true"\] \.console-view \[data-flow="console"\] \.agentcol__body,\s*\.console-grid\[data-stacked="true"\] \.console-view \[data-flow="console"\] \.agentcol__scroll \{([^}]*)\}/)?.[1] || "";
    const scroll = compact.match(/\.console-grid\[data-stacked="true"\] \.console-view \[data-flow="console"\] \.agentcol__scroll \{([^}]*)\}/)?.[1] || "";
    const dock = compact.match(/\.console-grid\[data-stacked="true"\] \[data-flow="console"\] \.agentcol__dock \{([^}]*)\}/)?.[1] || "";
    const beat = compact.match(/\.console-grid\[data-stacked="true"\] \[data-flow="console"\] \.agentcol__beat, \.console-grid\[data-stacked="true"\] \[data-flow="console"\] \.agentcol__panel \{([^}]*)\}/)?.[1] || "";
    const compose = compact.match(/\.console-grid\[data-stacked="true"\] \[data-flow="console"\] \.agentcol__compose \{([^}]*)\}/)?.[1] || "";
    expect(body).toMatch(/min-height:\s*96px/);
    expect(scroll).toMatch(/min-height:\s*96px/);
    expect(dock).toMatch(/display:\s*grid/);
    expect(dock).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\)/);
    expect(dock).toMatch(/grid-template-rows:\s*none/);
    expect(dock).toMatch(/grid-auto-rows:\s*minmax\(44px, max-content\)/);
    expect(dock).toMatch(/max-height:\s*var\(--console-dock-height, none\)/);
    expect(dock).toMatch(/overflow-y:\s*auto/);
    expect(dock).toMatch(/overscroll-behavior:\s*contain/);
    expect(beat).toMatch(/flex:\s*0 1 auto/);
    expect(beat).toMatch(/min-width:\s*0/);
    expect(beat).toMatch(/min-height:\s*44px/);
    expect(beat).toMatch(/max-height:\s*160px/);
    expect(beat).toMatch(/overflow-y:\s*auto/);
    expect(compose).toMatch(/flex-shrink:\s*0/);
    const host = compact.match(/\.console-grid\[data-stacked="true"\] \.console-view \[data-flow="console"\] \.agentcol \{([^}]*)\}/)?.[1] || "";
    const now = compact.match(/\.console-grid\[data-stacked="true"\] \[data-flow="console"\] \.agentcol__now \{([^}]*)\}/)?.[1] || "";
    // The bounded dock may still end a fraction past its flex parent. Clip that
    // already-scrollable agent subtree at Chat so its composer cannot overhang.
    expect(host).toMatch(/overflow:\s*hidden/);
    // The status jargon is repeated beside evidence. Let long wording wrap rather
    // than consuming the complete remaining dock width and forcing Send sideways.
    expect(now).toMatch(/white-space:\s*normal/);
    expect(now).toMatch(/overflow-wrap:\s*anywhere/);
    expect(stackedContentHeight(35, 100)).toBe(231);
    expect(stackedContentHeight(35, 80)).toBe(211);
    expect(stackedContentHeight(35, 60)).toBe(200);
    expect(stackedContentHeight(0, 0)).toBe(200);
    expect(stackedContentHeight(400, 400)).toBe(320);
  });

  test("stacked grids release collapsed evidence; no intrinsic body row may cover Chat or the next card", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(css).toMatch(/\.console-grid \{[^}]*grid-template-rows: minmax\(0, var\(--console-workspace-height, var\(--console-row-height, 600px\)\)\)/);
    expect(css).toMatch(/\.console-grid:not\(\[data-seven-tracks\]\) \{[^}]*grid-auto-rows: min-content/);
  });

  test("small or collapsed evidence leaves Chat and saved evidence sizes independently usable", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1180 : 0; });
    localStorage.setItem("agentRun.console-height:/console-test/:Agent activity", "200");
    localStorage.setItem("agentRun.console-height:/console-test/:Active Tokens", "200");
    fixture();
    const grid = document.querySelector(".console-grid");
    expect(grid.style.getPropertyValue("--console-row-height")).toBe("200px");
    expect(grid.style.getPropertyValue("--console-workspace-height")).toBe("340px");
    fireEvent.click(screen.getByRole("button", { name: "Collapse Agent activity" }));
    fireEvent.click(screen.getByRole("button", { name: "Collapse Active Tokens" }));
    expect(grid.style.getPropertyValue("--console-row-height")).toBe("44px");
    expect(grid.style.getPropertyValue("--console-workspace-height")).toBe("44px");
    for (const name of ["Agent activity", "Active Tokens"]) {
      expect(screen.getByRole("region", { name })).toHaveAttribute("data-collapsed", "true");
    }
    expect(screen.getByTestId("one-agent")).toBeInTheDocument();
    expect(screen.getByLabelText("Persistent draft")).toBeInTheDocument();
    cleanup();
    media.compact = true;
    fixture();
    expect(document.querySelector(".console-grid").style.getPropertyValue("--console-workspace-height")).toBe("200px");
    media.compact = false;
    cleanup();
    localStorage.setItem("agentRun.console-height:/console-test/:Agent activity", "700");
    fixture();
    expect(document.querySelector(".console-grid").style.getPropertyValue("--console-workspace-height")).toBe("700px");
  });

  test("stacked Chat keeps a bounded working workspace around a tall embedded approval", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    const stacked = css.slice(css.indexOf("@media (max-width: 900px) {"), css.indexOf("/* Actor surfaces stay opaque"));
    const chat = stacked.match(/\.console-grid > \.console-chat \{([^}]*)\}/)?.[1] || "";
    expect(chat).toContain("height: var(--console-chat-height, 200px)");
    expect(chat).toContain("min-height: var(--console-chat-floor, 200px)");
    expect(stacked).toContain("> .console-chat { order: 1; }");
    expect(chat).not.toMatch(/align-self:\s*start/);
  });

  test("stacked evidence retains its own useful height instead of collapsing to the shared row minimum", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(700);
    fixture();
    expect(document.querySelector(".console-grid").hasAttribute("data-seven-tracks")).toBe(false);
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(css).toContain(".console-grid > .console-collapsible { height: min(var(--console-panel-height, 600px), var(--console-row-height, 600px)); }");
    expect(css).toContain('.console-grid:not([data-seven-tracks]) > .console-collapsible:not([data-collapsed="true"]) { height: var(--console-panel-height, 600px); }');
    expect(css).toContain('.console-grid:not([data-seven-tracks]) > .console-collapsible[data-collapsed="true"] { height: 44px; }');
    expect(css).toContain('.console-collapsible > .console-panel-body { flex: 1 1 auto; min-height: 0; }');
    expect(css).toContain('.console-collapsible--collapsed { align-self: start; height: 44px; flex: 0 0 44px; overflow: hidden; }');
    // A collapsed desktop track is only 48px wide. Retaining any expanded header
    // sibling grows its min-content track or leaves count/mode metadata exposed.
    expect(css).toContain('.console-collapsible--collapsed > .console-label { padding: 0; overflow: hidden; border-bottom: 0; }');
    expect(css).toContain('.console-collapsible--collapsed > .console-label > .console-collapse { width: 44px; height: 44px; margin: 0; outline-offset: -3px; }');
    expect(css).toContain('.console-collapsible--collapsed > .console-label > :not(.console-collapse) { display: none; }');
    expect(css).toContain('.console-collapsible--collapsed > .console-height-resize { display: none; }');
    expect(css).toContain('.console-view .console-chat > .ca-slot > [data-flow="console"] { flex: 1 1 0; height: auto; min-height: 0; overflow: hidden; }');
    // The duplicated full prompt-chip list must not cover panel/Chapter controls or Send.
    expect(css).toContain('.console-view [data-flow="console"] .agentcol__dock > .agentcol__foot:has(.wtt__groups, .wtt__list) { display: none; }');
    // Consumers may supply classic ungrouped Chips (ai-control) instead of Poppy's grouped
    // Picker. Both duplicate the full prompt rail and both must be excluded from the dock.
    const actualAgent = fixture({ agent: <AgentColumn agent={{ name: "Flat-chip agent" }} chips={{ label: "Chapter prompts", items: [{ id: "one", text: "One prompt", onPick: vi.fn() }] }} composer={{ kind: "chat", onSubmit: vi.fn() }} panel={<button type="button">Chapter controls</button>} /> });
    const foot = document.querySelector('.agentcol__foot');
    expect(foot.matches(':has(.wtt__list)')).toBe(true);
    expect(foot.querySelector('.wtt__groups')).toBeNull();
    expect(css).toContain(':has(.wtt__groups, .wtt__list)');
    expect(actualAgent.onAsk).not.toHaveBeenCalled();
    actualAgent.result.unmount();
    const trace = screen.getByRole("region", { name: "Agent activity" });
    const tokens = screen.getByRole("region", { name: "Active Tokens" });
    fireEvent.click(screen.getByRole("button", { name: "Collapse Agent activity" }));
    fireEvent.click(screen.getByRole("button", { name: "Collapse Active Tokens" }));
    expect(document.querySelector(".console-grid").style.getPropertyValue("--console-row-height")).toBe("44px");
    for (const panel of [trace, tokens]) {
      expect(panel).toHaveAttribute("data-collapsed", "true");
      expect(panel.style.getPropertyValue("--console-panel-height")).toBe("560px");
    }
  });

  test("a changed viewport restores its default and keeps the visitor's desktop Reset height", () => {
    media.width = 1180; media.compact = false; media.phone = false;
    const graph = { nodes: [{ id: "agent", label: "Travel agent" }], edges: [] };
    const { rerender } = render(<ConsoleViews labId="diagram-reset" graph={graph} run={{ hops: [] }} agent={<AgentColumn agent={{ name: "Agent" }} />} layoutProps={{ onStartOver: vi.fn() }} />);
    expect(screen.getByRole("separator", { name: "Diagram height" })).toHaveAttribute("aria-valuenow", "240");
    media.compact = true; media.phone = true;
    act(() => window.dispatchEvent(new Event("resize")));
    rerender(<ConsoleViews labId="diagram-reset" graph={graph} run={{ hops: [] }} agent={<AgentColumn agent={{ name: "Agent" }} />} layoutProps={{ onStartOver: vi.fn() }} />);
    expect(screen.getByRole("separator", { name: "Diagram height" })).toHaveAttribute("aria-valuenow", "200");
    fireEvent.keyDown(screen.getByRole("separator", { name: "Diagram height" }), { key: "End" });
    expect(screen.getByRole("separator", { name: "Diagram height" })).toHaveAttribute("aria-valuenow", "720");
    const succeeded = vi.fn();
    window.addEventListener("lab:top-menu-reset-succeeded", succeeded);
    fireEvent.click(screen.getByRole("button", { name: "Reset the lab" }));
    expect(succeeded).toHaveBeenCalledOnce();
    expect(screen.getByRole("separator", { name: "Diagram height" })).toHaveAttribute("aria-valuenow", "200");
    expect(localStorage.getItem("agentRun.console-diagram-height:diagram-reset")).toBeNull();
  });

  test("a synchronous Reset exception preserves the draft and saved diagram height without announcing success", async () => {
    media.compact = false; media.phone = false;
    const succeeded = vi.fn();
    window.addEventListener("lab:top-menu-reset-succeeded", succeeded);
    try {
      fixture({
        graph: { nodes: [{ id: "agent", label: "Travel agent" }], edges: [] },
        agent: <AgentColumn agent={{ name: "Agent" }} composer={{ kind: "chat", onSubmit: vi.fn() }} />,
        layoutProps: { onStartOver: () => { throw new Error("Reset unavailable"); } },
      });
      fireEvent.change(screen.getByTestId("composer-input"), { target: { value: "Keep this unfinished draft" } });
      const height = screen.getByRole("separator", { name: "Diagram height" });
      fireEvent.keyDown(height, { key: "End" });
      expect(localStorage.getItem("agentRun.console-diagram-height:/console-test/")).toBe("720");
      fireEvent.click(screen.getByRole("button", { name: "Reset the lab" }));
      await act(async () => {});
      expect(screen.getByTestId("composer-input")).toHaveValue("Keep this unfinished draft");
      expect(height).toHaveAttribute("aria-valuenow", "720");
      expect(localStorage.getItem("agentRun.console-diagram-height:/console-test/")).toBe("720");
      expect(succeeded).not.toHaveBeenCalled();
      expect(screen.queryByText(/^Started over\.?$/)).toBeNull();
    } finally { window.removeEventListener("lab:top-menu-reset-succeeded", succeeded); }
  });

  test("a failed asynchronous Reset preserves the visitor's saved diagram height", async () => {
    let finish;
    media.compact = false; media.phone = false;
    fixture({ graph: { nodes: [{ id: "agent", label: "Travel agent" }], edges: [] }, shellBar: { beforeReset: () => new Promise((resolve) => { finish = resolve; }) } });
    const height = screen.getByRole("separator", { name: "Diagram height" });
    expect(height).toHaveAttribute("aria-valuenow", "240");
    fireEvent.keyDown(height, { key: "End" });
    const key = "agentRun.console-diagram-height:/console-test/";
    expect(localStorage.getItem(key)).toBe("720");
    fireEvent.click(screen.getByRole("button", { name: "Reset the lab" }));
    expect(localStorage.getItem(key)).toBe("720");
    expect(height).toHaveAttribute("aria-valuenow", "720");
    await act(async () => { finish(false); });
    expect(height).toHaveAttribute("aria-valuenow", "720");
    expect(localStorage.getItem(key)).toBe("720");
  });

  test("collapsed evidence hides every non-toggle header element, including its token count and mode badge", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    // Media blocks are invalid as global jsdom CSS, so isolate these standalone declarations.
    const start = css.indexOf(".console-collapsible--collapsed {");
    const end = css.indexOf(".console-grid > .console-collapsible {");
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const collapsedRule = document.createElement("style");
    collapsedRule.textContent = css.slice(start, end);
    document.head.append(collapsedRule);
    try {
      fixture();
      for (const name of ["Agent activity", "Active Tokens"]) {
        const panel = screen.getByRole("region", { name });
        if (name === "Active Tokens") {
          expect(within(panel).getByLabelText("1 active tokens")).toBeVisible();
          expect(within(panel).getByText("MOCK")).toBeVisible();
        }
        fireEvent.click(within(panel).getByRole("button", { name: `Collapse ${name}` }));
        const children = [...panel.querySelector(":scope > .console-label").children];
        expect(children).toHaveLength(name === "Active Tokens" ? 4 : 2);
        for (const child of children) {
          if (child.matches(".console-collapse")) expect(child).toBeVisible();
          else expect(child).not.toBeVisible();
        }
        const toggle = within(panel).getByRole("button", { name: `Expand ${name}` });
        expect(toggle).toBeVisible();
        expect(getComputedStyle(toggle).outlineOffset).toBe("-3px");
      }
    } finally {
      collapsedRule.remove();
    }
  });


  test("the diagram resizes vertically and evidence panels collapse without remounting Chat", () => {
    media.compact = false; media.phone = false;
    const f = fixture();
    const agent = screen.getByTestId("one-agent");
    const height = screen.getByRole("separator", { name: "Diagram height" });
    expect(screen.getByTestId("console-diagram-canvas").style.height).toBe("240px");
    fireEvent.keyDown(height, { key: "ArrowUp" });
    expect(height).toHaveAttribute("aria-valuenow", "200");
    fireEvent.keyDown(height, { key: "ArrowDown" });
    expect(height).toHaveAttribute("aria-valuenow", "240");
    fireEvent.keyDown(height, { key: "End" });
    expect(height).toHaveAttribute("aria-valuenow", "720");
    fireEvent.keyDown(height, { key: "Home" });
    expect(height).toHaveAttribute("aria-valuenow", "160");
    expect(screen.getByTestId("console-diagram-canvas")).toHaveStyle({ height: "160px" });
    expect(height).toHaveAttribute("aria-valuemin", "160");
    fireEvent.keyDown(height, { key: "ArrowUp" });
    expect(height).toHaveAttribute("aria-valuenow", "160");
    height.setPointerCapture = vi.fn();
    fireEvent(height, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientY: 500 }));
    fireEvent(window, new MouseEvent("pointermove", { bubbles: true, clientY: 640 }));
    fireEvent.pointerUp(window, { clientY: 640 });
    expect(height).toHaveAttribute("aria-valuenow", "300");
    expect(screen.getByTestId("console-diagram-canvas").style.height).toBe("300px");
    fireEvent.doubleClick(height);
    expect(screen.getByTestId("console-diagram-canvas").style.height).toBe("240px");
    for (const [name, evidenceTestId] of [["Agent activity", "console-trace-1"], ["Active Tokens", `console-token-${tokensOf(hops)[0].idx}`]]) {
      const panel = screen.getByRole("region", { name });
      fireEvent.click(within(panel).getByRole("button", { name: `Collapse ${name}` }));
      expect(panel).toHaveAttribute("data-collapsed", "true");
      expect(within(panel).queryByTestId(evidenceTestId)).toBeNull();
      expect(screen.getByRole("separator", { name: "Resize Agent activity and Token chain" })).toHaveAttribute("aria-disabled", "true");
      expect(screen.getByTestId("one-agent")).toBe(agent);
    }
    for (const name of ["Agent activity", "Active Tokens"]) fireEvent.click(within(screen.getByRole("region", { name })).getByRole("button", { name: `Expand ${name}` }));
    expect(screen.getByRole("separator", { name: "Resize Agent activity and Token chain" })).toBeTruthy();
    expect(screen.getByTestId("one-agent")).toBe(agent);
    expect(f.onAsk).not.toHaveBeenCalled();
    expect(f.stepForward).not.toHaveBeenCalled();
  });

  test("a saved width is bounded and a drag never sends or expands evidence", () => {
    localStorage.setItem("agentRun.console-widths:/console-test/", JSON.stringify({ chat: 99999, trace: -4, tokens: null }));
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    const f = fixture();
    const chat = screen.getByRole("separator", { name: "Resize Chat and Agent activity" });
    expect(Number(chat.getAttribute("aria-valuenow")) + 260 + 220 + 220 + 36).toBeLessThanOrEqual(1400);
    chat.setPointerCapture = vi.fn();
    fireEvent(chat, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100 })); // jsdom's PointerEvent omits button.
    fireEvent(window, new MouseEvent("pointermove", { bubbles: true, clientX: 40 }));
    fireEvent.pointerUp(window, { pointerId: 1 });
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).chat).toBe(604);
    expect(f.onAsk).not.toHaveBeenCalled();
  });

  test("without computed layout an unsaved Chat announces its actual ratio, never a stale 240px, and arrow right grows it", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    const f = fixture();
    const chat = screen.getByRole("separator", { name: "Resize Chat and Agent activity" });
    // No browser track measurement: the fractional solver predicts Chat's unconstrained 318.86px, rounded for ARIA.
    expect(chat).toHaveAttribute("aria-valuenow", "319");
    fireEvent.keyDown(chat, { key: "ArrowRight" });
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).chat).toBe(343);
    expect(chat).toHaveAttribute("aria-valuenow", "343");
    fireEvent.doubleClick(chat);
    fireEvent.keyDown(chat, { key: "End" });
    expect(chat).toHaveAttribute("aria-valuenow", "664");
    // The saved value already accounts for the established third 12px track, rather than hiding a transient larger cap.
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).chat).toBe(664);
    expect(f.onAsk).not.toHaveBeenCalled();
  });

  test("an unsaved six-track evidence drag starts from its actual tracks and retains keyboard resizing", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    const realComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, ...args) => {
      const styles = realComputedStyle(element, ...args);
      if (!element.classList.contains("console-grid")) return styles;
      // Chat 300 + activity 480 + tokens 320: total 1100 plus prompts/separator = 1400.
      return new Proxy(styles, { get: (target, property) => property === "gridTemplateColumns" ? "260px 12px 300px 480px 12px 320px" : Reflect.get(target, property, target) });
    });
    fixture();
    const evidence = screen.getByRole("separator", { name: "Resize Agent activity and Token chain" });
    expect(evidence).toHaveAttribute("aria-valuenow", "60");
    expect(Number(evidence.getAttribute("aria-valuemin"))).toBeCloseTo((220 / (1116 - (1116 * 2 / 7))) * 100, 8);
    evidence.setPointerCapture = vi.fn();
    fireEvent(evidence, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 700 }));
    fireEvent(window, new MouseEvent("pointermove", { bubbles: true, clientX: 780 }));
    fireEvent.pointerUp(window);
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).share).toBe(70);
    fireEvent.keyDown(screen.getByRole("separator", { name: "Resize Chat and Agent activity" }), { key: "ArrowRight" });
    expect(document.querySelector(".console-grid").style.gridTemplateColumns)
      .toBe("260px 12px 324px 12px minmax(220px, 1.4fr) 12px minmax(220px, 0.6fr)");
    fireEvent.doubleClick(screen.getByRole("separator", { name: "Resize Chat and Agent activity" }));
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/"))).toEqual({ chat: null, share: 60 });
    // The Chat reset restores the complete 2:3:2 reference, including the evidence split.
    expect(document.querySelector(".console-grid").style.gridTemplateColumns)
      .toBe("260px 12px minmax(300px, 0.8fr) minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)");
  });

  test("the pointer-down from a reset double-click cannot start a new drag after the handle moves", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    fixture();
    const chat = screen.getByRole("separator", { name: "Resize Chat and Agent activity" });
    fireEvent.keyDown(chat, { key: "ArrowRight" });
    const evidence = screen.getByRole("separator", { name: "Resize Agent activity and Token chain" });
    fireEvent.keyDown(evidence, { key: "ArrowRight" });
    for (const [handle, name, expected] of [[chat, "chat", null], [evidence, "share", 60]]) {
      handle.setPointerCapture = vi.fn();
      // Native order: suppress the second DOWN, not a later DOWN after dblclick.
      fireEvent(handle, new MouseEvent("pointerdown", { bubbles: true, button: 0, detail: 1, clientX: 100 }));
      expect(handle.setPointerCapture).toHaveBeenCalledTimes(1);
      fireEvent.pointerUp(window);
      fireEvent(handle, new MouseEvent("pointerdown", { bubbles: true, button: 0, detail: 2, clientX: 100 }));
      expect(handle.setPointerCapture).toHaveBeenCalledTimes(1);
      fireEvent(window, new MouseEvent("pointermove", { bubbles: true, clientX: 200 }));
      fireEvent.pointerUp(window);
      fireEvent.doubleClick(handle, { detail: 2 });
      expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/"))[name]).toBe(expected);
      // A distinct later press still owns normal drag behavior.
      fireEvent(handle, new MouseEvent("pointerdown", { bubbles: true, button: 0, detail: 1, clientX: 100 }));
      expect(handle.setPointerCapture).toHaveBeenCalledTimes(2);
      fireEvent.pointerUp(window);
    }
  });

  test("an unsaved default Chat starts its drag at the measured track, not its maximum or an obsolete 240px floor", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    const realComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, ...args) => {
      const styles = realComputedStyle(element, ...args);
      return element.classList.contains("console-grid") ? new Proxy(styles, { get: (target, property) => property === "gridTemplateColumns" ? "260px 12px 320px 480px 12px 320px" : Reflect.get(target, property, target) }) : styles;
    });
    const f = fixture();
    const chat = screen.getByRole("separator", { name: "Resize Chat and Agent activity" });
    expect(chat).toHaveAttribute("aria-valuenow", "320");
    // The active six-track layout excludes its two 12px separators. The first
    // saved position inserts the third track and owns the smaller 664px maximum.
    expect(chat).toHaveAttribute("aria-valuemax", "676");
    chat.setPointerCapture = vi.fn();
    fireEvent(chat, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100 }));
    fireEvent(window, new MouseEvent("pointermove", { bubbles: true, clientX: 160 }));
    fireEvent.pointerUp(window);
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).chat).toBe(380);
    expect(chat).toHaveAttribute("aria-valuenow", "380");
    fireEvent.doubleClick(chat);
    fireEvent(chat, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100 }));
    fireEvent(window, new MouseEvent("pointermove", { bubbles: true, clientX: 900 }));
    fireEvent.pointerUp(window);
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).chat).toBe(664);
    expect(chat).toHaveAttribute("aria-valuenow", "664");
    expect(f.onAsk).not.toHaveBeenCalled();
  });
});

describe("29.4-29.7: run-backed diagram, prompts, trace, tokens and Step", () => {
  test("a narrow Console uses a compact two-column React Flow layout with revealed step labels", () => {
    media.width = 1180; media.compact = true; media.phone = false;
    const fourActors = hops.map((hop, n) => ({ ...hop, n: n + 1, kind: "prompt", verdict: "ok" })).concat([
      { n: 3, from: "idp", to: "browser", kind: "par", verdict: "ok", title: "Return" },
      { n: 4, from: "browser", to: "api", kind: "poppy-session-call", verdict: "ok", title: "Call" },
    ]);
    fixture({ run: { hops: fourActors, shown: fourActors, live: { shown: fourActors, done: true, playing: false }, JsonView: Json, mode: "mock" } });
    expect(screen.getByTestId("topology-canvas")).toHaveAttribute("data-compact", "true");
    expect(screen.getAllByTestId(/dk-label-h/)).toHaveLength(4);
    expect(screen.getByTestId("dk-label-h4")).toHaveTextContent("Signed call");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("browser:0,0");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("agent:320,0");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("idp:320,88");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("api:0,88");
  });

  test("inline Trace keeps request and response independently disclosed; its pop-out keeps full evidence", () => {
    const f = fixture();
    const entry = screen.getByTestId("console-trace-1");
    fireEvent.click(within(entry).getByRole("button", { name: "Expand step 1", exact: true }));
    const request = within(entry).getByRole("button", { name: "Request", exact: true });
    const response = within(entry).getByRole("button", { name: "Response", exact: true });
    expect(request).toHaveAttribute("aria-expanded", "false");
    expect(response).toHaveAttribute("aria-expanded", "false");
    expect(within(entry).queryByLabelText("Step 1 request", { exact: true })).toBeNull();
    fireEvent.click(request);
    expect(request).toHaveAttribute("aria-expanded", "true");
    expect(within(entry).getByLabelText("Step 1 request", { exact: true })).toBeTruthy();
    expect(response).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(response);
    expect(request).toHaveAttribute("aria-expanded", "false");
    expect(within(entry).getByLabelText("Step 1 response", { exact: true })).toBeTruthy();
    expect(f.onAsk).not.toHaveBeenCalled();
    fireEvent.click(within(entry).getByRole("button", { name: "Pop out step 1", exact: true }));
    const modal = screen.getByRole("dialog");
    expect(within(modal).getByLabelText("Step 1 request", { exact: true })).toBeTruthy();
    expect(within(modal).getByLabelText("Step 1 response", { exact: true })).toBeTruthy();
    expect(within(modal).getByRole("button", { name: "Next step" })).toBeTruthy();
    fireEvent.keyDown(modal, { key: "Escape" });
    expect(within(entry).getByRole("button", { name: "Response", exact: true })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(within(entry).getByRole("button", { name: "Response", exact: true })).toHaveAttribute("aria-expanded", "true");
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, runKey: "run-two" }} />);
    expect(screen.queryByTestId("step-detail")).toBeNull();
  });

  test("a textual response reason is quoted verbatim, not replaced with the hop name", () => {
    fixture({ run: { hops: [{ n: 3, kind: "verdict", from: "authorize", to: "agent", verdict: "deny", title: "The policy refuses", response: { text: "decision: DENY\nreason: Above the hard ceiling.\nno receipt, no MFA, no approval can clear it" } }] } });
    expect(screen.getByTestId("console-refusal")).toHaveTextContent("Refused at agent: Above the hard ceiling.");
    expect(screen.getByTestId("console-refusal")).not.toHaveTextContent("The policy refuses");
  });

  describe("refusal evidence precedence and fallbacks", () => {
    test("a recorded text reason is read on the denying hop", () => {
      expect(refusalOf([{ n: 3, from: "authorize", to: "agent", verdict: "deny", title: "The policy refuses", response: { text: "decision: DENY\nreason: Above the hard ceiling.\nno receipt, no MFA, no approval can clear it" } }]).reason).toBe("Above the hard ceiling.");
    });
    test("structured evidence keeps precedence and is not repeated", () => {
      const hop = { n: 1, to: "agent", verdict: "deny", title: "Refused", decision: { reasons: ["Not permitted by this policy"] }, response: { body: { reason: "Body reason" }, text: "reason: Fallback text" } };
      expect(refusalOf([hop]).reason).toBe("Not permitted by this policy; Body reason");
      expect(refusalOf([{ ...hop, decision: { reasons: ["Recorded reason"] }, response: { body: { reason: "Recorded reason" } } }]).reason).toBe("Recorded reason");
      expect(refusalOf([{ ...hop, decision: undefined }]).reason).toBe("Body reason");
    });
    test("absent or malformed textual reasons keep the existing wording", () => {
      for (const text of [undefined, 42, "decision: DENY\nreason:no space after the colon", "reason:  \nnext", " REASON: not the exact recorded key"]) {
        expect(refusalOf([{ n: 1, to: "agent", verdict: "deny", title: "Recorded title", response: { text } }]).reason).toBe("Recorded title");
      }
      expect(refusalOf([{ n: 1, to: "agent", verdict: "deny", title: "Refused", label: "Recorded narrative", response: { text: "reason: Recorded text" } }]).reason).toBe("Recorded text");
      expect(refusalOf([{ n: 1, to: "agent", verdict: "deny", title: "Refused", narrative: "Narrative fallback" }]).reason).toBe("Narrative fallback");
    });
  });

  test("future step routes are dim and not labelled; the refuser and its exact policy reason are named", () => {
    const g = topologyForConsole(hops, [hops[0]]);
    expect(g.edges.map((e) => e.id)).toEqual(["h1", "h2"]);
    expect(g.edges[0].revealed).toBe(true);
    expect(g.edges[1].revealed).toBe(false);
    const f = fixture();
    expect(screen.getByTestId("console-refusal").textContent).toContain("Order access policy");
    expect(screen.getByTestId("console-refusal").textContent).toContain("audience not allowed");
    expect(screen.getByTestId("console-nodes").textContent).toMatch(/idp:\d+,\d+:deny:[^,]*:refused/);
    expect(f.onAsk).not.toHaveBeenCalled();
  });

  test.each([
    ["a bare node", <button type="button" key="extra">Only one lab extra</button>],
    ["node and sheet", { node: <button type="button">Only one lab extra</button>, sheet: <button type="button">Only one sheet extra</button> }],
  ])("Console composes a lab's %s header extra once in the bar and phone sheet", async (_label, extra) => {
    fixture({ shellBar: { brand: { mark: "CT", name: "Console test" }, extra } });
    const barExtra = screen.getByRole("button", { name: "Only one lab extra" });
    expect(barExtra.parentElement.querySelectorAll('[data-testid="extra-view-switch"]').length).toBeGreaterThan(0);
    expect(screen.queryAllByRole("button", { name: "Only one lab extra" })).toHaveLength(1);
    fireEvent.click(screen.getByTestId("menu-button"));
    const sheet = screen.getByTestId("menu-sheet");
    // ConsumerViews deliberately gives a bare node no mobile-sheet copy; { node, sheet } supplies both.
    expect(within(sheet).getAllByRole("button", { name: _label === "a bare node" ? "Show details" : "Only one sheet extra" })).toHaveLength(1);
    expect(within(sheet).getAllByRole("button", { name: "Show details" })).toHaveLength(1);
    expect(document.querySelectorAll('[data-testid="shell-bar"]')).toHaveLength(1);
  });

  test("a new React Flow fit callback does not undo a visitor's positions after a completed route fit", async () => {
    const firstFit = vi.fn(() => Promise.resolve(true));
    const nextFit = vi.fn(() => Promise.resolve(true));
    const props = { graphKey: "pair|1,2|1|0,0 240,0", remeasure: vi.fn(), nodeIds: "browser\0agent" };
    const f = render(<ConsoleRouteFit {...props} fit={firstFit} />);
    await waitFor(() => expect(firstFit).toHaveBeenCalledOnce());
    // Let the transaction commit before React Flow replaces its object after an ordinary node-store update.
    await new Promise(requestAnimationFrame);
    f.rerender(<ConsoleRouteFit {...props} fit={nextFit} remeasure={vi.fn()} />);
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    expect(nextFit).not.toHaveBeenCalled();
  });

  test("a rejected same-size viewport write retries when React Flow supplies a new fit callback", async () => {
    const rejected = vi.fn(() => Promise.resolve(false));
    const applied = vi.fn(() => Promise.resolve(true));
    const props = { graphKey: "pair|1,2|1|0,0 240,0", remeasure: vi.fn(), nodeIds: "browser\0agent" };
    const f = render(<ConsoleRouteFit {...props} fit={rejected} />);
    await waitFor(() => expect(rejected).toHaveBeenCalledOnce());
    f.rerender(<ConsoleRouteFit {...props} fit={applied} remeasure={vi.fn()} />);
    await waitFor(() => expect(applied).toHaveBeenCalledOnce());
    f.rerender(<ConsoleRouteFit {...props} fit={vi.fn(() => Promise.resolve(true))} remeasure={vi.fn()} />);
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    expect(rejected).toHaveBeenCalledOnce();
    expect(applied).toHaveBeenCalledOnce();
  });

  test("a later future hop on the same actor pair invalidates an already completed route fit", async () => {
    const fit = vi.fn(() => Promise.resolve(true));
    const remeasure = vi.fn();
    const f = render(<ConsoleRouteFit graphKey="pair|1,2|1|0,0 240,0" fit={fit} remeasure={remeasure} nodeIds={"browser\0agent"} />);
    await waitFor(() => expect(fit).toHaveBeenCalledOnce());
    f.rerender(<ConsoleRouteFit graphKey="pair|1,2|1|0,0 240,0" fit={fit} remeasure={remeasure} nodeIds={"browser\0agent"} />);
    await new Promise(requestAnimationFrame);
    expect(fit).toHaveBeenCalledOnce();
    // The cast, revealed hop and node geometry are unchanged; the ordered future route has gained hop 3.
    f.rerender(<ConsoleRouteFit graphKey="pair|1,2,3|1|0,0 240,0" fit={fit} remeasure={remeasure} nodeIds={"browser\0agent"} />);
    await waitFor(() => expect(fit).toHaveBeenCalledTimes(2));
    expect(remeasure).toHaveBeenCalledWith(["browser", "agent"]);
  });

  test("late measured caption placement invalidates the same supplied graph's earlier actor-only fit", async () => {
    const edge = { id: "h1", source: "browser", target: "agent", hop: { n: 1, kind: "prompt", from: "browser", to: "agent", title: "Ask", verdict: "ok" }, sourceHandle: "s-r", targetHandle: "t-l" };
    const hop = edge.hop;
    fixture({ graph: { nodes: [{ id: "browser", label: "Browser", x: 0, y: 0 }, { id: "agent", label: "Agent", x: 100, y: 0 }], edges: [edge] }, run: { hops: [hop], shown: [hop], live: { shown: [hop], done: true, playing: false }, mode: "mock", runKey: "late-caption" } });
    const root = screen.getByTestId("topology-canvas");
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path");
    route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: 95, y: 28, width: 10, height: 0 });
    root.append(route);
    const reactFlow = screen.getByTestId("console-topology-mock");
    reactFlow.classList.add("react-flow");
    Object.defineProperties(reactFlow, { clientWidth: { value: 320 }, clientHeight: { value: 356 } });
    reactFlow.getBoundingClientRect = () => ({ left: 0, top: 0 });
    Object.defineProperties(root, { clientWidth: { value: 320 }, clientHeight: { value: 356 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    root.parentElement.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const nodes = [...root.querySelectorAll('[data-testid^="tp-node-"]')];
    expect(nodes).toHaveLength(2);
    for (const [index, node] of nodes.entries()) {
      node.classList.add("react-flow__node");
      node.getBoundingClientRect = () => ({ left: index * 200, top: 0, width: 190, height: 56 });
      const name = node.querySelector(".tp-node__name"); if (name) name.style.fontSize = "14px";
    }
    await waitFor(() => expect(rf.setViewport).toHaveBeenCalledOnce());
    expect(captionMeasure.current).toEqual(expect.any(Function));
    // A late EdgeLabels rectangle is another graph revision, never a same-key
    // update that keeps an earlier actor-only phone fit. The real browser matrix
    // supplies the measured two-row graph geometry; jsdom's mocked React Flow
    // wrapper is adopted by this test only to reproduce that late measurement.
    await act(async () => { captionMeasure.current(new Map([["h1", { x: 245, y: 242, w: 72, h: 22 }]])); });
    await waitFor(() => expect(rf.setViewport).toHaveBeenCalledTimes(2));
  });

  test("automatic fitting waits for a stale short route to be replaced by the full detour", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 1510 }, clientHeight: { value: 250 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    document.body.append(root);
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path");
    route.setAttribute("class", "react-flow__edge-path");
    route.getBBox = vi.fn(() => ({ x: 220, y: 103, width: 240, height: 44 }));
    root.append(route);
    rf.getNodes = () => [0, 1].map((x) => ({ position: { x: x * 240, y: 103 }, measured: { width: 150, height: 44 } }));
    const pending = fitConsoleRoutes(rf, root, { expectedPaths: 1 });
    // A first sample is not enough to fit; only replace geometry once it has been observed.
    for (let i = 0; i < 3 && route.getBBox.mock.calls.length === 0; i += 1) await new Promise(requestAnimationFrame);
    expect(route.getBBox).toHaveBeenCalled();
    expect(rf.setViewport).not.toHaveBeenCalled();
    route.getBBox = vi.fn(() => ({ x: 220, y: -135, width: 440, height: 326 }));
    expect(await pending).toBe(true);
    await waitFor(() => expect(rf.setViewport).toHaveBeenCalled());
    const viewport = rf.setViewport.mock.calls[0][0];
    expect(-135 * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(0);
    // Standalone geometry has no owning canvas transaction; that owner alone exposes data-fit.
    expect(root.dataset.fit).toBeUndefined();
  });

  test("Reset positions supersedes a pending supplied-graph fit and only the current fit marks success", async () => {
    const writes = [];
    let viewport = { x: 0, y: 0, zoom: 1 };
    rf.getViewport = () => viewport;
    rf.setViewport.mockImplementation((next) => new Promise((resolve) => {
      writes.push(() => { viewport = next; resolve(true); });
    }));
    fixture({ graph: { nodes: [{ id: "agent", label: "Travel agent" }], edges: [] }, run: { hops: [], shown: [], live: { shown: [], done: true, playing: false } } });
    const root = screen.getByTestId("topology-canvas");
    Object.defineProperties(root, { clientWidth: { value: 400 }, clientHeight: { value: 240 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const node = document.createElement("div");
    node.className = "react-flow__node";
    node.getBoundingClientRect = () => ({ left: 0, top: 0, width: 190, height: 56 });
    root.append(node);
    await waitFor(() => expect(writes).toHaveLength(1));
    node.getBoundingClientRect = () => ({ left: 0, top: 0, width: 260, height: 56 });
    fireEvent.click(screen.getByRole("button", { name: "Reset positions" }));
    await waitFor(() => expect(writes).toHaveLength(2));
    // Finish the earlier fit after Reset's smaller actor width was measured.
    // Only the newer Reset transaction may write its centered viewport.
    await act(async () => { writes[0](); });
    expect(root.dataset.fit).toBe("false");
    await act(async () => { writes[1](); });
    expect(viewport.x).toBe(70);
    await waitFor(() => expect(root.dataset.fit).toBe("true"));
  });

  test("a Reset-selected viewport, not a moving store value, converts the painted rectangles", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 150 }, clientHeight: { value: 100 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const node = document.createElement("div"); node.className = "react-flow__node";
    node.getBoundingClientRect = () => ({ left: 25, top: 10, width: 100, height: 40 }); root.append(node);
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: 0, y: 0, width: 100, height: 40 }); root.append(route);
    let current = { x: 999, y: 999, zoom: 3 };
    const flow = { getViewport: () => current, setViewport: vi.fn((next) => { current = next; return Promise.resolve(true); }) };
    expect(await fitConsoleRoutes(flow, root, { expectedPaths: 1, minZoom: 1, reset: true, viewport: { x: 25, y: 10, zoom: 1 }, padding: 0, control: null })).toBe(true);
    const viewport = flow.setViewport.mock.calls.at(-1)[0];
    expect(viewport.zoom).toBe(1);
    expect(viewport.x).toBe(25);
    expect(viewport.y).toBe(30);
  });

  test("an unfittable supplied landscape cannot claim a successful phone fit", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 313 }, clientHeight: { value: 360 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    for (const [x, y] of [[0, 220], [520, 0], [520, 440], [1040, 440]]) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: x, top: y, width: 150, height: 87 }); root.append(node);
    }
    const name = document.createElement("span");
    Object.defineProperty(name, "className", { value: "tp-node__name" });
    root.querySelector(".react-flow__node").append(name);
    const computedStyle = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation(function (...args) { return args[0] === name ? { fontSize: "12px" } : computedStyle.apply(this, args); });
    expect(await compactSuppliedGraph({ getViewport: () => ({ x: 0, y: 0, zoom: 1 }), setViewport: vi.fn(() => Promise.resolve(true)) }, root)).toBe(false);
    expect(root.dataset.fit).not.toBe("true");
    root.remove();
  });

  const suppliedCanvas = (height, width = 1700) => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: width }, clientHeight: { value: height } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    for (const x of [0, 600]) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: x, top: 0, width: 150, height: 60 }); root.append(node);
    }
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: 70, y: -90, width: 600, height: 90 }); root.append(route);
    return root;
  };
  const suppliedFit = async (root) => {
    const current = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => current, setViewport: vi.fn((next) => { Object.assign(current, next); return Promise.resolve(true); }) };
    expect(await compactSuppliedGraph(flow, root)).toBe(true);
    return flow.setViewport.mock.calls[0][0];
  };

  test("a supplied graph's arcs above the actors are fitted inside the canvas", async () => {
    const viewport = await suppliedFit(suppliedCanvas(200));
    expect(-90 * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(0);
    expect(60 * viewport.zoom + viewport.y).toBeLessThanOrEqual(200);
  });

  test("ordinary supplied actor subtitles and captions never use the Poppy-only 10px fitting allowance", async () => {
    const viewport = await suppliedFit(suppliedCanvas(260));
    expect(viewport.zoom).toBe(1);
    expect(60 * viewport.zoom + viewport.y).toBeLessThanOrEqual(260);
  });

  const populatedSixActorCanvas = (height) => {
    const root = suppliedCanvas(height, 1514);
    root.querySelectorAll(".react-flow__node").forEach((node) => node.remove());
    for (let column = 0; column < 6; column += 1) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: column * 240, top: 0, width: 240, height: 70 }); root.append(node);
      const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = "Ordinary actor"; name.style.fontSize = "14px"; node.append(name);
      const sub = document.createElement("span"); sub.className = "tp-node__sub"; sub.textContent = "A concise, ordinary actor description"; sub.style.fontSize = "13px"; node.append(sub);
    }
    // Preserve the real desktop cast's tallest above/below actor detours.
    root.querySelector(".react-flow__edge-path").getBBox = () => ({ x: 0, y: -120, width: 1440, height: 262 });
    const empty = document.createElement("div"); empty.className = "console-empty";
    empty.getBoundingClientRect = () => ({ left: 10, top: height - 44.9, width: 1494, height: 44.9 }); root.append(empty);
    return root;
  };

  test("a fittable six-actor supplied desktop keeps its complete route and ordinary subtitles readable", async () => {
    const viewport = await suppliedFit(populatedSixActorCanvas(420));
    expect(viewport.zoom * 14).toBeGreaterThanOrEqual(13);
    expect(-120 * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(0);
    expect(142 * viewport.zoom + viewport.y).toBeLessThanOrEqual(420);
    for (let column = 0; column < 6; column += 1) {
      expect(column * 240 * viewport.zoom + viewport.x).toBeGreaterThanOrEqual(0);
      expect((column + 1) * 240 * viewport.zoom + viewport.x).toBeLessThanOrEqual(1514);
    }
  });

  test("an oversized desktop route retains a readable cast and never discounts the 13px subtitle floor", async () => {
    const root = suppliedCanvas(260, 1514);
    root.remove();
    const parent = document.createElement("div");
    parent.getBoundingClientRect = () => ({ left: 0, top: 0 });
    parent.append(root);
    for (const [column, node] of [...root.querySelectorAll(".react-flow__node")].entries()) {
      node.getBoundingClientRect = () => ({ left: column * 1200, top: 0, width: 240, height: 70 });
      const sub = document.createElement("span"); sub.className = "tp-node__sub";
      sub.textContent = "An ordinary supplied subgraph"; sub.style.fontSize = "13px"; node.append(sub);
    }
    const guide = document.createElement("div"); guide.className = "console-empty";
    guide.getBoundingClientRect = () => ({ left: 10, top: 237.109375, width: 1494, height: 22.890625 });
    parent.append(guide);
    // Actual 1600px browser routes: the tallest request/reply corridors total
    // 245px, larger than the usable 225.109375px clear of the guide.
    for (const [x, y, width, height] of [
      [187, -28, 240, 28], [187, 84, 240, 28], [415, -52, 240, 52],
      [415, 84, 240, 52], [643, -76, 240, 76], [643, 84, 240, 76],
      [871, 35, 360, 45.615384603], [1213, 89, 0, 0],
    ]) {
      const route = document.createElementNS("http://www.w3.org/2000/svg", "path");
      route.classList.add("react-flow__edge-path");
      route.getBBox = () => ({ x, y, width, height }); root.append(route);
    }
    const current = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => current, setViewport: vi.fn((next) => { Object.assign(current, next); return Promise.resolve(true); }) };
    expect(await compactSuppliedGraph(flow, root)).toBe(false);
    expect(root.dataset.fit).toBe("false");
    expect(current.zoom).toBe(1);
    expect(current.zoom * 13).toBeGreaterThanOrEqual(12.99999);
    for (const box of [...root.querySelectorAll(".react-flow__node")].map((_, i) => ({ x: i * 1200, width: 240 }))) {
      expect(box.x * current.zoom + current.x).toBeGreaterThanOrEqual(0);
      expect((box.x + box.width) * current.zoom + current.x).toBeLessThanOrEqual(1514);
      expect(current.y).toBeGreaterThanOrEqual(0);
      expect(70 * current.zoom + current.y).toBeLessThanOrEqual(225.109375);
    }
  });

  test("an oversized six-actor supplied desktop truthfully retains a contained readable cast", async () => {
    const root = populatedSixActorCanvas(260);
    const current = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => current, setViewport: vi.fn((next) => { Object.assign(current, next); return Promise.resolve(true); }) };
    expect(await compactSuppliedGraph(flow, root)).toBe(false);
    expect(root.dataset.fit).toBe("false");
    expect(current.zoom * 14).toBeGreaterThanOrEqual(13);
    for (let column = 0; column < 6; column += 1) {
      expect(column * 240 * current.zoom + current.x).toBeGreaterThanOrEqual(0);
      expect((column + 1) * 240 * current.zoom + current.x).toBeLessThanOrEqual(1514);
    }
  });

  test("a readable starting viewport never turns below-floor ordinary text into a successful fit", async () => {
    const root = populatedSixActorCanvas(40);
    const current = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => current, setViewport: vi.fn((next) => { Object.assign(current, next); return Promise.resolve(true); }) };
    expect(await compactSuppliedGraph(flow, root)).toBe(false);
    expect(root.dataset.fit).toBe("false");
    expect(current.zoom * 13).toBeGreaterThanOrEqual(12.99999);
  });

  test("a rejected authored viewport write is not a usable fallback", async () => {
    const root = suppliedCanvas(40);
    const current = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => current, setViewport: vi.fn(() => Promise.resolve(true)) };
    expect(await compactSuppliedGraph(flow, root, { exact: true })).toBe(false);
    expect(root.dataset.fit).toBe("false");
  });

  test("a canvas dragged taller never draws the boxes past their own size", async () => {
    const tall = suppliedCanvas(540);
    tall.dataset.maxZoom = "2";
    const viewport = await suppliedFit(tall);
    expect(viewport.zoom).toBe(1);
    expect(-90 * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(0);
    expect(60 * viewport.zoom + viewport.y).toBeLessThanOrEqual(540);
  });

  test("a supplied graph in a short canvas keeps its authored 1:1 geometry in a bounded two-axis scroll area", async () => {
    const root = suppliedCanvas(40);
    // This fixture contains routes that cannot fit at 1:1. A supplied graph does
    // not use the automatic layout's emergency shrink behavior.
    root.querySelector(".react-flow__node").getBoundingClientRect = () => ({ left: 0, top: 0, width: 190, height: 60 });
    const inner = document.createElement("div"); inner.className = "react-flow"; root.append(inner);
    const flow = { getViewport: () => ({ x: 0, y: 0, zoom: 1 }), setViewport: vi.fn(() => Promise.resolve(true)) };
    expect(await compactSuppliedGraph(flow, root, { exact: true })).toBe(false);
    const viewport = flow.setViewport.mock.calls[0][0];
    expect(viewport).toEqual({ x: 16, y: 106, zoom: 1 });
    expect(root.dataset.scrollable).toBe("true");
    expect(root.dataset.fit).toBe("false");
    expect(inner.style.minWidth).toBe("782px");
    expect(inner.style.minHeight).toBe("182px");
    // A larger viewport publishes a new measurement. Repainting also clears
    // the old scroll geometry before the next fitting transaction computes it.
    const wide = suppliedCanvas(240);
    // This larger fixture has a fully contained route and readable actors. It
    // must publish a truthful fit, including when the viewport writer clamps.
    // Keep both wide cards' authored rectangles: a missing second rectangle
    // makes both actors coincide and correctly prevents a truthful fit.
    for (const [index, node] of [...wide.querySelectorAll(".react-flow__node")].entries()) {
      const left = index * 600;
      node.getBoundingClientRect = () => ({ left, top: 0, width: 150, height: 60 });
    }
    wide.querySelector(".react-flow__edge-path").getBBox = () => ({ x: 70, y: -90, width: 600, height: 90 });
    const wideName = document.createElement("div"); wideName.className = "tp-node__name"; wideName.textContent = "Readable actor";
    const wideSub = document.createElement("div"); wideSub.className = "tp-node__sub"; wideSub.textContent = "Ordinary supplied graph";
    wide.querySelector(".react-flow__node").append(wideName, wideSub);
    Object.assign(wideName.style, { fontSize: "14px" }); Object.assign(wideSub.style, { fontSize: "14px" });
    const wideInner = document.createElement("div"); wideInner.className = "react-flow"; wide.append(wideInner);
    const wideViewport = { x: 0, y: 0, zoom: 1 };
    const wideFlow = { getViewport: () => wideViewport, setViewport: vi.fn((next) => { Object.assign(wideViewport, next); return Promise.resolve(true); }) };
    expect(await compactSuppliedGraph(wideFlow, wide, { exact: true })).toBe(true);
    expect(wide.dataset.fit).toBe("true");
    expect(wide.dataset.scrollable).toBeUndefined();
    expect(wideInner.style.minWidth).toBe("");
    expect(wideInner.style.minHeight).toBe("");
  });

  test("a superseded supplied-graph fit cannot report success after its viewport write", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 400 }, clientHeight: { value: 240 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const node = document.createElement("div");
    node.className = "react-flow__node";
    node.getBoundingClientRect = () => ({ left: 0, top: 0, width: 190, height: 56 });
    root.append(node);
    let finish;
    const viewportWrite = new Promise((resolve) => { finish = resolve; });
    const flow = { getViewport: () => ({ x: 0, y: 0, zoom: 1 }), setViewport: vi.fn(() => viewportWrite) };
    let current = true;
    const staleFit = compactSuppliedGraph(flow, root, { isCurrent: () => current });
    current = false;
    finish(true);
    expect(await staleFit).toBe(false);
    expect(root.dataset.fit).not.toBe("true");
    root.remove();
  });

  test("a phone's minimum zoom keeps painted actor boxes and labels inside its own canvas", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 400 }, clientHeight: { value: 360 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const current = { x: 40, y: -20, zoom: 1 };
    const flow = { ...rf, getViewport: () => current, setViewport: vi.fn((next) => { Object.assign(current, next); return Promise.resolve(true); }) };
    const initial = { ...flow.getViewport() };
    // Screen rectangles are the graph boxes transformed by the current viewport. The route is
    // graph geometry; fitting must combine both in graph space, never add these coordinates raw.
    const boxes = [{ x: -20, y: 180, width: 120, height: 56 }, { x: 140, y: 180, width: 120, height: 56 }];
    for (const box of boxes) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: box.x * initial.zoom + initial.x, top: box.y * initial.zoom + initial.y, width: box.width * initial.zoom, height: box.height * initial.zoom }); root.append(node);
    }
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = vi.fn(() => ({ x: 0, y: 0, width: 260, height: 210 })); root.append(route);
    expect(await fitConsoleRoutes(flow, root, { expectedPaths: 1, minZoom: 1 })).toBe(true);
    const viewport = flow.setViewport.mock.calls.at(-1)[0];
    expect(viewport.zoom).toBe(1);
    for (const box of [...boxes, { x: 0, y: 0, width: 260, height: 210 }]) {
      expect(box.x + viewport.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width + viewport.x).toBeLessThanOrEqual(400);
      expect(box.y + viewport.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height + viewport.y).toBeLessThanOrEqual(360);
    }
  });

  test("compact fitting centers the full fractional graph bounds without discarding boundary pixels", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 305 }, clientHeight: { value: 450 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    for (const [x, y, width] of [[0, 0, 120], [140, 0, 120], [0, 150, 120], [140, 150, 140.546875]]) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: x + 32, top: y + 122, width, height: 56 }); root.append(node);
    }
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = vi.fn(() => ({ x: 0, y: 0, width: 280.546875, height: 206 })); root.append(route);
    // The painted offsets above describe this exact current viewport. Keep that
    // input local instead of inheriting another test's shared getViewport mock.
    const current = { x: 32, y: 122, zoom: 1 };
    const flow = { getViewport: () => current, setViewport: vi.fn((next) => { Object.assign(current, next); return Promise.resolve(true); }) };
    expect(await fitConsoleRoutes(flow, root, { expectedPaths: 1, minZoom: 1 })).toBe(true);
    const viewport = flow.setViewport.mock.calls.at(-1)[0];
    // Symmetric padding does not shrink a graph that already fits at zoom 1:
    // subtract the 0..280.546875 by 0..206 graph bounds from the 305 by 450 canvas.
    expect(viewport).toEqual({ x: (305 - 280.546875) / 2, y: (450 - 206) / 2, zoom: 1 });
    expect(140 + 140.546875 + viewport.x).toBeLessThanOrEqual(305);
  });

  test("Details Topology fits a painted detour route above the node boxes instead of clipping it", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 1510 }, clientHeight: { value: 250 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path");
    route.setAttribute("class", "react-flow__edge-path");
    route.getBBox = vi.fn(() => ({ x: 220, y: -35, width: 4040, height: 225 }));
    root.append(route);
    const current = { x: 0, y: 0, zoom: 1 };
    const setViewport = vi.fn((next) => { Object.assign(current, next); return Promise.resolve(true); });
    const fitted = await fitConsoleRoutes({ getViewport: () => current, setViewport,
      getNodes: () => [0, 1, 2, 3].map((x) => ({ position: { x: x * 240, y: 103 }, measured: { width: 150, height: 44 } })),
    }, root, { expectedPaths: 1 });
    expect(fitted).toBe(true);
    await waitFor(() => expect(setViewport).toHaveBeenCalledOnce());
    const viewport = setViewport.mock.calls[0][0];
    // Old node-only fitting leaves this arc at y=-48; the painted route must be wholly visible.
    expect(route.getBBox).toHaveBeenCalled();
    expect(-35 - 13).toBeLessThan(0);
    expect(viewport.zoom).toBeLessThan(0.35);
    for (const [x, y] of [[220, -35], [4260, -35], [220, 190], [4260, 190]]) {
      expect(x * viewport.zoom + viewport.x).toBeGreaterThanOrEqual(-0.01);
      expect(x * viewport.zoom + viewport.x).toBeLessThanOrEqual(1510.01);
      expect(y * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(-0.01);
      expect(y * viewport.zoom + viewport.y).toBeLessThanOrEqual(250.01);
    }
  });

  test("phone fitting reserves the Reset control's rectangle instead of overlapping a fitted actor", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 305 }, clientHeight: { value: 450 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const nodes = [[0, 0, 120, 56], [200, 0, 140, 85], [0, 170, 120, 56], [200, 170, 140, 56]];
    const zoom = 0.795142;
    const translation = { x: 16, y: 122.625 };
    for (const [x, y, width, height] of nodes) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: x * zoom + translation.x, top: y * zoom + translation.y, width: width * zoom, height: height * zoom }); root.append(node);
    }
    const control = document.createElement("div"); control.className = "tp-reset-panel";
    control.getBoundingClientRect = () => ({ left: 186.5, top: 12, width: 106.5, height: 34 }); root.append(control);
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = vi.fn(() => ({ x: 0, y: 0, width: 340, height: 255 })); root.append(route);
    expect(await fitConsoleRoutes(rf, root, { expectedPaths: 1, minZoom: 0.2 })).toBe(true);
    const viewport = rf.setViewport.mock.calls.at(-1)[0];
    const reserved = control.getBoundingClientRect();
    for (const [x, y, width, height] of nodes) {
      const box = { left: x * viewport.zoom + viewport.x, top: y * viewport.zoom + viewport.y, right: (x + width) * viewport.zoom + viewport.x, bottom: (y + height) * viewport.zoom + viewport.y };
      const overlapX = Math.max(0, Math.min(box.right, reserved.left + reserved.width) - Math.max(box.left, reserved.left));
      const overlapY = Math.max(0, Math.min(box.bottom, reserved.top + reserved.height) - Math.max(box.top, reserved.top));
      expect(overlapX * overlapY).toBe(0);
    }
    root.remove();
  });

  test("short fitting reserves Reset's fixed screen rectangle without changing ordinary padded bounds", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 305 }, clientHeight: { value: 160 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const nodes = [[0, 0, 120, 56], [200, 0, 140, 85], [0, 170, 120, 56], [200, 170, 140, 56]];
    const current = { x: 16, y: 122.625, zoom: 0.795142 };
    // Geometry-only fixture: this test is about fixed control rectangles, not
    // text. Adding a 13px font would make the intended short full fit impossible.
    // A painted DOM transform and its inverse read must use one current viewport.
    for (const [x, y, width, height] of nodes) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: x * current.zoom + current.x, top: y * current.zoom + current.y, width: width * current.zoom, height: height * current.zoom }); root.append(node);
    }
    const control = document.createElement("div"); control.className = "tp-reset-panel";
    control.getBoundingClientRect = () => ({ left: 186.5, top: 19, width: 106.5, height: 27 }); root.append(control);
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = vi.fn(() => ({ x: 0, y: 0, width: 340, height: 255 })); root.append(route);
    const flow = { ...rf, getViewport: () => current, setViewport: vi.fn((next) => { Object.assign(current, next); return Promise.resolve(true); }) };
    expect(await fitConsoleRoutes(flow, root, { expectedPaths: 1 })).toBe(true);
    const viewport = flow.setViewport.mock.calls.at(-1)[0];
    for (const [x, y, width, height] of nodes) {
      const box = { left: x * viewport.zoom + viewport.x, top: y * viewport.zoom + viewport.y, right: (x + width) * viewport.zoom + viewport.x, bottom: (y + height) * viewport.zoom + viewport.y };
      const overlapX = Math.max(0, Math.min(box.right, 293) - Math.max(box.left, 186.5));
      const overlapY = Math.max(0, Math.min(box.bottom, 46) - Math.max(box.top, 19));
      expect(overlapX * overlapY).toBe(0);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(305);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(160);
    }
    control.remove();
    expect(await fitConsoleRoutes(flow, root, { expectedPaths: 1 })).toBe(true);
    root.remove();
  });

  test("a supported short Console canvas still fits every painted actor and route", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 400 }, clientHeight: { value: 160 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    for (const [x, y, width] of [[-20, 0, 120], [140, 0, 120], [-20, 150, 120], [140, 150, 140]]) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: x, top: y, width, height: 56 }); root.append(node);
    }
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = vi.fn(() => ({ x: -20, y: 0, width: 300, height: 206 })); root.append(route);
    expect(await fitConsoleRoutes(rf, root, { expectedPaths: 1, minZoom: 0.2 })).toBe(true);
    const viewport = rf.setViewport.mock.calls.at(-1)[0];
    expect(viewport.zoom).toBeLessThan(0.85);
    for (const box of [{ x: -20, y: 0, width: 300, height: 206 }]) {
      expect(box.x * viewport.zoom + viewport.x).toBeGreaterThanOrEqual(0);
      expect(box.y * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(0);
      expect((box.x + box.width) * viewport.zoom + viewport.x).toBeLessThanOrEqual(400.01);
      expect((box.y + box.height) * viewport.zoom + viewport.y).toBeLessThanOrEqual(160.01);
    }
  });

  test("mixed prompt categories keep uncategorized lab prompts visible without inventing a category", () => {
    const f = fixture({ prompts: [prompts[0], prompts[2], { id: "custom", text: "Try a custom request" }] });
    const panel = screen.getByRole("region", { name: "Preset prompts" });
    const groups = within(panel).getAllByRole("group");
    expect(within(groups[0]).getByRole("button", { name: "Try a custom request" })).toBeTruthy();
    expect(within(panel).getByRole("group", { name: "Prompts" })).toBe(groups[0]);
    expect(within(panel).queryByRole("option", { name: "Other prompts" })).toBeNull();
    fireEvent.change(within(panel).getByLabelText("Category"), { target: { value: "Stopping cases" } });
    expect(within(panel).getByRole("button", { name: prompts[2].text })).toBeTruthy();
    fireEvent.click(within(groups[0]).getByRole("button", { name: "Try a custom request" }));
    expect(f.onFill).not.toHaveBeenCalled();
    expect(f.onAsk).not.toHaveBeenCalled();
    expect(screen.getByTestId(`console-prompt-custom`)).toHaveAttribute("aria-disabled", "true");
  });

  // The superseded neutral-color case was removed during the upstream/selected-prompt
  // merge; the later standard-palette test covers selection, busy and Run again.

  test("used presets retain a subtle stateful highlight, including while busy, and remain rerunnable", () => {
    const f = fixture({ usedPrompts: ["  where is   my ORDER?  "] });
    const order = screen.getByRole("button", { name: "Where is my order? (used)" });
    expect(order).toHaveAttribute("aria-pressed", "true");
    expect(order).toHaveClass("console-prompt--used");
    expect(order).toHaveAttribute("title", "Already used — run again");
    expect(screen.getByTestId("console-prompt-unknown")).toHaveAttribute("aria-pressed", "false");
    f.result.rerender(<ConsoleViews {...f} busy />);
    expect(order).toHaveAttribute("aria-pressed", "true");
    expect(order).toHaveClass("console-prompt--used");
    f.result.rerender(<ConsoleViews {...f} />);
    fireEvent.click(order);
    expect(f.onFill).not.toHaveBeenCalled();
    expect(f.onAsk).not.toHaveBeenCalled();
    expect(readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8")).toContain('.console-prompt[aria-pressed="true"]');
  });

  test("full Trace pop-out request and response stay fully rendered", () => {
    fixture();
    fireEvent.click(within(screen.getByTestId("console-trace-1")).getByRole("button", { name: "Pop out step 1", exact: true }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Request", exact: true })).toBeTruthy();
    expect(within(dialog).getByLabelText("Step 1 request", { exact: true })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Next step" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "RFC info", exact: true })).toBeTruthy();
  });

  test("future tokens, Trace navigation and node passport evidence stay sealed until revealed", () => {
    const f = fixture({ run: fixtureRun({ shown: [hops[0]], live: { shown: [hops[0]], done: false, playing: false, held: true, stepForward: vi.fn() } }), composerStep: true });
    expect(screen.queryByTestId("console-trace-2")).toBeNull();
    expect(screen.queryByRole("button", { name: /Expand access token/ })).toBeNull();
    expect(within(screen.getByRole("region", { name: "Active Tokens" })).getByLabelText("0 active tokens")).toBeTruthy();
    fireEvent.click(within(screen.getByTestId("console-trace-1")).getByRole("button", { name: /Expand step 1/ }));
    expect(within(screen.getByTestId("console-trace-1")).queryByRole("button", { name: "Next step" })).toBeNull();
    expect(within(screen.getByTestId("console-trace-1")).getByRole("button", { name: "Response", exact: true })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/audience not allowed/)).toBeNull();
    const flow = screen.getByTestId("dk-label-h1");
    fireEvent.click(flow);
    expect(flow.textContent).not.toContain("audience not allowed");
    expect(flow.textContent).not.toContain(TOKEN);
    const step = screen.getByRole("button", { name: "Step" });
    expect(step).toHaveAttribute("aria-disabled", "true");
    expect(step.title).toMatch(/held|approval/i);
    fireEvent.click(step);
    expect(f.run.live.stepForward).not.toHaveBeenCalled();
  });

  test("equivalent shown arrays preserve disclosures and close only genuinely stale evidence", () => {
    const f = fixture();
    fireEvent.click(within(screen.getByTestId("console-trace-2")).getByRole("button", { name: /Expand step 2/ }));
    fireEvent.click(within(screen.getByTestId("console-trace-2")).getByRole("button", { name: "Response", exact: true }));
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, shown: hops.map((h) => ({ ...h })) }} />);
    expect(screen.getByTestId("console-trace-2").querySelector("details").open).toBe(true);
    expect(screen.getByRole("button", { name: "Response", exact: true })).toHaveAttribute("aria-expanded", "true");
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, shown: [hops[0]] }} />);
    expect(screen.queryByTestId("console-trace-2")).toBeNull();
    expect(screen.queryByRole("button", { name: "Response", exact: true })).toBeNull();
  });

  test("a run reset closes Console detail pop-outs instead of showing stale run evidence", () => {
    const f = fixture();
    fireEvent.click(within(screen.getByTestId("console-trace-2")).getByRole("button", { name: "Pop out step 2" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, runKey: "run-two", shown: [hops[0]] }} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("solely uncategorized prompts need no redundant selector or synthetic label", () => {
    const f = fixture({ prompts: [{ id: "one", text: "Use the lab's own prompt" }] });
    const panel = screen.getByRole("region", { name: "Preset prompts" });
    expect(within(panel).queryByLabelText("Category")).toBeNull();
    expect(within(panel).getByRole("group", { name: "Prompts" })).toBeTruthy();
    expect(within(panel).queryByText("Other prompts")).toBeNull();
    expect(within(panel).queryByRole("option", { name: "Other prompts" })).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Use the lab's own prompt" }));
    expect(f.onFill).not.toHaveBeenCalled();
    expect(f.onAsk).not.toHaveBeenCalled();
    expect(within(panel).getByTestId("console-prompt-one")).toHaveAttribute("aria-disabled", "true");
  });

  test("uncategorized prompts never merge with a supplied Other prompts category", () => {
    fixture({ prompts: [prompts[0], { ...prompts[2], category: "Other prompts" }, { id: "uncategorized", text: "An uncategorized prompt" }] });
    const panel = screen.getByRole("region", { name: "Preset prompts" });
    expect(within(panel).getByRole("group", { name: "Prompts" })).toBeTruthy();
    expect(within(panel).getAllByRole("option").map((el) => el.textContent)).toEqual(["Your order", "Other prompts"]);
    expect(within(panel).getByRole("button", { name: "An uncategorized prompt" })).toBeTruthy();
    expect(within(panel).getAllByRole("button")).toHaveLength(2);
  });

  test("only lab-supplied prompt categories appear, and choosing one starts its visible composer preset", () => {
    const f = fixture();
    const panel = screen.getByRole("region", { name: "Preset prompts" });
    expect(within(panel).getByLabelText("Category")).toHaveValue("Your order");
    expect(within(panel).getAllByRole("button")).toHaveLength(2);
    fireEvent.change(within(panel).getByLabelText("Category"), { target: { value: "Stopping cases" } });
    expect(within(panel).getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByText("Try next")).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: prompts[2].text }));
    expect(f.onFill).not.toHaveBeenCalled();
    expect(f.onAsk).not.toHaveBeenCalled();
    // Busy locks the whole preset action; only free-typed text waits for composer Send.
    f.result.rerender(<ConsoleViews {...f} busy />);
    fireEvent.click(within(panel).getByRole("button", { name: prompts[2].text }));
    expect(f.onFill).not.toHaveBeenCalled();
  });

  test("collapsed trace and token rows keep their pop-out buttons outside the hidden disclosure", () => {
    fixture();
    const trace = within(screen.getByTestId("console-trace-2")).getByRole("button", { name: "Pop out step 2" });
    const token = within(screen.getByTestId("console-token-1")).getByRole("button", { name: "Pop out token 1" });
    for (const [row, button] of [["console-trace-2", trace], ["console-token-1", token]]) {
      expect(screen.getByTestId(row).querySelector("details")?.open).toBe(false);
      expect(button.closest("details")).toBeNull();
      expect(button.previousElementSibling).toBeNull();
      expect(button.nextElementSibling?.tagName).toBe("DETAILS");
    }
  });

  test("Trace and token pop-outs are bounded Console modals with accessible dismissal and focus return", async () => {
    fixture();
    const opener = screen.getByRole("button", { name: "Pop out step 2" });
    opener.focus(); // testing-library click does not emulate the browser's pointer-focus step
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Trace step 2: Sign-in refused" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveClass("console-modal");
    expect(dialog).toHaveAttribute("data-console-modal", "");
    expect(dialog.previousElementSibling).toHaveClass("console-modal-scrim");
    expect(screen.getByTestId("console-view")).toHaveAttribute("inert");
    expect(document.querySelector(".shell-bar")).toHaveAttribute("inert");
    expect(screen.queryByRole("button", { name: "Exit full screen" })).toBeNull();
    const close = within(dialog).getByRole("button", { name: "Close", exact: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    close.focus();
    fireEvent.keyDown(close, { key: "Tab" });
    expect(within(dialog).getAllByRole("button")[0]).toHaveFocus();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(opener).toHaveFocus());
    expect(screen.getByTestId("console-view")).not.toHaveAttribute("inert");
    expect(document.querySelector(".shell-bar")).not.toHaveAttribute("inert");
  });

  test("each real trace row expands inline and pops out its redacted request and denial response", () => {
    const f = fixture();
    const row = screen.getByTestId("console-trace-2");
    expect(within(row).queryByText(/access_denied/)).toBeNull();
    fireEvent.click(within(row).getByRole("button", { name: "Pop out step 2" }));
    expect(within(screen.getByRole("dialog", { name: "Trace step 2: Sign-in refused" })).getByText(/access_denied/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close", exact: true }));
    fireEvent.click(within(row).getByRole("button", { name: /Expand step 2/ }));
    fireEvent.click(within(row).getByRole("button", { name: "Response", exact: true }));
    expect(within(row).getByText(/access_denied/)).toBeTruthy();
    expect(f.onSelect).toHaveBeenCalledWith(2);
    fireEvent.click(within(row).getByRole("button", { name: "Pop out step 2" }));
    const dialog = screen.getByRole("dialog", { name: "Trace step 2: Sign-in refused" });
    expect(dialog).toBeTruthy();
    expect(within(dialog).getByText(/access_denied/)).toBeTruthy();
    expect(within(dialog).getByText(/audience not allowed/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close", exact: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("full Trace pop-out Prev/Next moves both its open hop and the shared selection", () => {
    const f = fixture();
    fireEvent.click(within(screen.getByTestId("console-trace-1")).getByRole("button", { name: "Pop out step 1", exact: true }));
    const detail = within(screen.getByRole("dialog")).getByTestId("step-detail");
    fireEvent.click(within(detail).getByRole("button", { name: "Next step" }));
    expect(screen.getByRole("dialog", { name: "Trace step 2: Sign-in refused" })).toBeTruthy();
    expect(f.run.onSelect).toHaveBeenLastCalledWith(2);
    expect(within(screen.getByRole("dialog")).getByText(/access_denied/)).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Previous step" }));
    expect(screen.getByRole("dialog", { name: "Trace step 1: Ask the agent" })).toBeTruthy();
    expect(f.run.onSelect).toHaveBeenLastCalledWith(1);
  });

  test("the shown token is decoded to its actual header, claims and raw form, and can pop out", () => {
    expect(tokensOf(hops)[0].payload.sub).toBe("casey");
    fixture();
    const panel = screen.getByRole("region", { name: "Active Tokens" });
    expect(within(panel).getByText("MOCK")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: /Pop out token 1/ }));
    expect(within(screen.getByRole("dialog", { name: /Active token 1/ })).getByText("casey")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close", exact: true }));
    fireEvent.click(within(panel).getByRole("button", { name: /Expand access token/ }));
    expect(within(panel).getByLabelText(/Header: how it is signed/).textContent).toContain("HS256");
    expect(within(panel).getByLabelText(/Claims: what it says/).textContent).toContain("casey");
    expect(within(panel).getByLabelText(/The token as sent/).textContent).toContain(TOKEN);
    fireEvent.click(within(panel).getByRole("button", { name: /Pop out token 1/ }));
    expect(screen.getByRole("dialog", { name: /Active token 1/ })).toBeTruthy();
  });

  test("a token pop-out follows the selected step instead of retaining its original token", async () => {
    const second = [b64({ alg: "HS256", typ: "JWT" }), b64({ iss: "https://second.example", aud: "delegated-orders", sub: "delegated-casey" }), "second-signature"].join(".");
    const withSecond = [...hops, { ...hops[1], n: 3, kind: "token-exchange", from: "agent", to: "orders", title: "Call orders", request: { body: { grant_type: "client_credentials" } }, response: { body: { access_token: second } } }];
    const f = fixture({ run: fixtureRun({ hops: withSecond, shown: withSecond, selected: 3 }) });
    fireEvent.click(screen.getByRole("button", { name: "Pop out token 1" }));
    let dialog = screen.getByRole("dialog", { name: "Active token 1: Access token" });
    expect(within(dialog).getByTestId("tokens-detail")).toHaveTextContent("casey");
    await waitFor(() => expect(within(dialog).getByTestId("tokens-detail")).not.toHaveTextContent('"sub":"delegated-casey"'));
    fireEvent.click(within(dialog).getByTestId("token-card-2"));
    expect(f.run.onSelect).toHaveBeenCalledWith(3);
    dialog = screen.getByRole("dialog", { name: `Active token 2: ${tokensOf(withSecond)[1].role}` });
    await waitFor(() => expect(within(dialog).getByTestId("tokens-detail")).toHaveTextContent('"sub":"delegated-casey"'));
    fireEvent.click(within(dialog).getByRole("button", { name: "Step 3: returned as access_token" }));
    expect(within(dialog).getByTestId("tokens-detail")).toHaveTextContent("delegated-casey");
    expect(within(dialog).getByRole("cell", { name: "Subject: who the token is about." })).toBeInTheDocument();
    expect(within(dialog).queryByRole("cell", { name: /^casey$/ })).toBeNull();
  });

  test("an explicit no-token explanation replaces only the settled empty-token default", async () => {
    fixture({ labId: "/direct-no-tokens/", busy: false, run: fixtureRun({ hops: [{ n: 1, from: "agent", to: "mcp", verdict: "ok", title: "Permitted call" }], emptyTokens: "This direct guard path uses no OAuth/OBO tokens." }) });
    expect(screen.getByTestId("tokens-empty")).toHaveTextContent("This direct guard path uses no OAuth/OBO tokens.");
  });


  test.each(["mock", "real"])("a %s preset visibly fills then uses the existing composer Send without a duplicate", async (mode) => {
    const dispatch = vi.fn();
    function Host() {
      const [draft, setDraft] = useState("");
      const ask = (text) => { dispatch(text); setDraft(""); };
      return <ConsoleViews labId={`/peer-${mode}/`} prompts={prompts} run={fixtureRun({ mode })}
        agent={<AgentColumn agent={{ name: "Peer" }} composer={{ kind: "chat", value: draft, onChange: setDraft, onSubmit: () => ask(draft) }} />} />;
    }
    render(<Host />);
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(dispatch).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toHaveValue(prompts[0].text);
    expect(screen.getByRole("textbox")).toHaveFocus();
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith(prompts[0].text));
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("textbox")).toHaveValue("");
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(2));
    expect(dispatch).toHaveBeenLastCalledWith(prompts[0].text);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "peer input" } });
    fireEvent.click(screen.getByRole("button", { name: "Send", exact: true }));
    expect(dispatch).toHaveBeenLastCalledWith("peer input");
    expect(dispatch).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(screen.getByRole("textbox")).toHaveValue(prompts[0].text);
    await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(4));
    expect(dispatch).toHaveBeenLastCalledWith(prompts[0].text);
    fireEvent.click(screen.getByRole("button", { name: "Send", exact: true }));
    expect(dispatch).toHaveBeenCalledTimes(4); // not a blank or stale-DOM second send
  });

  test("a Console preset auto-sends after a fill-only picker selection", async () => {
    const dispatch = vi.fn();
    function Host() {
      const [draft, setDraft] = useState("");
      return <ConsoleViews labId="/fill-only-then-console/" prompts={prompts} run={fixtureRun()}
        agent={<AgentColumn agent={{ name: "Peer" }} composer={{ kind: "chat", value: draft, onChange: setDraft, onSubmit: () => { dispatch(draft); setDraft(""); } }}
          picker={{ label: "Draft prompts", fillInput: true, fillOnly: true, groups: [{ label: "Draft prompts", items: [{ id: "draft", text: "Keep this editable" }] }] }} />} />;
    }
    render(<Host />);
    fireEvent.change(screen.getByLabelText("Draft prompts"), { target: { value: "draft" } });
    expect(screen.getByRole("textbox")).toHaveValue("Keep this editable");
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(dispatch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(screen.getByRole("textbox")).toHaveValue(prompts[0].text);
    await waitFor(() => expect(dispatch).toHaveBeenCalledExactlyOnceWith(prompts[0].text));
  });

  test("a preset replaces an earlier composer draft, but editing the fill cancels automatic Send", async () => {
    const dispatch = vi.fn();
    function Host() {
      const [draft, setDraft] = useState("earlier typed text");
      return <ConsoleViews labId="/first-preset/" prompts={prompts} run={fixtureRun()}
        agent={<AgentColumn agent={{ name: "Peer" }} composer={{ kind: "chat", value: draft, onChange: setDraft, onSubmit: () => { dispatch(draft); setDraft(""); } }} />} />;
    }
    render(<Host />);
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(screen.getByRole("textbox")).toHaveValue(prompts[0].text);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "An edited preset" } });
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(screen.getByRole("textbox")).toHaveValue("An edited preset");
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(dispatch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Send", exact: true }));
    expect(dispatch).toHaveBeenCalledExactlyOnceWith("An edited preset");
  });

  test("a shared-agent preset's pending lock lasts only for the visible fill window", async () => {
    const asked = vi.fn();
    const f = fixture({ agent: <MountedComposer onAsk={asked} /> });
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(screen.getByTestId("console-prompt-order")).toHaveAttribute("aria-disabled", "true");
    expect(f.onFill).not.toHaveBeenCalled();
    expect(f.onAsk).not.toHaveBeenCalled();
    await waitFor(() => expect(asked).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text);
  });

  test("a pending shared-agent preset cannot fire again during a view switch or unmount", async () => {
    const asked = vi.fn();
    const f = fixture({ agent: <MountedComposer onAsk={asked} /> });
    act(() => { screen.getByTestId("console-prompt-order").click(); screen.getByTestId("console-prompt-order").click(); });
    expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text);
    expect(screen.getByTestId("console-prompt-order")).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    f.result.rerender(<ConsoleViews {...f} busy />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    f.result.unmount();
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
  });

  test.each([
    ["busy becomes idle", true],
    ["Details becomes Console", false],
  ])("an interrupted preset never refills or sends when %s", async (_case, becomesBusy) => {
    const asked = vi.fn();
    const f = fixture({ agent: <MountedComposer onAsk={asked} /> });
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text);
    if (becomesBusy) f.result.rerender(<ConsoleViews {...f} busy />);
    else fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(asked).not.toHaveBeenCalled();
    if (!becomesBusy) expect(screen.queryByTestId("console-prompt-order")).toBeNull();
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    if (becomesBusy) f.result.rerender(<ConsoleViews {...f} />);
    else fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(asked).not.toHaveBeenCalled();
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    await waitFor(() => expect(asked).toHaveBeenCalledExactlyOnceWith(prompts[0].text));
  });

  test("Reset cancels a pending preset without a later submission", async () => {
    const asked = vi.fn();
    const reset = vi.fn();
    fixture({ agent: <MountedComposer onAsk={asked} />, shellBar: { onReset: reset } });
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text);
    fireEvent.click(screen.getByTestId("reset"));
    expect(reset).toHaveBeenCalledOnce();
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true");
  });

  test("an evidence hold arriving during a preset cancels Send until the hold is answered; clearing it does not re-arm", async () => {
    const asked = vi.fn();
    const f = fixture({ agent: <MountedComposer onAsk={asked} /> });
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text);
    expect(screen.getByRole("button", { name: "Send", exact: true })).not.toHaveAttribute("aria-disabled", "true");
    const heldRun = fixtureRun({ live: { shown: hops, held: true, done: false, playing: false } });
    f.result.rerender(<ConsoleViews {...f} run={heldRun} />);
    expect(f.onAsk).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Send", exact: true })).toHaveAttribute("aria-disabled", "true");
    expect(document.getElementById(screen.getByRole("button", { name: "Send", exact: true }).getAttribute("aria-describedby"))).toHaveTextContent("approval");
    f.result.rerender(<ConsoleViews {...f} run={heldRun} agent={<MountedComposer onAsk={asked} running />} />);
    const running = screen.getByRole("button", { name: "Running…", exact: true });
    expect(running).toHaveAttribute("aria-disabled", "true");
    expect(document.getElementById(running.getAttribute("aria-describedby"))).toHaveTextContent("The agent is working. Wait for its answer.");
    expect(f.layoutProps.onStartOver).not.toHaveBeenCalled();
    f.result.rerender(<ConsoleViews {...f} run={heldRun} />);
    fireEvent.click(screen.getByRole("button", { name: "Send", exact: true }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    expect(f.onAsk).not.toHaveBeenCalled();
    f.result.rerender(<ConsoleViews {...f} />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    expect(f.onAsk).not.toHaveBeenCalled();
    expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text);
    expect(screen.getByRole("button", { name: "Send", exact: true })).not.toHaveAttribute("aria-disabled", "true");
  });

  test("an obligation evidence hop cancels a pending preset and blocks ordinary Send", async () => {
    const asked = vi.fn();
    const f = fixture({ agent: <MountedComposer onAsk={asked} /> });
    const obligation = { ...hops[1], n: 3, verdict: "obligation", title: "Approval required" };
    f.result.rerender(<ConsoleViews {...f} run={fixtureRun({ shown: [...hops, obligation], live: { shown: [...hops, obligation], done: false, playing: false } })} />);
    fireEvent.change(screen.getByTestId("composer-input"), { target: { value: "Do not submit while approval is outstanding" } });
    expect(screen.getByRole("button", { name: "Send", exact: true })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    expect(f.onAsk).not.toHaveBeenCalled();
  });

  test("an evidence hold does not turn Reset into a modal block: Reset retains the existing held denial", async () => {
    const denied = vi.fn(() => true);
    const started = vi.fn();
    fixture({ agent: <AgentColumn agent={{ name: "Held agent" }} composer={{ kind: "chat", value: "unsent", onChange: vi.fn(), onSubmit: vi.fn() }} onStartOver={started} denyHeld={denied} status="held" heldAt="the issuer" />, layoutProps: { evidence: <aside>Evidence</aside> }, run: fixtureRun({ live: { shown: hops, held: true, done: false, playing: false } }) });
    await act(async () => { window.dispatchEvent(new Event("lab:top-menu-reset")); });
    await waitFor(() => expect(denied).toHaveBeenCalledOnce());
    expect(started).toHaveBeenCalledOnce();
  });

  test("a partially revealed tokenless run does not claim that the whole run carries no tokens", () => {
    fixture({ run: fixtureRun({ shown: [hops[0]] }) });
    expect(screen.getByTestId("tokens-empty")).not.toHaveTextContent("This run carries no tokens.");
  });

  test("an optional supply of no prompts, shell or layout does not prevent rendering", () => {
    fixture({ prompts: undefined, shellBar: undefined, layoutProps: undefined });
    expect(screen.getByTestId("console-no-prompts")).toBeInTheDocument();
  });

  // This copy exists beside ConsoleViews after ordinary single-kit vendoring.
  const readmeTest = existsSync(join(dirname(fileURLToPath(import.meta.url)), "README.md")) ? test : test.skip;
  readmeTest("the vendored README supplies TopMenu's structured mode control and forwards expectAct to its run", () => {
    const readme = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "README.md"), "utf8");
    expect(readme).toContain("mode: { value: mode, onChange: onModeChange }");
    expect(readme).toContain("runKey, JsonView, mode, expectAct");
  });

  test("the token pop-out uses the lab's act expectation", () => {
    fixture({ run: fixtureRun({ selected: hops[1], expectAct: () => true }) });
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    fireEvent.click(screen.getByRole("button", { name: "Pop out token 1" }));
    expect(within(screen.getByRole("dialog")).getByTestId("token-act-1")).toHaveAttribute("data-state", "missing");
  });

  test("a self-hop refusal and its diagram state name the same actual node", () => {
    const self = { ...hops[1], n: 1, from: "mcp", to: "mcp", title: "Tool call refused" };
    fixture({ run: fixtureRun({ hops: [self], shown: [self] }) });
    expect(screen.getByTestId("console-refusal")).toHaveTextContent("Refused at mcp");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent(/mcp:[^:]+:deny:[^,]*:refused/);
  });

  test("a refusal on a self-hop is reported as refused, never as Run complete", () => {
    const run = [
      { n: 1, from: "agent", to: "gateway", verdict: "ok" },
      { n: 2, from: "gateway", to: "gateway", verdict: "deny", title: "Policy check" },
      { n: 3, from: "gateway", to: "agent", verdict: "ok" },
    ];
    const progress = runProgress({ hops: run, shown: run });
    expect(progress.state).toBe("refused");
    expect(progress.status).toBe("Run stopped at step 1 of 2");
  });

  test("the Details wrapper around the agent adds no box of its own", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(css).toMatch(/^\.console-agent--standard \{ display: contents; \}/m);
  });

  test("Details keeps Agent and Evidence side by side at desktop widths and its dock has no height cap", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/agent-run.css"), "utf8");
    expect(css).toMatch(/@media \(min-width: 900px\)[^{]*\{[^@]*\.work\s*\{[^}]*flex-wrap:\s*nowrap;/);
    expect(css).toMatch(/@media \(min-width: 900px\)[^{]*\{[^@]*\.evcol\s*\{[^}]*flex:\s*1 1 0;/);
    expect(css).toContain('.agentcol__dock:not([data-flow="console"] *) { z-index: 2; display: flex; flex-direction: column; flex: 0 1 auto; flex-basis: auto; }');
  });

  test("a later revealed hop never reclassifies an earlier refusal as Run complete", () => {
    const initial = [hops[0], hops[1], { ...hops[0], n: 3, verdict: "ok", title: "Report recorded" }];
    for (const verdict of ["deny", "error"]) {
      const sequence = initial.map((hop, i) => i === 1 ? { ...hop, verdict } : hop);
      fixture({ run: fixtureRun({ hops: sequence, shown: sequence }) });
      expect(screen.getByTestId("console-progress-status")).not.toHaveTextContent("Run complete");
      expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Refused");
      cleanup();
    }
  });

  test("an explicit run decision, not an expected refused hop, drives the completed-run banner", () => {
    const expectedRefusal = [
      { n: 1, from: "agent", to: "mcp", verdict: "deny", title: "Blocked call correctly rejected" },
      { n: 2, from: "mcp", to: "agent", verdict: "ok", title: "Expected refusal recorded" },
    ];
    expect(runProgress({ hops: expectedRefusal, shown: expectedRefusal })).toMatchObject({ state: "refused" });
    expect(runProgress({ hops: expectedRefusal, shown: expectedRefusal, decision: { outcome: "DENY" } })).toMatchObject({ state: "refused" });
    expect(runProgress({ hops: expectedRefusal, shown: expectedRefusal, decision: { outcome: "ERROR" } })).toMatchObject({ state: "refused" });
    const passing = runProgress({ hops: expectedRefusal, shown: expectedRefusal, decision: { outcome: "PERMIT" } });
    expect(passing).toMatchObject({ state: "complete", status: "Run complete · 2 of 2 steps" });
    expect(runProgress({ hops: expectedRefusal, shown: expectedRefusal, decision: "pass" }).state).toBe("complete");
    expect(runProgress({ hops: expectedRefusal, shown: [expectedRefusal[0]], decision: { outcome: "PERMIT" } }).state).toBe("running");
    fixture({ run: fixtureRun({ hops: expectedRefusal, shown: expectedRefusal, decision: { outcome: "PERMIT" } }) });
    expect(screen.getByTestId("console-progress-status")).toHaveAttribute("data-state", "complete");
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Run complete · 2 of 2 steps");
    expect(screen.getByTestId("console-refusal")).toHaveTextContent("Blocked call correctly rejected");
  });

  test("DENIED, ERRORED and an unknown final outcome stay within the final call", () => {
    const trace = [
      { n: 1, from: "agent", to: "mcp", verdict: "deny", title: "Earlier call refused" },
      { n: 2, from: "mcp", to: "agent", verdict: "ok", title: "Earlier call answered" },
      { n: 3, from: "agent", to: "mcp", verdict: "ok", title: "Final call answered" },
    ];
    for (const outcome of ["DENIED", "ERRORED", "unknown"]) {
      fixture({ run: fixtureRun({ hops: trace, shown: trace, decision: { outcome, callStart: 3 } }) });
      expect(screen.queryByTestId("console-refusal")).toBeNull();
      expect(screen.getByTestId("console-progress-status")).toHaveTextContent(outcome === "unknown" ? "Run complete" : "Run stopped");
      expect(document.querySelector('[data-testid="tp-node-idp"][data-state="deny"]')).toBeNull();
      expect(runProgress({ hops: trace, shown: trace, decision: { outcome, callStart: 3 } }).state).toBe(outcome === "unknown" ? "complete" : "refused");
      cleanup();
    }
  });

  test("a failed later request retains its preceding run as preceding evidence", () => {
    fixture({ run: fixtureRun({ retainedError: "Nothing new ran; this is the preceding run." }) });
    expect(screen.getByTestId("console-retained-error")).toHaveTextContent("preceding run");
    expect(screen.getByTestId("console-progress-status")).not.toHaveAttribute("role", "status");
  });

  test("Console actor defaults come from the neutral actor registry, not a specific lab", () => {
    fixture({ run: fixtureRun({ hops: [hops[0], { ...hops[1], verdict: "ok" }] }) });
    expect(screen.getByRole("button", { name: "Agent: show details" })).toHaveTextContent("Agent");
    expect(screen.queryByRole("button", { name: /Poppy|Personal agent|Company API/ })).toBeNull();
  });

  test("a supplied graph keeps its precise neutral actor names and descriptions", () => {
    fixture({ graph: {
      nodes: [{ id: "browser", label: "Customer" }, { id: "agent", label: "Acme travel agent" }, { id: "api", label: "Booking service" }],
      edges: [{ source: "browser", target: "agent", id: "h1" }, { source: "agent", target: "api", id: "h2" }],
    } });
    expect(screen.getByRole("button", { name: "Acme travel agent: show details" })).toBeInTheDocument();
    expect(screen.queryByText("Poppy · your agent")).toBeNull();
  });

  test("a lab-wired composer Step advances the supplied reveal exactly once and never sends", () => {
    expect(nextConsoleStep({ hops, live: { done: false, playing: false, paused: true, index: 0, shown: [hops[0]], stepForward: () => {} } })).toBe(true);
    expect(nextConsoleStep({ hops: [...hops, { ...hops[0], n: 3, verdict: "skip" }, { ...hops[1], n: 4, verdict: "ok" }], live: { done: false, playing: false, shown: [...hops, { n: 3, verdict: "skip" }], stepForward: () => {} } })).toBe(true);
    // A paused adapter may hide some of the hook's entries, but its revealed cursor must describe that same partial view.
    expect(nextConsoleStep({ hops: [...hops, { ...hops[0], n: 3 }], live: { done: false, playing: false, revealed: 1, shown: [hops[0]], stepForward: () => {} } })).toBe(true);
    expect(nextConsoleStep({ hops, live: { done: false, playing: false, revealed: 2, shown: [hops[0]], stepForward: () => {} } })).toBe(false);
    expect(nextConsoleStep({ hops, live: { done: true, playing: false, shown: hops, stepForward: () => {} } })).toBe(false);
    expect(nextConsoleStep({ hops, live: { done: false, playing: false, held: true, shown: [hops[0]], stepForward: () => {} } })).toBe(false);
    const f = fixture({ run: { ...fixtureRun(), live: { shown: [hops[0]], done: false, playing: false, paused: true, index: 0, stepForward: vi.fn() } }, composerStep: true });
    const composer = screen.getByTestId("composer-input").closest("form");
    expect(within(composer).getByRole("button", { name: "Step", exact: true })).toHaveAttribute("title", expect.stringMatching(/Reveal one entry/));
    fireEvent.click(within(composer).getByRole("button", { name: "Step", exact: true }));
    expect(f.run.live.stepForward).toHaveBeenCalledTimes(1);
    expect(f.onAsk).not.toHaveBeenCalled();
  });
  test("Step never invokes the lab callback while disabled, and trailing skipped entries do not enable it", () => {
    const skipped = { ...hops[0], n: 3, verdict: "skip" };
    expect(nextConsoleStep({ hops: [...hops, skipped], live: { done: false, playing: false, paused: true, index: 1, shown: hops, stepForward: () => {} } })).toBe(false);
    expect(nextConsoleStep({ hops: [...hops, skipped, { ...hops[0], n: 4 }], live: { done: false, playing: false, paused: true, index: 1, shown: hops, stepForward: () => {} } })).toBe(true);
    const f = fixture({ run: { ...fixtureRun(), live: { shown: hops, done: false, playing: true, paused: false, index: 1, stepForward: vi.fn() } }, composerStep: true });
    const step = within(screen.getByTestId("composer-input").closest("form")).getByRole("button", { name: "Step", exact: true });
    expect(step).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(step);
    expect(f.run.live.stepForward).not.toHaveBeenCalled();
    expect(f.onAsk).not.toHaveBeenCalled();
  });
});

  test("the persistent Chat host is a flex column so Conversation grows above its docked composer", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    const flatten = (selector) => [...css.matchAll(new RegExp(`${selector} \\{([^}]+)\\}`, "g"))].map((match) => match[1].replace(/\s+/g, " ").trim()).join(" ");
    const composed = flatten("\\.console-view \\[data-flow=\"console\"\\]");
    for (const declaration of ["display: flex", "flex-direction: column"]) expect(composed).toContain(declaration);
    expect(flatten("\\.console-view \\[data-flow=\"console\"\\] \\.agentcol")).toContain("flex: 1 1 0; width: 100%; height: 100%; min-height: 0;");
    expect(flatten("\\.console-agent")).toContain("display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0;");
    expect(flatten("\\.console-view \\.console-chat > \\.ca-slot > \\[data-flow=\"console\"\\]")).toContain("display: flex; flex-direction: column;");
    expect(flatten("\\.console-view \\[data-flow=\"console\"\\] \\.agentcol__body")).toContain("flex: 1 1 min(10rem, 20%); min-height: 0;");
    expect(css).not.toMatch(/\.agentcol__body:has\(\.starters\) \{ display: none;/);
    expect(flatten("\\.console-view \\[data-flow=\"console\"\\] \\.agentcol__dock")).toContain("flex: 0 1 auto;");
  });


  test("the workspace precedes the diagram without shrinking either required workspace default", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(css).toMatch(/\.console-view \{\s*--console-text:[\s\S]*?display: flex;\s*flex-direction: column;/);
    expect(css).toContain(".console-view > .console-grid { order: 1; }");
    expect(css).toContain(".console-view > .console-diagram { order: 2; }");
    expect(css).toMatch(/@media \(max-width: 1100px\) \{[^]*\.console-view > \.console-intro \{ order: 3; \}/);
    expect(css).toContain(".console-view [data-flow=\"console\"] .agentcol__scroll > .starters .starters__title { margin: 0; font-size: var(--fs-2, 1rem); line-height: 1.4; }");
    fixture();
    expect(screen.getByRole("separator", { name: "Diagram height" })).toHaveAttribute("aria-valuenow", "240");
    expect(screen.getByRole("separator", { name: "Resize Agent activity height" })).toHaveAttribute("aria-valuenow", "560");
  });


  test("used presets retain the standard selected highlight, including while busy, and remain rerunnable", () => {
    const f = fixture({ usedPrompts: ["  where is   my ORDER?  "] });
    const order = screen.getByRole("button", { name: "Where is my order? (used)" });
    expect(order).toHaveAttribute("aria-pressed", "true");
    expect(order).toHaveClass("console-prompt--used");
    expect(order).toHaveAttribute("title", "Already used — run again");
    expect(within(order).getByText("↻ Run again")).toHaveClass("console-prompt__rerun");
    expect(screen.getByTestId("console-prompt-unknown")).toHaveAttribute("aria-pressed", "false");
    expect(within(screen.getByTestId("console-prompt-unknown")).queryByText("↻ Run again")).toBeNull();
    f.result.rerender(<ConsoleViews {...f} busy />);
    expect(order).toHaveAttribute("aria-pressed", "true");
    expect(order).toHaveClass("console-prompt--used");
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    const selected = css.match(/\.console-prompt\[aria-pressed="true"\] \{([^}]+)\}/)?.[1] || "";
    const selectedHover = css.match(/\.console-prompt\[aria-pressed="true"\]:hover \{([^}]+)\}/)?.[1] || "";
    const selectedBusy = [...css.matchAll(/\.console-prompt\[aria-disabled="true"\]\[aria-pressed="true"\] \{([^}]+)\}/g)].map((match) => match[1]).join(" ");
    for (const declarations of [selected, selectedHover]) {
      expect(declarations).toContain("background: var(--selected-prompt-bg)");
      expect(declarations).toContain("border-color: var(--selected-prompt-border)");
      expect(declarations).toContain("color: var(--console-text)");
      expect(declarations).toContain("box-shadow: inset 0 -3px 0 var(--accent-line)");
      expect(declarations).toContain("border-left-width: 4px");
      expect(declarations).toContain("font-weight: var(--w-bold)");
      expect(declarations).not.toContain("var(--console-primary-soft)");
    }
    // Every busy rule wins in cascade order; including a lower, unrelated busy
    // selector in this same string made the test reject the correct winning rule.
    expect(selectedBusy.match(/background: [^;]+/g).at(-1)).toBe("background: var(--selected-prompt-bg)");
    expect(selectedBusy.match(/border-color: [^;]+/g).at(-1)).toBe("border-color: var(--selected-prompt-border)");
    expect(selectedBusy.match(/color: [^;]+/g).at(-1)).toBe("color: var(--console-text)");
    expect(selectedBusy.match(/box-shadow: [^;]+/g).at(-1)).toBe("box-shadow: inset 0 -3px 0 var(--accent-line)");
    expect(selectedBusy.match(/border-left-width: [^;]+/g).at(-1)).toBe("border-left-width: 4px");
    expect(selectedBusy.match(/font-weight: [^;]+/g).at(-1)).toBe("font-weight: var(--w-bold)");
    const sheet = readFileSync(join(process.cwd(), "src/standalone-ui.css"), "utf8");
    expect(sheet).not.toContain("--selected-prompt-bg: var(--info-bg)");
    expect(sheet).not.toContain("--selected-prompt-border: var(--status-info)");
    expect(css).toContain("--selected-prompt-bg: var(--info-bg)");
    expect(css).toContain("--selected-prompt-border: var(--status-info)");
    f.result.rerender(<ConsoleViews {...f} />);
    fireEvent.click(order);

    expect(f.onAsk).not.toHaveBeenCalled();
  });


  test("a preset that exactly fills the draft exposes the same selected state before deliberate Send", async () => {
    const asked = vi.fn();
    const pickerRef = { current: null };
    const fillOnlyPicker = () => <MountedComposer onAsk={asked} fillOnly pickerRef={pickerRef} />;
    const f = fixture({ agent: fillOnlyPicker() });
    const order = screen.getByTestId("console-prompt-order");
    expect(order).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(order);
    await waitFor(() => expect(order).toHaveAttribute("aria-pressed", "true"));
    expect(order).not.toHaveClass("console-prompt--used");
    await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text));
    expect(asked).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(asked).toHaveBeenCalledExactlyOnceWith(prompts[0].text));
    expect(screen.getByTestId("composer-input")).toHaveValue("");
    expect(f.onAsk).not.toHaveBeenCalled();
  });


  test("unwired fallback Reset never leaves the composed Console permanently locked", async () => {
    const asked = vi.fn();
    const onReset = vi.fn(() => undefined);
    fixture({
      agent: <MountedComposer onAsk={asked} />,
      shellBar: { onReset },
      layoutProps: {},
    });
    fireEvent.change(screen.getByTestId("composer-input"), { target: { value: "Editable draft" } });
    fireEvent.click(screen.getByTestId("reset"));
    expect(onReset).toHaveBeenCalledOnce();
    expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("composer-input")).toHaveValue("Editable draft");
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text);
    await waitFor(() => expect(asked).toHaveBeenCalledExactlyOnceWith(prompts[0].text));
  });


  test("a completed preset followed by Reset clears without throwing or submitting again", async () => {
    const asked = vi.fn();
    const started = vi.fn();
    function Host() {
      const [draft, setDraft] = useState("");
      return <ConsoleViews labId="/reset-without-retained-preset/" prompts={prompts}
        layoutProps={{ onStartOver: () => { started(); setDraft(""); } }}
        run={fixtureRun()}
        agent={<AgentColumn agent={{ name: "Agent" }}
          composer={{ kind: "chat", value: draft, onChange: setDraft, onSubmit: () => { asked(draft); setDraft(""); } }} />} />;
    }
    render(<Host />);
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    await waitFor(() => expect(asked).toHaveBeenCalledExactlyOnceWith(prompts[0].text));
    await act(async () => { fireEvent.click(screen.getByTestId("reset")); });
    expect(started).toHaveBeenCalledOnce();
    expect(screen.getByTestId("composer-input")).toHaveValue("");
    expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true");
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).toHaveBeenCalledOnce();
  });


  test.each([false, true])("a preset chosen during a pending Reset is retained and sends once after Reset finishes (prerequisite %s)", async (prerequisite) => {
    const asked = vi.fn();
    let release;
    let releasePrerequisite;
    const started = vi.fn(() => new Promise((resolve) => { release = resolve; }));
    const beforeReset = vi.fn(() => new Promise((resolve) => { releasePrerequisite = resolve; }));
    function Host() {
      const [draft, setDraft] = useState("unsent");
      const [cleared, setCleared] = useState(false);
      const [controls, setControls] = useState(null);
      return <>
        <ShellBar onReset={() => controls?.onReset?.()} />
        <ConsoleViews externalHeader onViewChange={(_view, extra) => setControls(extra)} labId="/preset-during-reset/" prompts={prompts}
          layoutProps={{ ...(prerequisite ? { beforeReset } : {}), onStartOver: () => started().then(() => { setCleared(true); setDraft(""); }) }}
          run={cleared ? fixtureRun() : fixtureRun({ live: { shown: hops, held: false, unresolvedHeld: true, done: false, playing: false } })}
          agent={<AgentColumn agent={{ name: "Held agent" }} status={cleared ? "ready" : "running"}
            now={cleared ? null : { state: "paused", word: "Paused", text: "An earlier evidence step", announce: "" }}
            composer={{ kind: "chat", value: draft, onChange: setDraft, onSubmit: () => { asked(draft); setDraft(""); } }} />} />
      </>;
    }
    render(<Host />);
    fireEvent.click(screen.getByTestId("reset"));
    if (prerequisite) expect(beforeReset).toHaveBeenCalledOnce();
    expect(started).toHaveBeenCalledTimes(prerequisite ? 0 : 1);
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(document.querySelector("form.composer")).toHaveAttribute("data-preset-pending", "");
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    expect(started).toHaveBeenCalledTimes(prerequisite ? 0 : 1);
    if (prerequisite) await act(async () => { releasePrerequisite(true); });
    await act(async () => { release(true); });
    await waitFor(() => expect(started).toHaveBeenCalledOnce());
    // The lab clearing its controlled draft and the coordinator release Reset
    // are one completion; the retained visible fill follows that completion.
    await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text));
    expect(asked).not.toHaveBeenCalled();
    await waitFor(() => expect(asked).toHaveBeenCalledExactlyOnceWith(prompts[0].text));
    expect(started).toHaveBeenCalledOnce();
  });


  test("editing a filled retained preset before Reset succeeds preserves the edit and never sends", async () => {
    const asked = vi.fn();
    let release;
    const started = vi.fn(() => new Promise((resolve) => { release = resolve; }));
    function Host() {
      const [draft, setDraft] = useState("unsent");
      return <ConsoleViews labId="/preset-edited-during-reset/" prompts={prompts}
        layoutProps={{ onStartOver: () => started().then(() => { setDraft(""); }) }}
        run={fixtureRun()}
        agent={<AgentColumn agent={{ name: "Agent" }}
          composer={{ kind: "chat", value: draft, onChange: setDraft, onSubmit: () => asked(draft) }} />} />;
    }
    render(<Host />);
    fireEvent.click(screen.getByTestId("reset"));
    expect(started).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text));
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    fireEvent.change(screen.getByTestId("composer-input"), { target: { value: "Only my newer edit" } });
    await act(async () => { release(true); });
    await waitFor(() => expect(started).toHaveBeenCalledOnce());
    expect(screen.getByTestId("composer-input")).toHaveValue("Only my newer edit");
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    expect(screen.getByTestId("composer-input")).toHaveValue("Only my newer edit");
  });


  test.each([false, "reject", "throw"])("a preset chosen during a failed Reset keeps its words but never sends (%s)", async (result) => {
    const asked = vi.fn();
    let release;
    const started = vi.fn(() => new Promise((resolve, reject) => {
      release = () => result === "reject" ? reject(new Error("reset unavailable")) : resolve(result);
    }));
    const beforeReset = vi.fn(() => result === "throw" ? (() => { throw new Error("prerequisite unavailable"); })() : new Promise((resolve, reject) => {
      release = () => result === "reject" ? reject(new Error("prerequisite unavailable")) : resolve(result);
    }));
    function Host() {
      const [draft, setDraft] = useState("unsent");
      return <ConsoleViews labId="/preset-failed-reset/" prompts={prompts}
        layoutProps={{ beforeReset, onStartOver: started }}
        run={fixtureRun()}
        agent={<AgentColumn agent={{ name: "Agent" }}
          composer={{ kind: "chat", value: draft, onChange: setDraft, onSubmit: () => asked(draft) }} />} />;
    }
    render(<Host />);
    await act(async () => { fireEvent.click(screen.getByTestId("reset")); });
    await waitFor(() => expect(beforeReset).toHaveBeenCalledOnce());
    expect(started).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    if (result === "throw") await waitFor(() => expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true"));
    await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text));
    // The visible wait can finish before the prerequisite. It must not submit
    // during either side of that pending-then-failed asynchronous boundary.
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    expect(started).not.toHaveBeenCalled();
    if (release) { await act(async () => { release(); }); }
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text);
  });


  test("an internal shell runs its reset prerequisite once through the deny/clear coordinator", async () => {
    const asked = vi.fn();
    const reset = vi.fn();
    const f = fixture({ agent: <MountedComposer onAsk={asked} />, shellBar: { onReset: reset } });
    const accepted = vi.fn();
    window.addEventListener("lab:top-menu-reset", accepted);
    try {
      fireEvent.click(screen.getByTestId("reset"));
      await waitFor(() => expect(f.layoutProps.onStartOver).toHaveBeenCalledOnce());
      expect(reset).toHaveBeenCalledOnce();
      expect(accepted).toHaveBeenCalledOnce();
      expect(accepted.mock.calls[0][0]).toBeInstanceOf(CustomEvent);
    } finally { window.removeEventListener("lab:top-menu-reset", accepted); }
  });


  test("a preset selected during a blocked Reset is cancelled when the agent stays in another window", async () => {
    const asked = vi.fn();
    media.modal = true;
    fixture({ agent: <MountedComposer onAsk={asked} /> });
    fireEvent.click(screen.getByTestId("reset"));
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text); // cancelled Send leaves editable words
    expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true");
  });


  test("a preset selected during a failed held Reset is cancelled and cannot submit under the outstanding approval", async () => {
    const asked = vi.fn();
    function Host() {
      const [draft, setDraft] = useState("unsent");
      const [controls, setControls] = useState(null);
      return <>
        <ShellBar onReset={() => controls?.onReset?.()} />
        <ConsoleViews externalHeader onViewChange={(_view, extra) => setControls(extra)} labId="/failed-held-preset/" prompts={prompts}
          layoutProps={{ onStartOver: vi.fn() }}
          run={fixtureRun({ live: { shown: hops, held: false, unresolvedHeld: true, done: false, playing: false } })}
          agent={<AgentColumn agent={{ name: "Held agent" }} status="held" denyHeld={() => false}
            now={{ state: "held", word: "Waiting", text: "Approve the pending request", announce: "" }}
            composer={{ kind: "chat", value: draft, onChange: setDraft, onSubmit: () => asked(draft) }} />} />
      </>;
    }
    render(<Host />);
    await act(async () => { fireEvent.click(screen.getByTestId("reset")); });
    await screen.findByText(/held call could not be denied/i);
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    expect(screen.getByTestId("composer-input")).toHaveValue("unsent");
    expect(screen.getByRole("button", { name: "Send", exact: true })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(asked).not.toHaveBeenCalled(); // a new request cannot replace the outstanding hold
    expect(screen.getByTestId("composer-input")).toHaveValue("unsent");
  });

    test("an evidence hold arriving during a preset cancels Send until the hold is answered; clearing it does not re-arm", async () => {
    const asked = vi.fn();
    const f = fixture({ agent: <MountedComposer onAsk={asked} /> });
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text);
    expect(screen.getByRole("button", { name: "Send", exact: true })).not.toHaveAttribute("aria-disabled", "true");
    const heldRun = fixtureRun({ live: { shown: hops, held: true, done: false, playing: false } });
    f.result.rerender(<ConsoleViews {...f} run={heldRun} />);
    expect(f.onAsk).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Send", exact: true })).toHaveAttribute("aria-disabled", "true");
    expect(document.getElementById(screen.getByRole("button", { name: "Send", exact: true }).getAttribute("aria-describedby"))).toHaveTextContent("approval");
    f.result.rerender(<ConsoleViews {...f} run={heldRun} agent={<MountedComposer onAsk={asked} running />} />);
    const running = screen.getByRole("button", { name: "Running…", exact: true });
    expect(running).toHaveAttribute("aria-disabled", "true");
    expect(document.getElementById(running.getAttribute("aria-describedby"))).toHaveTextContent("The agent is working. Wait for its answer.");
    expect(f.layoutProps.onStartOver).not.toHaveBeenCalled();
    f.result.rerender(<ConsoleViews {...f} run={heldRun} />);
    fireEvent.click(screen.getByRole("button", { name: "Send", exact: true }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    expect(f.onAsk).not.toHaveBeenCalled();
    f.result.rerender(<ConsoleViews {...f} />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(asked).not.toHaveBeenCalled();
    expect(f.onAsk).not.toHaveBeenCalled();
    expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text);
    expect(screen.getByRole("button", { name: "Send", exact: true })).not.toHaveAttribute("aria-disabled", "true");
  });


  test("a stepped-back evidence hold clears on Reset before the next animated preset", async () => {
    const before = window.matchMedia;
    window.matchMedia = (query) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} });
    const asked = vi.fn();
    const denied = vi.fn(async () => true);
    const started = vi.fn();
    function Host() {
      const [draft, setDraft] = useState("Before reset");
      const [held, setHeld] = useState(true);
      const [controls, setControls] = useState(null);
      started.mockImplementation(() => { setHeld(false); setDraft(""); });
      const live = held ? { shown: hops.slice(0, 2), last: hops[1], held: false, unresolvedHeld: true, done: false, playing: false } : { shown: [], last: null, held: false, unresolvedHeld: false, done: false, playing: false };
      return <>
        <ShellBar onReset={() => controls?.onReset?.()} />
        <ConsoleViews externalHeader onViewChange={(_view, extra) => setControls(extra)} labId="/stepped-held-reset-animated-preset/" prompts={prompts}
          layoutProps={{ onStartOver: started }}
          run={{ hops: held ? hops : [], live }}
          agent={<AgentColumn agent={{ name: "Held agent" }} status={held ? "running" : "ready"}
            now={held ? { state: "paused", word: "Paused", text: "An earlier evidence step", announce: "" } : null}
            denyHeld={denied} onStartOver={started}
            composer={{ kind: "chat", value: draft, onChange: setDraft, onSubmit: () => { asked(draft); setDraft(""); } }} />} />
      </>;
    }
    try {
      render(<Host />);
      fireEvent.click(screen.getByTestId("reset"));
      await waitFor(() => expect(started).toHaveBeenCalledOnce());
      await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue(""));
      vi.useFakeTimers();
      fireEvent.click(screen.getByTestId("console-prompt-order"));
      await act(async () => { await vi.advanceTimersByTimeAsync(1300); });
      expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text);
      await act(async () => { await vi.advanceTimersByTimeAsync(600); });
      expect(asked).toHaveBeenCalledExactlyOnceWith(prompts[0].text);
      expect(denied).not.toHaveBeenCalled();
      expect(started).toHaveBeenCalledOnce();
    } finally { window.matchMedia = before; vi.useRealTimers(); }
  });


  test("an animated preset after a held Reset fills and sends once through the real Console bridge", async () => {
    const before = window.matchMedia;
    window.matchMedia = (query) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} });
    const asked = vi.fn();
    const denied = vi.fn(async () => false);
    const started = vi.fn();
    const gatewayReset = vi.fn();
    function Host() {
      const [draft, setDraft] = useState("Before reset");
      const [held, setHeld] = useState(true);
      const [controls, setControls] = useState(null);
      const shellReset = () => { gatewayReset(); return controls?.onReset?.(); };
      started.mockImplementation(() => { setHeld(false); setDraft(""); });
      return <>
        <ShellBar onReset={() => shellReset()} />
        <ConsoleViews externalHeader onViewChange={(_view, extra) => setControls(extra)} labId="/held-reset-animated-preset/" prompts={prompts}
          layoutProps={{ onStartOver: started }}
          run={held ? fixtureRun({ live: { shown: hops, held: true, done: false, playing: false } }) : fixtureRun()}
          agent={<AgentColumn agent={{ name: "Held agent" }} status={held ? "running" : "ready"}
            now={held ? { state: "running", word: "Running", text: "The call is waiting for approval", announce: "" } : null}
            denyHeld={denied} onStartOver={started}
            composer={{ kind: "chat", value: draft, onChange: setDraft, onSubmit: () => { asked(draft); setDraft(""); } }} />} />
      </>;
    }
    try {
      render(<Host />);
      fireEvent.click(screen.getByTestId("reset"));
      await waitFor(() => expect(started).toHaveBeenCalledOnce());
      await waitFor(() => expect(screen.getByTestId("composer-input")).toHaveValue(""));
      vi.useFakeTimers();
      fireEvent.click(screen.getByTestId("console-prompt-order"));
      await act(async () => { await vi.advanceTimersByTimeAsync(1300); });
      expect(screen.getByTestId("composer-input")).toHaveValue(prompts[0].text);
      await act(async () => { await vi.advanceTimersByTimeAsync(600); });
      expect(asked).toHaveBeenCalledExactlyOnceWith(prompts[0].text);
      await act(async () => { await vi.advanceTimersByTimeAsync(700); });
      expect(asked).toHaveBeenCalledOnce();
      expect(denied).not.toHaveBeenCalled(); // the lab's unresolved evidence hold has status "running", as in production
      expect(started).toHaveBeenCalledOnce();
    } finally { window.matchMedia = before; vi.useRealTimers(); }
  });


describe("empty, error and narrow-view contracts", () => {
  test("an empty run supplies no invented trace, token, diagram or Step action", () => {
    fixture({ run: fixtureRun({ hops: [], shown: [] }), prompts: [], composerStep: true });
    expect(screen.getByTestId("console-empty-run")).toBeTruthy();
    expect(screen.getByTestId("tokens-empty").textContent).toMatch(/No token/);
    expect(screen.getByTestId("console-no-prompts")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Step" }).getAttribute("aria-disabled")).toBe("true");
  });
  test("no token decoder output invents a raw value for a masked token", () => {
    const masked = [{ ...hops[1], verdict: "ok", request: { body: { access_token: "eyJhbGciOiJIUzI1NiJ9…" } } }];
    fixture({ run: fixtureRun({ hops: masked, shown: masked }) });
    expect(screen.getByText(/Masked by the lab/)).toBeTruthy();
    expect(screen.queryByText(TOKEN)).toBeNull();
  });
});
describe("deferred and failed run evidence (ai-control exact-diff review)", () => {
  test("pending evidence announces both loads and hides residual hops without claiming zero tokens", () => {
    fixture({ run: fixtureRun({ live: { shown: hops, done: false, playing: false }, evidenceReady: false }) });
    expect(screen.getAllByRole("status", { name: "Loading prepared evidence" })).toHaveLength(3);
    expect(screen.queryByTestId("console-progress-status")).toBeNull();
    expect(screen.queryByTestId("console-empty-run")).toBeNull();
    expect(screen.queryByText(/No trace entries yet/)).toBeNull();
    expect(screen.queryByText(/No token has been carried/)).toBeNull();
    expect(screen.queryByLabelText("0 active tokens")).toBeNull();
    expect(screen.getByLabelText("Active token count unavailable")).toHaveTextContent("—");
    expect(screen.queryByTestId("tokens-empty")).toBeNull();
    expect(screen.queryByTestId("topology-canvas")).toBeNull();
    expect(screen.queryByText("Ask the agent")).toBeNull();
    expect(screen.queryByText(TOKEN)).toBeNull();
  });

  test("a gateway error is named in both panels and Retry only calls the supplied evidence callback", () => {
    const calls = [];
    const retry = vi.fn(() => calls.push("evidence"));
    const f = fixture({ run: fixtureRun({ live: { shown: hops, done: true, playing: false }, evidenceReady: false, error: "Gateway error: 503", retry }) });
    const errors = screen.getAllByTestId("console-evidence-error");
    expect(errors).toHaveLength(3);
    expect(screen.queryByTestId("console-progress-status")).toBeNull();
    expect(screen.queryByTestId("console-empty-run")).toBeNull();
    for (const error of errors) expect(error).toHaveTextContent("Gateway error: 503");
    expect(screen.queryByText(/No trace entries yet/)).toBeNull();
    expect(screen.queryByText(/No token has been carried/)).toBeNull();
    expect(screen.queryByTestId("tokens-empty")).toBeNull();
    expect(screen.queryByTestId("topology-canvas")).toBeNull();
    expect(screen.queryByText("Ask the agent")).toBeNull();
    expect(screen.queryByText(TOKEN)).toBeNull();
    expect(screen.getAllByRole("button", { name: "Try evidence again" })).toHaveLength(3);
    fireEvent.click(screen.getAllByRole("button", { name: "Try evidence again" })[0]);
    expect(retry).toHaveBeenCalledOnce();
    expect(calls).toEqual(["evidence"]);
    expect(f.onAsk).not.toHaveBeenCalled();
    expect(f.result.rerender(<ConsoleViews {...f} run={fixtureRun({ evidenceReady: false, error: new Error("Evidence failed"), retry: vi.fn() })} />)).toBeUndefined();
    expect(screen.getAllByText(/Evidence failed/)).toHaveLength(3);
    expect(screen.getByLabelText("Active token count unavailable")).toHaveTextContent("—");
  });

  test.each([{ evidenceReady: false }, { evidenceReady: false, error: "Evidence failed" }])("held prompts stay locked without busy when evidence is unavailable: %j", (state) => {
    const f = fixture({ run: fixtureRun({ live: { shown: hops, held: true, done: false, playing: false }, ...state }) });
    f.result.rerender(<ConsoleViews {...f} run={{ ...fixtureRun({ ...state, hops: [{ ...hops[hops.length - 1], verdict: "held" }], shown: [{ ...hops[hops.length - 1], verdict: "held" }] }) }} />);
    const preset = screen.getByTestId("console-prompt-order");
    expect(preset).toHaveAttribute("aria-disabled", "true");
    expect(preset).toHaveAttribute("title", "Answer the pending approval before starting another run");
    fireEvent.click(preset);
    expect(f.onFill).not.toHaveBeenCalled();
    expect(f.onAsk).not.toHaveBeenCalled();
  });

  test.each([{ evidenceReady: false }, { evidenceReady: false, error: "Evidence failed" }])("unavailable evidence closes trace and token dialogs without restoring stale details: %j", (state) => {
    const f = fixture();
    fireEvent.click(screen.getByRole("button", { name: "Pop out step 1", exact: true }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    f.result.rerender(<ConsoleViews {...f} run={fixtureRun(state)} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    f.result.rerender(<ConsoleViews {...f} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pop out token 1", exact: true }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    f.result.rerender(<ConsoleViews {...f} run={fixtureRun(state)} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    f.result.rerender(<ConsoleViews {...f} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("an external header publishes before passive effects and stops after removal", () => {
    const phases = [];
    function Probe({ external }) {
      const probeRef = useRef(null);
      const externalSwitches = () => screen.queryAllByRole("button", { name: "Show details" }).filter((node) => probeRef.current?.contains(node)).length;
      const [published, setPublished] = useState(null);
      const publish = useCallback((view) => { phases.push(`published:${view}`); setPublished(view); }, []);
      useLayoutEffect(() => { phases.push(`layout:${externalSwitches()}`); });
      useEffect(() => { phases.push(`passive:${externalSwitches()}`); });
      return <><div ref={probeRef}><button type="button">{published === "console" ? "Show details" : "Console view"}</button></div>
        <ConsoleViews externalHeader={external} onViewChange={publish} labId="/external-phase/" prompts={[]} agent={<Agent turns={[]} />}
        layoutProps={{ onStartOver: vi.fn(), evidence: <aside>Evidence</aside> }} run={{ hops: [], shown: [], mode: "mock", JsonView: Json }} /></>;
    }
    const result = render(<Probe external />);
    expect(phases[0]).toBe("published:console");
    expect(phases.at(-1)).toBe("passive:1");
    expect(phases.filter((p) => p.startsWith("published:"))).toEqual(["published:console"]);
    result.rerender(<Probe external={false} />);
    expect(phases.filter((p) => p.startsWith("published:"))).toEqual(["published:console"]);
    expect(phases.at(-1)).toBe("passive:1");
  });

  test("legacy hop-backed records still show their revealed token count and no retry", () => {
    const f = fixture({ run: fixtureRun({ evidenceReady: true, retry: vi.fn() }) });
    expect(within(screen.getByRole("region", { name: "Active Tokens" })).getByLabelText("1 active tokens")).toBeTruthy();
    expect(screen.getByTestId("topology-canvas")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try evidence again" })).toBeNull();
    f.result.rerender(<ConsoleViews {...f} run={fixtureRun({ hops: [], shown: [], evidenceReady: true, error: "No evidence" })} />);
    expect(screen.queryByRole("button", { name: "Try evidence again" })).toBeNull();
  });
});

// This comparison belongs to the canonical mirror. Downstream copies are independent
// standalones: their own pin suite checks the copied bytes against agent-run.sha256,
// and they have no sibling shared/ source tree for this test to read.
const canonicalRoot = join(process.cwd(), "../..", "shared/agent-run");
const canonicalCopy = existsSync(join(canonicalRoot, "ConsoleViews.jsx"))
  && existsSync(join(process.cwd(), "../..", "test/agent-ui-mocks-vendored.test.mjs"));
(canonicalCopy ? test : test.skip)("wiring keeps every pinned Console source byte-identical, with current hashes and honest docs", async () => {
  const crypto = await import("node:crypto");
  const sha = (path) => crypto.createHash("sha256").update(readFileSync(path)).digest("hex");
  const source = (name) => join(canonicalRoot, name);
  const changed = ["AgentColumn.jsx", "AgentSlot.jsx", "ConsoleFlow.jsx", "ConsoleViews.jsx", "ConsoleViews.test.jsx", "FullScreen.jsx", "TopologyView.jsx", "console.css", "fullScreen.test.jsx", "useConsoleWidths.js"];
  for (const name of changed) {
    expect(sha(source(name)), `${name} copy`).toBe(sha(join(process.cwd(), "src/agent-run", name)));
  }
  const pinned = new Set();
  for (const line of readFileSync(source("agent-run.sha256"), "utf8").split("\n")) {
    const match = /^([0-9a-f]{64})  (.+)$/.exec(line);
    if (match) {
      pinned.add(match[2]);
      expect(sha(source(match[2])), match[2]).toBe(match[1]);
    }
  }
  for (const name of changed) expect(pinned.has(name), `${name} remains pinned`).toBe(true);
  const mock = readFileSync(join(process.cwd(), "src/mocks/ConsoleMock.jsx"), "utf8");
  expect(mock).toContain("flowControls={liveControl}");
  expect(mock).not.toContain("verdict: \"held\"");
  const readme = readFileSync(source("README.md"), "utf8");
  expect(readme).toContain('import ConsoleViews from "./agent-run/ConsoleViews.jsx"');
  expect(readme).toContain('do not use `nextConsoleStep` or `composer.step` in a converted agent');
  expect(readme).toContain("waits the standard 600 ms fill interval and calls `requestSubmit()` once");
  expect(readme).not.toContain("onFill={setDraft} onAsk={ask}");
  expect(readme).not.toContain("then calls `onAsk(text)` at once");
  expect(readme).toContain("2026-12-08-console-then-details.md");
  expect(readFileSync(source("ConsoleViews.jsx"), "utf8")).not.toContain("flushSync");
});

function fixtureRun(overrides = {}) {
  return { hops, shown: hops, live: { shown: hops, done: true, playing: false, stepForward: vi.fn() }, selected: null, onSelect: vi.fn(), onClose: vi.fn(), JsonView: Json, mode: "mock", runKey: "run-one", ...overrides };
}

describe("a short laptop window keeps the prompt box and Send on the first screen (owner 2026-12-09)", () => {
  const canvasHeight = () => Number.parseInt(screen.getByTestId("console-diagram-canvas").style.height, 10);
  const workspaceHeight = () => document.querySelector(".console-grid").style.getPropertyValue("--console-workspace-height");
  const evidenceHeight = () => document.querySelector(".console-grid").style.getPropertyValue("--console-row-height");
  const open = () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList?.contains("console-grid") ? 1180 : 0; });
    return render(<ConsoleViews labId="short-screen" graph={{ nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges: [{ source: "a", target: "b" }] }} run={{ hops: [], shown: [], live: { shown: [], done: true } }} agent={<section aria-label="agent">chat</section>} />);
  };
  afterEach(() => { media.short = false; });
  test("on a wide, short window the working row compacts without changing the agreed diagram", () => {
    media.short = true; open();
    expect(canvasHeight()).toBe(240);
    expect(workspaceHeight()).toBe("300px");
    expect(evidenceHeight()).toBe("300px");
  });
  test("a tall window keeps the agreed compact diagram and evidence default", () => {
    open();
    expect(canvasHeight()).toBe(240);
    expect(workspaceHeight()).toBe("560px"); // the retained 560px panel exceeds the 340px Chat floor
    expect(evidenceHeight()).toBe("560px");
  });
  test("a saved height wins; resetting it returns the supplied graph to measured content height", () => {
    localStorage.setItem("agentRun.console-diagram-height:short-screen", "520");
    open();
    expect(canvasHeight()).toBe(520);
    const separator = screen.getByRole("separator", { name: "Diagram height" });
    fireEvent.keyDown(separator, { key: "ArrowUp" });
    expect(canvasHeight()).toBe(480);
    expect(localStorage.getItem("agentRun.console-diagram-height:short-screen")).toBe("480");
    fireEvent.doubleClick(separator);
    expect(canvasHeight()).toBe(Math.max(240, diagramContentHeight({ a: { x: 0, y: 0 }, b: { x: 240, y: 0 } }, [{ from: "a", to: "b" }], [])));
    expect(localStorage.getItem("agentRun.console-diagram-height:short-screen")).toBeNull();
  });
  test("collapsed evidence releases its resized workspace", () => {
    media.short = true;
    localStorage.setItem("agentRun.console-height:short-screen:Agent activity", "700");
    open();
    expect(workspaceHeight()).toBe("700px");
    fireEvent.click(screen.getByRole("button", { name: "Collapse Agent activity" }));
    expect(workspaceHeight()).toBe("300px");
    fireEvent.click(screen.getByRole("button", { name: "Collapse Active Tokens" }));
    expect(evidenceHeight()).toBe("44px");
    expect(workspaceHeight()).toBe("44px");
    fireEvent.click(screen.getByRole("button", { name: "Expand Agent activity" }));
    expect(workspaceHeight()).toBe("700px");
  });
});

describe("stacked Chat measured sizing", () => {
  test("the winning stacked rule uses the measured Chat height, including above the phone boundary", () => {
    const sheet = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    const chatRule = sheet.match(/\.console-grid\[data-stacked="true"\] > \.console-chat \{([^}]+)\}/)?.[1] || "";
    for (const declaration of ["order: 1", "height: var(--console-chat-height, 200px)", "min-height: var(--console-chat-floor, 200px)", "flex: none"]) expect(chatRule).toContain(declaration);
    expect(sheet).not.toContain('.console-grid[data-stacked="true"] > .console-chat { order: 1; height: 160px;');
  });

  test("a collapsed desktop evidence panel overrides its saved expanded height", () => {
    const sheet = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(sheet).toContain('.console-collapsible[data-saved-height="true"]:not(.console-collapsible--collapsed) { height: var(--console-panel-height, 600px); }');
  });

  test("reserves the actual composer plus the full padded transcript between 200 and 320px", () => {
    expect(stackedContentHeight(70, 110)).toBe(276);
    expect(stackedContentHeight(0, 0)).toBe(200);
    expect(stackedContentHeight(400, 400)).toBe(320);
  });

  test("a tall stacked approval cannot feed its overflowing scrollHeight back into Chat sizing", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(375);
    const originalRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      const rect = originalRect.call(this);
      if (this.classList?.contains("console-chat__head")) return { ...rect, height: 27.1875 };
      if (this.classList?.contains("agentcol__beat")) return { ...rect, height: 76 };
      return rect;
    };
    const scroll = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function () {
      return this.classList?.contains("agentcol__dock") ? 1832.796875 : 0;
    });
    try {
      media.compact = true;
      media.width = 375;
      fixture({ agent: <AgentColumn agent={{ name: "Approval agent" }} beat={<div>Recorded long approval</div>} composer={{ kind: "chat", multiLine: true, value: "", onChange: vi.fn(), onSubmit: vi.fn() }} /> });
      const grid = screen.getByRole("region", { name: "Agent run console" });
      await act(async () => { window.dispatchEvent(new Event("resize")); });
      const sheet = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
      const dockRule = sheet.match(/\.console-grid\[data-stacked="true"\] \[data-flow="console"\] \.agentcol__dock \{([^}]*)\}/)?.[1] || "";
      expect(dockRule).toContain("max-height: var(--console-dock-height, none)");
      // Use the dock's clipped border box for this measurement, not a number
      // produced by its own unbounded scroll contents (the real 900px failure).
      await waitFor(() => expect(grid.style.getPropertyValue("--console-dock-height")).toBe("76px"));
      expect(grid.style.getPropertyValue("--console-chat-height")).toBe("200px");
      expect(scroll).toHaveBeenCalled();
    } finally {
      Element.prototype.getBoundingClientRect = originalRect;
    }
  });

  test("a tall natural approval scrolls inside the remaining Chat height while Send stays in the dock", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(375);
    const originalRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      const rect = originalRect.call(this);
      if (this.classList?.contains("console-chat__head")) return { ...rect, height: 27 };
      if (this.classList?.contains("agentcol__beat")) return { ...rect, height: 626 };
      return rect;
    };
    try {
      media.compact = true;
      media.width = 375;
      fixture({ agent: <AgentColumn agent={{ name: "Approval agent" }} beat={<><div>Long approval</div><button type="button">Approve</button></>} composer={{ kind: "chat", multiLine: true, value: "", onChange: vi.fn(), onSubmit: vi.fn() }} panel={<button type="button">Approval fields</button>} /> });
      const grid = screen.getByRole("region", { name: "Agent run console" });
      await act(async () => { window.dispatchEvent(new Event("resize")); });
      await waitFor(() => expect(grid.style.getPropertyValue("--console-dock-height")).toBe("197px"));
      expect(grid.style.getPropertyValue("--console-chat-height")).toBe("320px");
      const dock = grid.querySelector(".agentcol__dock");
      expect(within(dock).getByTestId("composer-send")).toHaveTextContent("Approval required");
      const sheet = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
      expect(sheet).toContain(".console-grid[data-stacked=\"true\"] [data-flow=\"console\"] .agentcol__dock");
    } finally {
      Element.prototype.getBoundingClientRect = originalRect;
    }
  });

  test("an approval inserted during the same run remeasures the dock and observes its new children", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(375);
    const ResizeObserver = vi.fn(function (callback) { this.callback = callback; this.observe = vi.fn(); this.disconnect = vi.fn(); });
    const mutationObservers = [];
    const MutationObserver = class { constructor(callback) { this.callback = callback; this.observed = []; mutationObservers.push(this); } observe(element, options) { this.observed.push([element, options]); } disconnect() {} };
    vi.stubGlobal("ResizeObserver", ResizeObserver);
    vi.stubGlobal("MutationObserver", MutationObserver);
    vi.spyOn(window, "ResizeObserver", "get").mockReturnValue(ResizeObserver);
    vi.spyOn(window, "MutationObserver", "get").mockReturnValue(MutationObserver);
    const originalRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      const rect = originalRect.call(this);
      if (this.classList?.contains("agentcol__beat")) return { ...rect, height: 626 };
      return rect;
    };
    try {
      media.compact = true;
      media.width = 375;
      const { result, ...props } = fixture({ agent: <AgentColumn agent={{ name: "Approval agent" }} composer={{ kind: "chat", multiLine: true, value: "", onChange: vi.fn(), onSubmit: vi.fn() }} /> });
      const chat = screen.getByRole("region", { name: "Agent run console" });
      await act(async () => { window.dispatchEvent(new Event("resize")); });
      const dock = chat.querySelector('.agentcol__dock');
      await waitFor(() => expect(chat.style.getPropertyValue("--console-dock-height")).toBe("0px"));
      // Publish the attached agent once, without a new run. The following DOM
      // insertion occurs outside React: no later render or resize may repair it.
      result.rerender(<ConsoleViews {...props} agent={<AgentColumn agent={{ name: "Approval agent" }} composer={{ kind: "chat", multiLine: true, value: "", onChange: vi.fn(), onSubmit: vi.fn() }} />} />);
      const beat = document.createElement("div");
      beat.className = "agentcol__beat";
      beat.innerHTML = "<button>Approve the later form</button>";
      dock.appendChild(beat);
      await waitFor(() => expect(mutationObservers.some((candidate) => candidate.observed.some(([element, options]) => element === screen.getByTestId('site-panel') && options.childList))).toBe(true));
      const observer = mutationObservers.find((candidate) => candidate.observed.some(([element, options]) => element === screen.getByTestId('site-panel') && options.childList));
      const resizes = ResizeObserver.mock.instances.length;
      await act(async () => { observer.callback([]); });
      await waitFor(() => expect(chat.style.getPropertyValue("--console-dock-height")).toBe("224px"));
      expect(chat.style.getPropertyValue("--console-chat-height")).toBe("320px");
      expect(ResizeObserver.mock.instances.length).toBeGreaterThan(resizes);
      const latest = ResizeObserver.mock.instances.at(-1);
      expect(latest.observe).toHaveBeenCalledWith(beat);
      expect(chat.querySelector('.agentcol__dock')).toBe(dock);
    } finally {
      Element.prototype.getBoundingClientRect = originalRect;
    }
  });

  test("a tall dock publishes the remaining clipped height once rather than a flex-shrunk measurement", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList?.contains("console-grid") ? media.width : 375; });
    media.width = 375;
    vi.stubGlobal("ResizeObserver", class { constructor() {} observe() {} disconnect() {} });
    const originalRect = Element.prototype.getBoundingClientRect;
    const natural = {
      "console-chat__head": 27,
      agentcol__beat: 600,
      agentcol__now: 33,
      wtt__picker: 76,
      agentcol__compose: 95,
      "agentcol__jump": 40,
    };
    Element.prototype.getBoundingClientRect = function () {
      const rect = originalRect.call(this);
      const entry = Object.entries(natural).find(([name]) => this.classList?.contains(name));
      return entry ? { ...rect, height: entry[1] } : rect;
    };
    try {
      media.compact = true;
      fixture({ agent: <AgentColumn agent={{ name: "Approval agent" }} beat={<div><button>Approve the genuinely tall form</button></div>} picker={{ groups: [{ items: [{ id: "one", text: "One", onPick: vi.fn() }] }] }} composer={{ kind: "chat", multiLine: true, value: "", onChange: vi.fn(), onSubmit: vi.fn() }} /> });
      const chat = screen.getByRole("region", { name: "Agent run console" });
      const inner = document.querySelector(".console-chat");
      // The persistent AgentSlot attaches after Console's layout effect; this
      // resize is the equivalent of the browser's subsequent natural-size change.
      await act(async () => { window.dispatchEvent(new Event("resize")); });
      await waitFor(() => expect(chat.style.getPropertyValue("--console-dock-height")).toBe("197px"));
      // 320 - 27 - 96 = 197. The test supplies no Now line or Jump action.
      expect(chat.style.getPropertyValue("--console-chat-height")).toBe("320px");
      expect(inner.getBoundingClientRect().height).toBe(0);
      Element.prototype.getBoundingClientRect = function () {
        const rect = originalRect.call(this);
        const shrunk = { ...natural, agentcol__beat: 12, agentcol__compose: 60 };
        const entry = Object.entries(shrunk).find(([name]) => this.classList?.contains(name));
        return entry ? { ...rect, height: entry[1] } : rect;
      };
      await act(async () => { window.dispatchEvent(new Event("resize")); });
      expect(chat.style.getPropertyValue("--console-dock-height")).toBe("148px");
      // The old 76px allowance would produce a shorter 251px Chat here: it
      // drops the Conversation's 20px vertical padding from the real calculation.
      expect(chat.style.getPropertyValue("--console-chat-height")).toBe("271px");
    } finally {
      Element.prototype.getBoundingClientRect = originalRect;
    }
  });
});

// Console audit, owner-approved 2026-12-10: phone diagram, chat first, 13px floor.
describe("Console audit fixes", () => {
  const css = () => readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
  const phoneCss = () => { const all = css(); return all.slice(all.indexOf("@media (max-width: 600px) {")); };

  test("no Console text is smaller than 13px", () => {
    const small = [...css().matchAll(/font(?:-size)?:\s*[^;{}]*?(\d*\.?\d+)(px|rem)/g)].filter(([, n, unit]) => Number(n) * (unit === "rem" ? 16 : 1) < 13);
    expect(small.map((m) => m[0])).toEqual([]);
  });

  test("on a phone the Details page keeps the chat above the evidence", () => {
    const sheet = readFileSync(join(process.cwd(), "src/agent-run/agent-run.css"), "utf8");
    expect(sheet).not.toMatch(/\.evcol \{ order: -1;/);
  });

  test("a phone lays five or six actors in three columns, and its cards are narrower than the column pitch", () => {
    const five = compactConsoleLayout(["a", "b", "c", "d", "e"], true, true, false, 289);
    expect(new Set(Object.values(five).map((p) => p.x))).toEqual(new Set([0, 100, 200]));
    expect(new Set(Object.values(five).map((p) => p.y))).toEqual(new Set([0, 96]));
    const card = Number(phoneCss().match(/\.tp-node\[data-console="true"\] \{ width: (\d+)px;/)[1]);
    expect(card).toBeLessThanOrEqual(133); // the smallest two-column pitch compactConsoleLayout uses
  });

  test("Reset restores a supplied graph's declared positions after a failed phone fit", async () => {
    media.compact = true; media.phone = true;
    fixture({ graph: { nodes: [{ id: "page", label: "Page", x: 20, y: 20 }, { id: "agent", label: "Agent", x: 420, y: 160 }], edges: [] }, run: { hops: [], shown: [], live: { shown: [], done: true }, runKey: "declared-coordinates" } });
    const positions = () => Object.fromEntries([...screen.getByTestId("console-nodes").textContent.matchAll(/(?:^|,)([a-z]+):(-?\d+,-?\d+):/g)].map(([, id, position]) => [id, position]));
    expect(positions()).toEqual({ page: "20,20", agent: "420,160" });
    // Start directly from the emergency reflow layout: Reset, not the mocked
    // Fit View button, is the behavior under test.
    fireEvent.click(screen.getByRole("button", { name: "Reset positions" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset positions" }));
    await waitFor(() => expect(positions()).toEqual({ page: "20,20", agent: "420,160" }));
  });

  test("on a phone Reset positions and the legend sit under the diagram, not on it", () => {
    media.compact = true; media.phone = true;
    fixture();
    const reset = screen.getByRole("button", { name: "Reset positions" });
    expect(screen.getByTestId("topology-canvas").contains(reset)).toBe(false);
    expect(reset.closest(".tp-reset-panel")).toHaveClass("console-flow-reset");
    expect(phoneCss()).toMatch(/\.console-flow-legend, \.console-flow-reset \{[^}]*top: 100%;/);
    expect(phoneCss()).toMatch(/\.console-diagram__canvas \{ margin-bottom: \d+px;/);
  });
});

describe("Console audit fixes: review follow-up", () => {
  test("phone rows are far enough apart for a card with a two-line subtitle", () => {
    const four = compactConsoleLayout(["a", "b", "c", "d"], true, true, false, 289);
    expect(new Set(Object.values(four).map((p) => p.y))).toEqual(new Set([0, 96]));
    expect(compactConsoleLayout(["a", "b", "c", "d"], true, false, false, 700).c.y).toBe(88);
    const tablet = compactConsoleLayout(["a", "b", "c", "d"], true, false, false, 700);
    expect(new Set(Object.values(tablet).map((position) => position.x))).toEqual(new Set([0, 320]));
  });

  test("five or six actors get the narrow cards even when the lab asks for the Poppy flow", () => {
    const src = readFileSync(join(process.cwd(), "src/agent-run/TopologyView.jsx"), "utf8");
    expect(src).not.toMatch(/!poppyFlow && \(g\.nodes\.length/);
  });
});

describe("deferred Console mounting and docking", () => {
  beforeEach(() => {
    // These are genuinely phone-sized even when the shared media-query mock is
    // supplying a 1180px-wide desktop to the other suites.
    media.compact = true; media.phone = true;
  });

  test("the lab owns a callback-dependent Reset and keeps its own header first", () => {
    const reset = vi.fn();
    const prerequisite = vi.fn(async () => false);
    const host = document.createElement("div"); document.body.append(host);
    let controls;
    const onViewChange = (_view, next) => { controls = next; };
    render(<ShellBar onReset={() => { reset(); return controls?.onReset?.(); }} extra={{ node: <button type="button">Lab</button>, ...controls }} />);
    render(<ConsoleViews labId="external-reset" graph={{ nodes: [], edges: [] }} run={{ hops: [] }} externalHeader onViewChange={onViewChange} shellBar={{ beforeReset: prerequisite }} agent={<AgentColumn agent={{ name: "A" }} />} />);
    fireEvent.click(screen.getByRole("button", { name: "Reset the lab" }));
    expect(prerequisite).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(host.childElementCount).toBe(0);
    cleanup();
    render(<ConsoleViews labId="external-legacy" graph={{ nodes: [], edges: [] }} run={{ hops: [] }} shellBar={{ beforeReset: reset, brand: { mark: "CT", name: "Console test" }, extra: { node: <span>Legacy</span> } }} agent={<AgentColumn agent={{ name: "A" }} />} />);
    fireEvent.click(screen.getByRole("button", { name: "Reset the lab" }));
    expect(reset).toHaveBeenCalledTimes(2);
    host.remove();
  });

  test("an explicitly shared shell callback runs once through the mounted AgentColumn", async () => {
    const reset = vi.fn();
    fixture({ agent: <AgentColumn agent={{ name: "Shared Reset" }} onStartOver={reset} composer={{ kind: "chat", onSubmit: vi.fn() }} />, shellBar: { onReset: reset, resetStartOver: true }, layoutProps: { onStartOver: reset } });
    fireEvent.click(screen.getByRole("button", { name: "Reset the lab" }));
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true");
  });

  test("the coordinated opt-in never treats an asynchronous shell callback as a prerequisite", async () => {
    let finishShell;
    const shell = vi.fn(() => new Promise((resolve) => { finishShell = resolve; }));
    const startedOver = vi.fn(async () => true);
    let controls;
    render(<ShellBar onReset={() => controls?.onReset?.()} extra={controls} />);
    fixture({ externalHeader: true, onViewChange: (_view, next) => { controls = next; }, agent: <AgentColumn agent={{ name: "Shared async shell" }} composer={{ kind: "chat", onSubmit: vi.fn() }} />, shellBar: { onReset: shell, resetStartOver: true }, layoutProps: { onStartOver: startedOver } });
    fireEvent.click(screen.getByRole("button", { name: "Reset the lab" }));
    await waitFor(() => expect(startedOver).toHaveBeenCalledTimes(1));
    expect(shell).not.toHaveBeenCalled();
    expect(finishShell).toBeUndefined();
    expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true");
  });

  test("the shared shell coordinator reaches the terminal host callback without recursing", async () => {
    const reset = vi.fn(async () => true);
    let controls;
    render(<ShellBar onReset={() => controls?.onReset?.()} extra={controls} />);
    fixture({ externalHeader: true, onViewChange: (_view, next) => { controls = next; }, agent: <AgentColumn agent={{ name: "Terminal host Reset" }} composer={{ kind: "chat", onSubmit: vi.fn() }} />, shellBar: { onReset: vi.fn(), resetStartOver: true }, layoutProps: { onStartOver: reset } });
    fireEvent.click(screen.getByRole("button", { name: "Reset the lab" }));
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1));
    expect(reset).toHaveBeenCalledWith(expect.objectContaining({ generation: 1 }));
    expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true");
  });

  test("a repeat coordinated click cannot restart an unresolved terminal host operation", async () => {
    const pending = [];
    const reset = vi.fn(() => new Promise((resolve) => { pending.push(resolve); }));
    let controls;
    render(<ShellBar onReset={() => controls?.onReset?.()} extra={controls} />);
    fixture({ externalHeader: true, onViewChange: (_view, next) => { controls = next; }, agent: <AgentColumn agent={{ name: "Superseding host Reset" }} composer={{ kind: "chat", onSubmit: vi.fn() }} />, shellBar: { resetStartOver: true }, layoutProps: { onStartOver: reset } });
    const button = screen.getByRole("button", { name: "Reset the lab" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("console-prompt-order")).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(reset).toHaveBeenCalledTimes(1);
    await act(async () => { pending[0](true); });
    expect(reset).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true");
  });

  test("an unresolved coordinated Reset cannot duplicate success or a retained preset", async () => {
    media.compact = false; media.phone = false;
    const pending = [];
    const reset = vi.fn(() => new Promise((resolve) => { pending.push(resolve); }));
    const submitted = vi.fn();
    const succeeded = vi.fn();
    window.addEventListener("lab:top-menu-reset-succeeded", succeeded);
    let controls;
    render(<ShellBar onReset={() => controls?.onReset?.()} extra={controls} />);
    fixture({ externalHeader: true, onViewChange: (_view, next) => { controls = next; }, agent: <AgentColumn agent={{ name: "Owned Reset success" }} composer={{ kind: "chat", onSubmit: submitted }} />, shellBar: { resetStartOver: true }, layoutProps: { onStartOver: reset } });
    const button = screen.getByRole("button", { name: "Reset the lab" });
    const height = screen.getByRole("separator", { name: "Diagram height" });
    expect(height.getAttribute("aria-valuenow")).not.toBe("720");
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1));
    expect(pending).toHaveLength(1);
    fireEvent.click(button);
    expect(reset).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(height, { key: "End" });
    expect(height).toHaveAttribute("aria-valuenow", "720");
    fireEvent.click(screen.getByRole("button", { name: "Where is my order?" }));
    await act(async () => { pending[0](true); });
    await waitFor(() => expect(succeeded).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
    expect(submitted).toHaveBeenCalledWith("Where is my order?");
    expect(reset).toHaveBeenCalledTimes(1);
    expect(height).toHaveAttribute("aria-valuenow", "720");
    fireEvent.keyDown(height, { key: "Delete" });
    // Delete clears this visitor override only after the coordinated Reset;
    // an ordinary automatic desktop canvas returns to its 240px baseline.
    await waitFor(() => expect(height).toHaveAttribute("aria-valuenow", "240"));
    window.removeEventListener("lab:top-menu-reset-succeeded", succeeded);
  });

  test("an unlabelled direct event cannot supersede a pending coordinated Reset", async () => {
    const reset = vi.fn(() => new Promise(() => {}));
    fixture({ agent: <AgentColumn agent={{ name: "Direct Reset remains single-flight" }} composer={{ kind: "chat", onSubmit: vi.fn() }} />, shellBar: { resetStartOver: true }, layoutProps: { onStartOver: reset } });
    fireEvent.click(screen.getByRole("button", { name: "Reset the lab" }));
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1));
    fireEvent(window, new CustomEvent("lab:top-menu-reset"));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  test("only the pending prerequisite may be superseded, never the terminal host operation", async () => {
    const prerequisites = [];
    const startedOver = vi.fn(async () => true);
    const prerequisite = vi.fn(() => new Promise((resolve) => { prerequisites.push(resolve); }));
    fixture({ agent: <AgentColumn agent={{ name: "Prerequisite ownership" }} composer={{ kind: "chat", onSubmit: vi.fn() }} />, shellBar: { beforeReset: prerequisite, resetStartOver: true }, layoutProps: { onStartOver: startedOver } });
    const button = screen.getByRole("button", { name: "Reset the lab" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(prerequisite).toHaveBeenCalledTimes(2);
    await act(async () => { prerequisites[0](true); });
    expect(startedOver).not.toHaveBeenCalled();
    await act(async () => { prerequisites[1](true); });
    await waitFor(() => expect(startedOver).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true");
  });

  test("a shared asynchronous external callback coalesces TopMenu's companion event", async () => {
    let finish;
    const reset = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    let controls;
    render(<ShellBar onReset={() => controls?.onReset?.()} extra={controls} />);
    fixture({ externalHeader: true, onViewChange: (_view, next) => { controls = next; }, agent: <AgentColumn agent={{ name: "Shared external Reset" }} onStartOver={reset} composer={{ kind: "chat", onSubmit: vi.fn() }} />, shellBar: { resetStartOver: true }, layoutProps: { onStartOver: reset } });
    fireEvent.click(screen.getByRole("button", { name: "Reset the lab" }));
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1));
    await act(async () => { finish(true); });
    expect(reset).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true");
  });

  test("an asynchronous Reset prerequisite owns deny/clear only after it succeeds", async () => {
    const startedOver = vi.fn();
    const dispatched = vi.fn();
    let resolveReset;
    let reset = () => new Promise((resolve) => { resolveReset = resolve; });
    window.addEventListener("lab:top-menu-reset", dispatched);
    try {
      fixture({ agent: <AgentColumn agent={{ name: "Async Reset" }} composer={{ kind: "chat", onSubmit: vi.fn() }} />, shellBar: { brand: { mark: "CT", name: "Async Reset" }, beforeReset: () => reset() }, layoutProps: { onStartOver: startedOver } });
      const button = screen.getByRole("button", { name: "Reset the lab" });
      fireEvent.click(button);
      expect(dispatched).not.toHaveBeenCalled();
      expect(startedOver).not.toHaveBeenCalled();
      expect(screen.getByTestId("console-prompt-order")).toHaveAttribute("aria-disabled", "true");
      await act(async () => { resolveReset(false); });
      expect(dispatched).not.toHaveBeenCalled();
      expect(startedOver).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true"));
      reset = vi.fn(async () => { throw new Error("defaults unavailable"); });
      fireEvent.click(button);
      await waitFor(() => expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true"));
      expect(dispatched).not.toHaveBeenCalled();
      reset = vi.fn(async () => true);
      fireEvent.click(button);
      await waitFor(() => expect(startedOver).toHaveBeenCalledTimes(1));
      expect(dispatched).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("console-prompt-order")).not.toHaveAttribute("aria-disabled", "true");
    } finally { window.removeEventListener("lab:top-menu-reset", dispatched); }
  });

  test("a header view switch stays shell-owned and mobile details keeps Chat then Flow above evidence", async () => {
    media.phone = true; media.width = 375;
    function ExternalSheet() {
      const [controls, setControls] = useState(null);
      // Match the adoption spec: the external App preserves its lab controls,
      // while Console publishes destination controls only (never fed back into the kit).
      return <><ShellBar extra={{ node: <><span>Lab</span>{controls?.node}</>, sheet: <><button type="button">Shelf</button>{controls?.sheet}</>, onReset: controls?.onReset }} />
        <ConsoleViews labId="external-sheet" graph={{ nodes: [], edges: [] }} run={{ hops: [] }} externalHeader onViewChange={(_view, extra) => setControls(extra)} agent={<AgentColumn agent={{ name: "A" }} />} /></>;
    }
    render(<ExternalSheet />);
    await waitFor(() => expect(document.querySelectorAll('.top-menu__row [data-testid="extra-view-switch"]')).toHaveLength(1));
    const sheetButton = screen.getByRole("button", { name: "Menu" });
    expect(sheetButton.closest(".shell-bar--std")).not.toBeNull();
    fireEvent.click(sheetButton);
    expect(await within(document.querySelector(".sheet")).findByRole("button", { name: "Shelf" })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelectorAll('.sheet [data-testid="extra-view-switch-sheet"]')).toHaveLength(1));
    const phone = document.createElement("div"); document.body.append(phone);
    render(<ConsoleViews labId="phone-details-order" graph={{ nodes: [], edges: [] }} run={{ hops: [] }} view="details" details={<details open className="flow-panel"><summary>Show Flow</summary></details>} evidence={<><section aria-label="Activity"/><section aria-label="Active Tokens"/></>} headerHost={phone} agent={<AgentColumn agent={{ name: "A" }} />} />);
    // Details keeps Chat before Flow and evidence; the dedicated phone-order
    // regression checks agent-run.css has no evidence-first override.
    phone.remove();
  });

  test("a deferred agent portal is observed after mount; an ordinary chat remains bounded", async () => {
    media.compact = true; media.phone = true; media.width = 375;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList?.contains("console-grid") ? 375 : 0; });
    const { rerender } = render(<ConsoleViews labId="deferred-dock" graph={{ nodes: [], edges: [] }} run={{ hops: [], shown: [], live: { shown: [], done: true } }} agent={null} agentProps={null} />);
    const chat = document.querySelector(".console-grid");
    expect(chat.style.getPropertyValue("--console-chat-height")).toBe("200px");
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(240);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () {
      const height = this.classList?.contains("console-chat__head") ? 27 : this.classList?.contains("agentcol__compose") ? 76 : 0;
      return { height, width: 0, top: 0, bottom: height, left: 0, right: 0, x: 0, y: 0, toJSON() {} };
    });
    const portalAgent = <AgentColumn agent={{ name: "Deferred" }} starter={{ title: "Deferred", blurb: "Deferred" }} composer={{ kind: "chat", value: "", onChange: vi.fn(), onSubmit: vi.fn() }} />;
    rerender(<ConsoleViews labId="deferred-dock" graph={{ nodes: [], edges: [] }} run={{ hops: [], shown: [], live: { shown: [], done: true } }} agent={portalAgent} />);
    // The deferred slot and measured transcript settle in separate DOM updates.
    await waitFor(() => expect(chat.style.getPropertyValue("--console-dock-height")).toBe("76px"));
    await waitFor(() => expect(chat.style.getPropertyValue("--console-chat-height")).toBe("363px"));
    expect(stackedContentHeight(70, 110)).toBe(276);
    expect(stackedContentHeight(400, 400)).toBe(320);
    expect(stackedContentHeight(27, 76, 240, true)).toBe(363);
  });
});

describe("stacked Chat greeting sizing", () => {
  test("accepts an external shell's current view without changing the uncontrolled default", () => {
    const { rerender } = render(<ConsoleViews labId="controlled-external" externalHeader view="console" details={<main data-testid="controlled-details">Details</main>} agent={<Agent turns={[]} />} run={{ hops: [] }} />);
    expect(screen.queryByTestId("controlled-details")).toBeNull();
    rerender(<ConsoleViews labId="controlled-external" externalHeader view="details" details={<main data-testid="controlled-details">Details</main>} agent={<Agent turns={[]} />} run={{ hops: [] }} />);
    expect(screen.getByTestId("controlled-details")).toBeInTheDocument();
    rerender(<ConsoleViews labId="controlled-external" externalHeader view="console" details={<main data-testid="controlled-details">Details</main>} agent={<Agent turns={[]} />} run={{ hops: [] }} />);
    expect(screen.queryByTestId("controlled-details")).toBeNull();
  });

  test("reserves the actual composer plus a transcript row, with a bounded idle greeting", () => {
    expect(stackedContentHeight(70, 110)).toBe(276);
    expect(stackedContentHeight(0, 0)).toBe(200);
    expect(stackedContentHeight(27, 60, 258)).toBe(365);
    expect(stackedContentHeight(400, 400)).toBe(320);
    expect(stackedContentHeight(400, 400, 900, true)).toBe(480);
  });

  test("measures the complete phone greeting and observes its width-driven height", async () => {
    media.compact = true; media.phone = true; media.width = 375;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList?.contains("console-grid") ? 375 : 0; });
    const observed = [];
    vi.stubGlobal("ResizeObserver", class { constructor(callback) { this.callback = callback; } observe(node) { observed.push(node); } disconnect() {} });
    fixture({ agent: <AgentColumn agent={{ name: "Phone agent" }} starter={{ title: "Welcome to Ping Air Agent, how can I help?", blurb: "Choose a preset. Chat fills visibly, then sends." }} composer={{ kind: "chat", onSubmit: vi.fn() }} /> });
    const grid = document.querySelector(".console-grid");
    const starter = document.querySelector(".agentcol__scroll > .starters");
    expect(starter).not.toBeNull();
    Object.defineProperty(starter, "scrollHeight", { configurable: true, value: 258 });
    const head = grid.querySelector(".console-chat__head");
    const dock = grid.querySelector(".agentcol__dock");
    const child = dock.firstElementChild;
    head.getBoundingClientRect = () => ({ height: 27 });
    child.getBoundingClientRect = () => ({ height: 60 });
    fireEvent(window, new Event("resize"));
    expect(grid.style.getPropertyValue("--console-chat-height")).toBe("365px");
    // Character mocks defer portal DOM mutations; await their actual delivery.
    await waitFor(() => expect(observed).toContain(starter));
  });
});

// Console audit, owner-approved 2026-12-10: phone diagram, chat first, 13px floor.

describe("diagram responsive defaults and Reset", () => {
  test("a lab Reset restores the responsive floor instead of growing a saved minimum", async () => {
    for (const [labId, compact, floor] of [["desktop-diagram", false, 160], ["phone-diagram", true, 200]]) {
      media.compact = compact; media.phone = compact;
      localStorage.setItem(`agentRun.console-diagram-height:${labId}`, "160");
      const result = render(<ConsoleViews labId={labId} graph={{ nodes: [{ id: "agent", label: "Travel agent" }], edges: [] }} run={{ hops: [], shown: [] }} agent={<Agent turns={[]} />} />);
      const separator = () => screen.getByRole("separator", { name: "Diagram height" });
      expect(separator()).toHaveAttribute("aria-valuenow", "160");
      await act(async () => { window.dispatchEvent(new CustomEvent("lab:top-menu-reset-succeeded")); await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(diagramOptions.current.resizeOnReset).toBe(true);
      expect(localStorage.getItem(`agentRun.console-diagram-height:${labId}`)).toBeNull();
      expect(diagramOptions.current.fitPhoneContent).toBe(false);
      expect(separator()).toHaveAttribute("aria-valuenow", String(floor));
      expect(localStorage.getItem(`agentRun.console-diagram-height:${labId}`)).toBeNull();
      result.unmount();
    }
  });
});

// Scoped supplied/Poppy geometry retained through the cumulative main merge.
// Current main keeps every newer shell, Reset, sizing and evidence contract.
describe("Scoped supplied/Poppy integration retained after the current main merge", () => {
const readableRoot = (width, height) => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: width }, clientHeight: { value: height } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    document.body.append(root);
    return root;
  };

const suppliedCanvas = (height) => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 1700 }, clientHeight: { value: height } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    for (const x of [0, 600]) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: x, top: 0, width: 150, height: 60 }); root.append(node);
    }
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: 70, y: -90, width: 600, height: 90 }); root.append(route);
    return root;
  };

const suppliedFit = async (root) => {
    const localViewport = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => localViewport, setViewport: vi.fn((next) => { Object.assign(localViewport, next); return Promise.resolve(true); }) };
    expect(await compactSuppliedGraph(flow, root)).toBe(true);
    return flow.setViewport.mock.calls[0][0];
  };

test("an unconfigured idle or Reset diagram uses one compact 60px actor row, without changing supplied or run sizing", () => {
    fixture({ run: fixtureRun({ hops: [], shown: [] }) });
    expect(screen.getByTestId("console-diagram-canvas")).toHaveStyle({ height: "60px" });
    // There is no actor canvas to resize: do not expose a keyboard control whose minimum is 160px.
    expect(screen.queryByRole("separator", { name: "Diagram height" })).toBeNull();
    expect(document.querySelector(".console-diagram__resize")).toHaveAttribute("aria-hidden", "true");
    expect(document.querySelector(".console-diagram__resize")).not.toHaveAttribute("tabindex");
    expect(document.querySelector(".console-diagram__resize")).not.toHaveAttribute("aria-valuenow");
    expect(screen.queryByRole("button", { name: /show details/ })).toBeNull();
    expect(screen.getByTestId("console-diagram-canvas")).toContainElement(screen.getByTestId("console-empty-run"));
    cleanup();
    fixture({ graph: { nodes: [{ id: "agent", label: "Travel agent" }], edges: [] }, run: fixtureRun({ hops: [], shown: [] }) });
    expect(screen.getByTestId("console-diagram-canvas")).toHaveStyle({ height: "240px" });
    expect(screen.getByRole("separator", { name: "Diagram height" })).toHaveAttribute("aria-valuemin", "160");
    cleanup();
    fixture({ run: fixtureRun() });
    expect(screen.getByTestId("console-diagram-canvas")).toHaveStyle({ height: "240px" });
    expect(screen.getByRole("separator", { name: "Diagram height" })).toHaveAttribute("aria-valuemin", "160");
  });

test("Poppy keeps measuring its live phone graph and saved heights still win", () => {
    media.phone = true; media.compact = true;
    const graph = { nodes: [{ id: "browser" }, { id: "agent" }, { id: "idp" }, { id: "api" }], edges: [] };
    localStorage.setItem("agentRun.console-diagram-height:/poppy-height/", "173");
    const first = fixture({ labId: "/poppy-height/", poppyFlow: true, graph });
    expect(screen.getByTestId("console-diagram-canvas")).toHaveStyle({ height: "173px" });
    const initial = diagramOptions.current;
    expect(initial.fitContent).toBe(true);
    expect(initial.fitPhoneContent).toBe(true);
    const run = { ...first.run, hops: [{ n: 1, kind: "prompt", from: "browser", to: "agent" }] };
    first.result.rerender(<ConsoleViews {...first} graph={undefined} run={run} poppyFlow />);
    const live = diagramOptions.current;
    expect(live.fitPhoneContent).toBe(true);
    expect(live.fitContent).toBe(true);
    expect(screen.getByTestId("console-diagram-canvas")).toHaveStyle({ height: "173px" });
    cleanup();
    media.phone = false;
    fixture({ poppyFlow: true });
    expect(diagramOptions.current.fitContent).toBe(true);
    expect(diagramOptions.current.fitPhoneContent).toBe(true);
  });

test("the visitor's 160px floor survives Home, remount and reset", async () => {
    localStorage.setItem("agentRun.console-diagram-height:/old-height/", "120");
    const graph = { nodes: [{ id: "agent", label: "Travel agent" }], edges: [] };
    const first = fixture({ labId: "/old-height/", graph });
    const handle = screen.getByRole("separator", { name: "Diagram height" });
    expect(handle).toHaveAttribute("aria-valuenow", "160");
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(handle).toHaveAttribute("aria-valuenow", "160");
    expect(localStorage.getItem("agentRun.console-diagram-height:/old-height/")).toBe("160");
    first.result.unmount();
    fixture({ labId: "/old-height/", graph });
    expect(screen.getByTestId("console-diagram-canvas")).toHaveStyle({ height: "160px" });
    fireEvent.doubleClick(screen.getByRole("separator", { name: "Diagram height" }));
    expect(localStorage.getItem("agentRun.console-diagram-height:/old-height/")).toBeNull();
    // Resetting the height preference restores measured content, not the saved minimum.
    expect(Number(screen.getByRole("separator", { name: "Diagram height" }).getAttribute("aria-valuenow"))).toBeGreaterThanOrEqual(160);
  });

test("phone CSS puts Chat before the request flow without changing the grid's children", () => {
    fixture();
    const grid = document.querySelector(".console-grid");
    expect(grid.children).toHaveLength(6); // vertical split handles stay in their existing React tree
    expect(grid.querySelector(":scope > .console-prompts")).not.toBeNull();
    expect(grid.querySelector(":scope > .console-chat")).not.toBeNull();
    expect(grid.querySelector(":scope > .console-trace")).not.toBeNull();
    expect(grid.querySelector(":scope > .console-tokens")).not.toBeNull();
    const css = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(css).toContain(".console-view:has(> .console-diagram) { display: flex; flex-direction: column; }");
    expect(css).toContain(".console-view > .console-grid { display: contents; }");
    expect(css).toContain(".console-view > .console-grid > .console-chat { order: -1; }");
    expect(grid.compareDocumentPosition(document.querySelector(".console-diagram")) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(css).not.toMatch(/\.console-intro \{\s*display:\s*none/);
  });

test("an oversized supplied phone route leaves its complete actor and caption cast clear of the external Reset footer", async () => {
    const parent = document.createElement("div"); parent.className = "console-diagram__canvas";
    const root = readableRoot(320, 356);
    root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 356, right: 320, bottom: 356 });
    parent.append(root); document.body.append(parent);
    const panel = document.createElement("div"); panel.className = "tp-reset-panel";
    const reset = document.createElement("button"); reset.className = "tp-reset"; reset.textContent = "Reset positions";
    reset.getBoundingClientRect = () => ({ left: 177, top: 357, width: 143, height: 28, right: 320, bottom: 385 });
    const legend = document.createElement("details"); legend.className = "console-flow-legend";
    const summary = document.createElement("summary"); summary.textContent = "How to read this request flow";
    summary.getBoundingClientRect = () => ({ left: 0, top: 352, width: 169, height: 38, right: 169, bottom: 390 });
    legend.append(summary); parent.append(legend);
    panel.append(reset); parent.append(panel);
    for (const [x, y] of [[0, 0], [100, 0], [200, 0], [200, 96], [100, 96], [0, 96]]) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ x, y, left: x, top: y, width: 100, height: 70, right: x + 100, bottom: y + 70 }); root.append(node);
      const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = "Actor"; name.style.fontSize = "13px"; node.append(name);
    }
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path"); path.classList.add("react-flow__edge-path");
    path.getBBox = () => ({ x: 160, y: -300, width: 100, height: 76 }); root.append(path);
    const caption = document.createElement("div"); caption.className = "dk-label"; caption.textContent = "Authorize"; caption.style.fontSize = "13px";
    caption.getBoundingClientRect = () => ({ x: 174, y: 231, left: 174, top: 231, width: 72, height: 22.25, right: 246, bottom: 253.25 }); root.append(caption);
    const localViewport = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => localViewport, setViewport: vi.fn((next) => { Object.assign(localViewport, next); return Promise.resolve(true); }) };
    const result = await fitConsoleRoutes(flow, root, { expectedPaths: 1, controlOutside: true });
    const fitted = flow.setViewport.mock.calls.at(-1)[0];
    const control = reset.getBoundingClientRect();
    const painted = [...root.querySelectorAll(".react-flow__node,.dk-label")].map((node) => {
      const box = node.getBoundingClientRect();
      return { left: box.left * fitted.zoom + fitted.x, right: box.right * fitted.zoom + fitted.x, top: box.top * fitted.zoom + fitted.y, bottom: box.bottom * fitted.zoom + fitted.y };
    });
    parent.remove();
    expect(result).toBe(false);
    for (const box of painted) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(320);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(356);
      expect(box.left >= control.right || box.right <= control.left || box.top >= control.bottom || box.bottom <= control.top).toBe(true);
    }
  });

test("Poppy's readable fit accepts stable collapsed straight routes", async () => {
    const root = readableRoot(320, 343);
    const node = document.createElement("div"); node.className = "react-flow__node";
    node.getBoundingClientRect = () => ({ left: 0, top: 70, width: 140, height: 70 }); root.append(node);
    const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = "Personal agent"; node.append(name);
    for (const [x, y, width, height] of [[0, 35, 0, 0], [140, 35, 0, 0], [70, 35, 140, 0], [140, 35, 0, 150]]) {
      const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
      route.getBBox = () => ({ x, y, width, height }); root.append(route);
    }
    const computedStyle = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, ...args) => element === name ? { fontSize: "13px" } : computedStyle(element, ...args));
    expect(await fitConsoleRoutes(rf, root, { expectedPaths: 4, readable: true })).toBe(true);
    root.remove();
  });

test("Poppy's live route fitting waits for final webfont metrics", async () => {
    const root = readableRoot(320, 343);
    const node = document.createElement("div"); node.className = "react-flow__node";
    node.getBoundingClientRect = () => ({ left: 0, top: 70, width: 140, height: 70 }); root.append(node);
    const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = "Personal agent"; node.append(name);
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: 0, y: 0, width: 280, height: 220 }); root.append(route);
    let resolveFonts;
    let finish;
    Object.defineProperty(document, "fonts", { configurable: true, value: { ready: new Promise((resolve) => { resolveFonts = resolve; }) } });
    const computedStyle = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, ...args) => element === name ? { fontSize: "13px" } : computedStyle(element, ...args));
    const fitting = fitConsoleRoutes(rf, root, { expectedPaths: 1, readable: true }).then((result) => { finish = result; });
    await waitFor(() => expect(document.fonts.ready).toBeDefined());
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(finish).toBeUndefined();
    expect(rf.setViewport).not.toHaveBeenCalled();
    resolveFonts();
    await waitFor(() => expect(finish).not.toBeUndefined());
    expect(finish).toBe(true);
    root.remove();
  });

test("the measured AI Control phone captions stay inside their supplied pane at native readable text", async () => {
    const parent = document.createElement("div"); parent.className = "console-diagram__canvas";
    const root = readableRoot(305, 369);
    const renderer = document.createElement("div"); renderer.className = "react-flow"; root.append(renderer);
    Object.defineProperties(renderer, { clientWidth: { value: 305 }, clientHeight: { value: 369 } });
    renderer.getBoundingClientRect = () => ({ left: 0, top: 0, width: 305, height: 369, right: 305, bottom: 369 });
    parent.append(root); document.body.append(parent);
    const legend = document.createElement("details"); legend.className = "console-flow-legend"; parent.append(legend);
    const summary = document.createElement("summary"); summary.textContent = "How to read this request flow"; legend.append(summary);
    summary.getBoundingClientRect = () => ({ left: 0, top: 373, right: 158.109375, bottom: 402.84375, width: 158.109375, height: 29.84375 });
    const reset = document.createElement("span"); reset.className = "tp-reset-panel"; parent.append(reset);
    const fitControl = document.createElement("button"); fitControl.className = "react-flow__controls-button"; reset.append(fitControl);
    fitControl.getBoundingClientRect = () => ({ left: 166.109375, top: 370, right: 198.109375, bottom: 398, width: 32, height: 28 });
    const resetControl = document.createElement("button"); resetControl.className = "tp-reset"; reset.append(resetControl);
    resetControl.getBoundingClientRect = () => ({ left: 202.109375, top: 370, right: 305, bottom: 398, width: 102.890625, height: 28 });
    const localViewport = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => localViewport, setViewport: vi.fn((next) => { Object.assign(localViewport, next); return Promise.resolve(true); }) };
    const paint = (element, x, y, width, height) => { element.getBoundingClientRect = () => ({ left: x * localViewport.zoom + localViewport.x, top: y * localViewport.zoom + localViewport.y, right: (x + width) * localViewport.zoom + localViewport.x, bottom: (y + height) * localViewport.zoom + localViewport.y, width: width * localViewport.zoom, height: height * localViewport.zoom }); };
    const glyphs = [];
    for (const [id, positions] of Object.entries({ agent: [0, 0], privilege: [100, 0], gateway: [200, 0], mcp: [200, 96], llm: [100, 96], hitl: [0, 96] })) {
      const actor = document.createElement("div"); actor.className = "react-flow__node"; renderer.append(actor); paint(actor, ...positions, 100, 70);
      const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = id; name.style.fontSize = "13px"; actor.append(name); glyphs.push(name);
    }
    for (const [id, x, y, width, height] of [["default-0",9.5,-79.75,186,38.5], ["default-2",109.5,214.25,186,38.5], ["default-3",205.8515625,-32.625,93.296875,24.25], ["hdefault-0",13.138397216796875,-22.244384765625,186,38.5]]) {
      const label = document.createElement("div"); label.className = "dk-label"; label.textContent = id; label.style.fontSize = "13px"; renderer.append(label); glyphs.push(label); paint(label, x, y, width, height);
    }
    for (const [id, x, y, width, height] of [["h1",99,35,1,0], ["h2",200,35,0,0], ["h3",150,70,100,44], ["h4",250,70,0,25], ["h5",200,35,0,96], ["h6",100,35,0,96], ["h7",50,-43.50319290161133,200,44.503173828125]]) {
      const edge = document.createElementNS("http://www.w3.org/2000/svg", "path"); edge.setAttribute("class", "react-flow__edge-path"); edge.dataset.id = id;
      edge.getBBox = () => ({ x, y, width, height }); renderer.append(edge);
    }
    // The enlarged measured pane contains the complete cast at native size.
    // The shorter panes below retain truthful pannable fallbacks.
    expect(await compactSuppliedGraph(flow, root), JSON.stringify(localViewport)).toBe(true);
    expect(localViewport.zoom * 13).toBeGreaterThanOrEqual(13);
    const painted = [summary, fitControl, resetControl].map((control) => control.getBoundingClientRect());
    for (const glyph of root.querySelectorAll(".react-flow__node, .dk-label")) {
      const box = glyph.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(0); expect(box.right).toBeLessThanOrEqual(305);
      expect(box.top, `${glyph.textContent}: ${JSON.stringify({ localViewport, box })}`).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(369);
      for (const control of painted) expect(box.left >= control.right || box.right <= control.left || box.top >= control.bottom || box.bottom <= control.top).toBe(true);
    }
    parent.remove();
  });

test("Poppy's revealed route retains readable subtitles and a truthful unfitted route when full text blocks a complete fit", async () => {
    const root = readableRoot(1354, 240);
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    Object.assign(viewport, { x: 0, y: 0, zoom: 1.3 }); // coherent writable viewport for the applied-write guard
    for (const [x, y, width] of [[0, 0, 150], [300, 0, 150], [225, 170, 150], [600, 0, 181.5]]) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: x * 1.3, top: y * 1.3, width: width * 1.3, height: 56 * 1.3 }); root.append(node);
      const sub = document.createElement("span"); sub.className = "tp-node__sub"; sub.textContent = "Actor description"; node.append(sub);
    }
    const labelName = document.createElement("span"); labelName.className = "tp-node__name"; labelName.textContent = "Personal agent";
    root.querySelector(".react-flow__node").append(labelName);
    const computedStyle = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, ...args) => element?.classList?.contains("tp-node__sub") ? { ...computedStyle(element, ...args), fontSize: "13px" } : computedStyle(element, ...args));
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path");
    route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: 0, y: -44, width: 750, height: 271 }); root.append(route);
    // This is the actual generic-route fitting entry point reached when Poppy replaces
    // its neutral supplied graph with run hops. readable is its opt-in contract.
    expect(await fitConsoleRoutes(rf, root, { expectedPaths: 1, readable: true })).toBe(true);
    const fitted = rf.setViewport.mock.calls.at(-1)[0];
    expect(root.dataset.fit).toBe("false");
    expect(fitted.zoom * 14).toBeGreaterThanOrEqual(10); // actor names preserve the separate Poppy allowance
    expect(fitted.zoom * 13).toBeGreaterThanOrEqual(13);
    expect(fitted.zoom).toBeLessThan(1.3);
  root.remove();
  });

test("Poppy's readable live fit keeps phone captions and overlay controls inside their own canvas, while its oversized route remains pannable", async () => {
    // The two rows need 215.75px at native readable scale; 320px also leaves
    // room for the short caption corridors without inventing a sub-13px fit.
    const root = readableRoot(320, 320);
    const parent = document.createElement("div"); parent.className = "console-diagram__canvas";
    root.dataset.poppyFlow = "true";
    parent.append(root); document.body.append(parent);
    const fitControl = document.createElement("div"); fitControl.className = "react-flow__controls";
    fitControl.getBoundingClientRect = () => ({ left: 276, top: 8, right: 308, bottom: 40, width: 32, height: 32 });
    const fitButton = document.createElement("button"); fitButton.className = "react-flow__controls-button";
    fitButton.getBoundingClientRect = fitControl.getBoundingClientRect;
    fitControl.append(fitButton); parent.append(fitControl);
    // Exact browser-derived graph-space geometry, not an invented route node.
    Object.assign(viewport, { x: 0, y: 0, zoom: 1.3 }); // coherent writable viewport for the applied-write guard
    const bounds = [[0, 0, 128, 49.5], [140, 0, 128, 67.75], [140, 150, 128, 65.75], [0, 150, 128, 49.5]];
    const captions = Object.values(PHONE_LABELS).map(({ x, y }, i) => {
      const [width, height] = [[36.28125, 22.25], [66.734375, 22.25], [44, 22.25], [54.9375, 22.25], [50.03125, 22.25], [80.265625, 22.25], [64.59375, 24.25]][i];
      return [x - width / 2, y - height / 2, width, height];
    });
    for (const [className, boxes] of [["react-flow__node", bounds], ["dk-label", captions]]) for (const [x, y, width, height] of boxes) {
      const node = document.createElement("div"); node.className = className;
      node.getBoundingClientRect = () => ({ left: x * 1.3, top: y * 1.3, width: width * 1.3, height: height * 1.3 }); root.append(node);
      const text = document.createElement("span"); text.className = className === 'dk-label' ? 'caption-body' : 'tp-node__sub'; text.textContent = 'Readable route detail'; node.append(text);
      if (className === "dk-label") node.style.fontSize = "13px";
    }
    const labelName = document.createElement("span"); labelName.className = "tp-node__name"; labelName.textContent = "Personal agent";
    root.querySelector(".react-flow__node").append(labelName);
    const computedStyle = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, ...args) => element === labelName || ['tp-node__sub', 'caption-body'].some((name) => element?.classList?.contains(name)) ? { fontSize: "13px" } : computedStyle(element, ...args));
    const routes = [
      [128, 24.75, 13, 9.125], [267, 33.875, 10.515625, 149], [128, 33.875, 13, 140.875],
      [-140, 24.75, 140, 150], [64, 33.875, 77, 116.125], [267, 33.875, 16.515625, 149], [128, 24.75, 13, 9.125],
    ];
    for (const [x, y, width, height] of routes) {
      const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
      route.getBBox = () => ({ x, y, width, height }); root.append(route);
    }
    rf.setViewport.mockClear();
    expect(await fitConsoleRoutes(rf, root, { expectedPaths: routes.length, readable: true })).toBe(true);
    const fitted = rf.setViewport.mock.calls.at(-1)[0];
    expect(root.dataset.fit).toBe("false");
    expect(fitted.zoom).toBeLessThanOrEqual(1);
    expect(fitted.zoom * 13).toBeGreaterThanOrEqual(13);
    for (const [x, y, width, height] of [...bounds, ...captions]) {
      expect(x * fitted.zoom + fitted.x).toBeGreaterThanOrEqual(0);
      expect((x + width) * fitted.zoom + fitted.x).toBeLessThanOrEqual(320);
      expect(y * fitted.zoom + fitted.y).toBeGreaterThanOrEqual(0);
      expect((y + height) * fitted.zoom + fitted.y).toBeLessThanOrEqual(320);
    }
    // Exercise the real in-canvas reservation, not just root containment: dropping
    // the controls selector must make this geometry assertion fail.
    const control = fitControl.getBoundingClientRect();
    for (const [x, y, width, height] of [...bounds, ...captions]) {
      const box = { left: x * fitted.zoom + fitted.x, right: (x + width) * fitted.zoom + fitted.x, top: y * fitted.zoom + fitted.y, bottom: (y + height) * fitted.zoom + fitted.y };
      expect(box.left >= control.right || box.right <= control.left || box.top >= control.bottom || box.bottom <= control.top).toBe(true);
    }
    root.remove(); parent.remove();
  });

test("the desktop guide stays painted out of flow with fixed actor boxes", () => {
    const sheet = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "console.css"), "utf8");
    const assertRule = (selector, ...declarations) => {
      const rule = sheet.split("\n").filter((line) => line.trimStart().startsWith(selector + " {") && !line.includes("[open]")).at(-1);
      expect(rule).toBeDefined();
      for (const declaration of declarations) expect(rule).toContain(declaration);
    };
    assertRule(".console-flow-guide", "position: absolute", "top: 0", "display: flex");
    assertRule(".console-diagram .tp-canvas", "display: flex", "flex-direction: column");
    assertRule(".console-diagram .tp-canvas > .react-flow", "flex: 1");
    expect(sheet).toContain(".console-diagram .tp-node[data-console=\"true\"] { --console-actor-border:");
    const desktop = sheet.slice(0, sheet.indexOf("@media (max-width: 600px)"));
    expect(desktop).toContain(".console-diagram .tp-node[data-console=\"true\"] { width: var(--console-actor-width, 240px) !important; min-width: var(--console-actor-width, 240px) !important; max-width: var(--console-actor-width, 240px) !important; height: 70px; flex-direction: column; justify-content: center; }");
    expect(desktop).toContain(".console-diagram .tp-node[data-console=\"true\"].dk-open { width: 300px !important; max-width: 300px !important; height: auto; }");
    assertRule(".console-flow-guide .tp-reset-panel", "display: flex", "margin-left: auto");
  });

test.each([{ readable: false, floor: 13 / 14 }, { readable: true, floor: 10 / 14 }])("transparent control wrappers do not reserve empty canvas space (readable=$readable)", async ({ readable, floor }) => {
    // The open legend is a left-column reservation, not a full-width strip.
    // This preserves the existing 240px canvas while exercising its body.
    const root = readableRoot(1354, 240);
    root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1354, height: 240 });
    const wrapper = document.createElement("div"); wrapper.append(root); document.body.append(wrapper);
    const legend = document.createElement("details"); legend.className = "console-flow-legend";
    legend.getBoundingClientRect = () => ({ left: 0, top: 0, right: 470, bottom: legend.open ? 70 : 28, width: 470, height: legend.open ? 70 : 28 });
    const summary = document.createElement("summary");
    summary.getBoundingClientRect = () => ({ left: 0, top: 0, right: 199, bottom: 28, width: 199, height: 28 });
    const hidden = document.createElement("div");
    hidden.getBoundingClientRect = () => ({ left: 0, top: 28, right: 470, bottom: 58, width: 470, height: 30, x: 0, y: 28 });
    // The supplied path tests which controls are measured without requiring a
    // full second fit; the next test exercises open-body fit placement.
    hidden.style.setProperty = (name, value) => { if (name === "background") hidden.style.background = value; };
    legend.append(summary, hidden);
    const reset = document.createElement("span"); reset.className = "tp-reset-panel";
    reset.getBoundingClientRect = () => ({ left: 0, top: 20, right: 1354, bottom: 86, width: 1354, height: 66 });
    const resetButton = document.createElement("button"); resetButton.textContent = "Reset positions";
    resetButton.getBoundingClientRect = () => ({ left: 1235, top: 20, right: 1354, bottom: 48, width: 119, height: 28 });
    reset.append(resetButton);
    const guide = document.createElement("div"); guide.className = "console-flow-guide";
    guide.append(legend, reset); wrapper.append(guide);
    const renderer = document.createElement("div"); renderer.className = "react-flow";
    renderer.getBoundingClientRect = root.getBoundingClientRect;
    root.append(renderer);
    const actors = [[0, 0], [300, 0], [600, 0], [310, 80]];
    for (const [x, y] of actors) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: x * localViewport.zoom + localViewport.x, top: y * localViewport.zoom + localViewport.y, width: 240 * localViewport.zoom, height: 70 * localViewport.zoom }); renderer.append(node);
      const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = "Personal agent"; name.style.fontSize = "14px"; node.append(name);
    }
    const localViewport = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => localViewport, setViewport: vi.fn((next) => { Object.assign(localViewport, next); return Promise.resolve(true); }) };
    expect(await compactSuppliedGraph(flow, root, { readable })).toBe(true);
    const fitted = flow.setViewport.mock.calls.at(-1)[0];
    expect(fitted.zoom).toBeGreaterThanOrEqual(floor);
    // Reserve only the two painted controls and their 12px margins. The actor
    // beneath the legend moves down; a clear right-hand actor need not move.
    const painted = [summary, resetButton].map((control) => {
      const b = control.getBoundingClientRect();
      return { left: b.left - 12, top: b.top - 12, right: b.right + 12, bottom: b.bottom + 12 };
    });
    for (const [x, y] of actors) {
      const box = { left: x * fitted.zoom + fitted.x, top: y * fitted.zoom + fitted.y, right: (x + 240) * fitted.zoom + fitted.x, bottom: (y + 70) * fitted.zoom + fitted.y };
      for (const control of painted) expect(box.left >= control.right || box.right <= control.left || box.top >= control.bottom || box.bottom <= control.top).toBe(true);
    }
    expect(fitted.y).toBeLessThan(60);
    const closed = fitted;
    legend.open = true;
    expect(await compactSuppliedGraph(flow, root, { readable })).toBe(true);
    const opened = flow.setViewport.mock.calls.at(-1)[0];
    expect(opened.y).not.toBe(closed.y);
    expect(hidden.getBoundingClientRect().top).toBeGreaterThan(0); // the now-painted body participates
    const hiddenRect = hidden.getBoundingClientRect();
    for (const [x, y] of actors) {
      const box = { left: x * opened.zoom + opened.x, top: y * opened.zoom + opened.y, right: (x + 240) * opened.zoom + opened.x, bottom: (y + 70) * opened.zoom + opened.y };
      expect(box.left >= hiddenRect.right + 12 || box.right <= hiddenRect.left - 12 || box.top >= hiddenRect.bottom + 12 || box.bottom <= hiddenRect.top - 12).toBe(true);
    }
    wrapper.remove();
  });

test("the six-actor phone fallback contains every actor and caption despite an oversized route", async () => {
    const root = document.createElement("div");
    // The complete external footer paints below this 348px canvas. A wholly
    // outside control is deliberately not an in-canvas route reservation;
    // the separate supplied-phone test owns partial footer containment.
    Object.defineProperties(root, { clientWidth: { value: 320 }, clientHeight: { value: 348 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0, right: 320, bottom: 348, width: 320, height: 348 });
    const renderer = document.createElement("div"); renderer.className = "react-flow"; root.append(renderer);
    Object.defineProperties(renderer, { clientWidth: { value: 320 }, clientHeight: { value: 348 } });
    renderer.getBoundingClientRect = () => ({ left: 0, top: 0, right: 320, bottom: 348, width: 320, height: 348 });
    const parent = document.createElement("div"); parent.className = "console-diagram__canvas"; parent.append(root); document.body.append(parent);
    const legend = document.createElement("details"); legend.className = "console-flow-legend"; parent.append(legend);
    const summary = document.createElement("summary"); legend.append(summary);
    summary.getBoundingClientRect = () => ({ left: 0, top: 352.15625, right: 169.15625, bottom: 389.84375, width: 169.15625, height: 37.6875 });    // Chromium keeps closed details bodies' client boxes below the pane; they
    // do not get painted or reserve an extra collision strip.
    const reset = document.createElement("span"); reset.className = "tp-reset-panel"; reset.style.display = "contents"; parent.append(reset);
    // Fit View is a separate fixed-size painted control. Its transparent parent
    // may span the measured footer, but never adds another collision boundary.
    const fitControl = document.createElement("button"); fitControl.className = "react-flow__controls-button"; reset.append(fitControl);
    fitControl.getBoundingClientRect = () => ({ left: 173.15625, top: 352.15625, right: 205.15625, bottom: 380.15625, width: 32, height: 28 });
    const resetControl = document.createElement("button"); resetControl.className = "tp-reset"; reset.append(resetControl);
    resetControl.getBoundingClientRect = () => ({ left: 209.15625, top: 352.15625, right: 320, bottom: 380.15625, width: 110.84375, height: 28 });
    reset.getBoundingClientRect = () => ({ left: 173.15625, top: 352.15625, right: 320, bottom: 380.15625, width: 146.84375, height: 28 });
    const localViewport = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => localViewport, setViewport: vi.fn((next) => { Object.assign(localViewport, next); return Promise.resolve(true); }) };
    const glyphs = [];
    for (const [id, positions] of Object.entries({ browser: [0, 104], idp: [100, 104], bff: [200, 104], gateway: [200, 200], authorize: [100, 200], mcp: [0, 200] })) {
      const actor = document.createElement("div"); actor.className = "react-flow__node"; renderer.append(actor);
      actor.getBoundingClientRect = () => ({ left: positions[0] * localViewport.zoom + localViewport.x, top: positions[1] * localViewport.zoom + localViewport.y, right: (positions[0] + 100) * localViewport.zoom + localViewport.x, bottom: (positions[1] + 70) * localViewport.zoom + localViewport.y, width: 100 * localViewport.zoom, height: 70 * localViewport.zoom });
      const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = id; name.style.fontSize = "14px"; actor.append(name); glyphs.push(name);
    }
    for (const [id, x, y, width] of [["h1",71.296875,-23,57.40625], ["h2",0,200,64.578125], ["h3",156.5390625,-51,86.921875], ["h4",163.6640625,204,72.671875], ["h5",216.8671875,-75,66.265625], ["h6",206.8671875,240,71.8125], ["h7",106.54074096679688,-60,39.328125]]) {
      const label = document.createElement("div"); label.className = "dk-label"; label.textContent = id; renderer.append(label); glyphs.push(label);
      label.getBoundingClientRect = () => ({ left: x * localViewport.zoom + localViewport.x, top: y * localViewport.zoom + localViewport.y, right: (x + width) * localViewport.zoom + localViewport.x, bottom: (y + 22.25) * localViewport.zoom + localViewport.y, width: width * localViewport.zoom, height: 22.25 * localViewport.zoom });
    }
    for (const [id, x, y, width, height] of [["h1",50,-12,100,28], ["h2",50,82,100,28], ["h3",150,-40,100,52], ["h4",150,82,100,52], ["h5",250,-31,0,139.1], ["h6",150,178,100,76], ["h7",50,80,200,400]]) {
      const edge = document.createElementNS("http://www.w3.org/2000/svg", "path"); edge.setAttribute("class", "react-flow__edge-path"); edge.dataset.id = id;
      edge.getBBox = () => ({ x, y, width, height }); renderer.append(edge);
    }
    // Actor glyphs are painted at 14px before fitting; captions retain 13px.
    for (const glyph of glyphs) glyph.style.fontSize = "13px";
    for (const glyph of root.querySelectorAll(".tp-node__name")) glyph.style.fontSize = "14px";
    // The actual six-actor phone path is taller than its static geometry; the
    // complete painted cast is therefore required to remain pannable.
    expect(await fitConsoleRoutes(flow, root, { expectedPaths: 7 }), JSON.stringify(localViewport)).toBe(false);
    const applied = flow.setViewport.mock.calls.at(-1)[0];
    expect(applied.zoom * 14).toBeGreaterThanOrEqual(13); // both text floors survive
    // The complete painted cast, including the bottom caption, stays contained
    // while the oversized SVG route remains intentionally pannable.
    expect((240 + 22.25) * applied.zoom + applied.y).toBeLessThanOrEqual(348);
    const painted = [summary, fitControl, resetControl].map((control) => control.getBoundingClientRect());
    for (const glyph of root.querySelectorAll(".react-flow__node, .dk-label")) {
      // This coherent test double returns painted screen rectangles after the
      // write, as the browser does. Do not apply its translation a second time.
      const box = glyph.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(320);
      expect(box.top, `${glyph.textContent}: ${JSON.stringify({ applied, box, painted })}`).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(356);
      for (const control of painted) {
        expect(box.left < control.right && box.right > control.left && box.top < control.bottom && box.bottom > control.top, `${glyph.textContent}: ${JSON.stringify({ applied, box, control })}`).toBe(false);
      }
    }
    parent.remove();
  });

test("Poppy rejects a fit that would clip rather than shrinking below the actor font floor", async () => {
    const root = readableRoot(320, 200);
    const parent = document.createElement("div"); parent.append(root); document.body.append(parent);
    Object.assign(viewport, { x: 0, y: 0, zoom: 1.3 }); // coherent writable viewport for the applied-write guard // coherent writable viewport for the applied-write guard
    const node = document.createElement("div"); node.className = "react-flow__node";
    node.getBoundingClientRect = () => ({ left: 0, top: 0, width: 128 * 1.3, height: 49.5 * 1.3 }); root.append(node);
    const label = document.createElement("div"); label.className = "dk-label";
    label.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320 * 1.3, height: 400 * 1.3 }); root.append(label);
    const name = document.createElement("span"); name.className = "tp-node__name"; node.append(name);
    const computedStyle = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, ...args) => element === name ? { fontSize: "13px" } : computedStyle(element, ...args));
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: 0, y: 0, width: 320, height: 400 }); root.append(route);
    expect(await fitConsoleRoutes(rf, root, { expectedPaths: 1, readable: true })).toBe(false);
    expect(rf.setViewport).not.toHaveBeenCalled();
    parent.remove();
  });

test("18 intact supplied hop edges group their repeated directed routes without losing trace steps", () => {
    const repeated = Array.from({ length: 18 }, (_, i) => ({
      n: i + 1, kind: i % 2 ? "response" : "request",
      from: i % 2 ? "mcp" : "agent", to: i % 2 ? "agent" : "mcp",
      verdict: "ok", title: i % 2 ? "Tool result" : "Tool call",
    }));
    const graph = {
      nodes: [{ id: "agent", label: "Teaching agent" }, { id: "mcp", label: "Teaching server" }],
      edges: repeated.map((hop) => ({ source: hop.from, target: hop.to, label: hop.title })),
    };
    fixture({ graph, run: fixtureRun({ hops: repeated, shown: repeated }) });
    expect(screen.getByTestId("console-edges").textContent.split(",").filter(Boolean)).toHaveLength(2);
    expect(screen.getAllByTestId(/^dk-label-/)).toHaveLength(2);
    expect(screen.getByTestId("dk-label-hdefault-0")).toHaveTextContent("Tool call · 9 calls · steps 1, 3, 5, 7, 9, 11, 13, 15, 17");
    expect(screen.getByTestId("dk-label-hdefault-1")).toHaveTextContent("Tool result · 9 responses · steps 2, 4, 6, 8, 10, 12, 14, 16, 18");
    for (const hop of repeated) expect(screen.getByTestId(`console-trace-${hop.n}`)).toHaveTextContent(hop.title);
    expect(screen.getByRole("button", { name: "Teaching server: show details" })).toBeInTheDocument();
  });

test("a partially revealed intact supplied group captions only its revealed operations", () => {
    const calls = [1, 2, 3].map((n) => ({ n, from: "app", to: "as1", title: `Matching record ${n}`, verdict: "ok" }));
    const graph = { nodes: [{ id: "app", label: "The protocol app" }, { id: "as1", label: "Enterprise issuer" }], edges: calls.map((hop) => ({ id: `request-${hop.n}`, source: "app", target: "as1", label: `Static ${hop.n}`, sourceHandle: "s-l", targetHandle: "t-r", sag: 70 + hop.n })) };
    const f = fixture({ graph, run: fixtureRun({ hops: calls, shown: calls.slice(0, 2) }) });
    expect(screen.getByTestId("dk-label-request-1")).toHaveTextContent("Static 1 / Static 2 · steps 1, 2");
    expect(screen.getByTestId("dk-label-request-1")).not.toHaveTextContent("Static 3");
    expect(screen.getByTestId("console-edges").textContent).toContain("request-1:s-l>t-r:71");
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, shown: calls.slice(0, 1), live: { ...f.run.live, shown: calls.slice(0, 1) } }} />);
    expect(screen.getByTestId("dk-label-request-1")).toHaveTextContent("Static 1 · step 1");
    expect(screen.getByTestId("dk-label-request-1")).not.toHaveTextContent("Static 2");
    expect(screen.getByTestId("console-edges").textContent).toContain("request-1:s-l>t-r:71");
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, shown: calls.slice(0, 2), live: { ...f.run.live, shown: calls.slice(0, 2) } }} />);
    expect(screen.getByTestId("dk-label-request-1")).toHaveTextContent("Static 1 / Static 2 · steps 1, 2");
    expect(screen.getByTestId("dk-label-request-1")).not.toHaveTextContent("Static 3");
    expect(screen.getByTestId("console-edges").textContent).toContain("request-1:s-l>t-r:71");
  });

test("an out-of-order partial reveal retains the first matched supplied route identity and geometry", () => {
    const calls = [1, 2, 3].map((n) => ({ n, from: "app", to: "as1", title: `Matching record ${n}`, verdict: "ok" }));
    const graph = { nodes: [{ id: "app", label: "The protocol app" }, { id: "as1", label: "Enterprise issuer" }], edges: calls.map((hop) => ({ id: `h${hop.n}`, source: "app", target: "as1", label: `Static ${hop.n}`, sourceHandle: "s-l", targetHandle: "t-r", sag: 70 + hop.n })) };
    const f = fixture({ graph, run: fixtureRun({ hops: calls, shown: [calls[1]] }) });
    expect(screen.getByTestId("dk-label-h1")).toHaveTextContent("Static 2 · step 2");
    expect(screen.getByTestId("console-edges").textContent).toContain("h1:s-l>t-r:71");
    fireEvent.click(screen.getByTestId("dk-label-h1"));
    expect(f.run.onSelect).toHaveBeenCalledWith(2);
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, shown: calls.slice(0, 2), live: { ...f.run.live, shown: calls.slice(0, 2) } }} />);
    expect(screen.getByTestId("dk-label-h1")).toHaveTextContent("Static 1 / Static 2 · steps 1, 2");
    expect(screen.getByTestId("dk-label-h1")).not.toHaveTextContent("Static 3");
    expect(screen.getByTestId("console-edges").textContent).toContain("h1:s-l>t-r:71");
  });

test("an unlabeled supplied request group falls back to its revealed operation captions", () => {
    const calls = [1, 2, 3].map((n) => ({ n, kind: "request", from: "app", to: "as1", title: `Recorded operation ${n}`, verdict: "ok" }));
    const graph = { nodes: [{ id: "app" }, { id: "as1" }], edges: calls.map((hop) => ({ id: `request-${hop.n}`, source: "app", target: "as1" })) };
    const f = fixture({ graph, run: fixtureRun({ hops: calls, shown: calls.slice(0, 2) }) });
    expect(screen.getByTestId("dk-label-request-1")).toHaveTextContent("Recorded operation 1 / Recorded operation 2 · steps 1, 2");
    expect(screen.getByTestId("dk-label-request-1").textContent.trim()).toBe("Recorded operation 1 / Recorded operation 2 · steps 1, 2");
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, shown: calls, live: { ...f.run.live, shown: calls } }} />);
    expect(screen.getByTestId("dk-label-request-1")).toHaveTextContent("Recorded operation 1 / Recorded operation 2 / Recorded operation 3 · steps 1, 2, 3");
  });

test("a large narrative supplied group summarizes revealed operations instead of growing a clipped caption", () => {
    const calls = Array.from({ length: 18 }, (_, i) => ({ n: i + 1, from: "client", to: "authorization-server", title: `Narrative operation ${i + 1}`, verdict: i === 2 ? "deny" : "ok" }));
    const graph = {
      nodes: [{ id: "client", label: "CIMD client" }, { id: "authorization-server", label: "Teaching authorization server" }],
      edges: calls.map((hop) => ({ id: `request-${hop.n}`, source: "client", target: "authorization-server", label: `Static operation ${hop.n}` })),
    };
    const f = fixture({ graph, run: fixtureRun({ hops: calls, shown: calls.slice(0, 2) }) });
    expect(screen.getByTestId("dk-label-request-1")).toHaveTextContent("2 operations · steps 1, 2");
    expect(screen.getByTestId("dk-label-request-1")).not.toHaveTextContent("Static operation");
    expect(screen.getByTestId("dk-label-request-1")).not.toHaveTextContent("18 operations");
    for (const hop of calls.slice(0, 2)) expect(screen.getByTestId(`console-trace-${hop.n}`)).toBeInTheDocument();
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, shown: calls, live: { ...f.run.live, shown: calls } }} />);
    expect(screen.getByTestId("dk-label-request-1")).toHaveTextContent("18 operations");
    expect(screen.getByTestId("dk-label-request-1")).not.toHaveTextContent("steps 1, 2, 3, 4");
    expect(screen.getByTestId("dk-label-request-1")).toHaveAttribute("title", calls.map((call) => `${call.n}. ${call.title}`).join(" · "));
    expect(screen.getByTestId("dk-label-request-1")).not.toHaveTextContent("Static operation");
    for (const hop of calls) expect(screen.getByTestId(`console-trace-${hop.n}`)).toBeInTheDocument();
  });

test("graphWithRunHops preserves a recorded group behind a supplied pending placeholder", () => {
    const calls = [1, 2, 3].map((n) => ({ n, from: "app", to: "as1", title: `Recorded call ${n}`, verdict: "ok" }));
    const graph = { nodes: [{ id: "app" }, { id: "as1" }], edges: [{ id: "request-pending", source: "app", target: "as1" }, ...calls.map((hop) => ({ id: `h${hop.n}`, source: hop.from, target: hop.to }))] };
    expect(graphWithRunHops(graph, calls).edges.map((edge) => `${edge.id}:${edge.hop.n}:${Boolean(edge.pending)}`)).toEqual(["request-pending:default-0:true", "h1:1:false", "h2:2:false", "h3:3:false"]);
  });

test("a revealed supplied group after an unmatched pending edge preserves its own identity and evidence", () => {
    const calls = [1, 2, 3].map((n, i) => ({ n, from: "app", to: "as1", title: `Recorded call ${n}`, verdict: i === 2 ? "deny" : "ok" }));
    const graph = { nodes: [{ id: "app", label: "The protocol app" }, { id: "as1", label: "Enterprise issuer" }], edges: [{ id: "request-pending", source: "app", target: "as1", label: "Static pending" }, ...calls.map((hop) => ({ id: `h${hop.n}`, source: hop.from, target: hop.to, label: `Static ${hop.n}`, sourceHandle: "s-l", targetHandle: "t-r", sag: 70 + hop.n }))] };
    const f = fixture({ graph, run: fixtureRun({ hops: calls, shown: calls.slice(0, 2) }) });
    // The two recorded members group with the remaining future edge; that keeps one bounded route.
    expect(screen.getAllByTestId(/^dk-label-/)).toHaveLength(1);
    expect(screen.getByTestId("dk-label-h1")).toHaveTextContent("2 operations · steps 1, 2");
    expect(screen.getByTestId("dk-label-h1")).toHaveAttribute("data-state", "complete");
    expect(screen.getByTestId("dk-label-h1")).not.toHaveTextContent(/Static pending|Static 3/);
    expect(screen.queryByTestId("dk-label-request-pending")).toBeNull();
    expect(screen.getByTestId("console-edges").textContent).toContain("h1:s-l>t-r:71");
    expect(screen.getByTestId("console-edge-classes").textContent).not.toContain("h1:tp-edge tp-edge--console tp-edge--future");
    for (const call of calls.slice(0, 2)) expect(screen.getByTestId(`console-trace-${call.n}`)).toBeInTheDocument();
    expect(screen.queryByTestId("console-trace-3")).not.toBeInTheDocument();
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, shown: calls, live: { ...f.run.live, shown: calls } }} />);
    expect(screen.getAllByTestId(/^dk-label-/)).toHaveLength(1);
    expect(screen.getByTestId("dk-label-h1")).toHaveTextContent("3 operations · steps 1, 2, 3");
    expect(screen.getByTestId("dk-label-h1")).toHaveAttribute("data-lane", "var(--console-guard)");
    for (const call of calls) expect(screen.getByTestId(`console-trace-${call.n}`)).toBeInTheDocument();
  });

test("four distinct narrative captions use a bounded summary even with the same request kind", () => {
    const calls = [1, 2, 3, 4].map((n) => ({ n, kind: n === 1 ? "request" : undefined, from: "app", to: "as1", title: `Recorded narrative ${n}`, verdict: "ok" }));
    const graph = { nodes: [{ id: "app" }, { id: "as1" }], edges: calls.map((hop) => ({ id: `request-${hop.n}`, source: "app", target: "as1", label: `Long narrative caption ${hop.n}` })) };
    const f = fixture({ graph, run: fixtureRun({ hops: calls, shown: calls.slice(0, 2) }) });
    expect(screen.getByTestId("dk-label-request-1")).toHaveTextContent("2 operations · steps 1, 2");
    expect(screen.getByTestId("dk-label-request-1")).not.toHaveTextContent("Long narrative caption");
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, shown: calls, live: { ...f.run.live, shown: calls } }} />);
    expect(screen.getByTestId("dk-label-request-1")).toHaveTextContent("4 operations");
    expect(screen.getByTestId("dk-label-request-1")).not.toHaveTextContent("steps 1, 2, 3, 4");
    expect(screen.getByTestId("dk-label-request-1")).toHaveAttribute("title", calls.map((call) => `${call.n}. ${call.title}`).join(" · "));
    expect(screen.getByTestId("dk-label-request-1")).not.toHaveTextContent("Long narrative caption");
    for (const call of calls) expect(screen.getByTestId(`console-trace-${call.n}`)).toHaveTextContent(call.title);
  });

test("one or two revealed same-kind supplied operations retain their accurate call count", () => {
    const calls = [1, 2, 3].map((n) => ({ n, kind: "request", from: "agent", to: "mcp", title: `Matching record ${n}`, verdict: "ok" }));
    const graph = { nodes: [{ id: "agent", label: "Agent" }, { id: "mcp", label: "Server" }], edges: calls.map((hop) => ({ id: `request-${hop.n}`, source: "agent", target: "mcp", label: "tools/list" })) };
    fixture({ graph, run: fixtureRun({ hops: calls, shown: calls.slice(0, 1) }) });
    expect(screen.getByTestId("dk-label-request-1")).toHaveTextContent("tools/list · 1 call · step 1");
    expect(screen.getByTestId("dk-label-request-1")).not.toHaveTextContent(/3 calls|steps 1, 2, 3/);
  });

test("three distinct narrative captions use a bounded summary while Activity retains their wording", async () => {
    media.phone = true; media.compact = true;
    const calls = ["Full door permits book-trip", "Limited door refuses book-trip", "Blocked door has no permit policy"].map((title, i) => ({ n: i + 1, from: "gateway", to: "mcp", title, verdict: i === 1 ? "deny" : "ok" }));
    const graph = { nodes: ["agent", "privilege", "gateway", "mcp", "llm", "hitl"].map((id) => ({ id })), edges: calls.map((hop) => ({ id: `request-${hop.n}`, source: "gateway", target: "mcp", label: hop.title })) };
    fixture({ graph, run: fixtureRun({ hops: calls, shown: calls }) });
    await waitFor(() => expect(screen.getByTestId("topology-canvas")).toHaveAttribute("data-phone", "true"));
    expect(screen.getByTestId("dk-label-request-1")).toHaveTextContent("3 operations");
    expect(screen.getByTestId("dk-label-request-1")).toHaveAttribute("title", calls.map((call) => `${call.n}. ${call.title}`).join(" · "));
    expect(screen.getByTestId("dk-label-request-1")).not.toHaveTextContent("permits book-trip");
    for (const call of calls) expect(screen.getByTestId(`console-trace-${call.n}`)).toHaveTextContent(call.title);
  });

test("a measured supplied-phone caption contributes its full room to the unsaved canvas", async () => {
    media.phone = true; media.compact = true;
    const graph = { nodes: ["agent", "privilege", "gateway", "mcp", "llm", "hitl"].map((id) => ({ id, label: id })), edges: ["Inspect the permit", "Permit the model", "Call the tool"].map((label, index) => ({ id: `request-${index + 1}`, source: "gateway", target: "mcp", label })) };
    const hop = { n: 1, from: "gateway", to: "mcp", verdict: "ok", title: "Inspect the permit", kind: "request" };
    fixture({ labId: "supplied-phone-caption-height", graph, run: fixtureRun({ hops: [hop], shown: [hop] }) });
    await waitFor(() => expect(screen.getByTestId("topology-canvas")).toHaveAttribute("data-phone", "true"));
    const before = Number(screen.getByTestId("console-diagram-canvas").style.height.replace("px", ""));
    expect(before).toBeGreaterThan(200);
    expect(captionMeasure.current).toBeTypeOf("function");
    act(() => captionMeasure.current(new Map([["request", { x: 100, y: -200, w: 190, h: 22 }]])));
    await waitFor(() => expect(Number(screen.getByTestId("console-diagram-canvas").style.height.replace("px", ""))).toBeGreaterThan(before + 100));
  });

test("six readable actors and a bounded supplied caption fit the 1440px supporting canvas", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 1354 }, clientHeight: { value: 240 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const placed = compactConsoleLayout(["agent", "privilege", "gateway", "mcp", "llm", "hitl"]);
    for (const [index, id] of ["agent", "privilege", "gateway", "mcp", "llm", "hitl"].entries()) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: placed[id].x, top: 110, width: index === 0 || index === 5 ? 190 : 150, height: 74 }); root.append(node);
      const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = id; node.append(name);
    }
    const label = document.createElement("div"); label.className = "dk-label";
    label.getBoundingClientRect = () => ({ left: 480, top: -40, width: 190, height: 36 }); root.append(label);
    const localViewport = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => localViewport, setViewport: vi.fn((next) => { Object.assign(localViewport, next); return Promise.resolve(true); }) };
    // One oversized caption is not a six equal short captions: retain the ordinary text floor.
    root.querySelectorAll(".dk-label").forEach((text) => { text.style.fontSize = "13px"; });
    // A bounded caption may fit only above the measured 13/14 zoom floor.
    const unfittedCaption = label.getBoundingClientRect;
    label.getBoundingClientRect = () => ({ left: 480, top: -120, width: 920, height: 140 });
    expect(await compactSuppliedGraph(flow, root)).toBe(false);
    expect(flow.setViewport).not.toHaveBeenCalled();
    const flowState = { x: 0, y: 0, zoom: 1 };
    flow.setViewport.mockImplementation((next) => { Object.assign(flowState, next); return Promise.resolve(true); });
    flow.getViewport = () => flowState;
    label.getBoundingClientRect = () => {
      const bounds = unfittedCaption();
      return { ...bounds, left: bounds.left * flowState.zoom + flowState.x, top: bounds.top * flowState.zoom + flowState.y, width: bounds.width * flowState.zoom, height: bounds.height * flowState.zoom };
    };
    expect(await compactSuppliedGraph(flow, root)).toBe(true);
    const viewport = flow.setViewport.mock.calls[0][0];
    expect(viewport.zoom).toBeGreaterThanOrEqual(13 / 14);
    root.remove();
  });

test("Poppy's readable initial phone fit keeps ordinary subtitles at 13px with both actor columns and its outward starter route", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 320 }, clientHeight: { value: 338 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    for (const [id, x, y] of [["browser", 0, 0], ["agent", 140, 0], ["idp", 0, 150], ["api", 140, 150]]) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: x * localViewport.zoom + localViewport.x, top: y * localViewport.zoom + localViewport.y, width: 140 * localViewport.zoom, height: 70 * localViewport.zoom }); root.append(node);
      const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = id; name.style.fontSize = "13px"; node.append(name);
      const sub = document.createElement("span"); sub.className = "tp-node__sub"; sub.textContent = "Actor description"; sub.style.fontSize = "13px"; node.append(sub);
    }
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path"); path.classList.add("react-flow__edge-path");
    path.getBBox = () => ({ x: 279, y: 35, width: 30.5, height: 150 }); svg.append(path); root.append(svg);
    const localViewport = { x: 30, y: 20, zoom: 1 };
    const flow = { getViewport: () => localViewport, setViewport: vi.fn((next) => { Object.assign(localViewport, next); return Promise.resolve(true); }) };
    expect(await compactSuppliedGraph(flow, root, { readable: true })).toBe(true);
    expect(root.dataset.fit).toBe("true");
    const viewport = flow.setViewport.mock.calls[0][0];
    expect(viewport.zoom * 13).toBeGreaterThanOrEqual(13);
    expect(viewport.x + 280 * viewport.zoom).toBeLessThanOrEqual(320);
    expect(viewport.y + 220 * viewport.zoom).toBeLessThanOrEqual(338);
    root.remove();
  });

test("a supplied fit never reports success with sub-13px actor text", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 1270 }, clientHeight: { value: 240 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const placed = compactConsoleLayout(["agent", "privilege", "gateway", "mcp", "llm", "hitl"]);
    for (const id of ["agent", "privilege", "gateway", "mcp", "llm", "hitl"]) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: placed[id].x, top: 110, width: 190, height: 74 }); root.append(node);
      const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = id; name.style.fontSize = "14px"; node.append(name);
    }
    const label = document.createElement("div"); label.className = "dk-label";
    label.getBoundingClientRect = () => ({ left: 480, top: -40, width: 190, height: 36 }); root.append(label);
    const localViewport = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => localViewport, setViewport: vi.fn((next) => { Object.assign(localViewport, next); return Promise.resolve(true); }) };
    // 1270px would fit at 0.8734 zoom: names would be only 12.23px at the old 0.85 floor.
    expect(await compactSuppliedGraph(flow, root)).toBe(false);
    expect(flow.setViewport).not.toHaveBeenCalled();
    root.remove();
  });

test("a later route preserves a visitor's pan until explicit Fit or Reset", async () => {
    const graph = { nodes: [{ id: "browser" }, { id: "agent" }], edges: [{ id: "first", source: "browser", target: "agent" }] };
    const first = { n: 1, kind: "prompt", from: "browser", to: "agent", verdict: "ok" };
    const next = { n: 2, kind: "request", from: "agent", to: "browser", verdict: "ok" };
    for (const [id, x] of [["browser", 0], ["agent", 300]]) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: x, top: 0, width: 150, height: 60 });
      Object.defineProperty(node, "textContent", { value: id }); document.body.append(node);
    }
    const f = fixture({ graph, run: { hops: [first], shown: [first], live: { shown: [first], done: false, playing: false }, runKey: "manual-pan" } });
    const root = screen.getByTestId("topology-canvas");
    for (const node of document.body.querySelectorAll(":scope > .react-flow__node")) root.append(node);
    Object.defineProperties(root, { clientWidth: { configurable: true, value: 900 }, clientHeight: { configurable: true, value: 240 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    await waitFor(() => expect(rf.setViewport).toHaveBeenCalled());
    const before = { ...viewport };
    fireEvent.pointerDown(screen.getByTestId("console-topology-mock"));
    Object.assign(viewport, { x: -92, y: 61, zoom: 1 });
    rf.setViewport.mockClear();
    const shown = [first, next];
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, hops: shown, shown, live: { ...f.run.live, shown } }} />);
    await act(async () => { await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); });
    expect(rf.setViewport).not.toHaveBeenCalled();
    expect(viewport).toEqual({ x: -92, y: 61, zoom: 1 });
    rf.setViewport.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Fit View" }));
    await waitFor(() => expect(rf.setViewport).toHaveBeenCalledOnce());
    // The main checkout renders a second, legacy reset in shared kit tests that
    // replace React Flow with their simple mock. Query the actual Console canvas.
    fireEvent.click(within(root).getByRole("button", { name: "Reset positions" }));
    await waitFor(() => expect(rf.setViewport).toHaveBeenCalledTimes(2));
    expect(before).not.toEqual(viewport);
  });

test("a programmatic phone fit does not masquerade as a visitor's pan and block reflow fitting", async () => {
    // React Flow passes no browser event for a zero-duration setViewport. Its
    // onMoveStart callback is nevertheless fired by the first failed phone fit.
    media.phone = true;
    const graph = { nodes: [{ id: "browser" }, { id: "agent" }], edges: [{ id: "ask", source: "browser", target: "agent" }] };
    const f = fixture({ graph, run: { hops: [], shown: [], live: { shown: [], done: false, playing: false }, runKey: "programmatic-phone-fit" } });
    const root = screen.getByTestId("topology-canvas");
    for (const [id, x] of [["browser", 0], ["agent", 300]]) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: x + viewport.x, top: viewport.y, width: 140, height: 70 }); node.title = id; root.append(node);
    }
    const pane = document.createElement("div"); pane.className = "react-flow";
    Object.defineProperties(pane, { clientWidth: { value: 305 }, clientHeight: { value: 284 } }); pane.getBoundingClientRect = () => ({ left: 0, top: 0 }); root.append(pane);
    Object.defineProperties(root, { clientWidth: { value: 305 }, clientHeight: { value: 296 } }); root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    await waitFor(() => expect(rf.setViewport).toHaveBeenCalledOnce());
    expect(flowMoveStart.current).toBeTypeOf("function");
    act(() => { flowMoveStart.current(undefined, viewport); });
    // Clear calls, not this fixture's stateful viewport implementation.
    rf.setViewport.mockImplementation((next) => { Object.assign(viewport, next); return Promise.resolve(true); });
    rf.setViewport.mockClear();
    await act(async () => { await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); });
    // This is the new graph's automatic supplied fit, disabled by the old pan latch.
    expect(rf.setViewport).toHaveBeenCalled();
    rf.setViewport.mockClear();
    fireEvent.pointerDown(screen.getByTestId("console-topology-mock"));
    Object.assign(viewport, { x: 39, y: 17, zoom: 1 });
    const first = { n: 1, from: "browser", to: "agent", verdict: "ok", title: "Ask" };
    f.result.rerender(<ConsoleViews {...f} run={{ ...f.run, hops: [first], shown: [first], live: { ...f.run.live, shown: [first] } }} />);
    await act(async () => { await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); });
    expect(rf.setViewport).not.toHaveBeenCalled();
    expect(viewport).toEqual({ x: 39, y: 17, zoom: 1 });
  });

test("three supplied actors and a long route caption fit beside an open legend without top clipping or collisions", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 1200 }, clientHeight: { value: 240 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    for (const x of [0, 240, 480]) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      node.getBoundingClientRect = () => ({ left: x + 60, top: 64, width: 190, height: 74 }); root.append(node);
    }
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: 0, y: -80, width: 670, height: 144 }); root.append(route);
    const label = document.createElement("div"); label.className = "dk-label";
    label.getBoundingClientRect = () => ({ left: 560, top: -80, width: 360, height: 36 }); root.append(label);
    const overControl = document.createElement("div"); overControl.className = "dk-label";
    overControl.getBoundingClientRect = () => ({ left: 60, top: 0, width: 220, height: 32 }); root.append(overControl);
    const legend = document.createElement("details"); legend.className = "console-flow-legend"; legend.open = true;
    legend.getBoundingClientRect = () => ({ left: 0, top: 0, width: 500, height: 64 });
    // jsdom has no layout: make the canvas's parent explicit for its sibling reservations.
    const parent = document.createElement("div"); parent.append(root, legend); document.body.append(parent);
    const localViewport = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => localViewport, setViewport: vi.fn((next) => { Object.assign(localViewport, next); return Promise.resolve(true); }) };
    expect(await compactSuppliedGraph(flow, root)).toBe(true);
    const viewport = flow.setViewport.mock.calls[0][0];
    expect(-80 * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(0);
    expect(64 * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(64);
    const bounds = [...root.querySelectorAll(".react-flow__node, .dk-label")].map((el) => {
      const b = el.getBoundingClientRect();
      return { left: b.left * viewport.zoom + viewport.x, right: (b.left + b.width) * viewport.zoom + viewport.x, top: b.top * viewport.zoom + viewport.y, bottom: (b.top + b.height) * viewport.zoom + viewport.y };
    });
    for (const b of bounds) {
      expect(b.left).toBeGreaterThanOrEqual(0); expect(b.right).toBeLessThanOrEqual(1200);
      expect(b.top).toBeGreaterThanOrEqual(0); expect(b.bottom).toBeLessThanOrEqual(240);
      expect(b.bottom <= 0 || b.top >= 64 || b.right <= 0 || b.left >= 500).toBe(true);
    }
    parent.remove(); legend.remove();
  });

test("a readable oversized route keeps its fitted caption clear of a painted control", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 1700 }, clientHeight: { value: 240 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    for (const x of [0, 600, 1200]) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = "Actor"; name.style.fontSize = "14px"; node.append(name);
      node.getBoundingClientRect = () => ({ left: x, top: 100, width: 150, height: 60 }); root.append(node);
    }
    const caption = document.createElement("div"); caption.className = "dk-label";
    caption.getBoundingClientRect = () => ({ left: 60, top: 0, width: 220, height: 32 }); root.append(caption);
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: 60, y: -100, width: 690, height: 300 }); root.append(route);
    const legend = document.createElement("details"); legend.className = "console-flow-legend"; legend.open = true;
    legend.getBoundingClientRect = () => ({ left: 0, top: 0, right: 500, bottom: 64, width: 500, height: 64 });
    const parent = document.createElement("div"); parent.append(root, legend); document.body.append(parent);
    const initial = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => initial, setViewport: vi.fn((next) => { Object.assign(initial, next); return Promise.resolve(true); }) };
    expect(await compactSuppliedGraph(flow, root, { readable: true })).toBe(false);
    expect(root.dataset.fit).toBe("false");
    expect(initial.zoom * 14).toBeGreaterThanOrEqual(13);
    // Unlike the initial centered candidate, a valid placement must move the
    // caption past the actual 0..64 control and its 12px reservation.
    expect(initial.y).toBe(76);
    expect(initial.y).toBeGreaterThanOrEqual(64 + 12);
    expect(initial.y).toBeLessThan(64 + 12 + 12 * initial.zoom);
    parent.remove();
  });

test("a tall supplied route caption reserves the compass space instead of clipping at the bottom", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 1200 }, clientHeight: { value: 240 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    for (const [left, top, width, height, className] of [
      [100, 105, 180, 74, "react-flow__node"],
      [500, 105, 180, 74, "react-flow__node"],
      [900, 105, 180, 74, "react-flow__node"],
      [500, 175, 190, 68, "dk-label"],
      [100, 75, 190, 37, "dk-label"],
    ]) {
      const box = document.createElement("div"); box.className = className;
      box.getBoundingClientRect = () => ({ left, top, width, height }); root.append(box);
    }
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: 100, y: 50, width: 980, height: 115 }); root.append(route);
    const localViewport = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => localViewport, setViewport: vi.fn((next) => { Object.assign(localViewport, next); return Promise.resolve(true); }) };
    expect(await compactSuppliedGraph(flow, root)).toBe(true);
    const viewport = flow.setViewport.mock.calls[0][0];
    expect(243 * viewport.zoom + viewport.y).toBeLessThanOrEqual(240 - 28);
    root.remove();
  });

test("a short-canvas fallback contains the supplied graph at a bounded zoom without claiming a readable fit", async () => {
    const root = suppliedCanvas(40);
    const localViewport = { x: 0, y: 0, zoom: 1 };
    const flow = { getViewport: () => localViewport, setViewport: vi.fn((next) => { Object.assign(localViewport, next); return Promise.resolve(true); }) };
    expect(await compactSuppliedGraph(flow, root, { shrink: true })).toBe(false);
    expect(root.dataset.fit).toBe("false");
    expect(flow.setViewport).toHaveBeenCalledTimes(1);
    const viewport = flow.setViewport.mock.calls[0][0];
    expect(viewport.zoom, JSON.stringify(viewport)).toBeGreaterThanOrEqual(0.2);
    expect(viewport.zoom).toBeLessThan(0.85);
    for (const [x, y] of [[0, 0], [750, 60], [70, -90]]) {
      expect(x * viewport.zoom + viewport.x).toBeGreaterThanOrEqual(0);
      expect(x * viewport.zoom + viewport.x).toBeLessThanOrEqual(1700);
      expect(y * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(0);
      expect(y * viewport.zoom + viewport.y).toBeLessThanOrEqual(40);
    }
    root.remove();
  });

test("an unfitted supplied phone centres its contained actors, not oversized routes", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 305 }, clientHeight: { value: 296 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 305, height: 296 });
    const pane = document.createElement("div"); pane.className = "react-flow";
    Object.defineProperties(pane, { clientWidth: { value: 305 }, clientHeight: { value: 296 } });
    pane.getBoundingClientRect = () => ({ left: 0, top: 0, width: 305, height: 296 }); root.append(pane);
    const initial = { x: 0, y: 0, zoom: 1 };
    const boxes = [[0, 0], [155, 0], [0, 108], [155, 108]];
    for (const [x, y] of boxes) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      const name = document.createElement("span"); name.className = "tp-node__name"; name.style.fontSize = "13px"; name.textContent = "Actor"; node.append(name);
      node.getBoundingClientRect = () => ({ left: x * initial.zoom + initial.x, top: y * initial.zoom + initial.y, width: 140, height: 70 }); root.append(node);
    }
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: -10, y: 10, width: 320, height: 190 }); root.append(route);
    const flow = { getViewport: () => initial, setViewport: vi.fn((next) => { Object.assign(initial, next); return Promise.resolve(true); }) };
    expect(await compactSuppliedGraph(flow, root, { shrink: true })).toBe(false);
    expect(root.dataset.fit).toBe("false");
    expect(initial.x).toBe(5);
    for (const [x, y] of boxes) {
      expect(x + initial.x).toBeGreaterThanOrEqual(0);
      expect(x + 140 + initial.x).toBeLessThanOrEqual(305);
      expect(y + initial.y).toBeGreaterThanOrEqual(0);
      expect(y + 70 + initial.y).toBeLessThanOrEqual(296);
    }
    expect(initial.zoom).toBe(1);
    root.remove();
  });

test("a compact-phone shrink replaces the stale tall viewport without clipping actor text", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 530 }, clientHeight: { value: 240 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 530, height: 240 });
    const pane = document.createElement("div"); pane.className = "react-flow";
    Object.defineProperties(pane, { clientWidth: { value: 530 }, clientHeight: { value: 200 } });
    pane.getBoundingClientRect = () => ({ left: 0, top: 0, width: 530, height: 200 }); root.append(pane);
    const initial = { x: 110, y: 262.588, zoom: 1 };
    // Reflow has committed the actual two-column phone geometry. The measured
    // pane is 200px high; the stale 720px vertical centre must not survive it.
    const boxes = [[0, 0], [140, 0], [140, 108], [0, 108]];
    for (const [x, y] of boxes) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      const name = document.createElement("span"); name.className = "tp-node__name"; name.style.fontSize = "13px"; name.textContent = "Actor"; node.append(name);
      node.getBoundingClientRect = () => ({ left: x * initial.zoom + initial.x, top: y * initial.zoom + initial.y, width: 140, height: 70 }); root.append(node);
    }
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: 0, y: -100, width: 280, height: 308 }); root.append(route);
    const flow = { getViewport: () => initial, setViewport: vi.fn((next) => { Object.assign(initial, next); return Promise.resolve(true); }) };
    const result = await compactSuppliedGraph(flow, root, { shrink: true });
    expect(root.dataset.fit, JSON.stringify(initial)).toBe("false");
    for (const [x, y] of boxes) {
      expect(x + initial.x).toBeGreaterThanOrEqual(0);
      expect(x + 140 + initial.x).toBeLessThanOrEqual(530);
      expect(y + initial.y).toBeGreaterThanOrEqual(0);
      expect(y + 70 + initial.y).toBeLessThanOrEqual(200);
    }
    expect(initial.zoom).toBe(1);
    root.remove();
  });

test("a pannable supplied canvas applies the same overlay reservations before and after reflow", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 530 }, clientHeight: { value: 234 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 530, height: 200 });
    const pane = document.createElement("div"); pane.className = "react-flow";
    Object.defineProperties(pane, { clientWidth: { value: 530 }, clientHeight: { value: 200 } });
    pane.getBoundingClientRect = () => ({ left: 0, top: 0, width: 530, height: 200 }); root.append(pane);
    const initial = { x: 110, y: 262.588, zoom: 1 };
    const boxes = [[0, 0], [140, 0], [140, 108], [0, 108]];
    for (const [x, y] of boxes) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      const name = document.createElement("span"); name.className = "tp-node__name"; name.style.fontSize = "13px"; name.textContent = "Actor"; node.append(name);
      node.getBoundingClientRect = () => ({ left: x * initial.zoom + initial.x, top: y * initial.zoom + initial.y, width: 140, height: 70 }); root.append(node);
    }
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: 0, y: -100, width: 280, height: 308 }); root.append(route);
    const empty = document.createElement("p"); empty.className = "console-empty";
    empty.getBoundingClientRect = () => ({ left: 0, top: 162, right: 530, bottom: 200 });
    const parent = document.createElement("div"); parent.append(root, empty); document.body.append(parent);
    const write = async () => {
      const flow = { getViewport: () => initial, setViewport: vi.fn((next) => { Object.assign(initial, next); return Promise.resolve(true); }) };
      expect(await compactSuppliedGraph(flow, root, { shrink: true })).toBe(false);
      for (const [x, y] of boxes.slice(0, 2)) {
        expect(y + initial.y).toBeGreaterThanOrEqual(0);
        expect(y + 70 + initial.y).toBeLessThanOrEqual(150);
      }
      // There is no complete actor fit above this bottom caption. The pannable
      // window still starts with an unobstructed, readable first row.
    };
    await write();
    // Simulate the previous stale tall viewport after ordinary reflow has already
    // changed the actor geometry. An explicit Fit must use the same safe window.
    initial.x = 110; initial.y = 262.588;
    await write();
    expect(root.dataset.fit).toBe("false");
    parent.remove();
  });

test("Poppy's neutral parallel routes stay inside the phone's 280px cast", () => {
    const positions = { browser: { x: 0, y: 0 }, agent: { x: 140, y: 0 }, idp: { x: 0, y: 150 }, api: { x: 140, y: 150 } };
    const steps = [
      { n: "default-0", from: "browser", to: "agent" }, { n: "default-1", from: "agent", to: "browser" },
      { n: "default-2", from: "agent", to: "idp" }, { n: "default-5", from: "idp", to: "agent" },
      { n: "default-6", from: "agent", to: "api" },
    ];
    const options = { phone: true, poppyFlow: true, size: { width: 140, height: 70 } };
    const routes = routeArrows(steps, positions, options.size, options);
    expect(routes).toEqual([
      { s: "r", t: "l" }, { s: "b", t: "b", sag: 44 },
      { s: "l", t: "l", sag: 30 }, { s: "l", t: "l", sag: 40 },
      { s: "r", t: "r", sag: 30 },
    ]);
    for (const [from, to, sag] of [["agent", "idp", -30], ["agent", "api", 30]]) {
      const a = positions[from], b = positions[to], mid = a.y + 35;
      const extent = mid + Math.sign(a.y - b.y) * Math.abs(sag) * 0.65;
      expect(extent).toBeGreaterThan(0); expect(extent + 35).toBeLessThan(280);
    }
  });

test("Poppy's neutral phone content measures the drawn 140px corridors, including a left-hand Company", () => {
    const hops = [
      { n: "default-2", from: "agent", to: "idp" }, { n: "default-3", from: "browser", to: "idp" },
      { n: "default-4", from: "idp", to: "browser" }, { n: "default-5", from: "agent", to: "idp" }, { n: "default-6", from: "agent", to: "api" },
    ];
    const positions = { browser: { x: 0, y: 0 }, agent: { x: 140, y: 0 }, idp: { x: 0, y: 150 }, api: { x: 140, y: 150 } };
    const height = diagramContentHeight(positions, hops, [], false, true, true, { width: 140, height: 70 });
    expect(height).toBeGreaterThan(220); // two 70px/150px rows, corridors and canvas padding
    expect(height).toBeLessThanOrEqual(314);
    // Reflow retains Poppy's lower-row layout; an alternate lower-left Company
    // swaps its outward Company corridor, not the measured cast extent.
    for (const arrangement of [positions, { ...positions, idp: { x: 140, y: 150 }, api: { x: 0, y: 150 } }]) {
      expect(diagramContentHeight(arrangement, hops, [], false, true, true, { width: 140, height: 70 })).toBe(height);
      for (const [index, hop] of hops.entries()) {
        const route = routeArrows(hops.slice(0, index + 1), arrangement, { width: 140, height: 70 }, { phone: true, poppyFlow: true, size: { width: 140, height: 70 } }).at(-1);
        expect(Number.isFinite(route.sag) || route.s !== route.t, hop.n).toBe(true);
      }
    }
  });

test("a short adjacent supplied caption occupies the lane above its top arc", () => {
    expect(consoleLabelPoint({ x: 100, y: 0 }, { x: 200, y: 0 })).toEqual({ x: 150, y: -174 });
    expect(consoleLabelPoint({ x: 0, y: 0 }, { x: 240, y: 0 })).toBeUndefined(); // desktop uses measured placement
  });

test("Poppy's neutral phone return stays on the inward side; generic and desktop returns keep their detour", () => {
    const steps = [{ n: 1, kind: "default", from: "browser", to: "idp" }, { n: 2, kind: "default", from: "idp", to: "browser" }];
    const positions = { browser: { x: 0, y: 0 }, idp: { x: 0, y: 150 } };
    const options = { phone: true, poppyFlow: true, height: 70 };
    expect(routeArrows(steps, positions, { width: 128, height: 70 }, options).at(-1)).toEqual({ s: "r", t: "r", sag: 30 });
    expect(routeArrows(steps, positions, { width: 128, height: 70 }).at(-1)).toEqual({ s: "l", t: "l", sag: 44 });
    expect(routeArrows(steps, positions, { width: 128, height: 70 }, { phone: true }).at(-1)).toEqual({ s: "l", t: "l", sag: 44 });
  });

test("a supplied six-actor native desktop prefers contained readable actors to clipped full-size actors", async () => {
    rf.setViewport.mockClear();
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 1400 }, clientHeight: { value: 260 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1400, bottom: 260, width: 1400, height: 260 });
    const parent = document.createElement("div"); parent.append(root); document.body.append(parent);
    const initial = { x: 86, y: 95, zoom: 1 };
    const flow = { ...rf, getViewport: () => initial, setViewport: vi.fn((next) => { Object.assign(initial, next); return Promise.resolve(true); }) };
    for (let index = 0; index < 6; index += 1) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = "Actor"; name.style.fontSize = "14px"; node.append(name);
      node.getBoundingClientRect = () => ({ left: index * 240 * initial.zoom + initial.x, top: 95 * initial.zoom + initial.y, width: 240 * initial.zoom, height: 70 * initial.zoom }); root.append(node);
    }
    const computedStyle = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, ...args) => element?.classList?.contains("dk-label") ? { fontSize: "14px", getPropertyValue: () => "" } : computedStyle(element, ...args));
    for (let index = 0; index < 6; index += 1) {
      const label = document.createElement("span"); label.className = "dk-label"; label.textContent = `Step ${index + 1}`;
      label.getBoundingClientRect = () => ({ left: (index * 240 + 114) * initial.zoom + initial.x, top: 70 * initial.zoom + initial.y, width: 100 * initial.zoom, height: 22 * initial.zoom }); root.append(label);
    }
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path"); path.classList.add("react-flow__edge-path"); path.getBBox = () => ({ x: 0, y: -30, width: 1440, height: 500 }); root.append(path);
    expect(await compactSuppliedGraph(flow, root)).toBe(false); // the oversized vertical route remains pannable
    expect(root.dataset.fit).toBe("false");
    const fitted = flow.setViewport.mock.calls.at(-1)[0];
    expect(fitted.zoom).toBeLessThan(1);
    expect(fitted.zoom).toBeCloseTo(13 / 14); // compass margins stop at the ordinary-text floor; route is explicitly incomplete
    expect(fitted.zoom * 14).toBeGreaterThanOrEqual(13);
    for (let index = 0; index < 6; index += 1) {
      expect(index * 240 * fitted.zoom + fitted.x).toBeGreaterThanOrEqual(0);
      expect((index + 1) * 240 * fitted.zoom + fitted.x).toBeLessThanOrEqual(1400);
    }
    root.remove(); parent.remove();
  });

test("a supplied six-actor desktop contains its readable cast before captions exist", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 1400 }, clientHeight: { value: 260 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const parent = document.createElement("div"); parent.append(root); document.body.append(parent);
    const viewport = { x: 86, y: 95, zoom: 1 };
    const flow = { getViewport: () => viewport, setViewport: vi.fn((next) => { Object.assign(viewport, next); return Promise.resolve(true); }) };
    for (let index = 0; index < 6; index += 1) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = "Actor"; name.style.fontSize = "14px"; node.append(name);
      node.getBoundingClientRect = () => ({ left: index * 240 + viewport.x, top: 95 + viewport.y, width: 240 * viewport.zoom, height: 70 * viewport.zoom }); root.append(node);
    }
    expect(await compactSuppliedGraph(flow, root)).toBe(true);
    expect(root.dataset.fit).toBe("true");
    expect(viewport.zoom).toBeCloseTo(13 / 14); // empty ordinary actor text clamps at exactly 13px
    expect(viewport.zoom * 14).toBeGreaterThanOrEqual(13);
    for (let index = 0; index < 6; index += 1) {
      expect(index * 240 * viewport.zoom + viewport.x).toBeGreaterThanOrEqual(0);
      expect((index + 1) * 240 * viewport.zoom + viewport.x).toBeLessThanOrEqual(1400);
    }
    parent.remove();
  });

test("Poppy's phone content reserves its same-row reply and all three corridors", () => {
    const positions = { browser: { x: 0, y: 0 }, agent: { x: 140, y: 0 }, idp: { x: 0, y: 150 }, api: { x: 140, y: 150 } };
    const hops = [
      { n: "default-0", from: "browser", to: "agent" }, { n: "default-1", from: "agent", to: "browser" },
      { n: "default-2", from: "agent", to: "idp" }, { n: "default-5", from: "idp", to: "agent" },
      { n: "default-6", from: "agent", to: "api" },
    ];
    // The 44px reply reaches 35 + 44 = 79 above the lower row. The 40px
    // same-side corridor reaches 35 + 40 * 0.75 = 65 into the 150px gap;
    // neither exceeds the 220px cast. Horizontal corridor containment is
    // covered separately by the shared route fitter.
    expect(diagramContentHeight(positions, hops, [], false, true, true, { width: 140, height: 70 })).toBe(293);
  });

test("diagramContentHeight reserves a measured multi-line grouped caption on either side of its cast", () => {
    const points = { client: { x: 0, y: 0 }, server: { x: 240, y: 0 } };
    // The browser places this top corridor's centre at graph y=-81: a 67px
    // caption reaches to -114.5. Actors end at 80, so 80+114.5+36 rounds to 231.
    expect(diagramContentHeight(points, [], [], false, false, false, undefined, { top: -114.5, bottom: -47.5 })).toBe(231);
    expect(diagramContentHeight(points, [], [], false, false, false, undefined, { top: 66.5, bottom: 133.5 })).toBe(170);
    expect(diagramContentHeight(points, [], [], false, false, false, undefined, 0)).toBe(160);
  });

test("a native six-actor desktop fallback contains and uncovers the readable cast", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 1514 }, clientHeight: { value: 120 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const nodes = Array.from({ length: 6 }, (_, index) => ({ x: index * 240, y: 0, width: 150, height: 70 }));
    for (const box of nodes) {
      const node = document.createElement("span"); node.className = "react-flow__node";
      const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = "Actor"; node.append(name);
      node.getBoundingClientRect = () => ({ left: box.x, top: box.y, width: box.width, height: box.height }); root.append(node);
    }
    for (const x of [115, 310, 365, 835]) {
      const label = document.createElement("span"); label.className = "dk-label"; label.textContent = "Route";
      label.getBoundingClientRect = () => ({ left: x, top: -60, width: 70, height: 22 }); root.append(label);
    }
    for (const [left, top, width, height] of [[1364, 14, 134, 32], [20, 20, 122, 0]]) {
      const control = document.createElement("div"); control.className = "tp-reset-panel";
      control.getBoundingClientRect = () => ({ left, top, width, height }); root.append(control);
    }
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = vi.fn(() => ({ x: 120, y: -120, width: 1200, height: 235 })); root.append(route);
    const localViewport = { x: 0, y: 0, zoom: 1 };
    const flow = { ...rf, getViewport: () => localViewport, setViewport: vi.fn((next) => { Object.assign(localViewport, next); return Promise.resolve(true); }) };
    // Its captions use jsdom's empty default font: an empty font list must not
    // impose a mystery 13 / NaN zoom floor. The written actor names remain 14px.
    for (const label of root.querySelectorAll(".dk-label")) label.style.fontSize = "16px";
    const resetReservation = root.querySelector(".tp-reset-panel").getBoundingClientRect();
    expect(resetReservation.width).toBeGreaterThan(0);
    expect(resetReservation.height).toBeGreaterThan(0);
    // The oversized route rules out a complete fit; retain the native actor window.
    expect(await fitConsoleRoutes(flow, root, { expectedPaths: 1 }), JSON.stringify(localViewport)).toBe(false);
    const viewport = flow.setViewport.mock.calls.at(-1)[0];
    expect(viewport.zoom).toBe(1);
    for (const box of nodes) {
      const actor = { left: box.x + viewport.x, top: box.y + viewport.y, right: box.x + box.width + viewport.x, bottom: box.y + box.height + viewport.y };
      expect(actor.left).toBeGreaterThanOrEqual(0);
      expect(actor.right).toBeLessThanOrEqual(1514);
      expect(actor.top).toBeGreaterThanOrEqual(0);
      expect(actor.bottom).toBeLessThanOrEqual(120);
      for (const [left, top, width, height] of [[1364, 14, 134, 32]]) {
        expect(actor.left < left + width && actor.right > left && actor.top < top + height && actor.bottom > top).toBe(false);
      }
    }
    root.remove();
  });

test("an unfittable tall compact cast can pan below the guide without clipping a readable actor under it", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 560 }, clientHeight: { value: 180 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const initial = { x: 0, y: 0, zoom: 1 };
    const flow = { ...rf, getViewport: () => initial, setViewport: vi.fn((next) => { Object.assign(initial, next); return Promise.resolve(true); }) };
    for (const [id, position] of Object.entries(compactConsoleLayout(["browser", "agent", "idp", "api", "gateway", "mcp"], true))) {
      const node = document.createElement("div"); node.className = "react-flow__node"; node.dataset.actor = id;
      const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = id; name.style.fontSize = "14px"; node.append(name);
      node.getBoundingClientRect = () => ({ left: position.x, top: position.y, width: 240, height: 70 }); root.append(node);
    }
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: -500, y: -500, width: 1500, height: 1500 }); root.append(route);
    const renderer = document.createElement("div"); renderer.className = "react-flow"; root.append(renderer);
    Object.defineProperties(renderer, { clientWidth: { value: 560 }, clientHeight: { value: 180 } });
    renderer.getBoundingClientRect = () => ({ left: 0, top: 0, right: 560, bottom: 180 });
    const guide = document.createElement("div"); guide.className = "console-flow-legend";
    guide.getBoundingClientRect = () => ({ left: 0, top: 0, right: 560, bottom: 40, width: 560, height: 40 }); root.append(guide);
    const routeLabel = document.createElement("div"); routeLabel.className = "dk-label"; routeLabel.textContent = "Ask"; routeLabel.style.fontSize = "13px";
    routeLabel.getBoundingClientRect = () => ({ left: 0, top: -18, width: 80, height: 18 }); root.append(routeLabel);
    expect(await fitConsoleRoutes(flow, root, { expectedPaths: 1, minZoom: 0.742, maxZoom: 1, controlOutside: false })).toBe(false);
    const viewport = flow.setViewport.mock.calls.at(-1)[0];
    expect(viewport.y).toBeGreaterThanOrEqual(40);
    for (const [row, column] of [[0, 0], [0, 1], [1, 1], [1, 0], [2, 0], [2, 1]]) {
      const top = row * 88 * viewport.zoom + viewport.y;
      const bottom = top + 70 * viewport.zoom;
      expect(top >= 40 || bottom <= 0, `row ${row}, column ${column} must not hide behind the guide`).toBe(true);
    }
    root.remove();
  });

test("the header-label fallback cannot bypass an actor's 13px font floor", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 560 }, clientHeight: { value: 180 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const flow = { ...rf, getViewport: () => ({ x: 0, y: 0, zoom: 1 }), setViewport: vi.fn(() => Promise.resolve(true)) };
    const node = document.createElement("div"); node.className = "react-flow__node";
    const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = "Actor"; name.style.fontSize = "12px"; node.append(name);
    node.getBoundingClientRect = () => ({ left: 0, top: 0, width: 240, height: 70 }); root.append(node);
    const label = document.createElement("div"); label.className = "dk-label"; label.textContent = "Route";
    label.getBoundingClientRect = () => ({ left: 0, top: -24, width: 80, height: 24 }); root.append(label);
    const guide = document.createElement("div"); guide.className = "console-flow-legend";
    guide.getBoundingClientRect = () => ({ left: 0, top: 0, width: 560, height: 40 }); root.append(guide);
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: -500, y: -500, width: 1500, height: 1500 }); root.append(route);
    expect(await fitConsoleRoutes(flow, root, { expectedPaths: 1 })).toBe(false);
    expect(flow.setViewport.mock.calls.at(-1)[0].zoom * 12).toBeGreaterThanOrEqual(13);
    root.remove();
  });

test("a top-label fallback never prefers its overlapping actor candidate", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 560 }, clientHeight: { value: 180 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const flow = { ...rf, getViewport: () => ({ x: 0, y: 0, zoom: 1 }), setViewport: vi.fn(() => Promise.resolve(true)) };
    for (const x of [0, 120]) {
      const node = document.createElement("div"); node.className = "react-flow__node";
      const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = "Actor"; node.append(name);
      node.getBoundingClientRect = () => ({ left: x, top: 0, width: 240, height: 70 }); root.append(node);
    }
    const label = document.createElement("div"); label.className = "dk-label"; label.textContent = "Route"; label.style.fontSize = "13px";
    label.getBoundingClientRect = () => ({ left: 0, top: -24, width: 80, height: 24 }); root.append(label);
    const guide = document.createElement("div"); guide.className = "console-flow-legend";
    guide.getBoundingClientRect = () => ({ left: 0, top: 0, width: 560, height: 40 }); root.append(guide);
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = () => ({ x: -500, y: -500, width: 1500, height: 1500 }); root.append(route);
    expect(await fitConsoleRoutes(flow, root, { expectedPaths: 1 })).toBe(false);
    const viewport = flow.setViewport.mock.calls.at(-1)[0];
    // Uniform panning cannot separate these supplied actors. The invalid header
    // candidate must not be returned as the preferred readable fallback.
    expect(viewport).not.toEqual({ x: 100, y: 67, zoom: 1 });
    expect(viewport.zoom).toBe(1);
    root.remove();
  });

test("a native fit never succeeds with sub-13px actor text", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 400 }, clientHeight: { value: 160 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const node = document.createElement("div"); node.className = "react-flow__node";
    node.getBoundingClientRect = () => ({ left: 0, top: 0, width: 120, height: 56 });
    const name = document.createElement("span"); name.className = "tp-node__name"; name.textContent = "Actor"; name.style.fontSize = "14px"; node.append(name); root.append(node);
    const route = document.createElementNS("http://www.w3.org/2000/svg", "path"); route.classList.add("react-flow__edge-path");
    route.getBBox = vi.fn(() => ({ x: -500, y: -500, width: 1000, height: 500 })); root.append(route);
    expect(await fitConsoleRoutes(rf, root, { expectedPaths: 1, minZoom: 0.2 })).toBe(false);
    expect(rf.setViewport.mock.calls.at(-1)[0].zoom).toBeGreaterThanOrEqual(13 / 14);
    root.remove();
  });

test("a self-only agent reply refusal retains its actor and its refused state", () => {
    const self = { n: 1, kind: "agent-reply", from: "agent", to: "agent", title: "The answer is refused", verdict: "deny" };
    fixture({ run: fixtureRun({ hops: [self], shown: [self] }) });
    expect(screen.getByTestId("console-refusal")).toHaveTextContent("Refused at agent");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent(/agent:[^:]+:deny:[^,]*:refused/);
  });

test("Sequence's root SVG paints its complete measured labels without disabling horizontal scrolling or shrinking text", () => {
    const css = readFileSync(join(process.cwd(), "src/agent-run/agent-run.css"), "utf8");
    expect(css).toMatch(/\.evcol__panel\[data-view="sequence"\] \.sq-svg \{ overflow: visible; \}/);
    expect(css).not.toMatch(/\.sq-svg\[data-zoom="fit"\]\s*\{[^}]*min-width:\s*0/);
    expect(css).not.toMatch(/\.sq-svg\[data-zoom="fit"\]\s*\{[^}]*max-width:\s*none/);
    expect(css).not.toMatch(/\[data-view="sequence"\] \.sq-scroll \{[^}]*overflow:\s*visible/);
    const evidence = readFileSync(join(process.cwd(), "src/evidence/evidence.css"), "utf8");
    expect(evidence).toMatch(/\.sq-scroll \{ overflow-x: auto;/);
    expect(evidence).toMatch(/\.sq-al \{ fill: var\(--text\); font: 600 max\(/);
  });

test("a supplied phone graph's evidence caption sits below its controls instead of over the actors", () => {
    const phoneRules = readFileSync(join(process.cwd(), "src/agent-run/console.css"), "utf8");
    expect(phoneRules).toMatch(/\.console-diagram__canvas\[data-empty="true"\]:not\(\[data-compact-idle="true"\]\) \{ margin-bottom: 86px; \}/);
    expect(phoneRules).toMatch(/\.console-diagram__canvas\[data-empty="true"\]:not\(\[data-compact-idle="true"\]\) > \.console-empty \{ top: calc\(100% \+ 32px\); right: 0; bottom: auto; left: 0; \}/);
    expect(phoneRules).toMatch(/:not\(\[data-compact-idle="true"\]\):has\(\.console-flow-legend\[open\]\) \{ margin-bottom: 198px; \}/);
  });
});

test("typing with no picked request preserves the controlled draft", async () => {
  function Host() {
    const [draft, setDraft] = useState("");
    return <ConsoleViews labId="/no-picked-request/" prompts={prompts} graph={{ nodes: [], edges: [] }}
      agent={<AgentColumn agent={{ name: "Agent" }} composer={{ kind: "chat", value: draft, onChange: setDraft, multiLine: true, onSubmit: vi.fn(), running: false }} />}
      layoutProps={{ evidence: <aside>Evidence</aside> }} run={{ hops: [], shown: [], mode: "mock" }} />;
  }
  render(<Host />);
  const input = await screen.findByTestId("composer-input");
  fireEvent.input(input, { target: { value: "Write this request" } });
  await vi.waitFor(() => expect(input.value).toBe("Write this request"));
});
