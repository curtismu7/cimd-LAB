import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const sha256 = (file) => createHash('sha256').update(readFileSync(path.join(root, file))).digest('hex');
const readPins = (file) => readFileSync(path.join(root, file), 'utf8').split('\n')
  .filter(line => /^[0-9a-f]{64}\s/.test(line)).map(line => line.trim().split(/\s+/));

// AI-DEMO-Standalone Console kit and evidence c158c981435e20eaa5cad645f411a09dac91660e.
// The shared shell is relocated to console-shell; the unrelated legacy top-menu remains untouched.
// Unlike the pinned kit's source-path self-check, this runs in a standalone consumer.
const manifests = {
  'web/src/agent-run/agent-run.sha256': 'c145093aede50bf98af3cc68738c3aeed8c71deaad19689a2e4e4873ea9b43a8',
  'web/src/evidence/evidence.sha256': '2e74ebb6a8e5c0c2a6e5813d4b44a3003c866baff4fe3c02b43aa655792bcaca',
  'web/src/console-shell/top-menu.sha256': '8f9564b0f739a5e8eb37d6b9ce126982e82edda83ad8e9bb66fe1a2b757c8e1d',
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
