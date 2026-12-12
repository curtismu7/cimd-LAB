import { useRevealedHops } from '../agent-run/useRevealedHops.js';
import { currentRun } from './RunDetailsView.jsx';

// Selection and reveal only. Conversation, API requests and Reset belong to App's one chat store.
export function useRunDetails({ turns = [], selectedTurnId = null, animatedRunId = null }) {
  const active = currentRun(turns, selectedTurnId);
  const hops = active?.steps ?? [];
  const live = useRevealedHops({ hops, runKey: active?.runId ?? 'empty', animate: animatedRunId !== null && active?.runId === animatedRunId });
  return { active, hops, live };
}
