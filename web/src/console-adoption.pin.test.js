import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkPin as checkCimdStory } from '../../scripts/story-checkPin.mjs';

let root = path.dirname(fileURLToPath(import.meta.url));
while (root !== path.dirname(root) && !fs.existsSync(path.join(root, 'server/package.json'))) root = path.dirname(root);
// CI supplies a clean checkout of the public canonical repository. Local source
// reconciliation is opt-in; local pin/inventory checks never need another repo.
const source = process.env.CIMD_CONSOLE_SOURCE;
const sourceTest = (...args) => {
  if (!source) return it.skip(...args);
  return it(...args);
};
const revision = 'c158c981435e20eaa5cad645f411a09dac91660e';
const read = file => fs.readFileSync(path.join(root, file));
const digest = file => createHash('sha256').update(read(file)).digest('hex');
const pinEntry = line => line.match(/^[0-9a-f]{64} {2}(\S+)$/)?.[1];
const pinned = (manifest, prefix = '') => read(manifest).toString().split('\n')
  .filter(line => pinEntry(line)).map(line => prefix + pinEntry(line).replace('web/src/', ''));

// The merged Console kit is the canonical source. Every CIMD adaptation is named
// here or checked below; unadapted modules compare byte-for-byte in CI.
const movedStory = path => path.replace('web/src/story/', 'web/src/console-story/');
const movedShell = path => path.replace('web/src/top-menu/', 'web/src/console-shell/');
const importAdapters = new Set([
  'web/src/agent-run/ConsoleViews.jsx',
  'web/src/agent-run/ConsumerViews.jsx',
  'web/src/agent-run/rightDragScroll.js',
]);
const testerRefusalAdapter = '  const refusal = refusalOf(evidenceHops);';
const testerRefusalReplacement = `  // Declared CIMD adapter: its completed tester matrix keeps expected refusals\n  // on their own hops, not as a contradictory overall banner. Canonical default remains unchanged.\n  const refusal = run?.showRefusal === false ? null : refusalOf(evidenceHops);`;
// Exact test-only adapters, introduced after exact-head CI exposed two
// host-scheduling assumptions in canonical tests. No product behavior changes.
const testHarnessAdapters = [
  [`  test("a click on Save writes the turns and the hops it was given", async () => {
    const text = async (blob) => (blob.text ? blob.text() : new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsText(blob); }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const blobs = []; URL.createObjectURL = (b) => { blobs.push(b); return "blob:x"; }; URL.revokeObjectURL = () => {};
    render(<EvidenceColumn {...props} saveTurns={[{ you: "the prompt", text: "the reply", outcome: "PERMIT" }]} />);
    fireEvent.click(screen.getByTestId("save-run"));
    const d = JSON.parse(await text(blobs[0]));
    expect(d.turns).toEqual([{ you: "the prompt", who: null, text: "the reply", outcome: "PERMIT" }]);
    expect(d.hops).toHaveLength(UC1_RUN.length);
    click.mockRestore();
  });`, `  test("a click on Save writes the turns and the hops it was given", async () => {
    const text = async (blob) => (blob.text ? blob.text() : new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsText(blob); }));
    // Declared CIMD test adapter: this click schedules a real delayed URL
    // revocation. Own that timer here; the following Copy timer count is global.
    vi.useFakeTimers();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const blobs = []; const revoke = vi.fn();
    try {
      URL.createObjectURL = (b) => { blobs.push(b); return "blob:x"; }; URL.revokeObjectURL = revoke;
      render(<EvidenceColumn {...props} saveTurns={[{ you: "the prompt", text: "the reply", outcome: "PERMIT" }]} />);
      fireEvent.click(screen.getByTestId("save-run"));
      vi.advanceTimersByTime(REVOKE_MS);
      expect(revoke).toHaveBeenCalledWith("blob:x");
    } finally {
      click.mockRestore();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
    const d = JSON.parse(await text(blobs[0]));
    expect(d.turns).toEqual([{ you: "the prompt", who: null, text: "the reply", outcome: "PERMIT" }]);
    expect(d.hops).toHaveLength(UC1_RUN.length);
  });`],
  ['describe("the Console route fit keeps a small diagram large (the Reset control\'s pixel insets are not ratios)", () => {\n', `describe("the Console route fit keeps a small diagram large (the Reset control's pixel insets are not ratios)", () => {\n  // Declared CIMD test adapter: jsdom has no paint scheduler. Paint promptly in\n  // this pure geometry test instead of coupling it to the host's hidden-tab clock.\n  let animationFrame;\n  beforeEach(() => {\n    animationFrame = globalThis.requestAnimationFrame;\n    globalThis.requestAnimationFrame = (callback) => setTimeout(() => callback(Date.now()), 0);\n  });\n  afterEach(() => { globalThis.requestAnimationFrame = animationFrame; });\n`],
  [`  test("it clears its timer when it goes away", async () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.resolve() } });
    const { unmount } = render(<CopyButton text="x" />);
    await act(async () => { fireEvent.click(screen.getByTestId("copy-btn")); });
    expect(vi.getTimerCount()).toBe(1); // the Copied -> Copy timer is pending
    unmount();
    expect(vi.getTimerCount()).toBe(0); // and it is cleared with the button
  });`, `  test("it clears its timer when it goes away", async () => {
    vi.useFakeTimers();
    // Temporary exact-CI diagnostic; remove after identifying the unrelated timer.
    const realSet = globalThis.setTimeout;
    const realClear = globalThis.clearTimeout;
    const calls = [];
    globalThis.setTimeout = (fn, delay, ...args) => {
      const stack = new Error("temporary timer diagnostic: create").stack;
      const id = realSet(fn, delay, ...args);
      calls.push({ op: "set", id, delay, stack });
      console.log("CIMD_TIMER_DIAGNOSTIC " + JSON.stringify(calls.at(-1)));
      return id;
    };
    globalThis.clearTimeout = (id) => {
      console.log("CIMD_TIMER_DIAGNOSTIC " + JSON.stringify({ op: "clear", id, stack: new Error("temporary timer diagnostic: clear").stack }));
      return realClear(id);
    };
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.resolve() } });
    const { unmount } = render(<CopyButton text="x" />);
    await act(async () => { fireEvent.click(screen.getByTestId("copy-btn")); });
    console.log("CIMD_TIMER_DIAGNOSTIC before assertion " + JSON.stringify(globalThis.setTimeout.clock?.timers));
    expect(vi.getTimerCount()).toBe(1); // the Copied -> Copy timer is pending
    unmount();
    console.log("CIMD_TIMER_DIAGNOSTIC after unmount " + JSON.stringify(globalThis.setTimeout.clock?.timers));
    expect(vi.getTimerCount()).toBe(0); // and it is cleared with the button
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
  });`],
];
const rewrites = new Map([
  ['web/src/agent-run/ConsoleViews.jsx', text => {
    const moved = text.replace('../top-menu/ShellBar.jsx', '../console-shell/ShellBar.jsx').replace('../story/useAutoStory.js', '../console-story/useAutoStory.js');
    expect(moved).toContain(testerRefusalAdapter);
    return moved.replace(testerRefusalAdapter, testerRefusalReplacement);
  }],
  ['web/src/agent-run/ConsumerViews.jsx', text => text.replace('../top-menu/ShellBar.jsx', '../console-shell/ShellBar.jsx').replace('../story/useAutoStory.js', '../console-story/useAutoStory.js')],
  ['web/src/agent-run/rightDragScroll.js', text => text.replace('../top-menu/pageScroll', '../console-shell/pageScroll')],
  ['web/src/agent-run/agent-run.test.jsx', text => testHarnessAdapters.reduce((actual, [adapter, replacement]) => {
    expect(actual, `test adapter source: ${adapter.slice(0, 80)}`).toContain(adapter);
    const changed = actual.replace(adapter, replacement);
    expect(changed, `test adapter applied once: ${replacement.slice(0, 80)}`).not.toBe(actual);
    return changed;
  }, text)],
  // The relocated Console-only engines import their own sisters by a local path.
  ...['autoHost.js', 'autoScript.js', 'autoStory.test.jsx', 'useAutoStory.js'].map(name => [movedStory(`web/src/story/${name}`), text => text.replaceAll('../story/', '../console-story/')]),
]);

