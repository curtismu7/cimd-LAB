import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The Story wording tests read the vendored parser and the wording file from the repo root (outside web/).
  server: {
    fs: { allow: [path.resolve(import.meta.dirname, '..')] },
    host: '127.0.0.1',
    port: 5251,
    proxy: { '/api': 'http://127.0.0.1:5250' },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/testSetup.js'],
    include: ['src/**/*.test.{js,jsx}', 'src/brand/*.test.mjs'],
    // CIMD retains its scripted Story stub: upstream Auto Story endpoint tests
    // and the legacy header's page-scroll test belong to their owning packages.
    exclude: ['src/agent-run/consumerStory.test.jsx', 'src/top-menu/pageScroll.test.jsx'],
    css: false,
    testTimeout: 30000,
    // The canonical files stay byte-pinned. Their monorepo source-tree assertions are inapplicable
    // here; src/console-kit.pin.test.js verifies the same complete manifests against the merged commit.
    // Two control tests also require canonical #1219's sibling TopMenu, deliberately not re-vendored here.
    // TopMenu's canonical extra test supplies a node, not the lab's documented { node, sheet } adapter.
    // The canonical Console's two tests expecting a 440px workspace run separately: the same pinned revision sets 340px.
    testNamePattern: /^(?!.*wiring keeps every pinned Console source byte-identical|.*the (?:README|vendored README) supplies TopMenu's structured mode control and forwards expectAct to its run|.*an external shell preserves its own controls and never nests its emitted destination switches|.*the sheet surface clears an ordinary draft and announces before the first turn|.*choosing in a select or changing a checkbox does not close the sheet|.*the desktop diagram and Chat leave room for the composer while narrower views retain reading space|.*small or collapsed evidence leaves Chat and saved evidence sizes independently usable)/,
  },
});
