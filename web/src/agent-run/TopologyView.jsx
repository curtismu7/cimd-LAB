import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Background, BackgroundVariant, BaseEdge, Controls, getStraightPath, getViewportForBounds, Handle, MarkerType, Panel, Position, ReactFlow, ReactFlowProvider, useNodesInitialized, useNodesState, useReactFlow, useUpdateNodeInternals } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ArrowNoLabel, EdgeLabels, FitOpen, Passport, PassportActions } from "../diagram-kit/DiagramKit.jsx";
import { DETOUR_SAG, arrowPath, boxPassport, sidePoint } from "../diagram-kit/diagramKit.js";
import "../diagram-kit/diagram-kit.css";
import { actorOf, actorsIn, laneOf, laneStroke, ranReal, stepStroke } from "../evidence/lanes";
import { useContainerFit } from "./FlowView";
import { useMediaQuery } from "./FlowControls";

// The Topology view of the evidence column: who talks to whom, drawn with the shared diagram-kit (arrow labels that never overlap,
// click a box to expand it in place). It is drawn from the run's own hops, so it can never show a box or an arrow the run did not
// have; every arrow carries its hop number, fills in as hops are revealed, and clicking a label selects that hop everywhere.
// A lab that has a diagram-studio document for the flow passes it as `graph` ({ nodes:[{id,label,group,x?,y?}], edges }) (rule 17).
const HANDLES = [["t", Position.Top], ["b", Position.Bottom], ["l", Position.Left], ["r", Position.Right]];
const nodeTypes = { box: Box };
const ConsoleArrow = (props) => props.data?.straight
  ? <BaseEdge {...props} path={getStraightPath(props)[0]} />
  : <ArrowNoLabel {...props} />;
const edgeTypes = { arrow: ConsoleArrow };
// The wheel scrolls the PAGE over a diagram (owner, 2026-12-06): zoom with a trackpad pinch, Cmd/Ctrl + wheel or the +/- buttons.
const FIT = { padding: 0.06, maxZoom: 1 }; // never zoom a box past its own size

export function Box({ data, type: nodeType = "topology" }) {
  // The box's NAME is a real button (Tab, then Enter or Space opens its details); the details are its sibling, not its child.
  return (
    <div className={`${nodeType === "flow" ? "fnode" : "tp-node"}${data.passport ? " dk-open" : ""}${data.main ? " tp-node--main" : ""}`} data-on={data.on ? "true" : "false"} data-state={data.state} data-lane={data.laneName} data-console={data.console || undefined} data-role={data.sub || undefined} data-console-width={data.width || undefined} style={{ "--lane": data.lane, ...(data.width ? { "--console-actor-width": `${data.width}px` } : {}) }} data-testid={`tp-node-${data.id}`}>
      {HANDLES.map(([k, pos]) => (
        <span key={k}>
          <Handle id={`s-${k}`} type="source" position={pos} className="tp-handle" />
          <Handle id={`t-${k}`} type="target" position={pos} className="tp-handle" />
        </span>
      ))}
      <button type="button" className="tp-node__name" aria-expanded={!!data.passport} aria-label={`${data.label}: show details`} title={data.explanation} onClick={(e) => { e.stopPropagation(); data.toggle?.(); }}>{data.label}</button>
      {(nodeType === "flow" || data.console) && <span className={nodeType === "flow" ? "fnode__sub" : "tp-node__sub"}>{data.sub}</span>}
      {data.passport && <Passport p={data.passport} JsonView={data.JsonView} />}
    </div>
  );
}

export const sides = (a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? ["r", "l"] : ["l", "r"]) : (dy > 0 ? ["b", "t"] : ["t", "b"]);
};

// A reply along the same pair of boxes in the opposite direction leaves from the other side of the box and its label is nudged the other way.
const isReply = (steps, i) => steps.slice(0, i).some((o) => o.from === steps[i].to && o.to === steps[i].from);
const hasReply = (steps, i) => steps.slice(i + 1).some((o) => o.from === steps[i].to && o.to === steps[i].from);

