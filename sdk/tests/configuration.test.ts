import { describe, expect, it } from 'vitest';
import { resolveConfig } from '../src/core/ConfigManager';
import type { AIJourneyConfig } from '../src/types/config';

describe('configuration resolution', () => {
  it('requires an object with a non-empty clientId', () => {
    expect(() => resolveConfig(null)).toThrow(
      'AIJourney.init() configuration must be an object.',
    );
    expect(() => resolveConfig({})).toThrow(
      'AIJourney.init() requires a non-empty "clientId" string.',
    );
    expect(() => resolveConfig({ clientId: ' \t ' })).toThrow(
      'AIJourney.init() requires a non-empty "clientId" string.',
    );
  });

  it.each([
    ['non-object configuration', 'config'],
    ['array configuration', []],
    ['non-string clientId', { clientId: 42 }],
    ['non-string locale', { clientId: 'fintech_001', locale: 42 }],
    ['non-boolean debug', { clientId: 'fintech_001', debug: 'true' }],
  ])('rejects %s with a clear error', (_case, config) => {
    expect(() => resolveConfig(config)).toThrow(TypeError);
  });

  it('uses the documented defaults', () => {
    expect(resolveConfig({ clientId: 'fintech_001' })).toEqual({
      clientId: 'fintech_001',
      locale: 'en-IN',
      debug: false,
    });
  });

  it('resolves custom values and normalizes clientId whitespace', () => {
    expect(
      resolveConfig({
        clientId: ' fintech_001 ',
        locale: 'fr-FR',
        debug: true,
      }),
    ).toEqual({
      clientId: 'fintech_001',
      locale: 'fr-FR',
      debug: true,
    });
  });

  it('copies and freezes the resolved configuration', () => {
    const input: AIJourneyConfig = {
      clientId: 'fintech_001',
      locale: 'en-GB',
      debug: true,
    };
    const resolved = resolveConfig(input);

    input.clientId = 'changed';

    expect(resolved.clientId).toBe('fintech_001');
    expect(Object.isFrozen(resolved)).toBe(true);
    expect(Reflect.set(resolved, 'locale', 'fr-FR')).toBe(false);
  });

  it('rejects unsupported options instead of silently ignoring them', () => {
    expect(() =>
      resolveConfig({ clientId: 'fintech_001', apiKey: 'not-logged' }),
    ).toThrow('Unsupported AIJourney configuration option(s): apiKey.');
  });
});
