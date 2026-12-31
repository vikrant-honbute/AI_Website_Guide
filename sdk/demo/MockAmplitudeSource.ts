import { WAVEFORM_BAR_COUNT } from '../src/ui/WaveformRenderer';
import type { AssistantInteractionState } from '../src/types/widget';

type ActiveMockState = Extract<
  AssistantInteractionState,
  'listening' | 'processing' | 'speaking'
>;

export class MockAmplitudeSource {
  readonly #onAmplitudes: (amplitudes: readonly number[]) => void;
  #intervalId: number | undefined;
  #phase = 0;
  #state: ActiveMockState | undefined;

  constructor(onAmplitudes: (amplitudes: readonly number[]) => void) {
    this.#onAmplitudes = onAmplitudes;
    document.addEventListener('visibilitychange', this.#handleVisibilityChange);
  }

  start(state: ActiveMockState): void {
    this.#state = state;
    this.#clearInterval();
    this.#emit(state);
    this.#startInterval();
  }

  stop(): void {
    this.#state = undefined;
    this.#clearInterval();
  }

  destroy(): void {
    this.stop();
    document.removeEventListener(
      'visibilitychange',
      this.#handleVisibilityChange,
    );
  }

  readonly #handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.#clearInterval();
    } else {
      this.#startInterval();
    }
  };

  #startInterval(): void {
    const state = this.#state;
    if (this.#intervalId !== undefined || !state || document.hidden) {
      return;
    }

    this.#intervalId = window.setInterval(() => this.#emit(state), 48);
  }

  #clearInterval(): void {
    if (this.#intervalId === undefined) {
      return;
    }

    window.clearInterval(this.#intervalId);
    this.#intervalId = undefined;
  }

  #emit(state: ActiveMockState): void {
    this.#phase += state === 'processing' ? 0.21 : 0.38;
    const amplitudes = Array.from(
      { length: WAVEFORM_BAR_COUNT },
      (_, index) => {
        const position = index / (WAVEFORM_BAR_COUNT - 1);
        const envelope = 0.3 + 0.7 * (1 - Math.abs(position - 0.5) * 2);
        const pulse = (Math.sin(this.#phase + index * 0.61) + 1) / 2;
        const undertone = (Math.sin(this.#phase * 0.67 - index * 0.24) + 1) / 2;
        const amplitude =
          0.05 + envelope * (0.18 + pulse * 0.48 + undertone * 0.18);

        return Math.min(1, Math.max(0, amplitude));
      },
    );

    this.#onAmplitudes(amplitudes);
  }
}