// Every arrow visible and distinct (mock v2 acceptance, 2026-12-06: ELK put four boxes in one row, so an arrow between non-neighbours ran
// straight behind the middle box and on top of its neighbours' arrows). A straight arrow is kept only when the line between the two boxes
// crosses no other box and no arrow already went that way; otherwise it detours: over the row (top to top) for a call, under it (bottom to
// bottom) for a reply, or beside a column (right, or left for a reply). Each detour over the same pair of boxes on the same side goes
// further out than the last, and a longer one further than a shorter one, so no two lie on top of each other. Routes are read from the
// boxes' live positions, so they follow a drag, the ELK layout and Reset positions.
const crosses = (a, b, c, size) => {
  const [ax, ay, bx, by] = [a.x + size.width / 2, a.y + size.height / 2, b.x + size.width / 2, b.y + size.height / 2];
  for (let k = 1; k < 24; k += 1) {
    const x = ax + ((bx - ax) * k) / 24, y = ay + ((by - ay) * k) / 24;
    if (x > c.x + 4 && x < c.x + size.width - 4 && y > c.y + 4 && y < c.y + size.height - 4) return true;
  }
  return false;
};
// Console request corridors, not additional evidence records. Three or more operations
// on one directed route share an arrow; its caption lists only revealed operations.
export function groupConsoleRoutes(hops) {
  const groups = new Map();
  const unique = hops.map((hop, i) => ({ h: hop, i })).filter(({ h }) => h.from !== h.to && h.verdict !== "skip");
  for (const { h } of unique) {
    const key = `${h.from}>${h.to}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(h);
  }
  return unique.flatMap((entry) => {
    const members = groups.get(`${entry.h.from}>${entry.h.to}`);
    if (members.length < 3) return [entry];
    if (members[0] !== entry.h) return [];
    return [{ ...entry, groupHops: members }];
  });
}

export function routeArrows(steps, pos, size = { width: 190, height: 56 }) {
  const straight = new Set();
  const detours = new Map();
  return steps.map((h, i) => {
    const a = pos[h.from], b = pos[h.to];
    if (!a || !b) return { s: "r", t: "l" };
    const [s, t] = sides(a, b);
    const across = s === "l" || s === "r";
    // a reply answers an earlier call between the same boxes; a step that repeats an earlier call in the same direction is a call again
    const reply = isReply(steps, i) && !steps.slice(0, i).some((o) => o.from === h.from && o.to === h.to);
    const blocked = Object.entries(pos).some(([id, c]) => id !== h.from && id !== h.to && c && crosses(a, b, c, size));
    const key = `${h.from}>${h.to}`;
    if (!reply && !blocked && !straight.has(key)) { straight.add(key); return { s, t }; }
    const side = across ? (reply ? "b" : "t") : (reply ? "l" : "r");
    const pair = `${[h.from, h.to].sort().join("|")}|${side}`;
    const k = detours.get(pair) || 0;
    detours.set(pair, k + 1);
    const span = Math.hypot(b.x - a.x, b.y - a.y);
    // a neighbour's reply keeps the 44 px dip; every box skipped and every earlier detour on that side takes it further out
    return { s: side, t: side, sag: Math.round(DETOUR_SAG + Math.max(0, span - 400) * 0.2 + k * 30) };
  });
}

// ELK layered auto-layout (criterion 26): boxes placed left to right in the order the run reaches them, arrows routed to cross as little as
// possible. The snake below is the first paint (and the fallback if ELK fails or is slow); a supplied graph's own x/y always win.
// ELK (elkjs 0.12.2, EPL-2.0, 1.65 MB) loads only when Topology is first drawn: a lazy import, so it is a separate chunk, never in a lab's
// entry bundle. Its layout is applied only if it lands before the first arrow is drawn and before any box is dragged; otherwise the snake
// stays for this run and the layout (kept here, per cast) is used from the next run of the same cast, or on Reset positions.
// A failed chunk load is not cached (a network blip or a stale chunk after a redeploy): the next cast tries again.
let elkReady = null;
const loadElk = () => (elkReady ||= import("elkjs/lib/elk.bundled.js").then((m) => new m.default()).catch((e) => { elkReady = null; throw e; }));
const LAYOUTS = new Map();
export const clearLayoutCache = () => LAYOUTS.clear();
const BOX = { width: 190, height: 56 };
const pairsOf = (edges) => [...new Map(edges.map((e) => [`${e.source}>${e.target}`, e])).values()];
async function elkLayout(nodes, edges) {
  const elk = await loadElk();
  const pairs = pairsOf(edges);
  const g = await elk.layout({
    id: "root",
    layoutOptions: { "elk.algorithm": "layered", "elk.direction": "RIGHT", "elk.layered.spacing.nodeNodeBetweenLayers": "150", "elk.spacing.nodeNode": "70", "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP", "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF", "elk.layered.cycleBreaking.strategy": "DEPTH_FIRST" },
    children: nodes.map((n) => ({ id: n.id, ...BOX })),
    edges: pairs.map((e, i) => ({ id: `e${i}`, sources: [e.source], targets: [e.target] })),
  });
  return Object.fromEntries(g.children.map((c) => [c.id, { x: c.x, y: c.y }]));
}

// Console cards remain readable at the fixed phone scale; ordinary Evidence uses BOX above.
const CONSOLE_ACTOR = Object.freeze({ width: 240, height: 70 });
const CONSOLE_MAX_ZOOM = 1.25;
const readableFonts = (root, zoom) => ![...root.querySelectorAll(".react-flow__node .tp-node__name, .react-flow__node .tp-node__sub, .dk-label")]
  .filter((text) => text.textContent.trim())
  .map((text) => Number.parseFloat(getComputedStyle(text).fontSize)).filter(Number.isFinite)
  .some((font) => font * zoom < 13 - 0.00001);
const actorBounds = (box, candidate) => ({ left: box.x * candidate.zoom + candidate.x, right: (box.x + box.width) * candidate.zoom + candidate.x, top: box.y * candidate.zoom + candidate.y, bottom: (box.y + box.height) * candidate.zoom + candidate.y });
const actorsOverlap = (a, b, candidate) => {
  const one = actorBounds(a, candidate), two = actorBounds(b, candidate);
  return one.left < two.right && one.right > two.left && one.top < two.bottom && one.bottom > two.top;
};
const collidingActors = (actors, candidate) => actors.some((actor, index) => actors.slice(index + 1).some((other) => actorsOverlap(actor, other, candidate)));
// Snake layout: the cast in order of first appearance, left to right, then the next row right to left, so neighbours in the chain stay neighbours.
function layout(cast, columns = null, compactWidth = null, phone = false, pitch = 240) {
  // A narrow Console gets two readable actors per row, not a desktop-wide graph shrunk to tiny text.
  const cols = columns || (cast.length <= 4 ? cast.length : Math.ceil(cast.length / 2));
  const compact = columns === 2;
  const phoneGrid = columns === 3 && phone;
  // Non-phone compact actors are the same 240px width as desktop actors. Keep
  // their centres at least one card apart; phone keeps its established grid.
  const xpitch = phoneGrid ? 100 : compact && phone && compactWidth ? Math.min(170, Math.max(133, compactWidth - 150)) : compact && phone ? 170 : pitch;
  return Object.fromEntries(cast.map((id, i) => { const row = Math.floor(i / cols), c = i % cols; return [id, { x: (row % 2 ? cols - 1 - c : c) * xpitch, y: row * (phoneGrid || (compact && phone) ? 96 : 88) }]; }));
}

// The Console follows the owner-approved request-flow reference: spacious actor cards, secondary actors below,
// and run-derived operation labels. The existing run remains the only source of actors and routes.
// Diagram captions are deliberately short enough to read at a phone fit; Trace and Details retain h.title.
export const diagramCaption = (hop, allowHopLabel = false) => ({ prompt: "Ask", "poppy-discovery": "Discover", par: "Push", "redirect-sign-in": "Sign in", "code-exchange": "Token", "poppy-session-call": "Signed call", "agent-reply": "Answer" }[hop.kind] || (allowHopLabel && hop.label) || hop.title);
const POPPY_LABELS = { browser: "You", agent: "Personal agent", api: "Company API" };
const POPPY_ROLES = { browser: "Your browser", agent: "Poppy · your agent", api: "Company resource server", idp: "Sign-in & tokens" };
const consoleActorLabel = (id, real, supplied = false, poppyFlow = false) => !supplied ? (poppyFlow ? POPPY_LABELS[id] ?? actorOf(id, real).label : ["browser", "idp"].includes(id) ? actorOf(id, real).label : undefined) : undefined;
// Generic Console actors describe the shared registry, not one lab's names; a supplied graph keeps its own labels.
const consoleActorRole = (id, poppyFlow = false) => (poppyFlow ? POPPY_ROLES[id] || "Run actor" : { browser: "Your browser", idp: "Sign-in & tokens" }[id] || actorOf(id).role);

export function compactConsoleLayout(cast, compact = false, phone = false, poppyFlow = false, compactWidth = null, shortHopLabels = false) {
  if (!compact && !poppyFlow && (cast.length === 5 || cast.length === 6)) {
    // The approved six-actor reference stays on one row. Larger supplied casts
    // use the balanced layout rather than growing beyond a readable canvas.
    return layout(cast, cast.length, compactWidth, phone, 240);
  }
  // Poppy: personal agent between the person and Company; the identity provider is a secondary actor below.
  // On a phone it shares the lower row with Company, leaving the signing-in corridor unobstructed.
  // Other actor counts use the neutral balanced layout rather than pretending they implement Poppy.
  const poppy = poppyFlow && cast.length === 4 && ["browser", "agent", "idp", "api"].every((id) => cast.includes(id));
  if (!poppy) return layout(cast, compact ? (phone && (cast.length === 5 || cast.length === 6) ? 3 : 2) : cast.length > 4 ? Math.ceil(cast.length / 2) : null, compactWidth, phone, compact && !phone ? 320 : 240);
  // Only the phone's narrower cards use 140px centres; the 240px non-phone
  // cards need at least their full width between centres.
  const x = phone ? 140 : 240;
  if (compact) return { browser: { x: 0, y: 0 }, agent: { x, y: 0 }, idp: { x: 0, y: 150 }, api: { x, y: 150 } };
  return { browser: { x: 0, y: 0 }, agent: { x: 300, y: 0 }, idp: { x: 225, y: 170 }, api: { x: 600, y: 0 } };
}

// Only revealed records can add a state to the legend. Geometry for an unrevealed future hop says nothing about its outcome.
export function consoleLegend(hops) {
  const out = [{ id: "pending", label: "Not yet revealed" }];
  if (hops.length) out.push({ id: "complete", label: "Revealed / completed" });
  if (hops.some((hop) => ["held", "obligation"].includes(hop.verdict))) out.push({ id: "held", label: "Approval / waiting" });
  if (hops.some((hop) => ["deny", "error"].includes(hop.verdict))) out.push({ id: "refused", label: "Refused" });
  return out;
}

// A phone has room for its seven short captions between the actors. Keep each hop's label
// in a clear graph-space corridor; the arrows themselves still use their own SVG geometry.
export const PHONE_LABELS = {
  prompt: { x: 130, y: -24 },
  "poppy-discovery": { x: 286, y: 74 },
  par: { x: 120, y: 118 },
  "redirect-sign-in": { x: 28, y: 84 },
  "code-exchange": { x: 28, y: 118 },
  "poppy-session-call": { x: 294, y: 104 },
  "agent-reply": { x: 130, y: -58 },
};

// Only a unique known Poppy hop gets a reserved corridor. A repeated operation or supplied graph
// uses the kit's measured collision avoidance rather than forcing captions onto actors or each other.
export function phoneLabelAt(hop, steps, supplied = false, poppyFlow = false) {
  return poppyFlow && !supplied && steps.filter((step) => step.kind === hop.kind).length === 1 ? PHONE_LABELS[hop.kind] : undefined;
}

export function consoleRoute(hop, compact, steps = [], phone = false, poppyFlow = false) {
  const pair = `${hop.from}>${hop.to}`;
  const kind = hop.kind || "";
  if (compact) {
    // A compact agent→Company route leaves and returns from the outward right side, beside both
    // actors, never from top to bottom through the Personal agent. Distinct detours preserve calls.
    if (pair === "agent>api" && ["poppy-discovery", "poppy-session-call"].includes(kind)) {
      const earlier = steps.filter((step) => step.n < hop.n && `${step.from}>${step.to}` === pair && ["poppy-discovery", "poppy-session-call"].includes(step.kind)).length;
      return { s: "r", t: "r", sag: (phone ? 16 : 60) + earlier * (phone ? 8 : 32) };
    }
    // Adjacent compact actors are closer than a generic cubic's bend. Straight horizontal
    // arrows keep Ask and Answer above the cards; issuer traffic enters from the sides
    // instead of approaching Company API from an unrelated top handle.
    if (pair === "browser>agent" && kind === "prompt") return { s: "r", t: "l", straight: true };
    if (pair === "agent>browser" && kind === "agent-reply" && poppyFlow && phone) return { s: "t", t: "t", sag: 68 };
    if (pair === "browser>idp" && kind === "redirect-sign-in" && poppyFlow && phone) return { s: "l", t: "l", sag: 72 };
    if (pair === "agent>browser" && kind === "agent-reply") return { s: "l", t: "r", straight: true };
    if (pair === "agent>idp" && kind === "par") return { s: "l", t: "r", straight: true };
    if (pair === "agent>idp" && kind === "code-exchange") return { s: "l", t: "t", straight: true };
    // A generic two-actor protocol can repeat a request/response pair many times. Rank by the
    // already drawn prefix's n; unrevealed future hops cannot move an existing corridor.
    if (new Set(steps.flatMap((step) => [step.from, step.to])).size === 2) {
      const rank = steps.filter((step) => step.n < hop.n && [hop.from, hop.to].includes(step.from) && [hop.from, hop.to].includes(step.to)).length;
      const side = rank % 2 === 0 ? "t" : "b";
      return { s: side, t: side, sag: (phone ? 20 : 44) + Math.floor(rank / 2) * (phone ? 16 : 32) };
    }
  }
  return null;
}

// Opposite handles make a cubic, not a short corridor to the nearest sides: a bottom-to-left
// diagonal can cut straight back through its endpoint cards. A Console must not call that geometry
// clear just because React Flow fits its bounding box and labels inside the canvas.
const POSITION = { l: Position.Left, r: Position.Right, t: Position.Top, b: Position.Bottom };
const handlePoint = (box, side, size) => ({ x: box.x + (side === "r" ? size.width : side === "l" ? 0 : size.width / 2), y: box.y + (side === "b" ? size.height : side === "t" ? 0 : size.height / 2) });
export function compactRouteClear(route, from, to, size = { width: 190, height: 56 }, actors = [from, to]) {
  const a = handlePoint(from, route.s, { width: from.width ?? size.width, height: from.height ?? size.height });
  const b = handlePoint(to, route.t, { width: to.width ?? size.width, height: to.height ?? size.height });
  const controls = route.straight ? [a, a, b, b] : (() => {
    const path = arrowPath({ sourceX: a.x, sourceY: a.y, targetX: b.x, targetY: b.y, sourcePosition: POSITION[route.s], targetPosition: POSITION[route.t], sag: route.sag });
    const numbers = path.match(/-?\d+(?:\.\d+)?/g).map(Number);
    return [[numbers[0], numbers[1]], [numbers[2], numbers[3]], [numbers[4], numbers[5]], [numbers[6], numbers[7]]];
  })();
  for (let i = 1; i < 160; i += 1) {
    const t = i / 160, u = 1 - t;
    const coefficient = [u ** 3, 3 * u * u * t, 3 * u * t * t, t ** 3];
    const x = controls.reduce((sum, p, k) => sum + coefficient[k] * p[0], 0), y = controls.reduce((sum, p, k) => sum + coefficient[k] * p[1], 0);
    // A small inset excludes a route's legal handle/corner tangent, while checking the actual
    // interior of every actor (including endpoints, which may enter via their outward side).
    const interior = (box) => x > box.x + 6 && x < box.x + size.width - 6 && y > box.y + 6 && y < box.y + size.height - 6;
    if (actors.some(interior)) return false;
  }
  return true;
}

// The arrow and its head share the actor/state stroke; Console no longer misrepresents issuer traffic as agent traffic.
// Aliases position an original returned hop on supplied geometry; its sender's own color stays intact.
const consoleStroke = (hop, originalFrom) => ["deny", "error"].includes(hop?.verdict) ? "var(--console-guard)"
  : ["held", "obligation"].includes(hop?.verdict) ? "var(--lane-idp)"
    : laneStroke(originalFrom || hop?.from);

// A supplied diagram has its own edge ids, but its passport still needs the actual run's request/response records.
export function graphWithRunHops(graph, hops, actorAliases = {}, futureEdges = false) {
  if (!graph) return graph;
  const steps = hops.filter((h) => h.from !== h.to && h.verdict !== "skip");
  const available = new Set(steps);
  const matchesRoute = (hop, edge) => (actorAliases[hop.from] || hop.from) === edge.source && (actorAliases[hop.to] || hop.to) === edge.target;
  // Reserve a valid explicit h<n> before an anonymous parallel edge can take that hop.
  // A conflicting h<n> describes neutral geometry only: it never exposes the named hop's evidence.
  const reserved = new Set();
  const explicit = new Map(graph.edges.map((edge, i) => {
    const hop = steps.find((h) => edge.id && !reserved.has(h) && `h${h.n}` === edge.id && matchesRoute(h, edge));
    if (hop) { reserved.add(hop); available.delete(hop); }
    return [i, hop];
  }));
  const joined = graph.edges.map((edge, index) => {
    const byId = explicit.get(index);
    // A supplied h<n> whose named hop belongs elsewhere is neutral geometry, never a
    // route-matched substitute. Rename it so appended evidence keeps the unique h<n> id.
    const conflictingId = /^h\d+$/.test(edge.id || "") && !byId;
    const byRoute = !byId && !conflictingId && steps.find((h) => available.has(h) && !String(h.n).startsWith("default-") && matchesRoute(h, edge));
    const hop = byId || byRoute || (!futureEdges && edge.hop) || { n: `default-${index}`, from: edge.source, to: edge.target };
    if (byId || byRoute) available.delete(hop);
    const defaultHop = !byId && !byRoute && (futureEdges || !edge.hop);
    return {
      ...edge, ...(!edge.id || conflictingId ? { id: `hdefault-${index}` } : {}), hop, pending: defaultHop,
      evidenceHop: futureEdges ? byId || byRoute || null : edge.hop || null,
      authoredCaption: edge.label ?? edge.title ?? "",
      label: defaultHop ? edge.label ?? edge.title ?? "" : edge.label,
    };
  });
  const unmatched = steps.filter((hop) => available.has(hop));
  if (unmatched.length) {
    // Semantic actors need not be hop endpoints (ID-JAG's bff/idp inside its app). Static diagram
    // edges are not evidence containers: use all run hops, never discard the last refusal or a passport.
    const known = new Set(graph.nodes.map((node) => node.id));
    const nodes = [...graph.nodes];
    for (const hop of steps) for (const id of [actorAliases[hop.from] || hop.from, actorAliases[hop.to] || hop.to]) if (!known.has(id)) {
      const original = [hop.from, hop.to].find((actor) => (actorAliases[actor] || actor) === id);
      known.add(id);
      nodes.push({ id, label: actorOf(original || id, ranReal(hops, original || id)).label, group: actorOf(original || id).lane });
    }
    // Static routes can describe the whole protocol even when the run records a differently
    // directed hop. If no new actor is missing, use those routes as the only geometry: their
    // own identity may have been replaced by a hop, so never append a second evidence edge.
    if (graph.edges.length && nodes.length === graph.nodes.length && (!futureEdges || !steps.some((hop) => actorAliases[hop.from] || actorAliases[hop.to]))) return {
      ...graph,
      edges: [...joined, ...unmatched.map((hop) => ({ id: `h${hop.n}`, source: actorAliases[hop.from] || hop.from, target: actorAliases[hop.to] || hop.to, hop, evidenceOnly: true }))],
      runRouteFallback: false,
    };
    // A self-check is not an unknown actor's route. Keep it for refusal evidence without
    // discarding a supplied graph merely because request-flow arrows exclude self-hops.
    if (!unmatched.some((hop) => actorAliases[hop.from] !== hop.from || actorAliases[hop.to] !== hop.to)) {
      return { ...graph, nodes, edges: joined, runRouteFallback: true };
    }
    for (const hop of unmatched) joined.push({ id: `h${hop.n}`, source: actorAliases[hop.from] || hop.from, target: actorAliases[hop.to] || hop.to, hop, evidenceOnly: true });
    return { ...graph, nodes, edges: joined, runRouteFallback: false };
  }
  return { ...graph, edges: joined, runRouteFallback: false };
}

// One descriptor drives both the drawn edge and the measured content bounds. Geometry aliases
// copy only endpoints/handles; the caller keeps the original returned hop as its evidence.
function contentStepRoute(hop, edges, compact, steps, positions, phone, poppyFlow) {
  const supplied = edges.find((edge) => edge.hop?.n === hop.n && edge.source === hop.from && edge.target === hop.to);
  if (supplied?.straight || supplied?.sag) {
    const s = supplied.sourceHandle?.at(-1) || "r", t = supplied.targetHandle?.at(-1) || "l";
    // Authored sag controls the ordinary mixed-handle bezier; only same-side routes create a detour.
    // Do not size this curve as though its bottom contact were a two-ended bottom detour.
    return { s, t, sag: supplied.sag, straight: supplied.straight };
  }
  const width = phone ? Object.keys(positions).length > 4 ? 84 : 140 : Object.keys(positions).length > 4 ? 240 : 190;
  return (compact && consoleRoute(hop, true, steps, phone, poppyFlow)) || routeArrows(steps, positions, { width, height: 56 }).at(-1);
}

// Fit the complete route bounds, not only node boxes: reply and detour corridors can extend above or below actors.
export function diagramContentHeight(positions = {}, hops = [], edges = [], compact = false, phone = false, poppyFlow = false) {
  const points = Object.values(positions).filter(Boolean);
  if (!points.length) return 120;
  const rows = [...new Set(points.map((point) => point.y))].sort((a, b) => a - b);
  const steps = hops.filter((hop) => hop && hop.from !== hop.to && hop.verdict !== "skip");
  // consoleRoute ranks earlier records in the same known run, exactly as the drawn entry does;
  // routeArrows still receives this route's prefix inside contentStepRoute.
  const routes = steps.map((hop, index) => contentStepRoute(hop, edges, compact, steps.slice(0, index + 1), positions, phone, poppyFlow));
  const low = Math.max(...points.map((point) => point.y + (point.height ?? (rows[0] === point.y ? 80 : 96))), ...routes.flatMap((route, index) => route.s === "b" && route.t === "b" ? [Math.max(positions[steps[index].from]?.y ?? 0, positions[steps[index].to]?.y ?? 0) + (route.sag ?? 0) + 36] : []), 0);
  const high = Math.min(...points.map((point) => point.y), ...routes.flatMap((route, index) => route.s === "t" && route.t === "t" ? [Math.min(positions[steps[index].from]?.y ?? 0, positions[steps[index].to]?.y ?? 0) - (route.sag ?? 0) - 36] : []), 0);
  // Compact maps grow to their actual route bounds, still inside useDiagramHeight's 720px
  // resize ceiling. Other diagrams keep the existing 420px auto-fit cap.
  return Math.max(120, Math.min(compact ? 720 : 420, Math.ceil(low - high + 36)));
}

function Canvas({ hops, shown, selected, onSelect, graph, actorAliases, JsonView, futureEdges = false, fitRoutes = false, poppyFlow = false, explain = null, onGeometryChange = null, runKey = 0 }) {
  const [open, setOpen] = useState(null);
  const suppliedGraph = Boolean(graph);
  const flow = useReactFlow();
  const canvasRoot = useRef(null);
  const fitSequence = useRef(0);
  const routeCount = useRef(0);
  const manualViewport = useRef(false);
  const viewportRun = useRef(runKey);
  if (viewportRun.current !== runKey) {
    viewportRun.current = runKey;
    manualViewport.current = false;
  }
  const routeKey = useRef("");
  const fittedRouteKey = useRef("");
  const canvasSize = useRef("");
  const compact = fitRoutes && useMediaQuery("(max-width: 900px)");
  const phone = fitRoutes && useMediaQuery("(max-width: 600px)");
  const [reflow, setReflow] = useState(false);
  const [canvasWidth, setCanvasWidth] = useState(null);
  const actorCount = graph?.nodes?.length || actorsIn(hops).length;
  const actorSize = phone ? { width: actorCount === 5 || actorCount === 6 ? 100 : 140, height: 70 } : CONSOLE_ACTOR;
  const fit = useCallback(async (options = {}) => {
    if (!fitRoutes) return flow.fitView(options);
    const sequence = ++fitSequence.current; // passport focus also cancels an automatic close fit
    if (options.nodes) return flow.fitView(options);
    if (canvasRoot.current) canvasRoot.current.dataset.fit = "false";
    const expectedPaths = routeCount.current;
    const key = routeKey.current;
    canvasSize.current = `${canvasRoot.current?.clientWidth || 0}x${canvasRoot.current?.clientHeight || 0}`;
    const isCurrent = () => sequence === fitSequence.current && key === routeKey.current && expectedPaths === routeCount.current;
    return (async () => {
      // A later revealed route must not undo a visitor-driven pan, regardless of
      // motion preference. Only Fit View, Reset, or a new run resumes fitting.
      if (manualViewport.current && !options.fitExplicit) return false;
      if (suppliedGraph) {
        const fitted = await compactSuppliedGraph(flow, canvasRoot.current, { ...options, isCurrent, shrink: true });
        if (!fitted && !reflow && phone && isCurrent()) setReflow(true);
        if (fitted && isCurrent()) fittedRouteKey.current = key;
        return fitted;
      }
      // Measure settled artwork; do not race React Flow's separate queued fit.
      const minZoom = phone || compact ? CONSOLE_FIT_ZOOM : 0.2;
      const fitted = await fitConsoleRoutes(flow, canvasRoot.current, { minZoom, ...(compact ? { maxZoom: 1 } : {}), ...options, expectedPaths, isCurrent });
      if (canvasRoot.current && isCurrent()) canvasRoot.current.dataset.fit = String(fitted);
      if (fitted && isCurrent()) fittedRouteKey.current = key;
      return fitted;
    })();
  }, [fitRoutes, flow.fitView, flow, suppliedGraph, compact, phone, reflow]);
  // A successful same-size fit may latch. A real height change must resize the graph;
  // ordinary Evidence keeps its original callback; explicit Fit and Reset bypass the latch.
  const canvas = useContainerFit(fitRoutes ? (options) => routeKey.current === fittedRouteKey.current && canvasSize.current === `${canvasRoot.current?.clientWidth || 0}x${canvasRoot.current?.clientHeight || 0}` ? Promise.resolve(true) : fit(options) : fit, { initialFit: fitRoutes });
  const measuredRoot = useRef(null);
  const attachCanvas = useCallback((node) => {
    canvas.current = node;
    canvasRoot.current = node;
    measuredRoot.current = node;
    setCanvasWidth(node?.clientWidth || null);
  }, [canvas]);
  useEffect(() => {
    const node = measuredRoot.current;
    if (!node || typeof ResizeObserver === "undefined") return undefined;
    const measure = () => setCanvasWidth(node.clientWidth || null);
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  // Only the copied visual records are aliased; `hops` remains the original returned evidence.
  const aliased = useMemo(() => hops.map((hop) => ({ ...hop, from: actorAliases?.[hop.from] || hop.from, to: actorAliases?.[hop.to] || hop.to })), [hops, actorAliases]);
  const cast = useMemo(() => {
    const all = actorsIn(aliased);
    if (graph || !fitRoutes || !aliased.some((hop) => hop.kind === "agent-reply" && hop.from === hop.to)) return all;
    // A within-agent answer note is not another network participant. Activity and
    // Details still receive every hop; the request flow shows its actual actors.
    const external = new Set(aliased.filter((hop) => hop.from !== hop.to && hop.verdict !== "skip").flatMap((hop) => [hop.from, hop.to]));
    return external.size ? all.filter((id) => external.has(id)) : all;
  }, [graph, fitRoutes, aliased]);
  const steps = useMemo(() => aliased.filter((h) => h.from !== h.to && h.verdict !== "skip"), [aliased]);
  // Only generic two-actor runs use operation labels (tools/list etc.). Other labs' narrative
  // labels belong to evidence, not multi-actor captions (delegation consent, token exchanges).
  const shortHopLabels = !graph && new Set(steps.flatMap((h) => [h.from, h.to])).size === 2;
  const seenSet = new Set(shown.map((s) => s.n));
  const g = useMemo(() => {
    // Join original engine names through the alias map exactly once; never chain aliases twice.
    const base = graphWithRunHops(graph, hops, actorAliases, futureEdges) || {
      nodes: cast.map((id) => ({ id, label: actorOf(id, ranReal(aliased, id)).label, group: actorOf(id).lane })),
      edges: aliased.filter((h) => h.from !== h.to && h.verdict !== "skip").map((h) => ({ source: h.from, target: h.to, label: `${h.n}. ${fitRoutes ? diagramCaption(h, shortHopLabels) : h.title}`, hop: h })),
    };
    return base;
  }, [graph, cast, hops, aliased, actorAliases, futureEdges, fitRoutes, shortHopLabels]);
  // A future edge can describe geometry, but its request/response and labels are not evidence until its hop is shown.
  const passportGraph = futureEdges || graph ? { ...g, edges: g.edges.map((edge) => ({ ...edge, hop: shown.some((s) => s.n === edge.hop?.n) ? edge.hop : null, label: shown.some((s) => s.n === edge.hop?.n) ? edge.label : null })) } : g;
  // Supplied routes stay visible in graph order. A revealed returned hop supplies its
  // original evidence and sender lane while the copied visual record supplies geometry.
  // An unrepresented returned route joins only when revealed, not from hidden future hops.
  const suppliedDrawn = graph && !g.runRouteFallback ? g.edges.filter((edge) => edge.hop && edge.source !== edge.target && (futureEdges ? !edge.evidenceOnly || seenSet.has(edge.hop.n) : !edge.pending && seenSet.has(edge.hop.n))).map((edge) => ({
    h: { ...edge.hop, from: edge.source, to: edge.target }, supplied: edge, evidenceHop: edge.evidenceHop ?? (hops.some((hop) => hop.n === edge.hop.n) ? edge.hop : null),
  })) : null;
  const drawnForLayout = futureEdges ? steps.filter((h) => seenSet.has(h.n)) : [];
  const hasSuppliedPositions = g.nodes.some((n) => n.x != null && n.y != null);
  const elkKey = `${g.nodes.map((n) => n.id).join("\0")}|${pairsOf(g.edges).map((e) => `${e.source}>${e.target}`).join(" ")}`;
  const placeAll = () => {
    const auto = fitRoutes ? compactConsoleLayout(g.nodes.map((n) => n.id), compact, phone, poppyFlow, canvasRoot.current?.clientWidth, graph ? false : shortHopLabels) : LAYOUTS.get(elkKey) || layout(g.nodes.map((n) => n.id));
    return Object.fromEntries(g.nodes.map((n) => [n.id, n.x != null && n.y != null ? { x: n.x, y: n.y } : auto[n.id]]));
  };
  const positions = useMemo(placeAll, [g, compact, phone, poppyFlow]); // eslint-disable-line react-hooks/exhaustive-deps
  const initialNodes = useMemo(() => g.nodes.map((n) => ({
    id: n.id, type: "box", position: positions[n.id], draggable: true,
    ...(fitRoutes ? { width: actorSize.width, height: actorSize.height, minWidth: phone ? 120 : 180, maxWidth: 320, style: { "--console-actor-width": `${actorSize.width}px`, width: actorSize.width, minWidth: actorSize.width, height: actorSize.height } } : {}),
    data: { id: n.id, width: fitRoutes ? actorSize.width : undefined, label: n.label ?? actorOf(n.id, ranReal(hops, n.id)).label, accessibleLabel: n.label ?? actorOf(n.id, ranReal(hops, n.id)).label },
  })), [g, positions, fitRoutes, hasSuppliedPositions, actorSize, phone]);
  // The fitter's failed-measure event, not media width alone, permits reflow. Keep the
  // existing horizontal pitch. Tall two-column cards get a 108px row at the 0.85 floor; three columns keep 96px,
  // because the extra gap would not fit the 200px phone canvas.
  const suppliedPositions = useMemo(() => reflow && phone
    ? Object.fromEntries(Object.entries(compactConsoleLayout(g.nodes.map((n) => n.id), true, true, false, canvasWidth))
      .map(([id, p]) => [id, g.nodes.length === 5 || g.nodes.length === 6 ? p : { ...p, y: p.y + Math.floor(p.y / 96) * 12 }]))
    : positions, [g, positions, reflow, phone, canvasWidth]);
  const [flowNodes, setFlowNodes, onFlowNodesChange] = useNodesState(initialNodes);
  const layoutKey = initialNodes.map((node) => node.id).join("\0");
  // A box the visitor moved, or an arrow already drawn, means a late layout must not move anything (criterion 26).
  const dragged = useRef(false);
  const onNodesChange = useCallback((changes) => {
    if (changes.some((c) => c.type === "position" && c.dragging)) dragged.current = true;
    onFlowNodesChange(changes);
  }, [onFlowNodesChange]);
  // Selection/passports and same-cast replay keep the controlled positions. A new identity/cast
  // recomputes layout; TopologyView remounts this canvas when EvidenceColumn's runKey changes.
  const [previousLayout, setPreviousLayout] = useState(layoutKey);
  useEffect(() => {
    // A viewport change reflows only the Console's automatic positions; visitor-moved nodes stay put.
    // An effect, not a render-phase update: the completion counter belongs to this render below.
    if (!dragged.current) setFlowNodes(initialNodes);
  }, [compact, phone, poppyFlow]); // eslint-disable-line react-hooks/exhaustive-deps -- only intentional reflow
  if (previousLayout !== layoutKey) {
    setPreviousLayout(layoutKey);
    setFlowNodes(initialNodes);
    dragged.current = false;
  }
  // Auto-layout once per cast: the run's own arrows decide where each box goes.
  const { fitView: fitNodes } = useReactFlow();
  const fitView = fitRoutes ? fit : fitNodes;
  const drawnCount = useRef(0);
  useEffect(() => {
    if (compact || fitRoutes || hasSuppliedPositions || LAYOUTS.has(elkKey)) return undefined;
    let live = true;
    const key = elkKey;
    elkLayout(g.nodes, g.edges).then((pos) => {
      LAYOUTS.set(key, pos);
      if (!live || drawnCount.current > 0 || dragged.current) return; // too late for this run: kept for the next one
      setFlowNodes((ns) => ns.map((node) => (pos[node.id] ? { ...node, position: pos[node.id] } : node)));
      requestAnimationFrame(() => fitView({ ...FIT, duration: reduced ? 0 : 300 }));
    }).catch(() => { /* keep the snake */ });
    return () => { live = false; };
  }, [elkKey, compact]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!reflow || !phone || dragged.current) return;
    // Only a failed supplied fit reaches this state. Position updates are real controlled
    // React Flow state; ConsoleRouteFit measures them on its normal graph-keyed pass.
    setFlowNodes((ns) => ns.map((node) => suppliedPositions[node.id] ? { ...node, position: suppliedPositions[node.id] } : node));
  }, [reflow, phone, suppliedPositions, setFlowNodes]);
  // Reset positions (criterion 26): the kept ELK layout for this cast (or the snake), a supplied graph's own x/y, then a fit at most 1:1.
  const resetPositions = () => {
    const at = reflow && phone ? suppliedPositions : placeAll();
    setOpen(null);
    dragged.current = false;
    setFlowNodes((ns) => ns.map((node) => (at[node.id] ? { ...node, position: at[node.id] } : node)));
    requestAnimationFrame(() => fitView({ ...FIT, duration: reduced ? 0 : 300 }));
  };
  const livePositions = Object.fromEntries(flowNodes.map((node) => [node.id, node.position]));
  const drawPositions = livePositions;
  const sel = steps.find((h) => h.n === selected);

  // Live drawing (owner, 2026-12-06): an arrow appears only once its step has happened, the newest step is lit and animated while nothing is
  // selected, and a box the run has not reached yet (every box, before the first arrow) is drawn faded and dashed. Positions come from the full cast, so nothing moves as it fills in.
  const latest = [...shown].reverse().find((s) => steps.some((h) => h.n === s.n));
  const nowN = selected ?? latest?.n;
  const reached = new Set(steps.filter((h) => seenSet.has(h.n)).flatMap((h) => [h.from, h.to]));
  const deniedHop = futureEdges && aliased.find((h) => seenSet.has(h.n) && (h.verdict === "deny" || h.verdict === "error"));
  // Self-hops are not request-flow edges, but their refusal still marks the actual node named by the banner.
  const deniedAt = deniedHop && (deniedHop.from === deniedHop.to ? deniedHop.from : deniedHop.to);
  const nodes = flowNodes.map((node) => ({
    ...node, zIndex: node.id === open ? 10 : undefined,
    // The label is read from the current graph: the node state is kept across runs with the same boxes, and the names can differ.
    data: { ...node.data, id: node.id, explanation: explain?.(node.id), accessibleLabel: g.nodes.find((n) => n.id === node.id)?.label ?? node.data.accessibleLabel, label: (fitRoutes ? consoleActorLabel(node.id, ranReal(hops, node.id), Boolean(graph), poppyFlow) : null) ?? g.nodes.find((n) => n.id === node.id)?.label ?? actorOf(node.id, ranReal(hops, node.id)).label, console: fitRoutes ? "true" : undefined, sub: fitRoutes ? (Array.isArray(g.nodes.find((n) => n.id === node.id)?.sub) ? g.nodes.find((n) => n.id === node.id).sub.join(" · ") : g.nodes.find((n) => n.id === node.id)?.sub) ?? consoleActorRole(node.id, poppyFlow) : undefined, lane: laneStroke(node.id), laneName: laneOf(node.id), on: !!sel && (sel.from === node.id || sel.to === node.id), state: deniedAt === node.id ? "deny" : !reached.has(node.id) ? "idle" : undefined, refused: deniedAt === node.id, main: fitRoutes && node.id === "agent", endpoint: fitRoutes && ["api", "mcp", "llm"].includes(node.id), toggle: () => setOpen((o) => (o === node.id ? null : node.id)), passport: node.id === open ? boxPassport(passportGraph, node.id) : null, JsonView },
  }));
  // The first recorded supplied member owns the corridor, independently of reveal order.
  // Visible evidence and selection are derived separately from the currently revealed records.
  const groupedSupplied = fitRoutes && suppliedDrawn ? (() => {
    const groups = new Map();
    for (const entry of suppliedDrawn) {
      const key = `${entry.h.from}>${entry.h.to}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(entry);
    }
    return suppliedDrawn.flatMap((entry) => {
      const members = groups.get(`${entry.h.from}>${entry.h.to}`);
      if (members.length < 3) return [entry];
      const lead = members.find((member) => !member.supplied.pending && !String(member.h.n).startsWith("default-"))
        || members.find((member) => !String(member.h.n).startsWith("default-"))
        || (futureEdges && members.find((member) => seenSet.has(member.h.n))) || members[0];
      if (lead !== entry) return [];
      return [{ ...entry, groupHops: members.map((member) => member.h), groupSupplied: members }];
    });
  })() : null;
  // Group fallback evidence routes as well: four calls over one semantic static edge must share
  // one labelled corridor, while an intact supplied graph keeps its original per-edge geometry.
  // Original sender IDs remain attached for the copied visual records' evidence colors.
  const grouped = fitRoutes && (!graph || g.runRouteFallback) ? groupConsoleRoutes(aliased).map(({ h, ...entry }) => ({
    h, ...entry, evidenceHop: hops.find((hop) => hop.n === h.n) || null,
  })) : null;
  // Use the group's first hop for geometry and identity, never the latest hop's number: a later
  // reveal cannot add a new arrow or move an already painted request corridor.
  const drawn = groupedSupplied || grouped || suppliedDrawn || (futureEdges ? steps.map((h, i) => ({ h, i })) : steps.map((h, i) => ({ h, i })).filter(({ h }) => seenSet.has(h.n)));
  if (!futureEdges) drawnForLayout.push(...drawn.map(({ h }) => h));
  drawnCount.current = drawnForLayout.length;
  // A joined supplied edge retains its whole record; evidence-only records have no original id,
  // caption, handles or per-edge curve to borrow.
  const drawEntries = drawn.map((entry, i) => ({ i, ...entry }));
  // React Flow can measure a box's connection points before the box is laid out and then never again, and an arrow to a box with no measured
  // points is not drawn (seen 2026-12-06: labels without lines after a run). Re-measure every box whenever an arrow is added or the layout lands.
  const remeasure = useUpdateNodeInternals();
  const nodeIds = flowNodes.map((node) => node.id).join("\0");
  const placed = flowNodes.map((node) => `${Math.round(node.position.x)},${Math.round(node.position.y)}`).join(" ");
  const actorLabels = nodes.map((node) => `${node.id}\0${node.data.label}\0${node.data.sub || ""}`).join("\0");
  const contentEdges = drawEntries.filter(({ supplied }) => supplied && !supplied.evidenceOnly).map(({ supplied }) => supplied);
  // Measure these same grouped entries: revealing appended evidence can add a corridor even
  // when actor positions and the already-joined supplied graph have not changed.
  const contentHops = drawEntries.filter(({ supplied }) => supplied?.hop || !futureEdges || !supplied?.evidenceOnly).map(({ h }) => h);
  const geometryKey = `${g.nodes.map((node) => node.id).join("\0")}|${JSON.stringify(drawPositions)}|${compact}|${phone}|${contentHops.map((hop) => hop.n).join(",")}`;
  useLayoutEffect(() => {
    onGeometryChange?.(diagramContentHeight(drawPositions, contentHops, contentEdges, compact, phone, poppyFlow));
  }, [geometryKey, g, onGeometryChange]); // eslint-disable-line react-hooks/exhaustive-deps -- publish actor and revealed-route geometry
  routeCount.current = drawn.length;
  routeKey.current = `${elkKey}\0${fitRoutes ? actorLabels : ""}\0${drawn.map(({ h }) => h.n).join(",")}\0${drawnForLayout.map((h) => h.n).join(",")}\0${placed}`;
  // Routes are worked out over every step drawn so far, in run order, so an arrow never changes its route when a later one appears.
  // A later hop on an existing actor pair adds a detour, so route identity includes the ordered future sequence too.
  const routes = drawEntries.map(({ h, supplied }, k) => {
    // Authored supplied geometry remains authoritative; only automatic routes need Console routing.
    if (supplied?.straight || supplied?.sag) {
      const s = supplied.sourceHandle?.at(-1) || "r", t = supplied.targetHandle?.at(-1) || "l";
      return { s, t, sag: supplied.sag, straight: supplied.straight };
    }
    // Geometry belongs to the currently known run, so a future route cannot change an already drawn
    // neighbour's side or detour when it appears (the browser moves, returns and later calls share pairs).
    return (fitRoutes && consoleRoute(h, compact, steps, phone, poppyFlow)) || routeArrows(drawEntries.slice(0, k + 1).map(({ h: step }) => step), livePositions).at(-1);
  });
  const edges = drawEntries.map(({ h, evidenceHop, groupHops, groupSupplied, supplied }, k) => {
    const { s: a, t: b } = routes[k];
    const sag = routes[k].sag, straight = supplied?.straight ?? routes[k].straight;
    const sourceHandle = supplied?.sourceHandle ?? `s-${a}`, targetHandle = supplied?.targetHandle ?? `t-${b}`;
    const members = groupHops || [h];
    // The stable geometry leader is recorded, but visible evidence still comes only from the run.
    const pendingGroup = groupSupplied?.find((entry) => entry.h === h)?.supplied.pending ?? supplied?.pending;
    const revealed = (!futureEdges || !pendingGroup) && members.some((hop) => seenSet.has(hop.n));
    const shownMembers = revealed ? members.filter((hop) => seenSet.has(hop.n)) : [];
    const shownRefusal = shownMembers.find((hop) => ["deny", "error"].includes(hop.verdict));
    const shownHold = shownMembers.find((hop) => ["held", "obligation"].includes(hop.verdict));
    // Geometry comes from the group's first hop, but its unrevealed verdict must not leak into the route's colour.
    const visualHop = shownRefusal || (!shownMembers.length ? { ...h, verdict: undefined } : shownHold || shownMembers[0]);
    const now = revealed && members.some((hop) => nowN === hop.n);
    const stroke = fitRoutes ? consoleStroke(visualHop, evidenceHop?.from) : stepStroke(visualHop);
    return {
      // A pending route is dashed in its sender's lane; only a revealed hop can be lit, selected or refused.
      // Named supplied ids are authoritative; index-keyed anonymous edges and h<n> placeholders
      // retain their collision-free identity through reveal, even when one gains real evidence.
      id: supplied?.id ?? `h${h.n}`, source: supplied?.source ?? h.from, target: supplied?.target ?? h.to, sourceHandle, targetHandle, type: "arrow", animated: now && !reduced,
      className: `tp-edge${fitRoutes ? " tp-edge--console" : ""}${now ? " tp-edge--now" : ""}${!revealed ? " tp-edge--future" : ""}${shownRefusal ? " tp-edge--deny" : ""}${!shownRefusal && shownHold ? " tp-edge--warn" : ""}`,
      style: { "--lane": stroke }, data: { sag, straight },
      markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
    };
  });
  const labels = drawEntries.map(({ h, i, evidenceHop, groupHops, groupSupplied, supplied }, k) => {
    const revealedHops = (groupHops || [h]).filter((hop) => seenSet.has(hop.n));
    const shownHops = groupSupplied ? revealedHops : revealedHops.filter((hop) => !futureEdges || !supplied?.pending);
    const repeated = groupHops?.length > 1;
    const revealedSupplied = (groupSupplied || []).filter((entry) => shownHops.some((hop) => hop.n === entry.h.n));
    // An intact static group can span several revealed calls. Its future captions are not evidence:
    // select only the revealed supplied records, preserving their static operation wording.
    const captions = [...new Set((groupSupplied ? revealedSupplied : shownHops).map((entry) => groupSupplied ? entry.supplied.authoredCaption || diagramCaption(entry.h, shortHopLabels) : diagramCaption(entry, shortHopLabels)).filter(Boolean))];
    // Numeric placeholders represent still-pending supplied geometry, not revealed operations.
    // Ignore their captions when a partially or wholly unmatched run retains only that geometry.
    const groupHasSuppliedLabels = revealedSupplied.some((entry) => entry.supplied.authoredCaption && !String(entry.h.n).startsWith("default-"));
    const operationHops = shownHops.filter((hop) => !String(hop.n).startsWith("default-"));
    const commonKind = operationHops.length > 0 && operationHops.every((hop) => hop.kind) && new Set(operationHops.map((hop) => hop.kind)).size === 1;
    const labelShared = revealedSupplied.length > 0 && revealedSupplied.every((entry) => entry.supplied.authoredCaption && entry.supplied.authoredCaption === captions[0]);
    const countKind = operationHops[0]?.kind === "response" ? "response" : labelShared ? "call" : "request";
    const count = `${operationHops.length} ${countKind}${operationHops.length === 1 ? "" : "s"}`;
    const summary = groupHasSuppliedLabels && captions.length === 1 && commonKind && ["request", "response"].includes(operationHops[0].kind) ? count : captions.join(" / ");
    const stepLabel = `step${operationHops.length === 1 ? "" : "s"} ${operationHops.map((hop) => hop.n).join(", ")}`;
    const narrativeSummary = `${operationHops.length} operation${operationHops.length === 1 ? "" : "s"} · ${stepLabel}`;
    // Four different authored narrative titles, or three abnormally long ones, are evidence rather
    // than a legible route caption. Appended evidence-only routes have no authored title and
    // retain their returned operation names; Activity always keeps every full title.
    // and short groups retain their exact operation wording.
    const tallCaption = captions.length > 1 && captions.join(" / ").length > 180;
    const groupedText = !revealedSupplied.every((entry) => entry.supplied.evidenceOnly) && (!commonKind || captions.length > 1) && (groupHops?.length >= 4 || tallCaption) ? narrativeSummary : `${commonKind && ["request", "response"].includes(operationHops[0].kind) && captions.length === 1 && labelShared ? `${captions[0]} · ${count}` : groupHasSuppliedLabels ? captions.join(" / ") : summary}${operationHops.length ? ` · ${stepLabel}` : ""}`;
    const text = !hops.length && !(fitRoutes && supplied?.authoredCaption) ? "" : groupSupplied ? groupedText : supplied && !supplied.evidenceOnly ? supplied.authoredCaption || (shownHops.length ? diagramCaption(h, shortHopLabels) : "") : !shownHops.length ? "" : repeated && operationHops.length > 1 ? `${captions.length === 1 && commonKind && operationHops[0].kind === "request" ? `${operationHops.length} calls` : captions.length === 1 && commonKind && operationHops[0].kind === "response" ? `${operationHops.length} responses` : captions.join(" / ")} · steps ${operationHops.map((hop) => hop.n).join(", ")}` : fitRoutes ? diagramCaption(revealedHops[0] || h, shortHopLabels) : `${h.n}. ${h.title}`;
    const visualHop = shownHops.find((hop) => ["deny", "error"].includes(hop.verdict)) || shownHops.find((hop) => ["held", "obligation"].includes(hop.verdict)) || (shownHops.length ? shownHops[0] : { ...h, verdict: undefined });
    const sag = routes[k].sag;
    const stroke = fitRoutes ? consoleStroke(visualHop, evidenceHop?.from) : stepStroke(visualHop);
    return { id: edges[k].id, hop: groupSupplied ? revealedHops[0] || h : h, text, source: edges[k].source, target: edges[k].target, sourceHandle: edges[k].sourceHandle, targetHandle: edges[k].targetHandle, sag, active: (!futureEdges || revealedHops.length > 0) && (groupHops || [h]).some((hop) => nowN === hop.n), dim: futureEdges && !revealedHops.length, style: { "--lane": stroke }, at: phone && fitRoutes && !repeated ? phoneLabelAt(h, steps, hasSuppliedPositions, poppyFlow) : undefined, prefer: sag ? 0 : i < steps.length ? isReply(steps, i) ? 16 : hasReply(steps, i) ? -16 : 0 : 0 };
  });
  const actions = useMemo(() => ({
    open: (id) => setOpen(id), close: () => setOpen(null),
    link: (id) => { const u = new URL(window.location.href); u.searchParams.set("box", id); return u.toString(); },
  }), []);
  const pick = useCallback((item) => onSelect?.(item.hop?.n), [onSelect]);
  const pickIfRevealed = (item) => onSelect && seenSet.has(item.hop?.n) && pick(item);
  const offCanvas = fitRoutes && phone;
  const fitViewExplicit = () => { manualViewport.current = false; fit({ ...FIT, duration: 0, fitExplicit: true }); };
  const resetExplicit = () => { manualViewport.current = false; resetPositions(); };

  const legend = <details className="console-flow-legend"><summary>How to read this request flow</summary><div aria-label="Request flow legend">{consoleLegend(shown.filter((hop) => hop.from !== hop.to && hop.verdict !== "skip")).map((item) => <span key={item.id} data-kind={item.id}>{item.label}</span>)}</div></details>;
  const controls = <span className="tp-reset-panel console-flow-reset" data-fit-control><button type="button" className="react-flow__controls-button react-flow__controls-fitview" title="Fit View" aria-label="Fit View" onClick={fitViewExplicit}><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 30"><path d="M3.692 4.63c0-.53.4-.938.939-.938h5.215V0H4.708C2.13 0 0 2.054 0 4.63v5.216h3.692V4.631zM27.354 0h-5.2v3.692h5.17c.53 0 .984.4.984.939v5.215H32V4.631A4.624 4.624 0 0027.354 0zm.954 24.83c0 .532-.4.94-.939.94h-5.215v3.768h5.215c2.577 0 4.631-2.13 4.631-4.707v-5.139h-3.692v5.139zm-23.677.94c-.531 0-.939-.4-.939-.94v-5.138H0v5.139c0 2.577 2.13 4.707 4.708 4.707h5.138V25.77H4.631z" /></svg></button><button type="button" className="tp-reset" onClick={resetExplicit}>Reset positions</button></span>;

  return (
    <>
    <div ref={attachCanvas} className="tp-canvas" data-max-zoom={fitRoutes ? 2 : undefined} data-supplied={fitRoutes && graph ? "true" : undefined} data-compact={compact || undefined} data-phone-grid={phone && compact && (g.nodes.length === 5 || g.nodes.length === 6) ? "3" : undefined} data-evidence-routes={graph ? g.edges.filter((edge) => edge.evidenceOnly).map((edge) => edge.id).join(",") : undefined} data-testid="topology-canvas">
      {fitRoutes && !offCanvas && <div className="console-flow-guide">{legend}{controls}</div>}
      <PassportActions.Provider value={actions}>
        <ReactFlow zoomOnScroll={false} preventScrolling={false} nodes={nodes} edges={edges} onNodesChange={onNodesChange} nodeTypes={nodeTypes} edgeTypes={edgeTypes} fitView={!fitRoutes} fitViewOptions={FIT} nodesConnectable={false} nodesFocusable={false}
          onNodeClick={(_, n) => setOpen((o) => (o === n.id ? null : n.id))} onPaneClick={() => setOpen(null)} onMoveStart={fitRoutes ? (event) => { /* Programmatic zero-duration fits have no DOM event; do not mistake one for a visitor's pan. */ if (event) manualViewport.current = true; } : undefined} proOptions={{ hideAttribution: true }} minZoom={fitRoutes ? (suppliedGraph ? 0.2 : phone ? CONSOLE_FIT_ZOOM : 0.2) : 0.3}>
          <Background variant={BackgroundVariant.Dots} gap={18} />
          {!fitRoutes && <>
            <Controls showInteractive={false} fitViewOptions={FIT} />
            <Panel position="top-right" className="tp-reset-panel"><button type="button" className="tp-reset" onClick={resetPositions}>Reset positions</button></Panel>
          </>}
          {/* Console's single Fit/Reset pair sits beside its legend, outside React Flow's actor plane. */}
          <EdgeLabels items={labels} pointFor={(box, handle) => sidePoint(box, String(handle).split("-")[1])} fallback={{ w: 150, h: 56 }} onSelect={futureEdges ? pickIfRevealed : pick} />
          <FitOpen open={open} closePadding={FIT.padding} fitView={fitRoutes ? fit : undefined} />
          {fitRoutes && <ConsoleRouteFit graphKey={routeKey.current} fit={fit} remeasure={remeasure} nodeIds={nodeIds} />}
          {!fitRoutes && <EdgeMeasurement remeasure={remeasure} nodeIds={nodeIds} placed={placed} count={drawnForLayout.length} />}
        </ReactFlow>
      </PassportActions.Provider>
    </div>
    {offCanvas && <div className="console-flow-guide">{legend}{controls}</div>}
    </>
  );
}

