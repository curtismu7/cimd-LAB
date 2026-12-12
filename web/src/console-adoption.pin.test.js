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
const revision = 'fd2b93bb894ffa61f5e642dfc42771b1e8f0a86d';
const read = file => fs.readFileSync(path.join(root, file));
const digest = file => createHash('sha256').update(read(file)).digest('hex');
const pinEntry = line => line.match(/^[0-9a-f]{64} {2}(\S+)$/)?.[1];
const pinned = (manifest, prefix = '') => read(manifest).toString().split('\n')
  .filter(line => pinEntry(line)).map(line => prefix + pinEntry(line).replace('web/src/', ''));

// The merged Console kit is the canonical source. Every CIMD adaptation is named
// here or checked below; unadapted modules compare byte-for-byte in CI.
const movedStory = path => path.replace('web/src/story/', 'web/src/console-story/');
const movedShell = path => path.replace('web/src/top-menu/', 'web/src/console-shell/');
const headerAdapters = new Map([
  ['web/src/agent-run/ConsoleViews.jsx', ['externalHeader', 'showHeader', 'onViewChange']],
  ['web/src/agent-run/ConsumerViews.jsx', ['showHeader']],
]);
const rewrites = new Map([
  ['web/src/agent-run/ConsoleViews.jsx', text => text.replace('../top-menu/ShellBar.jsx', '../console-shell/ShellBar.jsx').replace('../story/useAutoStory.js', '../console-story/useAutoStory.js')],
  ['web/src/agent-run/ConsumerViews.jsx', text => text.replace('../top-menu/ShellBar.jsx', '../console-shell/ShellBar.jsx').replace('../story/useAutoStory.js', '../console-story/useAutoStory.js')],
  ['web/src/agent-run/rightDragScroll.js', text => text.replace('../top-menu/pageScroll', '../console-shell/pageScroll')],
  ['web/src/agent-run/beat.test.jsx', text => text.replace(
    'expect(css).toContain("@media (max-width: 899px) { .agentcol { height: auto; max-height: none; } }");',
    '// CIMD retains its mobile evidence order alongside the canonical narrow dock.\n    expect(css).toContain("@media (max-width: 899px) { .agentcol { max-height: none; } .evcol { order: -1; } }");'
  )],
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
      if (headerAdapters.has(rel)) { expect(rewrites.has(rel), `${rel}: import rewrites declared`).toBe(true); continue; }
      // Named, test-pinned lab adaptations: four-panel tests/layout, compact trace, bounded modals and fitted actors.
      if (['web/src/agent-run/AgentColumn.jsx', 'web/src/agent-run/AgentRunLayout.jsx', 'web/src/agent-run/ConsoleFlow.jsx', 'web/src/agent-run/Decision.jsx', 'web/src/agent-run/ConsoleViews.test.jsx', 'web/src/agent-run/EvidenceColumn.jsx', 'web/src/agent-run/FullScreen.jsx', 'web/src/agent-run/README.md', 'web/src/agent-run/TokensView.jsx', 'web/src/agent-run/TopologyView.jsx', 'web/src/agent-run/ViewSwitch.jsx', 'web/src/agent-run/agent-run.css', 'web/src/agent-run/agent-run.test.jsx', 'web/src/agent-run/agentColumnMoves.test.jsx', 'web/src/agent-run/chatControls.test.jsx', 'web/src/agent-run/console.css', 'web/src/agent-run/consumer.css', 'web/src/agent-run/consumerView.js', 'web/src/agent-run/evidenceColumn.test.jsx', 'web/src/agent-run/fullScreen.test.jsx', 'web/src/agent-run/rightDragScroll.js', 'web/src/agent-run/useConsoleWidths.js', 'web/src/evidence/StepDetailPanel.jsx'].includes(rel)) continue;
      expect(Buffer.compare(actual, expected ? Buffer.from(expected(fromSource(rel).toString())) : fromSource(rel)), rel).toBe(0);
    }
    for (const rel of headerAdapters.keys()) {
      const expected = rewrites.get(rel)(fromSource(rel).toString());
      const actual = read(rel).toString();
      for (const token of headerAdapters.get(rel)) expect(actual, rel).toContain(token);
      expect(actual.replace(/\s*\/\/ A surrounding lab shell may own the package's one header\. Report the package's\s+\/\/ existing view controls so the lab can lift them; nothing here remounts the agent\./, '')).not.toBe(expected);
    }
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
      if (rel === 'web/src/console-shell/TopMenu.jsx') continue; // the phone-sheet Reset's lab-wide accessible name is pinned below
      // The shell keeps the app-owned externalHeader/brand presentation; shared owns its control behavior.
      if (['web/src/console-shell/README.md', 'web/src/console-shell/ShellBar.jsx', 'web/src/console-shell/top-menu.css'].includes(rel)) continue;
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
      if (folder === 'animation') expect(read(manifest).toString().split('\n')[0]).toContain(revision);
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
  });

  it('documents the compact trace, local-record outcomes and modal adaptations separately from pinned sources', () => {
    const record = read('web/src/evidence/RunRecord.jsx').toString();
    for (const token of ['local-guide', '"Recorded", "info"', '"Local lab"', 'localCount']) expect(record).toContain(token);
    const trace = read('web/src/evidence/StepDetailPanel.jsx').toString();
    // The merged kit now includes the review's compact trace verbatim; its local
    // manifest still pins CIMD's reviewed bytes and does not claim a new revision.
    for (const token of ['compact = null', 'Request</button>', 'Response</button>', 'traced && shownPart']) expect(trace).toContain(token);
    const modal = read('web/src/agent-run/FullScreen.jsx').toString();
    // Local manifest and these behavior tokens pin the bounded modal adaptation.
    for (const token of ['modal = false', 'console-modal-scrim', 'aria-label={modal ? "Close" : "Exit full screen"}']) expect(modal).toContain(token);
    for (const token of ['"Agent activity"', 'Active Tokens', '"console-resize', 'inline Trace keeps request and response independently disclosed']) expect(read('web/src/agent-run/ConsoleViews.test.jsx').toString()).toContain(token);
    expect(read('web/src/console-shell/TopMenu.jsx').toString()).toContain('aria-label="Reset the lab"');
    const topology = read('web/src/agent-run/TopologyView.jsx').toString();
    for (const token of ['data-console={data.console || undefined}', 'const readableZoom = Math.min(cap, Math.max(minimumZoom, 0.85))', 'const actual = flow.getViewport()']) expect(topology).toContain(token);
    const css = read('web/src/agent-run/console.css').toString();
    for (const token of ['.console-grid {', '.console-diagram__resize {', '.console-view[data-tone="dark"]', '.console-modal {']) expect(css).toContain(token);
    const diagram = read('web/src/diagram-kit/DiagramKit.jsx').toString();
    for (const token of ['function FitOpen', 'useReactFlow()', 'maxZoom: 1']) expect(diagram).toContain(token);
    for (const manifest of ['web/src/agent-run/agent-run.sha256', 'web/src/evidence/evidence.sha256', 'web/src/console-shell/top-menu.sha256', 'web/src/diagram-kit/diagram-kit.sha256']) {
      const entries = readPins(manifest);
      expect(new Set(entries.map(entry => entry.rel)).size).toBe(entries.length);
      expect(verifyPins(manifest, rel => read(`${path.dirname(manifest)}/${rel}`))).toEqual([]);
    }
    expect(read('web/src/agent-run/ConsoleFlow.jsx').toString()).toContain('runProgress');
    expect(read('web/src/agent-run/useConsoleWidths.js').toString()).toContain('useEvidenceHeight');
  });

  it('keeps CIMD’s scripted Story and legacy TopMenu unchanged', () => {
    expect(checkCimdStory(root)).toEqual([]);
    expect(execFileSync('git', ['diff', '--quiet', 'HEAD', '--', 'web/src/top-menu/TopMenu.jsx', 'web/src/top-menu/top-menu.css'], { cwd: root }).toString()).toBe('');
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
