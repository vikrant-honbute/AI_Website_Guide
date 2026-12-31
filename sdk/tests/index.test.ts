import { describe, expect, it } from 'vitest';

describe('SDK entry point', () => {
  it('exports its API without changing globals or modifying the host page', async () => {
    const appendedNodes: unknown[] = [];
    const documentStub = {
      body: {
        appendChild(node: unknown) {
          appendedNodes.push(node);
        },
      },
      createElement: () => ({}),
      head: {
        appendChild(node: unknown) {
          appendedNodes.push(node);
        },
      },
    };
    const originalDocument = Object.getOwnPropertyDescriptor(
      globalThis,
      'document',
    );

    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: documentStub,
    });
    const globalKeysBeforeImport = Reflect.ownKeys(globalThis);

    try {
      const sdk = await import('../src/index');

      expect(sdk.version).toBe('1.0.0');
      expect(sdk.AIJourney.version).toBe(sdk.version);
      expect(typeof sdk.AIJourney.init).toBe('function');
      expect(appendedNodes).toEqual([]);
      expect(Reflect.get(globalThis, 'document')).toBe(documentStub);
      expect(Reflect.ownKeys(globalThis)).toEqual(globalKeysBeforeImport);
    } finally {
      if (originalDocument) {
        Object.defineProperty(globalThis, 'document', originalDocument);
      } else {
        Reflect.deleteProperty(globalThis, 'document');
      }
    }
  });
});