// React Flow fits node boxes, not the detour curves and labels drawn above them. Console must not
// clip a real edge; its own fitting adapter and minZoom leave ordinary Evidence Topology untouched.
export const CONSOLE_FIT_ZOOM = 0.742;

export async function compactSuppliedGraph(flow, root, options = {}) {
  if (options.isCurrent && !options.isCurrent()) return false;
  const { viewport, fits = true } = suppliedViewport(flow, root, options.shrink);
  if (!viewport) { if (root) root.dataset.fit = "false"; return false; }
  // An unfitted canvas still needs its readable, pannable starting window.
  await flow.setViewport(viewport, { duration: options.duration ?? 0 });
  if (!fits) { root.dataset.fit = "false"; return false; }
  const actual = flow.getViewport();
  const fonts = [...root.querySelectorAll(".react-flow__node .tp-node__name, .react-flow__node .tp-node__sub, .dk-label")].filter((text) => text.textContent.trim()).map((text) => Number.parseFloat(getComputedStyle(text).fontSize)).filter(Number.isFinite);
  if (fonts.some((font) => font * viewport.zoom < 13 - 0.00001)) { root.dataset.fit = "false"; return false; }
  const applied = Math.abs(actual.x - viewport.x) < 0.01 && Math.abs(actual.y - viewport.y) < 0.01 && Math.abs(actual.zoom - viewport.zoom) < 0.00001;
  const current = fits && applied && (!options.isCurrent || options.isCurrent());
  if (root) root.dataset.fit = String(current);
  return current;
}

