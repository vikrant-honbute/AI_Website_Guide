import type { ResolvedWidgetConfig } from '../types/widget';
import type { AssistantInteractionState } from '../types/widget';
import { createWidgetStyles } from './WidgetStyles';
import { closeIcon, assistantIcon } from './icons';
import {
  MicrophoneButton,
  type MicrophoneMuteChange,
} from './MicrophoneButton';
import { WAVEFORM_BAR_COUNT, WaveformRenderer } from './WaveformRenderer';

const RESTING_AMPLITUDES = Array.from(
  { length: WAVEFORM_BAR_COUNT },
  (_, index) => {
    const distanceFromCenter = Math.abs(index - (WAVEFORM_BAR_COUNT - 1) / 2);
    return 0.12 + (1 - distanceFromCenter / 10) * 0.12;
  },
);

export interface AssistantWidgetCallbacks {
  onOpen: () => void;
  onClose: () => void;
  onMicrophoneMuteChange: MicrophoneMuteChange;
}

export class AssistantWidget {
  readonly #host: HTMLDivElement;
  readonly #root: ShadowRoot;
  readonly #launcher: HTMLButtonElement;
  readonly #panel: HTMLElement;
  readonly #status: HTMLElement;
  readonly #microphone: MicrophoneButton;
  readonly #waveform: WaveformRenderer;
  readonly #callbacks: AssistantWidgetCallbacks;
  readonly #view: Window | null;
  #interactionState: AssistantInteractionState = 'idle';
  #transitionFrameId: number | undefined;
  #hideTimerId: number | undefined;
  #open = false;
  #destroyed = false;

