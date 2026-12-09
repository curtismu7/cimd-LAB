import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The Story wording tests read the vendored parser and the wording file from the repo root (outside web/).
  server: { fs: { allow: ['..'] } },
  server: {
    host: '127.0.0.1',
    port: 5251,
    proxy: { '/api': 'http://127.0.0.1:5250' },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/testSetup.js'],
    include: ['src/**/*.test.{js,jsx}', 'src/brand/*.test.mjs'],
    css: false,
    testTimeout: 30000,
    // The canonical files stay byte-pinned. Their monorepo source-tree assertions are inapplicable
    // here; src/console-kit.pin.test.js verifies the same complete manifests against the merged commit.
    // Two control tests also require canonical #1219's sibling TopMenu, deliberately not re-vendored here.
    testNamePattern: /^(?!.*wiring keeps every pinned Console source byte-identical|.*the (?:README|vendored README) supplies TopMenu's structured mode control and forwards expectAct to its run|.*an external shell preserves its own controls and never nests its emitted destination switches|.*the sheet surface clears an ordinary draft and announces before the first turn)/,
  },
});
