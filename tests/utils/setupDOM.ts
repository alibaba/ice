import { afterAll } from 'vitest';

// Vitest 0.15 replaces Event in jsdom but leaves Node's native CustomEvent in place.
// jsdom only accepts events constructed in its own window.
const view = globalThis.document?.defaultView;
if (view && view.CustomEvent !== globalThis.CustomEvent) {
  const original = globalThis.CustomEvent;
  globalThis.CustomEvent = view.CustomEvent;
  afterAll(() => {
    globalThis.CustomEvent = original;
  });
}
