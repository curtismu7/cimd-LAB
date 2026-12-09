import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// Once a test dismisses the Real-or-mock modal its seen flag lives in sessionStorage: clear it so the next test starts with the modal open.
afterEach(() => { cleanup(); try { sessionStorage.clear(); } catch { /* no storage */ } });

class RO { observe() {} unobserve() {} disconnect() {} }
globalThis.ResizeObserver ??= RO;
globalThis.DOMMatrixReadOnly ??= class { constructor() { this.m22 = 1; } };
if (!globalThis.IntersectionObserver) globalThis.IntersectionObserver = RO;

// React Flow measures nodes; jsdom has no layout. These fixed dimensions let it
// mount its boxes, while the real-browser checks verify actual responsive layout.
Object.defineProperties(HTMLElement.prototype, {
  offsetWidth: { configurable: true, get() { return 200; } },
  offsetHeight: { configurable: true, get() { return 80; } },
});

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
