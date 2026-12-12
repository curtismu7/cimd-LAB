import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const sha256 = (file) => createHash('sha256').update(readFileSync(path.join(root, file))).digest('hex');
const readPins = (file) => readFileSync(path.join(root, file), 'utf8').split('\n')
  .filter(line => /^[0-9a-f]{64}\s/.test(line)).map(line => line.trim().split(/\s+/));

// AI-DEMO-Standalone Console kit and evidence eb271e15e17fdb92dceaeb933d79097c33cc700d.
// The shared shell is relocated to console-shell; the unrelated legacy top-menu remains untouched.
// Unlike the pinned kit's source-path self-check, this runs in a standalone consumer.
const manifests = {
  'web/src/agent-run/agent-run.sha256': 'c933386a5301f73d85ff73d025175618234d14aa4d543875f6ad9086d8052c3e',
  'web/src/evidence/evidence.sha256': 'cc20d841747782f2b6565a9b453fd6d4bad8f77297ca3fef10938b1514d3aa61',
  'web/src/console-shell/top-menu.sha256': '5ea944fecc9491e0daef9c7f0ed73e7507213781742a98bff816b467820b3460',
};

describe('Console shared kit matches its local reviewed pins', () => {
  for (const [manifest, canonicalHash] of Object.entries(manifests)) {
    it(`verifies every ${manifest} entry`, () => {
      expect(sha256(manifest)).toBe(canonicalHash);
      for (const [expected, file] of readPins(manifest)) {
        expect(sha256(path.join(path.dirname(manifest), file)), file).toBe(expected);
      }
    });
  }
  it('includes the required Console branding asset', () => {
    const expected = '9ed3e12d52d4745f3bbecc5b2ab4922a3d0276fc1bd1121b385da72456269f2d';
    expect(sha256('web/src/top-menu/ping-identity.svg')).toBe(expected);
    expect(sha256('web/src/console-shell/ping-identity.svg')).toBe(expected);
    expect(sha256('web/public/branding/ping-identity.svg')).toBe(expected);
  });
});
