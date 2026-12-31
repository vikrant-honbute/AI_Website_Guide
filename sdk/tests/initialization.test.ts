import { afterEach, describe, expect, it } from 'vitest';
import { AIJourney, version } from '../src';
import type { AIJourneyConfig } from '../src/types/config';
import type { JourneySDK } from '../src/core/JourneySDK';

const instances: JourneySDK[] = [];

function initialize(config: AIJourneyConfig): JourneySDK {
  const instance = AIJourney.init(config);
  instances.push(instance);
  return instance;
}

afterEach(() => {
  for (const instance of instances) {
    instance.destroy();
  }
  instances.length = 0;
});

describe('AIJourney initialization', () => {
  it('creates a ready instance and preserves the version export', () => {
    const instance = initialize({ clientId: 'fintech_001' });

    expect(version).toBe('1.0.0');
    expect(instance.getState()).toBe('ready');
    expect(instance.getConfig().clientId).toBe('fintech_001');
    expect(AIJourney.version).toBe(version);
  });

  it('returns the active instance for equivalent resolved configurations', () => {
    const first = initialize({ clientId: 'fintech_001' });
    const equivalent = initialize({
      clientId: 'fintech_001',
      locale: 'en-IN',
      debug: false,
    });

    expect(equivalent).toBe(first);
  });

  it('rejects a conflicting configuration without replacing the active instance', () => {
    const active = initialize({ clientId: 'fintech_001' });

    expect(() =>
      AIJourney.init({ clientId: 'another_client', debug: true }),
    ).toThrow(
      'AIJourney is already initialized with a different configuration.',
    );
    expect(AIJourney.init({ clientId: 'fintech_001' })).toBe(active);
  });

  it('treats a different widget configuration as a conflict', () => {
    const active = initialize({ clientId: 'fintech_001' });

    expect(() =>
      AIJourney.init({
        clientId: 'fintech_001',
        widget: { position: 'bottom-left' },
      }),
    ).toThrow(
      'AIJourney is already initialized with a different configuration.',
    );
    expect(AIJourney.init({ clientId: 'fintech_001' })).toBe(active);
  });

  it('treats different screen context limits as a configuration conflict', () => {
    const active = initialize({ clientId: 'fintech_001' });

    expect(() =>
      AIJourney.init({
        clientId: 'fintech_001',
        screenContext: { maxElements: 10 },
      }),
    ).toThrow(
      'AIJourney is already initialized with a different configuration.',
    );
    expect(AIJourney.init({ clientId: 'fintech_001' })).toBe(active);
  });

  it('allows a new instance after destroy without letting an old instance affect it', () => {
    const oldInstance = initialize({ clientId: 'fintech_001' });
    oldInstance.destroy();
    const newInstance = initialize({ clientId: 'fintech_002' });

    oldInstance.destroy();

    expect(newInstance.getState()).toBe('ready');
    expect(AIJourney.init({ clientId: 'fintech_002' })).toBe(newInstance);
  });
});
