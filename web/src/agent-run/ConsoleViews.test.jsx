// Console first (criterion 29, docs/specs/2026-12-07-console-first-standard.md), written before ConsoleViews.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import ConsoleViews, { nextConsoleStep, startConsoleViewOf } from "./ConsoleViews";
import { AgentSlot } from "./ConsumerViews";
import AgentColumn from "./AgentColumn";
import AgentRunLayout from "./AgentRunLayout";
import { fitConsoleRoutes, topologyForConsole, ConsoleRouteFit } from "./TopologyView";
import { tokensOf } from "./tokenChain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// Canonical runs at the shared root; an installed consumer runs from its own web root.
const cssRoot = process.cwd().endsWith("/web") ? process.cwd() : join(process.cwd(), "web");

const viewport = vi.hoisted(() => ({ x: 0, y: 0, zoom: 1 }));
const rf = vi.hoisted(() => ({ fitView: vi.fn(() => Promise.resolve(true)), setViewport: vi.fn((next) => { Object.assign(viewport, next); return Promise.resolve(true); }), getViewport: () => viewport, getNodes: () => [], remeasure: vi.fn() }));
const flowMoveStart = vi.hoisted(() => ({ current: null }));
const media = vi.hoisted(() => ({ compact: false, phone: false, reduced: true, short: false }));