// Ordinary Evidence keeps its original frame-scheduled re-measure and no route-fit state.
function EdgeMeasurement({ remeasure, nodeIds, placed, count }) {
  useEffect(() => {
    const t = requestAnimationFrame(() => remeasure(nodeIds.split("\0")));
    return () => cancelAnimationFrame(t);
  }, [count, nodeIds, placed, remeasure]);
  return null;
}

const nextFrame = () => new Promise(requestAnimationFrame);
const pathGeometry = (path) => {
  try {
    const box = path.getBBox();
    return [box.x, box.y, box.width, box.height].every(Number.isFinite) ? box : null;
  } catch { return null; }
};

// SVG getBBox is stable graph geometry (it does not change when setViewport changes zoom).
// This helper deliberately does not set data-fit: the owning, graph-keyed transaction does that
// only if the geometry was still current when its viewport write completed.
export async function fitConsoleRoutes(flow, root, options = {}) {
  if (!root) return false;
  const expected = options.expectedPaths ?? 0;
  let snapshot = null;
  // React Flow can replace a short painted path after updateNodeInternals. Require every current
  // path and consecutive, equal geometry over two painted frames, never just one nonzero path.
  for (let frame = 0; frame < 24; frame += 1) {
    if (options.isCurrent && !options.isCurrent()) return false;
    const paths = [...root.querySelectorAll(".react-flow__edge-path")];
    const geometry = paths.length === expected ? paths.map(pathGeometry) : null;
    if (geometry && geometry.every((entry) => entry && (entry.width || entry.height))) {
      const current = JSON.stringify(geometry);
      if (current === snapshot) {
        const reservations = [];
        if (!options.controlOutside) for (const control of root.querySelectorAll(".console-flow-legend, .react-flow__controls, .tp-reset-panel, .console-empty")) {
          const box = control.getBoundingClientRect();
          reservations.push({ left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height });
        }
        const { viewport, fits = true } = routeViewport(flow, root, geometry, { ...options, reservations });
        if (!viewport) return false;
        if (options.isCurrent && !options.isCurrent()) return false;
        await flow.setViewport(viewport, { duration: options.duration ?? 0 });
        // React Flow may reject a viewport outside its own zoom bounds. Never
        // declare a fitted graph merely because that write returned a promise.
        const actual = flow.getViewport();
        const applied = Math.abs(actual.x - viewport.x) < 0.01 && Math.abs(actual.y - viewport.y) < 0.01 && Math.abs(actual.zoom - viewport.zoom) < 0.00001;
        return fits && applied && !(options.isCurrent && !options.isCurrent());
      }
      snapshot = current;
    } else snapshot = null;
    await nextFrame();
  }
  return false;
}

