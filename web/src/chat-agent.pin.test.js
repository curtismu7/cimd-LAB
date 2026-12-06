import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const getRoot = () => path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// The canonical helper parses these same two-line manifests; keep the lab copy dependency-free.
const readPins = (file) => fs.readFileSync(file, 'utf8').split('\n').filter(l => /^[0-9a-f]{64}\s/.test(l)).map(l => l.trim().split(/\s+/));

const root = getRoot();
// Canonical commit 25f52bbecf595d1c70ee55b74e6e0e9193e3bf3a on ping-sandbox/AI-DEMO-Standalone
// main, fetched 2026-12-05. Evidence, Reset and Retry belong to the CIMD wrapper, never to these
// byte-pinned shared files (Rule 31). The wrapper remounts this panel to discard its late response.
const CANON = {
  'web/src/chat-agent/chat-agent.sha256': {
    'ChatPanel.jsx': 'fb9ea2938a09bb364eb349bef7f1f632aaec0744268c0b2e6a03f2f25d569ebd',
    'chat-agent.css': '74b5013c91b7eed8717dee72322f1b475e0f5ab8744a81bffc3d349a75bffada',
    'chat-agent.test.jsx': '495aa04a91ab0850a380b8da34426d4567a40d80a8d866eb8989ffb97e86dbed',
  },
  'server/src/chat-agent.sha256': { 'chatAgent.js': '176927e14f661e818b62c04ff45959d04a3c954d4eded00a84f3f65ebd20c243' },
};

describe('vendored chat-agent', () => {
  for (const [manifest, expected] of Object.entries(CANON)) {
    it(`${manifest} matches the published hashes`, () => {
      const pins = readPins(path.join(root, manifest));
      expect(pins.map(([, f]) => f).sort()).toEqual(Object.keys(expected).sort());
      for (const [hash, file] of pins) {
        const actual = createHash('sha256').update(fs.readFileSync(path.join(root, path.dirname(manifest), file))).digest('hex');
        expect(actual, file).toBe(hash);
        expect(actual, `${file} vs canonical`).toBe(expected[file]);
      }
    });
  }
});
