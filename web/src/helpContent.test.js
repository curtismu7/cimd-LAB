import { describe, it, expect } from 'vitest';
import { HELP_SECTIONS } from './helpContent.js';

describe('help text network claim', () => {
  it('names both outbound calls: direction 1 to PingFederate and direction 2 fetching the client_id document', () => {
    const body = HELP_SECTIONS.find((s) => s.heading === 'Mode honesty').body;
    expect(body).toMatch(/except direction 1's calls to the PingFederate the owner configured and direction 2's fetch of the client_id document you give it/);
  });
});
