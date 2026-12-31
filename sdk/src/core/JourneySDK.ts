import { CleanupManager } from './CleanupManager';
import { ScreenContextExtractor } from '../context/ScreenContextExtractor';
import { AssistantWidget } from '../ui/AssistantWidget';
import type { ResolvedAIJourneyConfig } from '../types/config';
import type { LifecycleState } from '../types/lifecycle';
import type { ScreenContext } from '../types/screenContext';
import type { AssistantInteractionState } from '../types/widget';
import { createLogger } from '../utils/logger';

type OnDestroy = (instance: JourneySDK) => void;
export type MicrophoneMuteListener = (muted: boolean) => void;

export class JourneySDK {
  readonly #config: ResolvedAIJourneyConfig;
  readonly #cleanups = new CleanupManager();
  readonly #onDestroy: OnDestroy;
  readonly #log: ReturnType<typeof createLogger>;
  readonly #microphoneMuteListeners = new Set<MicrophoneMuteListener>();
  #screenContextExtractor: ScreenContextExtractor | undefined;
  readonly #lifecycleStateListeners = new Set<
    (state: LifecycleState) => void
  >();
  #widget: AssistantWidget | undefined;
  #state: LifecycleState = 'ready';
  #interactionState: AssistantInteractionState = 'idle';
  #microphoneMuted = false;
  readonly #interactionStateListeners = new Set<
    (state: AssistantInteractionState) => void
  >();

  constructor(config: ResolvedAIJourneyConfig, onDestroy: OnDestroy) {
    this.#config = config;
    this.#onDestroy = onDestroy;
    this.#log = createLogger(config.debug);

    if (typeof document !== 'undefined') {
      this.#screenContextExtractor = new ScreenContextExtractor(
        document,
        config.screenContext,
      );
      this.#cleanups.add(() => this.#screenContextExtractor?.clear());
      const widget = new AssistantWidget(document, config.widget, {
        onOpen: () => this.open(),
        onClose: () => this.close(),
        onMicrophoneMuteChange: (muted) => this.#setMicrophoneMuted(muted),
      });

      this.#widget = widget;
      this.#cleanups.add(() => widget.destroy());
    }

    this.#log('SDK initialized');
  }

  getState(): LifecycleState {
    return this.#state;
  }

  getConfig(): ResolvedAIJourneyConfig {
    return this.#config;
  }

  getScreenContext(): ScreenContext {
    this.#assertNotDestroyed('extract screen context from');
    if (!this.#screenContextExtractor) {
      throw new Error('Screen context extraction requires a browser document.');
    }

    return this.#screenContextExtractor.extract();
  }

  open(): void {
    this.#assertNotDestroyed('open');

    if (this.#state === 'open') {
      return;
    }

    this.#widget?.open();
    this.#state = 'open';
    this.#log('Assistant opened');
    this.#notifyLifecycleStateChange();
  }

  close(): void {
    if (this.#state === 'closed' || this.#state === 'destroyed') {
      return;
    }

    this.stop();
    this.#widget?.close();
    this.#state = 'closed';
    this.#log('Assistant closed');
    this.#notifyLifecycleStateChange();
  }

  stop(): void {
    if (this.#state === 'destroyed') {
      return;
    }

    this.setInteractionState('idle');
  }

  setInteractionState(state: AssistantInteractionState): void {
    this.#assertNotDestroyed('update interaction state on');

    if (this.#interactionState === state) {
      return;
    }

    this.#widget?.setInteractionState(state);
    this.#interactionState = state;
    for (const listener of [...this.#interactionStateListeners]) {
      listener(state);
    }
  }

  onInteractionStateChange(
    listener: (state: AssistantInteractionState) => void,
  ): () => void {
    this.#assertNotDestroyed('subscribe to interaction changes on');
    this.#interactionStateListeners.add(listener);

    const unsubscribe = (): void => {
      this.#interactionStateListeners.delete(listener);
    };
    this.#cleanups.add(unsubscribe);
    return unsubscribe;
  }

  onLifecycleStateChange(
    listener: (state: LifecycleState) => void,
  ): () => void {
    this.#assertNotDestroyed('subscribe to lifecycle changes on');
    this.#lifecycleStateListeners.add(listener);

    const unsubscribe = (): void => {
      this.#lifecycleStateListeners.delete(listener);
    };
    this.#cleanups.add(unsubscribe);
    return unsubscribe;
  }

  setMicrophoneMuted(muted: boolean): void {
    this.#assertNotDestroyed('change the microphone state on');
    this.#widget?.setMicrophoneMuted(muted);
    this.#setMicrophoneMuted(muted);
  }

  isMicrophoneMuted(): boolean {
    return this.#microphoneMuted;
  }

  setWaveformAmplitudes(amplitudes: readonly number[]): void {
    this.#assertNotDestroyed('update the waveform on');
    this.#widget?.setWaveformAmplitudes(amplitudes);
  }

  onMicrophoneMuteChange(listener: MicrophoneMuteListener): () => void {
    this.#assertNotDestroyed('subscribe to microphone changes on');
    this.#microphoneMuteListeners.add(listener);

    const unsubscribe = (): void => {
      this.#microphoneMuteListeners.delete(listener);
    };
    this.#cleanups.add(unsubscribe);
    return unsubscribe;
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

  #setMicrophoneMuted(muted: boolean): void {
    if (this.#microphoneMuted === muted) {
      return;
    }

    this.#microphoneMuted = muted;
    for (const listener of [...this.#microphoneMuteListeners]) {
      listener(muted);
    }
  }

  #notifyLifecycleStateChange(): void {
    for (const listener of [...this.#lifecycleStateListeners]) {
      listener(this.#state);
    }
  }
}