function canonicalRel(rel) {
  const shared = rel.replace('web/src/agent-run/', 'shared/agent-run/')
    .replace('web/src/evidence/', 'shared/evidence/')
    .replace('web/src/diagram-kit/', 'shared/diagram-kit/')
    .replace('web/src/error-boundary/', 'shared/error-boundary/')
    .replace('web/src/story/', 'shared/story/')
    .replace('web/src/top-menu/', 'shared/top-menu/');
  if (shared === rel && !rel.startsWith('shared/')) throw new Error(`No canonical source mapping for ${rel}`);
  return shared;
}

function fromSource(rel) {
  return execFileSync('git', ['-C', source, 'show', `${revision}:${canonicalRel(rel)}`]);
}

function readPins(manifest) {
  return read(manifest).toString().split('\n').filter(line => pinEntry(line))
    .map(line => ({ hash: line.slice(0, 64), rel: pinEntry(line) }));
}

function verifyPins(manifest, resolve = read) {
  const problems = [];
  for (const { hash, rel } of readPins(manifest)) {
    let data;
    try { data = resolve(rel); } catch { problems.push(`${rel}: unreadable`); continue; }
    const actual = createHash('sha256').update(data).digest('hex');
    if (actual !== hash) problems.push(`${rel}: hash ${actual}, expected ${hash}`);
  }
  return problems;
}

