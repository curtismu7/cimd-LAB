import { visible } from '../safeText.js';

// A local guide step is a returned record, not an invented HTTP request or token.
export function guideSteps(turn) {
  if (turn?.run?.details || !Array.isArray(turn?.steps)) return [];
  return turn.steps.filter(step => step && typeof step === 'object').map((step, index) => ({
    n: index + 1,
    from: 'page',
    to: turn.observation?.kind === 'probe' ? 'idp' : turn.observation?.kind === 'h2' ? 'gateway' : 'lab',
    title: visible(step.title ?? 'Local guide step'),
    label: visible(step.label ?? 'local guide'),
    detail: visible(step.detail ?? ''),
    note: step.detail ? visible(step.detail) : undefined,
    kind: 'local-guide',
    verdict: turn.observation?.kind === 'probe' && ['client-accepted-sign-in-failed', 'unclear', 'unreachable'].includes(step.verdict) ? 'info' : step.ok === true ? 'ok' : step.ok === false ? ['h2', 'probe'].includes(turn.observation?.kind) ? 'deny' : 'error' : step.verdict === 'rejected' && turn.observation?.kind === 'probe' ? 'deny' : 'info',
    source: step.source === 'real' ? 'real' : step.source === 'mock' ? 'mock' : 'lab',
    ...(step.response && typeof step.response === 'object' ? { response: step.response } : {}),
    ...(typeof step.label === 'string' && /hold/i.test(step.label) ? { obligation: 'Hold: no action is complete. Use the linked lab tab to configure or explicitly retry.' } : {}),
  }));
}
