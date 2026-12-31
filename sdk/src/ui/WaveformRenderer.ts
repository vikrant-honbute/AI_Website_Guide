import type { AssistantInteractionState } from '../types/widget';
import type { ResolvedWidgetConfig } from '../types/widget';

export const WAVEFORM_BAR_COUNT = 20;

const IDLE_AMPLITUDES = Array.from(
  { length: WAVEFORM_BAR_COUNT },
  (_, index) => {
    const distanceFromCenter = Math.abs(index - (WAVEFORM_BAR_COUNT - 1) / 2);
    return 0.12 + (1 - distanceFromCenter / 10) * 0.12;
  },
);

export class WaveformRenderer {
  readonly #element: HTMLDivElement;
  readonly #document: Document;
  readonly #view: Window | null;
  readonly #mediaQuery: MediaQueryList | undefined;
  readonly #colors: ResolvedWidgetConfig;
  readonly #bars: HTMLSpanElement[];
  #targetAmplitudes = [...IDLE_AMPLITUDES];
  #displayedAmplitudes = [...IDLE_AMPLITUDES];
  #frameId: number | undefined;
  #running = false;
  #destroyed = false;
  #reducedMotion: boolean;

  constructor(element: HTMLDivElement, colors: ResolvedWidgetConfig) {
    this.#element = element;
    this.#document = element.ownerDocument;
    this.#view = this.#document.defaultView;
    this.#colors = colors;
    this.#mediaQuery = this.#view?.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    );
    this.#reducedMotion = this.#mediaQuery?.matches ?? false;
    this.#bars = Array.from({ length: WAVEFORM_BAR_COUNT }, () => {
      const bar = this.#document.createElement('span');
      bar.className = 'waveform-bar';
      bar.setAttribute('aria-hidden', 'true');
      element.append(bar);
      return bar;
    });

    this.#element.setAttribute('aria-hidden', 'true');
    this.#element.dataset.mode = 'idle';
    this.#renderAmplitudes();
    this.setMode('idle');
    this.#document.addEventListener(
      'visibilitychange',
      this.#handleVisibilityChange,
    );
    this.#mediaQuery?.addEventListener(
      'change',
      this.#handleMotionPreferenceChange,
    );
  }

  setMode(mode: AssistantInteractionState): void {
    this.#assertAlive();
    this.#element.dataset.mode = mode;

    const colorByMode: Record<AssistantInteractionState, string> = {
      idle: this.#colors.primaryColor,
      connecting: this.#colors.primaryColor,
      listening: this.#colors.userWaveColor,
      processing: '#8B5CF6',
      speaking: this.#colors.aiWaveColor,
      disconnected: '#94A3B8',
      error: '#EF4444',
    };

    this.#element.style.setProperty('--wave-color', colorByMode[mode]);
  }

  setAmplitudes(amplitudes: readonly number[]): void {
    this.#assertAlive();

    if (amplitudes.length === 0) {
      throw new RangeError(
        'WaveformRenderer requires at least one normalized amplitude.',
      );
    }

    for (const amplitude of amplitudes) {
      if (!Number.isFinite(amplitude) || amplitude < 0 || amplitude > 1) {
        throw new RangeError(
          'Waveform amplitudes must be finite numbers between 0 and 1.',
        );
      }
    }

    this.#targetAmplitudes = this.#resampleAmplitudes(amplitudes);

    if (!this.#running || this.#reducedMotion) {
      this.#displayedAmplitudes = [...this.#targetAmplitudes];
      this.#renderAmplitudes();
      return;
    }

    this.#scheduleFrame();
  }

  start(): void {
    this.#assertAlive();
    this.#running = true;

    if (this.#reducedMotion) {
      this.#displayedAmplitudes = [...this.#targetAmplitudes];
      this.#renderAmplitudes();
      return;
    }

    this.#scheduleFrame();
  }

  stop(): void {
    this.#running = false;
    this.#cancelFrame();
  }

  destroy(): void {
    if (this.#destroyed) {
      return;
    }

    this.stop();
    this.#destroyed = true;
    this.#document.removeEventListener(
      'visibilitychange',
      this.#handleVisibilityChange,
    );
    this.#mediaQuery?.removeEventListener(
      'change',
      this.#handleMotionPreferenceChange,
    );
    this.#element.replaceChildren();
  }

  #scheduleFrame(): void {
    if (
      !this.#running ||
      this.#reducedMotion ||
      this.#document.hidden ||
      this.#frameId !== undefined ||
      !this.#view
    ) {
      return;
    }

    this.#frameId = this.#view.requestAnimationFrame(this.#animate);
  }

  readonly #animate = (): void => {
    this.#frameId = undefined;

    if (!this.#running || this.#reducedMotion || this.#document.hidden) {
      return;
    }

    let unsettled = false;

    for (let index = 0; index < this.#bars.length; index += 1) {
      const current = this.#displayedAmplitudes[index] ?? 0;
      const target = this.#targetAmplitudes[index] ?? 0;
      const difference = target - current;
      const next =
        Math.abs(difference) < 0.015 ? target : current + difference * 0.28;

      if (next !== target) {
        unsettled = true;
      }

      this.#displayedAmplitudes[index] = next;
      this.#renderBar(index, next);
    }

    if (unsettled) {
      this.#scheduleFrame();
    }
  };

  readonly #handleVisibilityChange = (): void => {
    if (this.#document.hidden) {
      this.#cancelFrame();
    } else {
      this.#scheduleFrame();
    }
  };

  readonly #handleMotionPreferenceChange = (
    event: MediaQueryListEvent,
  ): void => {
    this.#reducedMotion = event.matches;

    if (this.#reducedMotion) {
      this.#cancelFrame();
      this.#displayedAmplitudes = [...this.#targetAmplitudes];
      this.#renderAmplitudes();
    } else {
      this.#scheduleFrame();
    }
  };

  #renderAmplitudes(): void {
    for (let index = 0; index < this.#bars.length; index += 1) {
      this.#renderBar(index, this.#displayedAmplitudes[index] ?? 0);
    }
  }

  #resampleAmplitudes(amplitudes: readonly number[]): number[] {
    if (amplitudes.length === WAVEFORM_BAR_COUNT) {
      return [...amplitudes];
    }

    if (amplitudes.length === 1) {
      return Array.from(
        { length: WAVEFORM_BAR_COUNT },
        () => amplitudes[0] ?? 0,
      );
    }

    const positionScale = (amplitudes.length - 1) / (WAVEFORM_BAR_COUNT - 1);

    return Array.from({ length: WAVEFORM_BAR_COUNT }, (_, index) => {
      const position = index * positionScale;
      const left = Math.floor(position);
      const right = Math.min(left + 1, amplitudes.length - 1);
      const fraction = position - left;
      const leftAmplitude = amplitudes[left] ?? 0;
      const rightAmplitude = amplitudes[right] ?? 0;

      return leftAmplitude + (rightAmplitude - leftAmplitude) * fraction;
    });
  }

  #renderBar(index: number, amplitude: number): void {
    const bar = this.#bars[index];
    if (bar) {
      bar.style.height = `${Math.round(4 + amplitude * 25)}px`;
    }
  }

  #cancelFrame(): void {
    if (this.#frameId === undefined || !this.#view) {
      return;
    }

    this.#view.cancelAnimationFrame(this.#frameId);
    this.#frameId = undefined;
  }

  #assertAlive(): void {
    if (this.#destroyed) {
      throw new Error('Cannot update a destroyed WaveformRenderer.');
    }
  }
}
