// Shared browser-test setup. Kept intentionally small: component tests render
// real DOM nodes, and each test owns its cleanup through Vitest's isolation.
export {};

if (!globalThis.crypto?.randomUUID) {
  const { webcrypto } = await import('node:crypto');
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
}
