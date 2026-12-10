import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// Once a test dismisses the Real-or-mock modal its seen flag lives in sessionStorage: clear it so the next test starts with the modal open.
afterEach(() => { cleanup(); try { sessionStorage.clear(); } catch { /* no storage */ } });

class RO { observe() {} unobserve() {} disconnect() {} }
globalThis.ResizeObserver ??= RO;
globalThis.DOMMatrixReadOnly ??= class { constructor() { this.m22 = 1; } };
// React Flow measures elements; jsdom has no layout, as in the shared component-test environment.
// The canonical Console's no-measurement fallback is a 1180px desktop grid, so give
// its layout effect the same explicit initial content-box width (1180 + 2px borders).
Object.defineProperties(HTMLElement.prototype, {
  clientWidth: { configurable: true, get() { return this.classList?.contains('console-grid') ? 1182 : 0; } },
  offsetWidth: { configurable: true, get() { return 200; } },
  offsetHeight: { configurable: true, get() { return 80; } },
});
// jsdom has no layout scrolling API; the shared MovieReel tests spy on this browser method.
globalThis.Element.prototype.scrollIntoView ??= function scrollIntoView() {};
if (!globalThis.IntersectionObserver) globalThis.IntersectionObserver = RO;

// The real-browser checks verify actual responsive layout.

// Shared evidence, Story and React Flow exercise browser scrolling in jsdom.
Element.prototype.scrollTo ??= function scrollTo() {};
Element.prototype.scrollIntoView ??= function scrollIntoView() {};
window.scrollTo = () => {};
window.scrollBy ??= () => {};

// jsdom lacks a localStorage backing store here; the floating-dialog tests need one.
if (typeof globalThis.localStorage === 'undefined' || !globalThis.localStorage.clear) {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear(), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
}