// Console supplies a preferred readable scale, not permission to clip an oversized route.
// Ordinary supplied graphs remain capped at their own size; only a short fitted canvas may use its lower React Flow zoom.
const zoomCap = (root) => Math.min(1, Number(root.dataset.maxZoom) || Number(root.parentElement?.dataset.maxZoom) || 1);

function suppliedViewport(flow, root, shrink = false) {
  if (!root || !root.clientWidth || !root.clientHeight) return {};
  // The outer Console reserves its bottom guide in CSS. React Flow itself can
  // extend beyond that wrapper, so containment belongs to the painted pane.
  const viewportRoot = root.querySelector(".react-flow") || root;
  const rootRect = viewportRoot.getBoundingClientRect();
  const width = viewportRoot.clientWidth || root.clientWidth;
  const height = viewportRoot.clientHeight || root.clientHeight;
  const { x, y, zoom } = flow.getViewport();
  const compass = 28;
  // The overlay legend and fit control must not sit on top of an actor. Include
  // their reserved strips in the fit, but leave an actor's own font at 1:1 where possible.
  // A phone guide lives below the canvas, not over its actors. Measure the actual rectangles
  // instead of treating responsive-control markup as an unconditional in-canvas reservation.
  const reservations = [...root.parentElement?.querySelectorAll(".console-flow-legend, .react-flow__controls, .tp-reset-panel, .console-empty") || []].map((control) => {
    const b = control.getBoundingClientRect();
    return { left: b.left - rootRect.left, right: b.right - rootRect.left, top: b.top - rootRect.top, bottom: b.bottom - rootRect.top };
  }).filter((b) => b.right > b.left && b.bottom > b.top && b.right > 0 && b.bottom > 0 && b.left < root.clientWidth && b.top < height);
  for (const reserved of reservations) Object.assign(reserved, { left: reserved.left - 12, right: reserved.right + 12, top: reserved.top - 12, bottom: reserved.bottom + 12 });
  const boxes = [...root.querySelectorAll(".react-flow__node, .dk-label")].map((label) => {
    const b = label.getBoundingClientRect();
    return { x: (b.left - rootRect.left - x) / zoom, y: (b.top - rootRect.top - y) / zoom, width: b.width / zoom, height: b.height / zoom, actor: label.matches(".react-flow__node") };
  }).filter((b) => b.width && b.height);
  if (!boxes.length) return {};
  // Arrows arc above and below the actors, so they count toward the graph's extent. Their bounding rectangles are not
  // painted surfaces, so they take no part in the control-overlap tests below. getBBox is already graph geometry.
  const routes = [...root.querySelectorAll(".react-flow__edge-path")].map(pathGeometry).filter((b) => b && (b.width || b.height));
  // Unlike the flow-specific fitter, supplied fitting also allows short arcs to
  // be panned out of view; its true-fit path must still contain the whole artwork.
  const usableHeight = height - compass;
  const bottom = usableHeight;
  // A small overlay control is not a graph actor: preserve the actual actor font
  // instead of subtracting compass margins from every edge as well.
  const textFonts = [...root.querySelectorAll(".react-flow__node .tp-node__name, .react-flow__node .tp-node__sub, .dk-label")].filter((text) => text.textContent.trim()).map((text) => Number.parseFloat(getComputedStyle(text).fontSize)).filter(Number.isFinite);
  const fitFloor = Math.max(0.85, ...textFonts.map((font) => 13 / font));
  const cap = zoomCap(root);
  const fitExtent = (extent) => {
  const minX = Math.min(...extent.map((box) => box.x));
  const maxX = Math.max(...extent.map((box) => box.x + box.width));
  const minY = Math.min(...extent.map((box) => box.y));
  const maxY = Math.max(...extent.map((box) => box.y + box.height));
  const scaleX = (width - compass * 2) / Math.max(1, maxX - minX);
  const scaleY = height / Math.max(1, maxY - minY);
  let nextZoom = Math.max(fitFloor, Math.min(cap, scaleX, scaleY));
  let xOffset = (width - (maxX - minX) * nextZoom) / 2 - minX * nextZoom;
  let yOffset = (height - (maxY - minY) * nextZoom) / 2 - minY * nextZoom;
  const inside = (b) => !(b.x * nextZoom + xOffset < 0 || (b.x + b.width) * nextZoom + xOffset > width || b.y * nextZoom + yOffset < 0 || (b.y + b.height) * nextZoom + yOffset > bottom);
  const overlaps = (b, reserved) => {
    if (!inside(b)) return false;
    const left = b.x * nextZoom + xOffset, right = left + b.width * nextZoom;
    const top = b.y * nextZoom + yOffset, bottom = top + b.height * nextZoom;
    return left < reserved.right && right > reserved.left && top < reserved.bottom && bottom > reserved.top;
  };
  // Prefer a full-size readable graph, allowing a bounded amount of route breathing room.
  // Only reduce the zoom when no available horizontal/vertical placement clears the controls.
  const xCandidate = (offset) => {
    const minimum = -minX * nextZoom;
    const maximum = width - maxX * nextZoom;
    return [...new Set([offset, minimum, maximum, ...reservations.flatMap((b) => [b.right - minX * nextZoom, b.left - maxX * nextZoom, ...boxes.flatMap((box) => [b.right - (box.x + box.width) * nextZoom, b.left - box.x * nextZoom])])])].filter((x) => x >= minimum && x <= maximum);
  };
  const yCandidate = (offset) => {
    const minimum = -minY * nextZoom;
    const maximum = bottom - maxY * nextZoom;
    return [...new Set([offset, minimum, maximum, ...reservations.flatMap((b) => [b.bottom - minY * nextZoom, b.top - maxY * nextZoom, ...boxes.flatMap((box) => [b.bottom - (box.y + box.height) * nextZoom, b.top - box.y * nextZoom])])])].filter((y) => y >= minimum && y <= maximum);
  };
  const clear = (xChoices, yChoices) => {
    let best = null, cost = Infinity;
    for (const nextX of xChoices) for (const nextY of yChoices) {
      xOffset = nextX; yOffset = nextY;
      if (boxes.some((b) => b.actor && reservations.some((r) => overlaps(b, r)))) continue;
      const actors = boxes.filter(b => b.actor);
      // Text boxes are not enough: long supplied labels can grow the cards
      // into one another. Fit only when the painted actor cards are distinct.
      if (actors.some((a, i) => actors.slice(i + 1).some(b => {
        const aLeft = a.x * nextZoom + xOffset, aTop = a.y * nextZoom + yOffset;
        const bLeft = b.x * nextZoom + xOffset, bTop = b.y * nextZoom + yOffset;
        return aLeft < bLeft + b.width * nextZoom && aLeft + a.width * nextZoom > bLeft && aTop < bTop + b.height * nextZoom && aTop + a.height * nextZoom > bTop;
      }))) continue;
      const nextCost = Math.abs(nextX - ((width - (maxX - minX) * nextZoom) / 2 - minX * nextZoom)) + Math.abs(nextY - ((height - (maxY - minY) * nextZoom) / 2 - minY * nextZoom));
      if (nextCost < cost) { best = { x: nextX, y: nextY, zoom: nextZoom }; cost = nextCost; }
    }
    return best;
  };
  let viewport = clear(xCandidate(xOffset), yCandidate(yOffset));
  if (!viewport) {
    // Preserve the fitting floor even when the three phone rows share the
    // canvas with the legend and reset/fit controls. Use the actual CSS font:
    // phone actor names are 12px, not the desktop's 14px.
    const minimum = fitFloor;
    for (let zoom = nextZoom * 0.95; zoom >= minimum; zoom = Math.max(minimum, zoom * 0.95)) {
      nextZoom = zoom;
      xOffset = (width - (maxX - minX) * zoom) / 2 - minX * zoom;
      yOffset = (height - (maxY - minY) * zoom) / 2 - minY * zoom;
      viewport = clear(xCandidate(xOffset), yCandidate(yOffset));
      if (viewport) break;
      if (zoom === minimum) break;
    }
  }
  return viewport;
  };
  // A canvas too short for the arcs at a readable size still reserves the empty
  // state and other overlays around its actor-only, pannable fallback.
  const complete = fitExtent([...boxes, ...routes]);
  const actors = fitExtent(boxes);
  let viewport = complete || (routes.length ? actors : null);
  if (!complete && viewport) return { viewport, fits: false };
  if (!viewport && shrink) {
    // A complete readable route fit is impossible in this short canvas. Prefer
    // the readable actor window; nothing below may report that as a complete fit.
    const all = boxes.filter((box) => !box.actor || box.width <= width && box.height <= height);
    // The route can be wider than the readable actor grid. Centering every label
    // and arc in that case pushes contained actors beyond the canvas edge.
    const extent = all.some((box) => box.actor) ? all.filter((box) => box.actor) : all;
    const x = Math.min(...extent.map((b) => b.x)), y = Math.min(...extent.map((b) => b.y));
    const rect = { x, y, width: Math.max(...extent.map((b) => b.x + b.width)) - x, height: Math.max(...extent.map((b) => b.y + b.height)) - y };
    // React Flow's default minimum zoom (0.5) can reject a getViewportForBounds result below it.
    // Compute the tiny-canvas fallback at the same zoom this component also exposes through minZoom.
    const minZoom = 0.2;
    const bounded = getViewportForBounds(rect, width, height, minZoom, 1, 0.05);
    const nextZoom = Math.max(fitFloor, Math.min(1, bounded.zoom));
    const viewport = getViewportForBounds(rect, width, height, nextZoom, nextZoom, 0.05);
    return { viewport, fits: false };
  }
  if (!viewport) return {};
  return Number.isFinite(viewport.x) && Number.isFinite(viewport.y) ? { viewport, fits: true } : {};
}