describe('CIMD merged-kit Console source adoption', () => {
  sourceTest('keeps all other Console, evidence, shell and Story source byte-identical to the clean canonical checkout', () => {
    for (const file of pinned('web/src/agent-run/agent-run.sha256')) {
      const rel = `web/src/agent-run/${file}`;
      const expected = rewrites.get(rel);
      const actual = read(rel);
      if (importAdapters.has(rel)) expect(rewrites.has(rel), `${rel}: import rewrites declared`).toBe(true);
      // Only the manifest-listed Decision component and README inventory are local additions.
      if (['web/src/agent-run/Decision.jsx', 'web/src/agent-run/README.md'].includes(rel)) continue;
      expect(Buffer.compare(actual, expected ? Buffer.from(expected(fromSource(rel).toString())) : fromSource(rel)), rel).toBe(0);
    }
    // ConsoleViews, ConsumerViews and rightDragScroll have declared import paths.
    // ConsoleViews also declares the completed-tester banner presentation adapter above;
    // externalHeader/onViewChange and the phone-sheet behavior come from the canonical kit.
    for (const file of pinned('web/src/evidence/evidence.sha256')) {
      const rel = `web/src/evidence/${file}`;
      if (rel === 'web/src/evidence/StepDetailPanel.jsx') continue; // intentionally lab-adapted compact trace, checked below
      // The generic request row says "Sent", which is false for CIMD's completed local
      // records. Each view has that wording regression; preserve the reviewed lab adapter.
      if (['web/src/evidence/JsonView.jsx', 'web/src/evidence/README.md', 'web/src/evidence/evidenceFive.test.jsx', 'web/src/evidence/RunRecord.jsx', 'web/src/evidence/SequenceView.jsx', 'web/src/evidence/evidence.test.jsx'].includes(rel)) continue;
      expect(Buffer.compare(read(rel), fromSource(rel)), rel).toBe(0);
    }
    for (const file of pinned('web/src/diagram-kit/diagram-kit.sha256')) {
      const rel = `web/src/diagram-kit/${file}`;
      if (['DiagramKit.jsx', 'DiagramKit.test.jsx'].includes(file)) continue; // named CIMD focus/geometry adaptations
      expect(Buffer.compare(read(rel), fromSource(rel)), rel).toBe(0);
    }
    for (const file of pinned('web/src/console-shell/top-menu.sha256')) {
      const rel = movedShell(`web/src/top-menu/${file}`);
      // The canonical ShellBar and phone-sheet behavior are not lab-edited.
      if (rel === 'web/src/console-shell/README.md') continue;
      // Local focused regression files are inventoried by the lab manifest; the shared source has no duplicate.
      if (rel.endsWith('.test.jsx') || rel.endsWith('.test.js')) continue;
      expect(Buffer.compare(read(rel), fromSource(`web/src/top-menu/${path.basename(file)}`)), rel).toBe(0);
    }
    const cssManifest = 'web/src/console-shell/top-menu.css.sha256';
    expect(readPins(cssManifest).map(entry => entry.rel)).toEqual(['top-menu.css']);
    expect(verifyPins(cssManifest, rel => read(`web/src/console-shell/${rel}`))).toEqual([]);
    for (const folder of ['animation', 'controls']) {
      const manifest = `web/src/diagram-kit/${folder}/${folder}.sha256`;
      // Animation follows the merged diagram core. Controls are CIMD's
      // untouched final-UI commit (35a1cdf), not re-pinned by this task.
      // These two small manifests name files relative to their own folder.
      const resolver = folder === 'animation' ? rel => fromSource(`web/src/diagram-kit/${folder}/${rel}`) : filepath => read(path.join(path.dirname(manifest), filepath));
      expect(verifyPins(manifest, resolver), folder).toEqual([]);
      // This small local manifest has no revision comment; the entries above are
      // hashes of the pinned revision's own source bytes, not ambient working files.
    }
    const autoManifest = 'web/src/console-story/console-story.sha256';
    const expectedAuto = fs.readdirSync(path.join(root, 'web/src/console-story')).filter(file => file !== 'console-story.sha256').sort();
    expect(readPins(autoManifest).map(entry => entry.rel).sort()).toEqual(expectedAuto.map(file => `web/src/console-story/${file}`));
    const copied = readPins(autoManifest).map(entry => entry.rel);
    expect(fs.readdirSync(path.join(root, 'web/src/console-story')).sort()).toEqual([...copied.map(file => file.split('/').at(-1)), 'console-story.sha256'].sort());
    expect(verifyPins(autoManifest, rel => read(rel))).toEqual([]);
    // Relocated Console-only auto Story files are intentionally versioned lab
    // copies; the existing scripted Story remains pinned by story-checkPin.mjs.
    // Existing lab error boundary; imported by ConsoleRoot, not a new shared-kit adoption.
    expect(read('web/src/error-boundary/ErrorBoundary.jsx').toString()).toContain('This tab could not be drawn. Nothing was lost: the rest of the lab still works.');
  }, 90000); // dozens of isolated git-blob reads, without depending on a canonical working tree

  sourceTest('documents the compact trace, local-record outcomes and modal adaptations separately from pinned sources', () => {
    const record = read('web/src/evidence/RunRecord.jsx').toString();
    for (const token of ['local-guide', '"Recorded", "info"', '"Local lab"', 'localCount']) expect(record).toContain(token);
    expect(Buffer.compare(read('web/src/evidence/StepDetailPanel.jsx'), fromSource('web/src/evidence/StepDetailPanel.jsx'))).toBe(0);
    const trace = read('web/src/evidence/StepDetailPanel.jsx').toString();
    // The canonical evidence package owns this compact trace; byte comparison above
    // prevents a lab-only patch from being hidden by an adaptation allowlist.
    for (const token of ['compact = null', 'Request</button>', 'Response</button>', 'traced && shownPart']) expect(trace).toContain(token);
    const modal = read('web/src/agent-run/FullScreen.jsx').toString();
    // Local manifest and these behavior tokens pin the bounded modal adaptation.
    for (const token of ['modal = false', 'console-modal-scrim', 'aria-label={modal ? "Close" : "Exit full screen"}']) expect(modal).toContain(token);
    for (const token of ['"Agent activity"', 'Active Tokens', '"console-resize', 'inline Trace keeps request and response independently disclosed']) expect(read('web/src/agent-run/ConsoleViews.test.jsx').toString()).toContain(token);
    expect(read('web/src/console-shell/TopMenu.jsx').toString()).toContain('aria-label="Reset the lab"');
    const topology = read('web/src/agent-run/TopologyView.jsx').toString();
    for (const token of ['data-console={data.console || undefined}', 'console: fitRoutes ? "true" : undefined', 'const nextZoom = Math.min(1, Math.max(minZoom, proposed.zoom))']) expect(topology).toContain(token);
    const css = read('web/src/agent-run/console.css').toString();
    for (const token of ['.console-grid {', '.console-diagram__resize {', ':root[data-theme="dark"] .console-view', '.console-modal {']) expect(css).toContain(token);
    const diagram = read('web/src/diagram-kit/DiagramKit.jsx').toString();
    for (const token of ['function FitOpen', 'useReactFlow()', 'maxZoom: 1']) expect(diagram).toContain(token);
    for (const manifest of ['web/src/agent-run/agent-run.sha256', 'web/src/evidence/evidence.sha256', 'web/src/console-shell/top-menu.sha256', 'web/src/diagram-kit/diagram-kit.sha256']) {
      const entries = readPins(manifest);
      expect(new Set(entries.map(entry => entry.rel)).size).toBe(entries.length);
      expect(verifyPins(manifest, rel => read(`${path.dirname(manifest)}/${rel}`))).toEqual([]);
    }
    expect(read('web/src/agent-run/ConsoleFlow.jsx').toString()).toContain('runProgress');
    expect(read('web/src/agent-run/useConsoleWidths.js').toString()).toContain('useEvidenceHeight');
  }, 90000); // dozens of isolated git-blob reads, without depending on a canonical working tree

  it('keeps CIMD’s scripted Story and legacy TopMenu unchanged', () => {
    expect(checkCimdStory(root)).toEqual([]);
    // Source archives and the Air's rsync copy carry no .git metadata.
    // CI and ordinary checkouts retain the stronger no-unrelated-change assertion.
    if (fs.existsSync(path.join(root, '.git'))) {
      expect(execFileSync('git', ['-c', 'core.fsmonitor=false', '-c', 'core.untrackedcache=false', 'diff', '--quiet', 'HEAD', '--', 'web/src/top-menu/TopMenu.jsx', 'web/src/top-menu/top-menu.css'], { cwd: root }).toString()).toBe('');
    }
  });

  sourceTest('documents the intentionally unadopted source-only files in the clean canonical checkout', () => {
    const manifests = {
      'shared/agent-run/agent-run.sha256': 'web/src/agent-run/',
      'shared/evidence/evidence.sha256': 'web/src/evidence/',
      'shared/top-menu': 'web/src/top-menu/',
      'shared/story/story.sha256': 'web/src/story/',
    };
    const entries = Object.entries(manifests).flatMap(([file, prefix]) => file.endsWith('.sha256')
      ? fromSource(file).toString().split('\n').filter(line => pinEntry(line) && pinEntry(line).startsWith('web/src/')).map(line => prefix === 'web/src/story/' ? pinEntry(line) : prefix + pinEntry(line).replace('web/src/', ''))
      : execFileSync('git', ['-C', source, 'ls-tree', '-r', '--name-only', revision, file], { encoding: 'utf8' }).trim().split('\n').map(name => name.replace('shared/top-menu/', 'web/src/top-menu/')));
    const omitted = entries.filter(relative => {
      if (relative.startsWith('web/src/agent-run/')) return !fs.existsSync(path.join(root, relative));
      if (relative.startsWith('web/src/evidence/')) return !fs.existsSync(path.join(root, relative));
      if (relative.startsWith('web/src/story/')) return !fs.existsSync(path.join(root, movedStory(relative))) && (!fs.existsSync(path.join(root, relative)) || relative.endsWith('captions.js') || relative.endsWith('story.test.jsx'));
      return !fs.existsSync(path.join(root, movedShell(relative))) && !fs.existsSync(path.join(root, relative));
    });
    expect(entries.length).toBeGreaterThan(20);
    // The manifests/tests document file inventories; this list prevents silent
    // omissions when re-vendoring. Local adapters preserve CIMD-specific behavior.
    expect(omitted.filter(relative => relative.startsWith('web/src/agent-run/') || relative.endsWith('.jsx') || relative.endsWith('.js'))).toEqual([
      // AgentSlot is inlined in the small CIMD ConsumerViews adapter. Consumer
      // fixture tests use the lab fixtures. StoryPanel, captions and fill belong
      // to the existing scripted Story; only its auto prerequisites are duplicated.
      'web/src/story/story.test.jsx',
    ]);
    // safeText duplicates CIMD's existing safeText export; the two were checked
    // identical before reuse. Auto scripts exist in the Console-only subfolder.
    expect(Buffer.compare(read('web/src/safeText.js'), fromSource('web/src/evidence/safeText.js'))).toBe(0);
  });
});