  constructor(
    document: Document,
    config: ResolvedWidgetConfig,
    callbacks: AssistantWidgetCallbacks,
  ) {
    this.#callbacks = callbacks;
    this.#view = document.defaultView;
    this.#host = document.createElement('div');
    this.#host.setAttribute('data-ai-journey-host', '');
    this.#host.setAttribute('data-ai-journey-exclude', '');
    this.#host.dataset.position = config.position;
    this.#host.dataset.theme = config.theme;

    if (!this.#host.attachShadow) {
      throw new Error('AIJourney requires browser support for Shadow DOM.');
    }

    this.#root = this.#host.attachShadow({ mode: 'open' });
    this.#root.innerHTML = `
      <style>${createWidgetStyles(config)}</style>
      <div class="form-proposal-slot"></div>
      <div class="widget-shell">
        <button
          class="launcher"
          type="button"
          aria-label="Open AI Journey assistant"
          aria-controls="assistant-widget-panel"
          aria-expanded="false"
        >${assistantIcon}</button>
        <section
          class="assistant-panel"
          id="assistant-widget-panel"
          role="region"
          aria-label="AI Journey voice assistant"
          aria-hidden="true"
          inert
          hidden
        >
          <div class="waveform-slot">
            <div class="waveform" data-mode="idle"></div>
          </div>
          <div class="assistant-status" role="status" aria-live="polite" aria-atomic="true">How can I help?</div>
          <div class="assistant-controls">
            <button
              class="microphone-button"
              type="button"
              aria-label="Mute microphone"
              aria-pressed="false"
            ></button>
            <button class="close-button" type="button" aria-label="Close assistant">${closeIcon}</button>
          </div>
        </section>
      </div>
    `;

    this.#launcher = this.#requireElement<HTMLButtonElement>('.launcher');
    this.#panel = this.#requireElement<HTMLElement>('.assistant-panel');
    this.#status = this.#requireElement<HTMLElement>('.assistant-status');
    const microphoneButton =
      this.#requireElement<HTMLButtonElement>('.microphone-button');
    const closeButton =
      this.#requireElement<HTMLButtonElement>('.close-button');
    const waveformElement = this.#requireElement<HTMLDivElement>('.waveform');

    this.#microphone = new MicrophoneButton(
      microphoneButton,
      this.#handleMicrophoneMuteChange,
    );
    this.#waveform = new WaveformRenderer(waveformElement, config);
    this.#launcher.addEventListener('click', this.#handleLauncherClick);
    closeButton.addEventListener('click', this.#handleCloseClick);

    const mountPoint = document.body ?? document.documentElement;
    if (!mountPoint) {
      throw new Error(
        'AIJourney could not find a document element to mount into.',
      );
    }
    mountPoint.append(this.#host);
  }

  get isOpen(): boolean {
    return this.#open;
  }

  get isMicrophoneMuted(): boolean {
    return this.#microphone.isMuted;
  }

  getFormProposalMount(): HTMLElement {
    this.#assertAlive();
    return this.#requireElement<HTMLElement>('.form-proposal-slot');
  }

  open(): void {
    this.#assertAlive();
    if (this.#open) {
      return;
    }

    this.#clearHideTimer();
    this.#cancelTransitionFrame();
    this.#open = true;
    this.#panel.hidden = false;
    this.#panel.inert = false;
    this.#panel.removeAttribute('aria-hidden');
    this.#panel.removeAttribute('data-open');
    this.#launcher.hidden = true;
    this.#launcher.setAttribute('aria-expanded', 'true');
    if (this.#view) {
      this.#transitionFrameId = this.#view.requestAnimationFrame(() => {
        this.#transitionFrameId = undefined;
        if (this.#open) {
          this.#panel.dataset.open = 'true';
        }
      });
    } else {
      this.#panel.dataset.open = 'true';
    }
    this.#syncWaveformActivity();
  }

  close(): void {
    if (this.#destroyed || (!this.#open && this.#panel.hidden)) {
      return;
    }

    this.#open = false;
    this.#cancelTransitionFrame();
    this.#panel.inert = true;
    this.#panel.setAttribute('aria-hidden', 'true');
    this.#panel.removeAttribute('data-open');
    this.#launcher.hidden = false;
    this.#launcher.setAttribute('aria-expanded', 'false');
    this.#hideTimerId = this.#view?.setTimeout(() => {
      this.#hideTimerId = undefined;
      if (!this.#open) {
        this.#panel.hidden = true;
      }
    }, 200);
    if (!this.#view) {
      this.#panel.hidden = true;
    }
    if (
      this.#root.activeElement &&
      this.#panel.contains(this.#root.activeElement)
    ) {
      this.#launcher.focus();
    }
    this.#syncWaveformActivity();
  }

  setInteractionState(state: AssistantInteractionState): void {
    this.#assertAlive();
    this.#interactionState = state;
    this.#waveform.setMode(state);
    this.#syncWaveformActivity();
    this.#renderStatus();
  }

  setMicrophoneMuted(muted: boolean): void {
    this.#assertAlive();
    this.#microphone.setMuted(muted);
    this.#syncWaveformActivity();
    this.#renderStatus();
  }

  setWaveformAmplitudes(amplitudes: readonly number[]): void {
    this.#assertAlive();
    this.#waveform.setAmplitudes(amplitudes);
  }

  destroy(): void {
    if (this.#destroyed) {
      return;
    }

    this.#destroyed = true;
    this.#cancelTransitionFrame();
    this.#clearHideTimer();
    this.#launcher.removeEventListener('click', this.#handleLauncherClick);
    const closeButton = this.#root.querySelector('.close-button');
    closeButton?.removeEventListener('click', this.#handleCloseClick);
    this.#microphone.destroy();
    this.#waveform.destroy();
    this.#host.remove();
  }

  readonly #handleLauncherClick = (): void => {
    this.#callbacks.onOpen();
    this.#microphone.focus();
  };

  readonly #handleCloseClick = (): void => {
    this.#callbacks.onClose();
    this.#launcher.focus();
  };

  readonly #handleMicrophoneMuteChange: MicrophoneMuteChange = (
    muted,
  ): void => {
    this.#syncWaveformActivity();
    this.#renderStatus();
    this.#callbacks.onMicrophoneMuteChange(muted);
  };

  #syncWaveformActivity(): void {
    const active =
      this.#interactionState === 'listening' ||
      this.#interactionState === 'processing' ||
      this.#interactionState === 'speaking';
    const mutedUserInput =
      this.#interactionState === 'listening' && this.#microphone.isMuted;

    if (this.#open && active && !mutedUserInput) {
      this.#waveform.start();
    } else {
      this.#stopWaveform();
    }
  }

  #stopWaveform(): void {
    this.#waveform.stop();
    this.#waveform.setAmplitudes(RESTING_AMPLITUDES);
  }

  #cancelTransitionFrame(): void {
    if (this.#transitionFrameId === undefined || !this.#view) {
      return;
    }

    this.#view.cancelAnimationFrame(this.#transitionFrameId);
    this.#transitionFrameId = undefined;
  }

  #clearHideTimer(): void {
    if (this.#hideTimerId === undefined || !this.#view) {
      return;
    }

    this.#view.clearTimeout(this.#hideTimerId);
    this.#hideTimerId = undefined;
  }

  #renderStatus(): void {
    const labels: Record<AssistantInteractionState, string> = {
      idle: 'How can I help?',
      connecting: 'Connecting...',
      listening: 'Listening...',
      processing: 'Thinking...',
      speaking: 'Speaking...',
      disconnected: 'Reconnecting...',
      error: 'Something went wrong. Please try again.',
    };

    if (
      this.#microphone.isMuted &&
      (this.#interactionState === 'idle' ||
        this.#interactionState === 'listening')
    ) {
      this.#status.textContent = 'Microphone muted';
      return;
    }

    const label = labels[this.#interactionState];
    this.#status.textContent = this.#microphone.isMuted
      ? `${label} · microphone muted`
      : label;
  }

  #requireElement<ElementType extends Element>(selector: string): ElementType {
    const element = this.#root.querySelector<ElementType>(selector);
    if (!element) {
      throw new Error(
        `AIJourney widget is missing required element "${selector}".`,
      );
    }

    return element;
  }

  #assertAlive(): void {
    if (this.#destroyed) {
      throw new Error('Cannot update a destroyed AIJourney widget.');
    }
  }
}