function routeViewport(flow, root, svgBoxes, options) {
  const { x: tx, y: ty, zoom } = flow.getViewport();
  // The guide strip is outside React Flow, so fit to the renderer's actual viewport,
  // not the taller canvas that also contains the legend and controls.
  const viewportRoot = root.querySelector(".react-flow") || root;
  // A real renderer records its own (smaller) dimensions. A bare test root has no
  // CSS layout, so fall back only when the measured renderer reports zero dimensions.
  const viewportWidth = viewportRoot.clientWidth || root.clientWidth;
  const viewportHeight = viewportRoot.clientHeight || root.clientHeight;
  const rootRect = viewportRoot.getBoundingClientRect();
  // getBBox is graph geometry. Painted boxes and labels are screen geometry, so convert
  // those back through the same viewport before taking one set of graph-space bounds.
  // Mixing the two spaces made a phone fit look successful with its actors off-screen.
  const boxes = svgBoxes.filter((b) => b.width && b.height).concat([...root.querySelectorAll(".react-flow__node, .dk-label")].map((label) => {
    const b = label.getBoundingClientRect();
    return { x: (b.left - rootRect.left - tx) / zoom, y: (b.top - rootRect.top - ty) / zoom, width: b.width / zoom, height: b.height / zoom, actor: label.matches(".react-flow__node") };
  })).filter((b) => b.width && b.height);
  if (!boxes.length) return {};
  const minX = Math.min(...boxes.map((b) => b.x)), minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width)), maxY = Math.max(...boxes.map((b) => b.y + b.height));
  // Preserve full fractional measurements: rounding a node can turn a contained fit into a clipped card.
  const rect = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  // Reserve every visible control intersecting the drawing rectangle. Outside React Flow does
  // not mean outside the actors: the desktop guide overlays the top; the phone guide is below.
  const reservations = (options.reservations ?? (options.control ? [options.control] : [])).filter((control) => control?.width && control?.height).map((control) => ({
    ...control,
    right: control.right ?? control.left + control.width,
    bottom: control.bottom ?? control.top + control.height,
  }));
  const controls = reservations.map((control) => ({
    left: control.left - rootRect.left,
    top: control.top - rootRect.top,
    right: control.right - rootRect.left,
    bottom: control.bottom - rootRect.top,
  })).filter((control) => control.right > control.left && control.bottom > control.top && control.right > 0 && control.bottom > 0 && control.left < viewportWidth && control.top < viewportHeight);
  // A successful fit means the complete painted bounds are contained at the caller's
  // supported scale and no fixed control covers an actor. Padding remains a preference.
  const fontSizes = [...root.querySelectorAll(".react-flow__node .tp-node__name, .react-flow__node .tp-node__sub, .dk-label")]
    .filter((text) => text.textContent.trim())
    .map((text) => Number.parseFloat(getComputedStyle(text).fontSize)).filter(Number.isFinite);
  const minimumZoom = Math.max(options.minZoom ?? CONSOLE_FIT_ZOOM, ...fontSizes.map((fontSize) => 13 / fontSize));
  const padding = options.padding ?? 0.12;
  const cap = Math.max(minimumZoom, Math.min(options.maxZoom ?? CONSOLE_MAX_ZOOM, zoomCap(root)));
  const actors = boxes.filter((box) => box.actor);
  const contains = (candidate, bounds = rect) => [candidate?.x, candidate?.y, candidate?.zoom].every(Number.isFinite)
    && bounds.x * candidate.zoom + candidate.x >= -0.00001
    && (bounds.x + bounds.width) * candidate.zoom + candidate.x <= viewportWidth + 0.00001 + 0.00001
    && bounds.y * candidate.zoom + candidate.y >= -0.00001
    && (bounds.y + bounds.height) * candidate.zoom + candidate.y <= viewportHeight + 0.00001 + 0.00001;
  const actorOverlap = (box, control, candidate) => box.x * candidate.zoom + candidate.x < control.right
    && (box.x + box.width) * candidate.zoom + candidate.x > control.left
    && box.y * candidate.zoom + candidate.y < control.bottom
    && (box.y + box.height) * candidate.zoom + candidate.y > control.top;
  const clear = (candidate) => contains(candidate) && readableFonts(root, candidate?.zoom)
    && !collidingActors(actors, candidate)
    && !actors.some((actor) => controls.some((control) => actorOverlap(actor, control, candidate)));
  const centered = (zoom) => ({ x: (viewportWidth - rect.width * zoom) / 2 - rect.x * zoom, y: (viewportHeight - rect.height * zoom) / 2 - rect.y * zoom, zoom });

  // For fully contained geometry, test the centered view and the nearest sides
  // of fixed controls. Curves may pass behind a control; painted actors may not.
  const controlPlacement = (zoom, bounds = rect) => {
    const middle = { x: (viewportWidth - bounds.width * zoom) / 2 - bounds.x * zoom, y: (viewportHeight - bounds.height * zoom) / 2 - bounds.y * zoom, zoom };
    const minimumX = -bounds.x * zoom, maximumX = viewportWidth - (bounds.x + bounds.width) * zoom;
    const minimumY = -bounds.y * zoom, maximumY = viewportHeight - (bounds.y + bounds.height) * zoom;
    if (minimumX > maximumX || minimumY > maximumY) return null;
    const xs = [middle.x, minimumX, maximumX];
    const ys = [middle.y, minimumY, maximumY];
    for (const control of controls) for (const actor of actors) {
      xs.push(control.right - actor.x * zoom, control.left - (actor.x + actor.width) * zoom);
      ys.push(control.bottom - actor.y * zoom, control.top - (actor.y + actor.height) * zoom);
    }
    let result = null, cost = Infinity;
    for (const x of [...new Set(xs)].filter((value) => value >= minimumX && value <= maximumX)) {
      for (const y of [...new Set(ys)].filter((value) => value >= minimumY && value <= maximumY)) {
        const candidate = { x, y, zoom };
        if (!contains(candidate, bounds) || !readableFonts(root, candidate.zoom) || collidingActors(actors, candidate) || actors.some((actor) => controls.some((control) => actorOverlap(actor, control, candidate)))) continue;
        const nextCost = Math.abs(x - middle.x) + Math.abs(y - middle.y);
        if (nextCost < cost) { result = candidate; cost = nextCost; }
      }
    }
    return result;
  };

  const proposed = getViewportForBounds(rect, viewportWidth, viewportHeight, minimumZoom, cap, padding);
  let fitted = controlPlacement(proposed.zoom);
  // Non-overlap can require a smaller but still supported scale. Never use this
  // reduction to force a full-route failure back inside its canvas.
  if (contains(proposed) && !fitted) {
    for (let nextZoom = proposed.zoom * 0.95; !fitted && nextZoom >= minimumZoom; nextZoom = Math.max(minimumZoom, nextZoom * 0.95)) {
      fitted = controlPlacement(nextZoom);
      if (nextZoom === minimumZoom) break;
    }
  }
  if (fitted) return { viewport: fitted, fits: true };

  // An oversized route remains intentionally pannable. Prefer the ordinary
  // readable size; explicit low-zoom support may instead contain every box.
  const bounded = getViewportForBounds(rect, viewportWidth, viewportHeight, minimumZoom, cap, 0);
  if (contains(bounded)) {
    const contained = controlPlacement(bounded.zoom) || (!controls.length && clear(bounded) ? bounded : null);
    if (contained) return { viewport: contained, fits: true };
  }
  const actorContained = (actor, candidate) => actor.x * candidate.zoom + candidate.x >= -0.00001
    && (actor.x + actor.width) * candidate.zoom + candidate.x <= viewportWidth + 0.00001
    && actor.y * candidate.zoom + candidate.y >= -0.00001
    && (actor.y + actor.height) * candidate.zoom + candidate.y <= viewportHeight + 0.00001;
  // An occupied top-handle lane is also an actor-adjacent reservation: a route
  // caption may temporarily move below its actor while these lanes are fitted.
  const headerLanes = boxes.filter((box) => !box.actor && box.y + box.height / 2 < Math.min(...actors.map((actor) => actor.y)));
  if (headerLanes.length) {
    const extent = [...actors, ...headerLanes];
    const minimumX = Math.min(...extent.map((box) => box.x)), maximumX = Math.max(...extent.map((box) => box.x + box.width));
    const minimumY = Math.min(...extent.map((box) => box.y)), maximumY = Math.max(...extent.map((box) => box.y + box.height));
    if (maximumX - minimumX <= viewportWidth && maximumY - minimumY <= viewportHeight) {
      const centeredX = (viewportWidth - (maximumX - minimumX)) / 2 - minimumX;
      const centeredY = (viewportHeight - (maximumY - minimumY)) / 2 - minimumY;
      const headerYs = [...new Set([centeredY, -minimumY, viewportHeight - maximumY, ...actors.flatMap((actor) => controls.map((control) => control.bottom - actor.y))])];
      const candidates = [];
      for (const y of headerYs) {
        const candidate = { x: centeredX, y, zoom: 1 };
        if (actors.every((actor) => actorContained(actor, candidate)) && readableFonts(root, candidate.zoom) && !collidingActors(actors, candidate) && !actors.some((actor) => controls.some((control) => actorOverlap(actor, control, candidate)))) candidates.push(candidate);
      }
      candidates.sort((a,b) => Math.abs(a.y-centeredY)-Math.abs(b.y-centeredY));
      if (candidates[0]) return { viewport: candidates[0], fits: false };
    }
  }
  const readableZoom = Math.min(cap, Math.max(minimumZoom, 0.85));
  const extent = actors.length ? actors : boxes;
  const readableMinX = Math.min(...extent.map((box) => box.x));
  const readableMaxX = Math.max(...extent.map((box) => box.x + box.width));
  const readableMinY = Math.min(...extent.map((box) => box.y));
  const readableMaxY = Math.max(...extent.map((box) => box.y + box.height));
  const readableRect = { x: readableMinX, y: readableMinY, width: readableMaxX - readableMinX, height: readableMaxY - readableMinY };
  const readable = getViewportForBounds(readableRect, viewportWidth, viewportHeight, readableZoom, readableZoom, 0);
  const viewport = { x: readable.x, y: readable.y, zoom: readableZoom };
  const minimumX = -readableMinX * readableZoom, maximumX = viewportWidth - readableMaxX * readableZoom;
  const minimumY = -readableMinY * readableZoom, maximumY = viewportHeight - readableMaxY * readableZoom;
  viewport.x = minimumX <= maximumX ? Math.max(minimumX, Math.min(maximumX, viewport.x)) : (viewportWidth - (readableMaxX - readableMinX) * readableZoom) / 2 - readableMinX * readableZoom;
  viewport.y = minimumY <= maximumY ? Math.max(minimumY, Math.min(maximumY, viewport.y)) : (viewportHeight - (readableMaxY - readableMinY) * readableZoom) / 2 - readableMinY * readableZoom;
  const xs = [viewport.x, minimumX, maximumX], ys = [viewport.y, minimumY, maximumY];
  for (const control of controls) {
    xs.push(control.right - readableMinX * readableZoom, control.left - readableMaxX * readableZoom);
    ys.push(control.bottom - readableMinY * readableZoom, control.top - readableMaxY * readableZoom);
    for (const actor of actors) {
      xs.push(control.right - actor.x * readableZoom, control.left - (actor.x + actor.width) * readableZoom);
      ys.push(control.bottom - actor.y * readableZoom, control.top - (actor.y + actor.height) * readableZoom);
    }
  }
  // Where every actor can remain readable, contain the whole cast (including captions).
  // A phone-wide cast instead retains meaningful readable slices. Never accept a card
  // under Reset/legend. data-fit=false still means the whole route may extend outside.
  const completeActors = readableMaxX - readableMinX <= viewportWidth && readableMaxY - readableMinY <= viewportHeight;
  // Preserve full-size actors where their own bounds can be contained. In particular,
  // do not shrink a desktop cast to 0.85 merely because its route cannot be contained.
  if (actors.length && completeActors && cap >= 1) {
    const left = Math.min(...actors.map((actor) => actor.x)), top = Math.min(...actors.map((actor) => actor.y));
    const actorRect = { x: left, y: top, width: Math.max(...actors.map((actor) => actor.x + actor.width)) - left, height: Math.max(...actors.map((actor) => actor.y + actor.height)) - top };
    const fullSize = controlPlacement(1, actorRect);
    if (fullSize) return { viewport: fullSize, fits: false };
  }
  const visibleActors = (candidate) => actors.filter((actor) => actor.x * candidate.zoom + candidate.x < viewportWidth
    && (actor.x + actor.width) * candidate.zoom + candidate.x > 0
    && actor.y * candidate.zoom + candidate.y < viewportHeight
    && (actor.y + actor.height) * candidate.zoom + candidate.y > 0);
  const readableClear = (candidate, wholeVisibleRows = false, everyActor = false) => {
    const visible = visibleActors(candidate);
    // Off-screen rows are exactly what panning reaches. Keep fixed controls off
    // every visible actor; when the cast fits across the frame, prefer rows whole.
    return visible.length > 0 && (!everyActor || visible.length === actors.length)
      && !collidingActors(actors, candidate)
      && !visible.some((actor) => controls.some((control) => actorOverlap(actor, control, candidate)))
      && (!wholeVisibleRows || visible.every((actor) => actorContained(actor, candidate)));
  };
  // Edge candidates alone are insufficient: an interior control can leave the
  // central actor position valid. Sample within the box as well as at its edges.
  for (const xi of Array.from({ length: 17 }, (_, i) => i / 16)) for (const yi of Array.from({ length: 17 }, (_, i) => i / 16)) {
    xs.push(minimumX + (maximumX - minimumX) * xi);
    ys.push(minimumY + (maximumY - minimumY) * yi);
  }
  // A short two-row grid can keep both rows partly reachable. A taller compact
  // cast instead starts on complete readable rows below its guide. Maximise actor
  // coverage before falling back to that narrower, pannable starting window.
  const candidates = [...new Set(xs)].filter(Number.isFinite).flatMap((x) => [...new Set(ys)].filter(Number.isFinite).map((y) => ({ x, y, zoom: readableZoom })));
  const nearest = (predicate) => candidates.filter((candidate) => predicate(candidate)).sort((a, b) => Math.abs(a.x - viewport.x) + Math.abs(a.y - viewport.y) - Math.abs(b.x - viewport.x) - Math.abs(b.y - viewport.y))[0];
  let fallback = nearest((candidate) => readableClear(candidate, false, true))
    || nearest((candidate) => readableClear(candidate, true))
    || nearest(readableClear)
    || (readableClear(viewport, true) ? viewport : null);
  if (![viewport.x, viewport.y, viewport.zoom, minY, maxY, readableZoom].every(Number.isFinite)) return {};
  // Nothing here authorizes a successful sub-floor fit: this remains pannable.
  return { viewport: fallback || viewport, fits: false };
}

