// Reading progress for the same revealed run shown in TopologyView. It never invents a step or an alternate route.
export function runProgress({ hops = [], shown = [] } = {}) {
  const seen = new Set(shown.filter(Boolean).map((hop) => hop.n));
  const latest = shown.at(-1)?.n;
  const steps = hops.filter((hop) => hop && hop.from !== hop.to && hop.verdict !== "skip");
  const position = Math.max(1, steps.findIndex((hop) => hop.n === latest) + 1);
  const nextHop = steps[latest == null ? 0 : Math.min(position, steps.length - 1)];
  const currentHop = nextHop && !seen.has(nextHop.n) ? nextHop : steps[position - 1];
  // A tester can record a failed expectation and continue with later checks. The
  // returned run is terminal at its first revealed failure/refusal, never Complete.
  const stoppedHop = steps.find((hop) => seen.has(hop.n) && ["deny", "error"].includes(hop.verdict));
  const refused = stoppedHop?.verdict === "deny";
  const failed = stoppedHop?.verdict === "error";
  const stopped = refused || failed;
  const stoppedPosition = stopped ? Math.max(1, steps.findIndex((hop) => hop.n === stoppedHop.n) + 1) : position;
  const held = seen.has(currentHop?.n) && ["held", "obligation"].includes(currentHop?.verdict);
  const waitingLabel = currentHop?.verdict === "obligation" ? "Waiting for you" : "Waiting for approval";
  const complete = steps.every((hop) => seen.has(hop.n)) && !stopped && !held;
  const state = refused ? "refused" : failed ? "failed" : held ? "held" : complete ? "complete" : "running";
  const stoppedLabel = refused ? "Refused" : "Failed";
  const status = stopped ? `Run stopped at step ${stoppedPosition} of ${steps.length}` : complete ? `Run complete · ${steps.length} of ${steps.length} steps` : `Step ${position} of ${steps.length}`;
  const stateLabel = stopped ? stoppedLabel : held ? waitingLabel : complete ? "Complete" : position < steps.length ? `Up next · step ${position + 1}` : "In progress";
  const accessible = `${status} · ${stopped ? stoppedLabel : held ? waitingLabel : complete ? "Complete" : position < steps.length ? `Up next: ${steps[position]?.title || `step ${position + 1}`}` : "In progress"}`;
  return { state, status, stateLabel, accessible, operation: (stoppedHop || currentHop)?.title || "", position, total: steps.length };
}
