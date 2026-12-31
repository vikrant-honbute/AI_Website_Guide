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
      widget: {
        position: 'bottom-right',
        primaryColor: '#2563EB',
        userWaveColor: '#10B981',
        aiWaveColor: '#3B82F6',
        theme: 'light',
      },
      screenContext: {
        maxElements: 100,
        maxTextLength: 200,
        maxOptionsPerElement: 25,
      },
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
      widget: {
        position: 'bottom-right',
        primaryColor: '#2563EB',
        userWaveColor: '#10B981',
        aiWaveColor: '#3B82F6',
        theme: 'light',
      },
      screenContext: {
        maxElements: 100,
        maxTextLength: 200,
        maxOptionsPerElement: 25,
      },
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

  it('validates, resolves, and freezes widget options', () => {
    const widget = {
      position: 'bottom-left' as const,
      primaryColor: '#112233',
      userWaveColor: '#22AA77',
      aiWaveColor: '#3366FF',
      theme: 'dark' as const,
    };
    const resolved = resolveConfig({
      clientId: 'fintech_001',
      widget,
    });

    widget.primaryColor = '#FFFFFF';

    expect(resolved.widget).toEqual({
      position: 'bottom-left',
      primaryColor: '#112233',
      userWaveColor: '#22AA77',
      aiWaveColor: '#3366FF',
      theme: 'dark',
    });
    expect(Object.isFrozen(resolved.widget)).toBe(true);
    expect(() =>
      resolveConfig({
        clientId: 'fintech_001',
        widget: { position: 'center' },
      }),
    ).toThrow('"widget.position" must be "bottom-right" or "bottom-left".');
    expect(() =>
      resolveConfig({
        clientId: 'fintech_001',
        widget: { theme: null },
      }),
    ).toThrow('"widget.theme" must be "light" or "dark".');
    expect(() =>
      resolveConfig({
        clientId: 'fintech_001',
        widget: { primaryColor: 'red' },
      }),
    ).toThrow('"widget.primaryColor" must be a hexadecimal color');
  });

  it('validates and freezes screen context extraction limits', () => {
    const screenContext = { maxElements: 12, maxTextLength: 80 };
    const resolved = resolveConfig({
      clientId: 'fintech_001',
      screenContext,
    });

    screenContext.maxElements = 1;

    expect(resolved.screenContext).toEqual({
      maxElements: 12,
      maxTextLength: 80,
      maxOptionsPerElement: 25,
    });
    expect(Object.isFrozen(resolved.screenContext)).toBe(true);
    expect(() =>
      resolveConfig({
        clientId: 'fintech_001',
        screenContext: { maxElements: 0 },
      }),
    ).toThrow(
      '"screenContext.maxElements" must be an integer between 1 and 500.',
    );
  });
});
