import { CleanupManager } from './CleanupManager';
import type { ResolvedAIJourneyConfig } from '../types/config';
import type { LifecycleState } from '../types/lifecycle';
import { createLogger } from '../utils/logger';

type OnDestroy = (instance: JourneySDK) => void;

export class JourneySDK {
  readonly #config: ResolvedAIJourneyConfig;
  readonly #cleanups = new CleanupManager();
  readonly #onDestroy: OnDestroy;
  readonly #log: ReturnType<typeof createLogger>;
  #state: LifecycleState = 'ready';

  constructor(config: ResolvedAIJourneyConfig, onDestroy: OnDestroy) {
    this.#config = config;
    this.#onDestroy = onDestroy;
    this.#log = createLogger(config.debug);
    this.#log('SDK initialized');
  }

  getState(): LifecycleState {
    return this.#state;
  }

  getConfig(): ResolvedAIJourneyConfig {
    return this.#config;
  }

  open(): void {
    this.#assertNotDestroyed('open');

    if (this.#state === 'open') {
      return;
    }

    this.#state = 'open';
    this.#log('Assistant opened');
  }

  close(): void {
    if (this.#state === 'closed' || this.#state === 'destroyed') {
      return;
    }

    this.stop();
    this.#state = 'closed';
    this.#log('Assistant closed');
  }

  stop(): void {
    if (this.#state === 'destroyed') {
      return;
    }
  }

  destroy(): void {
    if (this.#state === 'destroyed') {
      return;
    }

    this.#state = 'destroyed';

    try {
      this.#cleanups.dispose();
    } finally {
      this.#onDestroy(this);
      this.#log('SDK destroyed');
    }
  }

  #assertNotDestroyed(operation: string): void {
    if (this.#state === 'destroyed') {
      throw new Error(
        `Cannot ${operation} a destroyed AIJourney SDK instance. Initialize a new instance instead.`,
      );
    }
  }
}
