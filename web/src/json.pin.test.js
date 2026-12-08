// Every copied shared JSON file is admitted by the shipped-host inventory only while it matches this pin.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'json');

describe('vendored shared JSON package', () => {
  it('matches every file in json.sha256, with no unpinned companion', () => {
    const pin = path.join(dir, 'json.sha256');
    const rows = fs.readFileSync(pin, 'utf8').split('\n').filter(line => line && !line.startsWith('#')).map(line => line.split(/\s+/));
    const pinned = new Set(rows.map(([, file]) => file.split('/').at(-1)));
    const actual = fs.readdirSync(dir).filter(file => file !== 'json.sha256');
    expect([...pinned].sort()).toEqual(actual.sort());
    for (const [hash, file] of rows) {
      expect(createHash('sha256').update(fs.readFileSync(path.join(dir, file.split('/').at(-1)))).digest('hex'), file).toBe(hash);
    }
  });
});
