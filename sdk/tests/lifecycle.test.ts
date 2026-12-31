import { afterEach, describe, expect, it, vi } from 'vitest';
import { AIJourney } from '../src';
import { CleanupManager } from '../src/core/CleanupManager';
import type { JourneySDK } from '../src/core/JourneySDK';

const instances: JourneySDK[] = [];

function createInstance(debug = false): JourneySDK {
  const instance = AIJourney.init({ clientId: 'fintech_lifecycle', debug });
  instances.push(instance);
  return instance;
}

afterEach(() => {
  for (const instance of instances) {
    instance.destroy();
  }
  instances.length = 0;
  vi.restoreAllMocks();
});

describe('SDK lifecycle', () => {
  it('supports idempotent open, close, stop, and destroy operations', () => {
    const instance = createInstance();

    instance.open();
    instance.open();
    instance.stop();
    instance.stop();
    expect(instance.getState()).toBe('open');

    instance.close();
    instance.close();
    expect(instance.getState()).toBe('closed');

    instance.open();
    expect(instance.getState()).toBe('open');

    instance.destroy();
    instance.destroy();
    instance.close();
    instance.stop();
    expect(instance.getState()).toBe('destroyed');
    expect(() => instance.open()).toThrow(
      'Cannot open a destroyed AIJourney SDK instance.',
    );
  });

  it('emits lifecycle logs only when debug is enabled', () => {
    const logger = vi.spyOn(console, 'info').mockImplementation(() => {});
    const instance = createInstance(true);

    instance.open();
    instance.close();
    instance.destroy();

    expect(logger.mock.calls.map(([message]) => message)).toEqual([
      '[AIJourney] SDK initialized',
      '[AIJourney] Assistant opened',
      '[AIJourney] Assistant closed',
      '[AIJourney] SDK destroyed',
    ]);

    logger.mockClear();
    createInstance(false);
    expect(logger).not.toHaveBeenCalled();
  });

  it('notifies interaction and microphone subscribers and cleans them up', () => {
    const instance = createInstance();
    const interactions: string[] = [];
    const microphone: boolean[] = [];
    const lifecycle: string[] = [];
    instance.onInteractionStateChange((state) => interactions.push(state));
    instance.onMicrophoneMuteChange((muted) => microphone.push(muted));
    instance.onLifecycleStateChange((state) => lifecycle.push(state));

    instance.open();
    instance.setInteractionState('speaking');
    instance.setMicrophoneMuted(true);
    instance.stop();
    instance.close();
    instance.destroy();

    expect(interactions).toEqual(['speaking', 'idle']);
    expect(microphone).toEqual([true]);
    expect(lifecycle).toEqual(['open', 'closed']);
  });
});

describe('cleanup manager', () => {
  it('runs registered cleanup tasks once in reverse registration order', () => {
    const cleanup = new CleanupManager();
    const disposed: string[] = [];

    cleanup.add(() => disposed.push('first'));
    cleanup.add(() => disposed.push('second'));
    cleanup.dispose();
    cleanup.dispose();

    expect(disposed).toEqual(['second', 'first']);
  });

  it('runs cleanup registered after disposal immediately', () => {
    const cleanup = new CleanupManager();
    let disposed = false;

    cleanup.dispose();
    cleanup.add(() => {
      disposed = true;
    });

    expect(disposed).toBe(true);
  });

  it('runs remaining cleanup tasks and reports failures', () => {
    const cleanup = new CleanupManager();
    let laterTaskRan = false;

    cleanup.add(() => {
      throw new Error('cleanup failed');
    });
    cleanup.add(() => {
      laterTaskRan = true;
    });

    expect(() => cleanup.dispose()).toThrow(AggregateError);
    expect(laterTaskRan).toBe(true);
  });
});
