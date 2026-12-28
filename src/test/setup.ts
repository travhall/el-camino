/**
 * Test setup for Vitest
 */

import { vi } from 'vitest';

// Mock environment variables
vi.mock('astro:env/server', () => ({
  SQUARE_ACCESS_TOKEN: 'test-token',
  SQUARE_APPLICATION_ID: 'test-app-id',
  SQUARE_ENVIRONMENT: 'sandbox',
}));

// Mock global performance if not available
if (typeof performance === 'undefined') {
  global.performance = {
    now: () => Date.now(),
    mark: () => {},
    measure: () => {},
    getEntriesByType: () => [],
    getEntriesByName: () => [],
  } as unknown as Performance;
}

// Setup DOM globals for happy-dom
global.console = console;

/**
 * happy-dom (20.10.1) holds a MutationObserver's delivery callback only through
 * a WeakRef, so a garbage collection in the middle of a test silently stops the
 * observer (a flaky failure under coverage). Browsers keep observers alive, so
 * the reference is made strong for the length of `observe()`, where happy-dom
 * creates it. Remove this once happy-dom is upgraded to a version that keeps
 * the callback itself (21.0.4 does).
 */
if (typeof MutationObserver !== 'undefined') {
  const observe = MutationObserver.prototype.observe;

  class StrongRef {
    constructor(private readonly target: object) {}
    deref() {
      return this.target;
    }
  }

  MutationObserver.prototype.observe = function (
    ...args: Parameters<typeof observe>
  ) {
    const RealWeakRef = globalThis.WeakRef;
    globalThis.WeakRef = StrongRef as unknown as WeakRefConstructor;
    try {
      observe.apply(this, args);
    } finally {
      globalThis.WeakRef = RealWeakRef;
    }
  };
}
