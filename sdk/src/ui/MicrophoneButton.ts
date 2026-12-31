import { microphoneIcon, mutedMicrophoneIcon } from './icons';

export type MicrophoneMuteChange = (muted: boolean) => void;

export class MicrophoneButton {
  readonly #button: HTMLButtonElement;
  readonly #onMuteChange: MicrophoneMuteChange;
  #muted = false;
  #destroyed = false;

  constructor(button: HTMLButtonElement, onMuteChange: MicrophoneMuteChange) {
    this.#button = button;
    this.#onMuteChange = onMuteChange;
    this.#button.addEventListener('click', this.#handleClick);
    this.#render();
  }

  get isMuted(): boolean {
    return this.#muted;
  }

  setMuted(muted: boolean): void {
    if (this.#destroyed) {
      return;
    }

    this.#muted = muted;
    this.#render();
  }

  focus(): void {
    this.#button.focus();
  }

  destroy(): void {
    if (this.#destroyed) {
      return;
    }

    this.#destroyed = true;
    this.#button.removeEventListener('click', this.#handleClick);
  }

  readonly #handleClick = (): void => {
    this.#muted = !this.#muted;
    this.#render();
    this.#onMuteChange(this.#muted);
  };

  #render(): void {
    this.#button.innerHTML = this.#muted ? mutedMicrophoneIcon : microphoneIcon;
    this.#button.setAttribute('aria-pressed', String(this.#muted));
    this.#button.setAttribute(
      'aria-label',
      this.#muted ? 'Unmute microphone' : 'Mute microphone',
    );
    this.#button.title = this.#muted ? 'Unmute microphone' : 'Mute microphone';
  }
}