export function ConsoleRouteFit({ graphKey, fit, remeasure, nodeIds }) {
  const initialized = useNodesInitialized();
  const fitted = useRef("");
  const hasFitted = useRef(false); // owner 2026-12-09 "the diagram is jumping": a refit after the first one glides instead of snapping
  useEffect(() => { fitted.current = ""; }, [initialized, graphKey]);
  useEffect(() => {
    if (!initialized || fitted.current === graphKey) return undefined;
    let live = true;
    const run = async () => {
      // The update has its own frame/store commit; these are node geometry only, never viewport fits.
      await nextFrame();
      if (!live) return;
      remeasure(nodeIds.split("\0"));
      await nextFrame();
      await nextFrame();
      if (!live) return;
      const still = !hasFitted.current || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches !== false;
      const ok = await fit({ padding: 0.06, duration: still ? 0 : 300 });
      if (live && ok) { fitted.current = graphKey; hasFitted.current = true; }
    };
    run();
    return () => { live = false; };
  }, [initialized, graphKey, fit, remeasure, nodeIds]);
  return null;
}

// Console-only geometry: the run's known, unrevealed arrows are data for the future-edge view.
// This changes no hook or rendering state in the five Evidence views.
export function topologyForConsole(hops = [], shown = []) {
  const seen = new Set(shown.filter(Boolean).map((h) => h.n));
  return {
    edges: hops.filter((h) => h && h.from !== h.to && h.verdict !== "skip").map((h) => ({ id: `h${h.n}`, source: h.from, target: h.to, hop: h, revealed: seen.has(h.n) })),
  };
}

// Give revealed route labels breathing room without shifting the four-actor grid above the card's safe centre.
// Widening node columns alone stretches captions out of the phone viewport; this keeps nodes and labels together.
export function centerCompactPaths(positions, hops) {
  const rows = new Set(hops.filter((h) => h.from !== h.to && h.verdict !== "skip" && positions[h.from] && positions[h.to] && positions[h.from].y === positions[h.to].y).map((h) => positions[h.from].y));
  return Object.fromEntries(Object.entries(positions).map(([id, p]) => [id, rows.has(p.y) ? { ...p, x: p.x + (p.x === 0 ? -10 : 10) } : { ...p }]));
}

export default function TopologyView({ runKey = 0, ...props }) {
  if (!props.hops.length && !props.graph?.nodes?.length) return <p className="empty-state" data-testid="topology-empty">Run a use case to draw who talks to whom.</p>;
  return <ReactFlowProvider key={runKey}><Canvas {...props} runKey={runKey} onSelect={props.hops.length ? props.onSelect : undefined} /></ReactFlowProvider>;
}
