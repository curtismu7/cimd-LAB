import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const sha256 = (file) => createHash('sha256').update(readFileSync(path.join(root, file))).digest('hex');
const readPins = (file) => readFileSync(path.join(root, file), 'utf8').split('\n')
  .filter(line => /^[0-9a-f]{64}\s/.test(line)).map(line => line.trim().split(/\s+/));

// AI-DEMO-Standalone agent-run f49ed1fd5636e71cda2ad478175fc1ed879fb8f0 (#1207 and its included main);
// evidence and top-menu remain c50a3e4cdf054321517ead9ab45bb485be22b20d (#1195).
// Unlike the pinned kit's source-path self-check, this runs in a standalone consumer.
const manifests = {
  'web/src/agent-run/agent-run.sha256': 'f9c7ac5d9a37f458277fbf8c82e12770af29ea058ffb994656122c4bb7460699',
  'web/src/evidence/evidence.sha256': '6083dda84cf99a55e92e980d57e5d1585471ee32301458a6c06a8e712bb72070',
  'web/src/top-menu/top-menu.sha256': 'd61e8bcd56d940a863c4d051ed8a5b2fc5ec745b8559d744c47f3a1975fee85e',
};

describe('Console shared kit is byte-identical to its merged canonical commit', () => {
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
    expect(sha256('web/public/branding/ping-identity.svg')).toBe(expected);
  });
});