vi.mock("@xyflow/react", async (importOriginal) => {
  const actual = await importOriginal();
  const React = await import("react");
  const provider = ({ children }) => <div>{children}</div>;
  return {
    Background: () => null, BackgroundVariant: { Dots: "dots" }, Controls: () => <span data-testid="inherited-zoom-controls" />, getBezierPath: actual.getBezierPath, getViewportForBounds: actual.getViewportForBounds,
    Handle: () => null, MarkerType: { ArrowClosed: "arrow" }, Panel: ({ children }) => <div>{children}</div>, Position: { Top: "top", Bottom: "bottom", Left: "left", Right: "right" },
    BaseEdge: () => null, getStraightPath: () => ["M 0 0 L 1 1", 0, 0, 1, 1],
    ReactFlow: ({ nodes = [], edges = [], nodeTypes, children, onMoveStart }) => { flowMoveStart.current = onMoveStart; return <div data-testid="console-topology-mock" onPointerDown={(event) => onMoveStart?.(event)}><div><svg>{children}</svg></div><span data-testid="console-nodes">{nodes.map((n) => `${n.id}:${n.position.x},${n.position.y}:${n.data?.state || "seen"}:${n.data?.refused ? "refused" : ""}`).join(",")}</span><span data-testid="console-edges">{edges.map((e) => `${e.id}:${e.sourceHandle}>${e.targetHandle}:${e.data?.sag || 0}`).join(",")}</span>{nodes.map((n) => { const Node = nodeTypes[n.type]; return <div key={n.id}><Node data={n.data} /></div>; })}</div>; },
    ReactFlowProvider: provider, useNodesInitialized: () => true, useNodesState: (initial) => [initial, vi.fn(), vi.fn()], useReactFlow: () => rf, useUpdateNodeInternals: () => rf.remeasure,
  };
});
vi.mock("../diagram-kit/DiagramKit.jsx", () => ({
  ArrowNoLabel: () => null, EdgeLabels: ({ items, onSelect }) => <>{items.map((item) => <div key={item.id} data-testid={`dk-label-${item.id}`} data-state={item.dim ? "pending" : "complete"} onClick={() => onSelect(item)}>{item.text}</div>)}</>, FitOpen: ({ fitView }) => <button type="button" data-testid="passport-close-fit" onClick={() => fitView({ padding: 0.12, maxZoom: 1 })}>Close passport fit</button>,
  Passport: ({ p }) => <pre data-testid="node-passport">{JSON.stringify(p)}</pre>, PassportActions: { Provider: ({ children }) => children },
}));
vi.mock("../diagram-kit/diagramKit.js", async (importOriginal) => ({ ...await importOriginal(), DETOUR_SAG: 44, sidePoint: () => ({ x: 0, y: 0 }) }));
vi.mock("./FlowView", () => ({ useContainerFit: () => ({ current: null }) }));
vi.mock("./FlowControls", () => ({ useMediaQuery: (query) => query.includes("max-height") ? media.short : query.includes("600px") ? media.phone : query.includes("max-width") ? media.compact : media.reduced }));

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
const classicSite = { nav: [], hero: { title: "Unused", blurb: "Not rendered by ConsoleViews." }, cards: [] };
const Json = ({ value, label }) => <pre aria-label={label}>{JSON.stringify(value)}</pre>;
function Agent({ turns, surface = "" }) {
  // The real AgentColumn is tested elsewhere. This stable sentinel proves ConsoleViews never moves it between React trees.
  return <section className={surface} data-testid="one-agent"><input aria-label="Persistent draft" defaultValue="" /><ol>{turns.map((t) => <li key={t.id}>{t.you}: {t.text}</li>)}</ol></section>;
}
const turns = [{ id: "one", you: "Where is my order?", text: "A long answer. ".repeat(30) }];
function fixture(overrides = {}) {
  const onAsk = vi.fn();
  const stepForward = vi.fn();
  const onSelect = vi.fn();
  const props = {
    labId: "/console-test/", prompts, busy: false, onAsk,
    agent: <Agent turns={turns} />, shellBar: { brand: { mark: "CT", name: "Console test" } },
    layoutProps: { onStartOver: vi.fn(), evidence: <aside data-testid="details-evidence">Evidence</aside> }, details: (slot) => <main data-testid="unchanged-details">Unchanged details{slot}</main>,
    classic: { site: classicSite },
    run: { hops, shown: hops, live: { shown: hops, done: true, playing: false, stepForward }, selected: null, onSelect, onClose: vi.fn(), JsonView: Json, mode: "mock", runKey: "run-one" },
    ...overrides,
  };
  return { ...props, onAsk, stepForward, onSelect, result: render(<ConsoleViews {...props} />) };
}
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); media.compact = false; media.phone = false; media.reduced = true; media.short = false; flowMoveStart.current = null;
  Object.assign(viewport, { x: 0, y: 0, zoom: 1 });
  rf.fitView.mockClear(); rf.setViewport.mockReset(); rf.setViewport.mockImplementation((next) => { Object.assign(viewport, next); return Promise.resolve(true); }); rf.remeasure.mockClear(); rf.getNodes = () => []; rf.getViewport = () => viewport;
  window.history.replaceState(null, "", "/console-test/");
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("29.1-29.3: one persistent agent, Console default, one shell", () => {
  test("one lab-owned ShellBar and its navigation survive both views", () => {
    fixture();
    const shell = screen.getByTestId("shell-bar");
    expect(screen.getByText("Console test")).toBeInTheDocument();
    expect(screen.getAllByTestId("shell-bar")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(screen.getByTestId("shell-bar")).toBe(shell);
    expect(screen.getByTestId("unchanged-details")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(screen.getByRole("region", { name: "Chat" })).toBeInTheDocument();
  });

  test("Console opens first, query overrides it, and the last view is remembered per lab", () => {
    expect(startConsoleViewOf("/console-test/", undefined, "")).toBe("console");
    expect(startConsoleViewOf("/console-test/", undefined, "?details=1")).toBe("details");
    expect(startConsoleViewOf("/console-test/", undefined, "?story=1")).toBe("console");
    expect(startConsoleViewOf("/console-test/", undefined, "?story=0")).toBe("console");
    for (const search of ["?classic=1", "?full=1", "?consumer=1"]) expect(startConsoleViewOf("/console-test/", undefined, search)).toBe("classic");
    expect(startConsoleViewOf("/console-test/", undefined, "?site=1")).toBe("console");
    sessionStorage.setItem("agentRun.console:/console-test/", "details");
    expect(startConsoleViewOf("/other-lab/", undefined, "")).toBe("console");
    expect(startConsoleViewOf("/console-test/", undefined, "")).toBe("details");
    expect(startConsoleViewOf("/console-test/", "classic", "")).toBe("details");
    sessionStorage.removeItem("agentRun.console:/console-test/");
    expect(startConsoleViewOf("/console-test/", "classic", "")).toBe("classic");
    expect(startConsoleViewOf("/console-test/", "legacy", "")).toBe("console");
    sessionStorage.setItem("agentRun.console:/console-test/", "classic");
    expect(startConsoleViewOf("/console-test/", undefined, "")).toBe("classic");
  });

  test("Show details and back preserve the agent and draft; only Details offers the outer Story control", () => {
    const f = fixture({ shellBar: {
      brand: { mark: "CT", name: "Console test" },
      demoStory: { value: "demo", onChange: vi.fn() },
    } });
    const draft = screen.getByLabelText("Persistent draft");
    fireEvent.change(draft, { target: { value: "keep this unfinished draft" } });
    expect(document.querySelector('[data-testid="shell-bar"')).toBeTruthy();
    expect(screen.getByRole("button", { name: "Classic view" })).toBeInTheDocument();
    expect(screen.getByTestId("story-toggle-demo")).toBeInTheDocument(); // lab-owned Story remains in this one ShellBar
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
    expect(() => fixture({ details: invalid })).toThrow(/must wrap <AgentSlot/);
  });

  test("a saved Details width cannot constrain Console Chat at desktop widths", () => {
    // The sized Details selector has three classes, an attribute and two :not()s. Console must outrank it,
    // including its flex basis; width alone would leave the saved basis constraining the grid item.
    const consoleCss = readFileSync(join(cssRoot, "src/agent-run/console.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, " ");
    const sized = ".console-view .work[data-agent-sized] .agentcol:not(.agentcol--floating):not(.agentcol--window)";
    expect(consoleCss).toContain(`${sized} { flex: 1 1 auto; width: 100%; max-width: 100%;`);
  });

  test("the reserved fourth track is a gap and seven tracks fit the grid's inner content box", () => {
    const css = readFileSync(join(cssRoot, "src/agent-run/console.css"), "utf8");
    // React emits an empty attribute for the desktop tracks and omits it in compact mode.
    expect(css).toContain(".console-grid[data-seven-tracks=\"\"] > .console-trace { grid-column: 5; }");
    expect(css).toContain(".console-grid[data-seven-tracks=\"\"] > .console-tokens { grid-column: 7; }");
    expect(css).toContain(".console-grid > .console-chat, .console-grid > .console-trace, .console-grid > .console-tokens { border-left: 1px solid var(--console-border); }");
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    fixture();
    const grid = document.querySelector(".console-grid");
    expect(grid.style.gridTemplateColumns).toBe("260px 12px minmax(300px, 0.8fr) 12px minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)");
    expect(grid.querySelectorAll(":scope > section")).toHaveLength(4);
    expect(grid.querySelectorAll(":scope > .console-resize")).toHaveLength(2);
    expect(document.querySelector(".console-resize-spacer")).toBeNull();
  });

  test("extra width goes primarily to Chat instead of the evidence minimums", () => {
    const css = readFileSync(join(cssRoot, "src/agent-run/console.css"), "utf8");
    expect(css.match(/\.console-view \{[\s\S]*?max-width: ([^;]+);/)?.[1]).toBe("calc(1600px + 32px)");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get() { return this.classList.contains("console-grid") ? 2100 : 0; } });
    fixture();
    expect(document.querySelector(".console-grid").style.gridTemplateColumns)
      .toBe("260px 12px minmax(300px, 0.8fr) 12px minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)");
  });

  test("Chat-only agent overrides never follow its shared host into Details, the phone sheet or outer Story", async () => {
    fixture();
    const host = await waitFor(() => {
      const attached = document.querySelector("[data-flow]");
      expect(attached).not.toBeNull();
      return attached;
    });
    expect(host).toHaveAttribute("data-flow", "console");
    expect(host).toHaveClass("console-agent");
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(host).toHaveAttribute("data-flow", "details");
    const css = readFileSync(join(cssRoot, "src/agent-run/console.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, " ");
    const selectors = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1].split(",").map((s) => s.trim()));
    const compact = selectors.filter((s) => s.includes('.console-agent'));
    expect(compact.length).toBeGreaterThan(30);
    expect(compact.every((s) => s.startsWith(".console-agent") || s.startsWith(".console-view .console-agent"))).toBe(true); // includes phone-sheet detach and outer Story
    expect(css).toContain('.console-agent, .console-agent--standard { display: contents; }');
    expect(css).not.toMatch(/\.console-agent--standard\s+\.[a-z]/);
  });

  test("System dark uses the explicit Dark palette, including nested Chat and evidence", () => {
    const css = readFileSync(join(cssRoot, "src/agent-run/console.css"), "utf8");
    const declarations = (selector) => {
      const rule = css.match(new RegExp(`${selector} \\{([^}]+)\\}`));
      expect(rule, `missing ${selector}`).toBeTruthy();
      return rule[1].replace(/\s+/g, " ").trim();
    };
    // Nothing outside the Console changes: System only follows the OS, Light always opts out, Dark always opts in.
    expect(declarations('\\.console-view\\[data-tone="dark"\\]')).toContain("color-scheme: dark");
    // Pale actor cards and luminous Console text must never mix in System dark.
    expect(declarations('\\.console-view\\[data-tone="dark"\\] \\.console-diagram \\.tp-node\\[data-console="true"\\]'))
      .toContain("--console-actor-fill: #1b3450");
    // Pop-outs live beside the Console so they must read the shell palette, not inherit .console-view aliases.
    const modalPalette = css.match(/\/\* The modal is a sibling[\s\S]*?\.console-modal \{([^}]+)\}/)?.[1].replace(/\s+/g, " ").trim();
    expect(modalPalette).toContain('--console-card: var(--surface)');
    expect(modalPalette).toContain('--console-text: var(--text)');
    expect(css).not.toContain('--console-text: initial');
  });

  test("Console removes Start over and fold controls but Details retains the same persistent agent and recovery controls", () => {
    fixture({ agent: <AgentColumn agent={{ name: "Recovery agent" }} composer={{ kind: "chat", onSubmit: vi.fn() }} /> });
    // jsdom has no ancestor layout or visibility inheritance; read the Console-scoped declaration explicitly.
    const css = readFileSync(join(cssRoot, "src/agent-run/console.css"), "utf8");
    expect(css).toMatch(/\.console-agent \.agentcol__tools, \.console-agent \.agentcol__startover, \.console-agent \.agentcol__controls \{ display: none; \}/);
    expect(screen.getByTestId("start-over")).toMatchObject({ className: "agentcol__startover" });
    expect(screen.getByTestId("agent-status")).toBeInTheDocument();
    expect(screen.getByTestId("agent-column")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(screen.getByTestId("start-over")).toBeVisible();
    const fold = screen.getByRole("button", { name: "Fold the agent" });
    expect(fold).toBeVisible();
    fireEvent.click(fold);
    const restore = screen.getByRole("button", { name: /Show the agent — Recovery agent/ });
    expect(restore).toBeVisible();
    fireEvent.click(restore);
    expect(screen.getByTestId("agent-column")).toBeVisible();
  });
});

// ConsumerViews' tab memory and Story are not a dependency of ConsoleViews. Keep the topology fit
// adapter and independent component tests covered by the other shared suites.
describe("lab-supplied Console teaching", () => {
  test("a concise header, opt-in API guide and run-backed trace subtitles teach without changing evidence", () => {
    fixture({ intro: {
      title: "Poppy · Your personal agent", summary: "Your agent makes a signed request for you.",
      steps: [{ label: "You ask", text: "Tell Poppy what you need." }, { label: "Poppy calls", text: "The Company receives a signed request." }],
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
  test("the teaching layer is optional and cannot affect prompt sends or Step", () => {
    const f = fixture();
    expect(screen.getByRole("heading", { name: "Agent Console" })).toBeTruthy();
    expect(document.querySelector(".console-api-guide")).toBeNull();
    fireEvent.click(screen.getByTestId("console-prompt-order"));
    expect(f.onAsk).toHaveBeenCalledOnce();
  });
});

describe("Console flow, details and adjustable working widths", () => {
  test("Console geometry carries only real hops; visibility and refusal follow revealed records", () => {
    fixture();
    const topology = topologyForConsole(hops, [hops[0]]);
    expect(topology.edges.map((edge) => [edge.id, edge.revealed])).toEqual([["h1", true], ["h2", false]]);
    fireEvent.click(screen.getByText("How to read this request flow"));
    expect(screen.getByText("Not yet revealed")).toBeInTheDocument(); // disclosed future geometry, without an invented outcome
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("browser:");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("agent:");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("idp:480,0:deny:refused");
    expect(screen.getAllByRole("button", { name: "Fit View" })).toHaveLength(1);
  });

  test("a supplied graph keeps its own actor and position in the request-flow diagram", () => {
    fixture({ graph: { nodes: [{ id: "browser", label: "The visitor's browser", x: 33, y: 44 }], edges: [{ source: "browser", target: "agent", id: "h1" }] } });
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("browser:33,44");
  });

  test("an empty run never draws fabricated actors or request routes", () => {
    fixture({ run: { hops: [], shown: [], live: { shown: [], done: true, playing: false }, JsonView: Json, mode: "mock" } });
    expect(screen.getByTestId("console-empty-run")).toBeInTheDocument();
    expect(screen.queryByTestId("console-topology-mock")).toBeNull();
  });

  test("the diagram uses its canonical desktop and compact starting heights and remains manually resizable", () => {
    fixture();
    expect(screen.getByRole("separator", { name: "Diagram height" })).toHaveAttribute("aria-valuenow", "240");
    media.compact = true;
    fixture();
    expect(screen.getAllByRole("separator", { name: "Diagram height" })[1]).toHaveAttribute("aria-valuenow", "200");
  });

  test("an unchanged initial measurement still applies the first desktop template", () => {
    // Deliberately below the desktop threshold: the initializer alone must not accidentally pass this regression.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1180 : 0; });
    let notify;
    vi.stubGlobal("ResizeObserver", class { constructor(callback) { notify = callback; } observe() {} disconnect() {} });
    fixture();
    const grid = document.querySelector(".console-grid");
    expect(grid).toHaveAttribute("data-seven-tracks");
    expect(grid.style.gridTemplateColumns).toBe("260px 12px minmax(300px, 0.8fr) 12px minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)");
    // The original symptom must exist before and after an identical size notification.
    act(() => { notify([]); });
    expect(grid).toHaveAttribute("data-seven-tracks");
    expect(grid.style.gridTemplateColumns).toBe("260px 12px minmax(300px, 0.8fr) 12px minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)");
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

  test("a narrower compact row keeps its panels and both splitters active", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1068 : 0; });
    fixture();
    expect(document.querySelector(".console-grid")).toHaveAttribute("data-seven-tracks");
    expect(document.querySelector(".console-grid").style.gridTemplateColumns).toBe("260px 12px minmax(300px, 0.8fr) 12px minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)");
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

  test("a saved Activity/Token split and a legacy split both survive a remount", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 2000 : 0; });
    localStorage.setItem("agentRun.console-widths:/console-test/", JSON.stringify({ chat: 520, share: 63 }));
    const f = fixture();
    fireEvent.keyDown(screen.getByRole("separator", { name: "Resize Agent activity and Token chain" }), { key: "ArrowRight" });
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).share).toBe(68);
    f.result.unmount();
    localStorage.setItem("agentRun.console-widths:/console-test/", JSON.stringify({ chat: 500, trace: 360, tokens: 240 }));
    fixture();
    expect(screen.getByRole("separator", { name: "Resize Agent activity and Token chain" })).toHaveAttribute("aria-valuenow", "60");
  });

  test("collapse controls point at the panel body they disclose", () => {
    fixture();
    const toggle = screen.getByRole("button", { name: "Collapse Agent activity" });
    expect(document.getElementById(toggle.getAttribute("aria-controls"))).toHaveClass("console-panel-body");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Expand Agent activity" })).toHaveAttribute("aria-expanded", "false");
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

  test("an explicit overall pass keeps an expected denied hop truthful without declaring the run refused", () => {
    fixture({ run: { hops, shown: hops, live: { shown: hops, done: true, playing: false }, decision: { outcome: "PERMIT" }, JsonView: Json, mode: "mock" } });
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Overall run: Complete");
    expect(screen.getByTestId("console-progress-status")).toHaveAttribute("data-outcome", "PERMIT");
    expect(screen.getByTestId("console-refusal")).toHaveAttribute("data-expected", "true");
    expect(screen.getByTestId("console-refusal")).toHaveTextContent("One recorded step was refused as expected");
    expect(screen.getByTestId("console-trace-2")).toHaveAttribute("data-verdict", "deny");
  });

  test.each([
    [{ outcome: "DENY" }, "refused", "Overall run: Refused"],
    [{ outcome: "FAILED" }, "failed", "Overall run: Failed"],
  ])("an explicit overall failure wins over a later passing hop: %s", (decision, state, label) => {
    const successful = [{ ...hops[0], verdict: "ok" }];
    fixture({ run: { hops: successful, shown: successful, live: { shown: successful, done: true, playing: false }, decision, JsonView: Json, mode: "mock" } });
    expect(screen.getByTestId("console-progress-status")).toHaveAttribute("data-state", state);
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent(label);
    expect(screen.getByTestId("console-progress-status")).not.toHaveTextContent("Overall run: Complete");
  });

  test("running and held overall states remain distinct from completion and refusal", () => {
    const running = fixture({ run: { hops: [hops[0]], shown: [hops[0]], live: { shown: [hops[0]], done: false, playing: true }, decision: null } });
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Overall run: In progress");
    running.result.unmount();
    const held = [{ ...hops[0], verdict: "held" }];
    fixture({ run: { hops: held, shown: held, live: { shown: held, done: false, playing: false, held: true }, decision: null } });
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Overall run: Waiting for approval");
    expect(screen.getByTestId("console-progress-status")).toHaveAttribute("data-state", "held");
  });

  test("repeated supplied operations group their routes without losing labels, actors or trace steps", () => {
    const repeated = Array.from({ length: 18 }, (_, i) => ({ n: i + 1, kind: i % 2 ? "response" : "request", from: i % 2 ? "server" : "client", to: i % 2 ? "client" : "server", verdict: "ok", title: i % 2 ? "Tool result" : "Tool call" }));
    fixture({ graph: { nodes: [{ id: "client", label: "Local client" }, { id: "server", label: "Teaching server" }], edges: repeated.map((hop) => ({ source: hop.from, target: hop.to, label: hop.title })) }, run: { hops: repeated, shown: repeated, live: { shown: repeated, done: true, playing: false }, decision: { outcome: "PERMIT" } } });
    expect(screen.getByTestId("console-edges").textContent.split(",").filter(Boolean)).toHaveLength(2);
    expect(screen.getByTestId("dk-label-hdefault-0")).toHaveTextContent("Tool call · 9 calls · steps 1, 3, 5, 7, 9, 11, 13, 15, 17");
    expect(screen.getByTestId("dk-label-hdefault-1")).toHaveTextContent("Tool result · 9 responses · steps 2, 4, 6, 8, 10, 12, 14, 16, 18");
    expect(screen.getByRole("button", { name: "Teaching server: show details" })).toBeInTheDocument();
    expect(screen.getByTestId("console-trace-18")).toBeInTheDocument();
  });

  test("supplied phone graph retains its authored positions and routes in the mocked canvas", () => {
    media.compact = true;
    const calls = [{ n: 1, from: "app", to: "issuer", title: "Metadata" }, { n: 2, from: "issuer", to: "app", title: "Expected refusal" }];
    fixture({ graph: { nodes: [{ id: "app", label: "Client", x: 0, y: 200 }, { id: "issuer", label: "Teaching server", x: 520, y: 0 }], edges: calls.map((hop) => ({ id: `h${hop.n}`, source: hop.from, target: hop.to, label: hop.title })) }, run: { hops: calls, shown: calls, live: { shown: calls, done: true, playing: false } } });
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("app:0,200");
    expect(screen.getByTestId("console-nodes")).toHaveTextContent("issuer:520,0");
    expect(screen.getByTestId("console-edges")).toHaveTextContent("h1:");
    expect(screen.getByTestId("console-edges")).toHaveTextContent("h2:");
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

  test("progress distinguishes a completed run from a refused one without inventing a hop", () => {
    const successful = [{ ...hops[0], verdict: "ok" }];
    const f = fixture({ run: { hops: successful, shown: successful, live: { shown: successful, done: true, playing: false }, JsonView: Json, mode: "mock" } });
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Run complete · 1 of 1 steps · Complete");
    f.result.unmount();
    fixture();
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Run stopped at step 2 of 2 · Refused");
    f.result.unmount();
    cleanup();
    const failed = [{ ...hops[1], verdict: "error" }];
    fixture({ run: { hops: failed, shown: failed, live: { shown: failed, done: true, playing: false }, JsonView: Json, mode: "mock" } });
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Run stopped at step 1 of 1 · Failed");
    expect(screen.getByTestId("console-progress-status")).not.toHaveTextContent("Refused");
  });

  test.each([
    ["error", "Failed"], ["deny", "Refused"],
  ])("progress reports a %s result even when the last returned step passed", (verdict, label) => {
    const returned = [
      { ...hops[0], verdict: "ok" },
      { ...hops[1], verdict, title: "One returned assertion stopped succeeding" },
      { ...hops[0], n: 3, verdict: "ok", title: "A later assertion passed" },
    ];
    fixture({ run: { hops: returned, shown: returned, live: { shown: returned, done: true, playing: false }, JsonView: Json, mode: "mock" } });
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent(`Run stopped at step 2 of 3 · ${label}`);
    expect(screen.getByTestId("console-progress-status")).not.toHaveTextContent("Complete");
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

  test("Console and Details retain Show each step and the same conversation host", () => {
    const f = fixture({ agent: <AgentColumn agent={{ name: "Named agent" }} composer={{ kind: "chat", onSubmit: vi.fn() }} /> });
    const agent = screen.getByTestId("agent-column");
    expect(screen.getByRole("switch", { name: "Show each step" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(screen.getByRole("switch", { name: "Show each step" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "Show each step" }));
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(screen.getByTestId("agent-column")).toBe(agent);
    expect(screen.getByRole("switch", { name: "Show each step" })).toBeInTheDocument();
    expect(f.onAsk).not.toHaveBeenCalled();
  });

  test("Chat and the shared evidence splitter resize from the keyboard; Preset prompts does not", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    const f = fixture();
    // Seven tracks remain, but A2A's pattern has one control between the two evidence panels.
    await waitFor(() => expect(document.querySelector(".console-grid").style.gridTemplateColumns).toBe("260px 12px minmax(300px, 0.8fr) 12px minmax(220px, 1.2fr) 12px minmax(220px, 0.8fr)"));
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
    expect(evidence).toHaveAttribute("aria-valuenow", evidence.getAttribute("aria-valuemin"));
    fireEvent.keyDown(evidence, { key: "End" });
    expect(evidence).toHaveAttribute("aria-valuenow", evidence.getAttribute("aria-valuemax"));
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
      return element.classList.contains("console-grid") ? new Proxy(styles, { get: (target, property) => property === "gridTemplateColumns" ? "260px 12px 580px 12px 260px 12px 260px" : Reflect.get(target, property, target) }) : styles;
    });
    const f = fixture();
    const splitter = screen.getByRole("separator", { name: "Resize Agent activity and Token chain" });
    splitter.setPointerCapture = vi.fn();
    fireEvent(splitter, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100 }));
    // A2A listens on the window: a captured drag keeps working after it leaves the handle.
    fireEvent(window, new MouseEvent("pointermove", { bubbles: true, clientX: 152 }));
    fireEvent.pointerUp(window);
    expect(splitter).toHaveAttribute("aria-valuenow", "60");
    expect(splitter).toHaveAttribute("aria-valuetext", "60% Agent activity, 40% Token chain");
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).share).toBe(60);
    fireEvent(splitter, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100 }));
    fireEvent(window, new MouseEvent("pointermove", { bubbles: true, clientX: 108 }));
    fireEvent.pointerUp(window);
    expect(splitter).toHaveAttribute("aria-valuenow", "51.54");
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).share).toBe(51.54);
    fireEvent.doubleClick(splitter);
    expect(splitter).toHaveAttribute("aria-valuenow", "60");
    expect(f.onAsk).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("the diagram resizes vertically and evidence panels collapse without remounting Chat", () => {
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
    expect(height).toHaveAttribute("aria-valuenow", "120");
    expect(screen.getByTestId("console-diagram-canvas")).toHaveStyle({ height: "120px" });
    expect(height).toHaveAttribute("aria-valuemin", "120");
    fireEvent.keyDown(height, { key: "ArrowUp" });
    expect(height).toHaveAttribute("aria-valuenow", "120");
    height.setPointerCapture = vi.fn();
    fireEvent(height, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientY: 500 }));
    fireEvent(window, new MouseEvent("pointermove", { bubbles: true, clientY: 640 }));
    fireEvent.pointerUp(window, { clientY: 640 });
    expect(height).toHaveAttribute("aria-valuenow", "260");
    expect(screen.getByTestId("console-diagram-canvas").style.height).toBe("260px");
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

  test("an unsaved elastic Chat starts each keyboard step at the rendered track, including at the maximum", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    const realComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, ...args) => {
      const styles = realComputedStyle(element, ...args);
      return element.classList.contains("console-grid") ? new Proxy(styles, { get: (target, property) => property === "gridTemplateColumns" ? "260px 12px 664px 12px 220px 12px 220px" : Reflect.get(target, property, target) }) : styles;
    });
    const f = fixture();
    const chat = screen.getByRole("separator", { name: "Resize Chat and Agent activity" });
    expect(chat).toHaveAttribute("aria-valuenow", "664"); // At this width the 60% track clamps to the evidence minimums.
    fireEvent.keyDown(chat, { key: "ArrowLeft" });
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).chat).toBe(640);
    expect(chat).toHaveAttribute("aria-valuenow", "640");
    fireEvent.doubleClick(chat);
    fireEvent.keyDown(chat, { key: "End" });
    expect(chat).toHaveAttribute("aria-valuenow", "664");
    // End still expands a narrower elastic Chat to its maximum.
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).chat).toBe(664);
    expect(f.onAsk).not.toHaveBeenCalled();
  });

  test("an unsaved elastic Chat starts its drag at the rendered track, not its maximum", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    const realComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, ...args) => {
      const styles = realComputedStyle(element, ...args);
      return element.classList.contains("console-grid") ? new Proxy(styles, { get: (target, property) => property === "gridTemplateColumns" ? "260px 12px 580px 12px 510px 12px 510px" : Reflect.get(target, property, target) }) : styles;
    });
    const f = fixture();
    const chat = screen.getByRole("separator", { name: "Resize Chat and Agent activity" });
    expect(chat).toHaveAttribute("aria-valuenow", "580");
    expect(chat).toHaveAttribute("aria-valuemax", "664");
    chat.setPointerCapture = vi.fn();
    fireEvent(chat, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100 }));
    fireEvent(window, new MouseEvent("pointermove", { bubbles: true, clientX: 160 }));
    fireEvent.pointerUp(window);
    expect(JSON.parse(localStorage.getItem("agentRun.console-widths:/console-test/")).chat).toBe(640);
    expect(chat).toHaveAttribute("aria-valuenow", "640");
    expect(f.onAsk).not.toHaveBeenCalled();
  });
});

describe("29.4-29.7: run-backed diagram, prompts, trace, tokens and Step", () => {
  test("a narrow diagram uses its compact React Flow layout with revealed step labels", () => {
    media.compact = true;
    const fourActors = hops.map((hop, n) => ({ ...hop, n: n + 1, kind: "prompt", verdict: "ok" })).concat([
      { n: 3, from: "idp", to: "browser", kind: "par", verdict: "ok", title: "Return" },
      { n: 4, from: "browser", to: "api", kind: "poppy-session-call", verdict: "ok", title: "Call" },
    ]);
    fixture({ run: { hops: fourActors, shown: fourActors, live: { shown: fourActors, done: true, playing: false }, JsonView: Json, mode: "mock" } });
    expect(screen.getByTestId("topology-canvas")).toHaveAttribute("data-compact");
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

  test("future step routes are dim and not labelled; the refuser and its exact policy reason are named", () => {
    const g = topologyForConsole(hops, [hops[0]]);
    expect(g.edges.map((e) => e.id)).toEqual(["h1", "h2"]);
    expect(g.edges[0].revealed).toBe(true);
    expect(g.edges[1].revealed).toBe(false);
    const f = fixture();
    expect(screen.getByTestId("console-refusal").textContent).toContain("Order access policy");
    expect(screen.getByTestId("console-refusal").textContent).toContain("audience not allowed");
    expect(screen.getByTestId("console-nodes").textContent).toMatch(/idp:\d+,\d+:deny:refused/);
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
    await waitFor(() => expect(rf.setViewport).toHaveBeenCalled());
    expect(await pending).toBe(true);
    const viewport = rf.setViewport.mock.calls[0][0];
    expect(-135 * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(0);
    // Standalone geometry has no owning canvas transaction; that owner alone exposes data-fit.
    expect(root.dataset.fit).toBeUndefined();
  });

  test("a phone's minimum zoom keeps painted actor boxes and labels inside its own canvas", async () => {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 400 }, clientHeight: { value: 360 } });
    root.getBoundingClientRect = () => ({ left: 0, top: 0 });
    const initial = { x: 40, y: -20, zoom: 1 };
    const flow = { ...rf, getViewport: () => initial, setViewport: vi.fn((next) => { Object.assign(initial, next); return Promise.resolve(true); }) };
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
    const initial = { x: 32, y: 122, zoom: 1 };
    const flow = { ...rf, getViewport: () => initial, setViewport: vi.fn((next) => { Object.assign(initial, next); return Promise.resolve(true); }) };
    expect(await fitConsoleRoutes(flow, root, { expectedPaths: 1, minZoom: 1 })).toBe(true);
    const viewport = flow.setViewport.mock.calls.at(-1)[0];
    // The fractional graph retains its full 1:1 text and symmetric margin.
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
    const localViewport = { x: 0, y: 0, zoom: 1 };
    const setViewport = vi.fn((next) => { Object.assign(localViewport, next); return Promise.resolve(true); });
    const fitted = await fitConsoleRoutes({ getViewport: () => localViewport, setViewport,
      getNodes: () => [0, 1, 2, 3].map((x) => ({ position: { x: x * 240, y: 103 }, measured: { width: 150, height: 44 } })),
    }, root, { expectedPaths: 1 });
    expect(fitted).toBe(false);
    await waitFor(() => expect(setViewport).toHaveBeenCalledOnce());
    const viewport = setViewport.mock.calls[0][0];
    expect(route.getBBox).toHaveBeenCalled();
    expect(-35 - 13).toBeLessThan(0);
    // The over-wide route is pannable at readable scale, not illegibly shrunk
    // and misreported as fully contained. Its vertical detour remains contained.
    expect(viewport.zoom).toBeGreaterThanOrEqual(0.85);
    for (const y of [-35, 190]) expect(y * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(-0.01);
    for (const y of [-35, 190]) expect(y * viewport.zoom + viewport.y).toBeLessThanOrEqual(250.01);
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
    expect(f.onAsk).toHaveBeenCalledWith("Try a custom request");
  });

  test("Activity and Active tokens resize vertically, retain separate heights and collapse safely", () => {
    const f = fixture();
    const grid = document.querySelector(".console-grid");
    const trace = screen.getByRole("separator", { name: "Resize Agent activity height" });
    const tokens = screen.getByRole("separator", { name: "Resize Active Tokens height" });
    expect(trace).toHaveAttribute("aria-valuenow", "420");
    fireEvent.keyDown(trace, { key: "ArrowDown" });
    expect(trace).toHaveAttribute("aria-valuenow", "460");
    expect(grid.style.getPropertyValue("--console-row-height")).toBe("460px");
    expect(screen.getByRole("region", { name: "Agent activity" }).style.getPropertyValue("--console-panel-height")).toBe("460px");
    expect(screen.getByRole("region", { name: "Active Tokens" }).style.getPropertyValue("--console-panel-height")).toBe("420px");
    expect(localStorage.getItem("agentRun.console-height:/console-test/:Agent activity")).toBe("460");
    fireEvent.keyDown(tokens, { key: "End" });
    expect(tokens).toHaveAttribute("aria-valuenow", "900");
    expect(grid.style.getPropertyValue("--console-row-height")).toBe("900px");
    fireEvent.keyDown(tokens, { key: "Home" });
    expect(tokens).toHaveAttribute("aria-valuenow", "200");
    expect(grid.style.getPropertyValue("--console-row-height")).toBe("460px");
    trace.setPointerCapture = vi.fn();
    fireEvent(trace, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientY: 100 }));
    fireEvent(window, new MouseEvent("pointermove", { bubbles: true, clientY: 180 }));
    fireEvent.pointerUp(window);
    expect(trace).toHaveAttribute("aria-valuenow", "540");
    fireEvent.click(screen.getByRole("button", { name: "Collapse Agent activity" }));
    expect(trace).toHaveAttribute("aria-disabled", "true");
    fireEvent.keyDown(trace, { key: "ArrowDown" });
    expect(trace).toHaveAttribute("aria-valuenow", "540");
    expect(screen.getByTestId("one-agent")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Collapse Active Tokens" }));
    expect(grid.style.getPropertyValue("--console-row-height")).toBe("44px");
    expect(screen.getByRole("button", { name: "Expand Agent activity" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand Active Tokens" })).toBeInTheDocument();
    expect(f.onAsk).not.toHaveBeenCalled();
  });

  test("small or collapsed evidence preserves the usable Chat workspace", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function () { return this.classList.contains("console-grid") ? 1400 : 0; });
    localStorage.setItem("agentRun.console-height:/console-test/:Agent activity", "200");
    localStorage.setItem("agentRun.console-height:/console-test/:Active Tokens", "200");
    fixture();
    const grid = document.querySelector(".console-grid");
    expect(grid.style.getPropertyValue("--console-row-height")).toBe("200px");
    expect(grid.style.getPropertyValue("--console-workspace-height")).toBe("340px");
    fireEvent.click(screen.getByRole("button", { name: "Collapse Agent activity" }));
    fireEvent.click(screen.getByRole("button", { name: "Collapse Active Tokens" }));
    expect(grid.style.getPropertyValue("--console-workspace-height")).toBe("340px");
    expect(screen.getByLabelText("Persistent draft")).toBeInTheDocument();
  });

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
    expect(f.onAsk).toHaveBeenCalledWith("Where is my order?");
    expect(readFileSync(join(cssRoot, "src/agent-run/console.css"), "utf8")).toContain('.console-prompt[aria-pressed="true"]');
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
    const f = fixture({ run: fixtureRun({ shown: [hops[0]], live: { shown: [hops[0]], done: false, playing: false, held: true, stepForward: vi.fn() } }) });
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
    expect(f.onAsk).toHaveBeenCalledWith("Use the lab's own prompt");
  });

  test("uncategorized prompts never merge with a supplied Other prompts category", () => {
    fixture({ prompts: [prompts[0], { ...prompts[2], category: "Other prompts" }, { id: "uncategorized", text: "An uncategorized prompt" }] });
    const panel = screen.getByRole("region", { name: "Preset prompts" });
    expect(within(panel).getByRole("group", { name: "Prompts" })).toBeTruthy();
    expect(within(panel).getAllByRole("option").map((el) => el.textContent)).toEqual(["Your order", "Other prompts"]);
    expect(within(panel).getByRole("button", { name: "An uncategorized prompt" })).toBeTruthy();
    expect(within(panel).getAllByRole("button")).toHaveLength(2);
  });

  test("only lab-supplied prompt categories appear, and choosing one calls the real onAsk", () => {
    const f = fixture();
    const panel = screen.getByRole("region", { name: "Preset prompts" });
    expect(within(panel).getByLabelText("Category")).toHaveValue("Your order");
    expect(within(panel).getAllByRole("button")).toHaveLength(2);
    fireEvent.change(within(panel).getByLabelText("Category"), { target: { value: "Stopping cases" } });
    expect(within(panel).getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByText("Try next")).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: prompts[2].text }));
    expect(f.onAsk).toHaveBeenCalledWith(prompts[2].text);
    // Busy is a lock supplied by the lab, not a second submit/cursor engine.
    f.result.rerender(<ConsoleViews {...f} busy />);
    fireEvent.click(within(panel).getByRole("button", { name: prompts[2].text }));
    expect(f.onAsk).toHaveBeenCalledTimes(1);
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

  test("Step advances the supplied reveal exactly once and never calls the send handler", () => {
    expect(nextConsoleStep({ hops, live: { done: false, playing: false, paused: true, index: 0, shown: [hops[0]], stepForward: () => {} } })).toBe(true);
    expect(nextConsoleStep({ hops: [...hops, { ...hops[0], n: 3, verdict: "skip" }, { ...hops[1], n: 4, verdict: "ok" }], live: { done: false, playing: false, shown: [...hops, { n: 3, verdict: "skip" }], stepForward: () => {} } })).toBe(true);
    // A paused adapter may hide some of the hook's entries, but its revealed cursor must describe that same partial view.
    expect(nextConsoleStep({ hops: [...hops, { ...hops[0], n: 3 }], live: { done: false, playing: false, revealed: 1, shown: [hops[0]], stepForward: () => {} } })).toBe(true);
    expect(nextConsoleStep({ hops, live: { done: false, playing: false, revealed: 2, shown: [hops[0]], stepForward: () => {} } })).toBe(false);
    expect(nextConsoleStep({ hops, live: { done: true, playing: false, shown: hops, stepForward: () => {} } })).toBe(false);
    expect(nextConsoleStep({ hops, live: { done: false, playing: false, held: true, shown: [hops[0]], stepForward: () => {} } })).toBe(false);
    const f = fixture({ run: { ...fixtureRun(), live: { shown: [hops[0]], done: false, playing: false, paused: true, index: 0, stepForward: vi.fn() } } });
    fireEvent.click(screen.getByRole("button", { name: "Step" }));
    expect(f.run.live.stepForward).toHaveBeenCalledTimes(1);
    expect(f.onAsk).not.toHaveBeenCalled();
  });
});

describe("empty, error and narrow-view contracts", () => {
  test("an empty run supplies no invented trace, token, diagram or Step action", () => {
    fixture({ run: fixtureRun({ hops: [], shown: [] }), prompts: [] });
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
function fixtureRun(overrides = {}) {
  return { hops, shown: hops, live: { shown: hops, done: true, playing: false, stepForward: vi.fn() }, selected: null, onSelect: vi.fn(), onClose: vi.fn(), JsonView: Json, mode: "mock", runKey: "run-one", ...overrides };
}
