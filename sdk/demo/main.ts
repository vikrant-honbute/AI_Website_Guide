import { AIJourney } from '../src';
import type { JourneySDK } from '../src/core/JourneySDK';
import type { AssistantInteractionState } from '../src/types/widget';
import { MockAmplitudeSource } from './MockAmplitudeSource';

const config = {
  clientId: 'local-demo',
  widget: {
    position: 'bottom-right' as const,
    primaryColor: '#2457D6',
    userWaveColor: '#14A87A',
    aiWaveColor: '#3B82F6',
    theme: 'light' as const,
  },
};

const instanceState = document.querySelector<HTMLElement>('#instance-state');
const interactionStateLabel =
  document.querySelector<HTMLElement>('#interaction-state');
const compareResult = document.querySelector<HTMLElement>('#compare-result');
const productType = document.querySelector<HTMLSelectElement>('#product-type');
const screenContextOutput = document.querySelector<HTMLElement>(
  '#screen-context-output',
);

let assistant: JourneySDK | undefined;
let mockAmplitude: MockAmplitudeSource | undefined;
let interactionState: AssistantInteractionState = 'idle';
let removeInteractionSubscription: (() => void) | undefined;
let removeMuteSubscription: (() => void) | undefined;
let removeLifecycleSubscription: (() => void) | undefined;

function isActiveMockState(
  state: AssistantInteractionState,
): state is Extract<
  AssistantInteractionState,
  'listening' | 'processing' | 'speaking'
> {
  return (
    state === 'listening' || state === 'processing' || state === 'speaking'
  );
}

function updateLabels(): void {
  if (instanceState) {
    instanceState.textContent = assistant?.getState() ?? 'Destroyed';
  }
  if (interactionStateLabel) {
    interactionStateLabel.textContent = interactionState;
  }
}

function syncMockAmplitude(): void {
  if (!assistant || !mockAmplitude) {
    return;
  }

  const mutedUserInput =
    interactionState === 'listening' && assistant.isMicrophoneMuted();

  if (
    assistant.getState() !== 'open' ||
    !isActiveMockState(interactionState) ||
    mutedUserInput
  ) {
    mockAmplitude.stop();
    return;
  }

  mockAmplitude.start(interactionState);
}

function destroyAssistant(): void {
  mockAmplitude?.destroy();
  mockAmplitude = undefined;
  removeInteractionSubscription?.();
  removeMuteSubscription?.();
  removeLifecycleSubscription?.();
  assistant?.destroy();
  assistant = undefined;
  interactionState = 'idle';
  updateLabels();
}

function initializeAssistant(): void {
  assistant = AIJourney.init(config);
  mockAmplitude = new MockAmplitudeSource((amplitudes) => {
    assistant?.setWaveformAmplitudes(amplitudes);
  });
  removeInteractionSubscription = assistant.onInteractionStateChange(
    (state) => {
      interactionState = state;
      syncMockAmplitude();
      updateLabels();
    },
  );
  removeMuteSubscription = assistant.onMicrophoneMuteChange(() => {
    syncMockAmplitude();
  });
  removeLifecycleSubscription = assistant.onLifecycleStateChange(() => {
    syncMockAmplitude();
    updateLabels();
  });
  updateLabels();
}

function openAndSetState(state: AssistantInteractionState): void {
  if (!assistant) {
    updateLabels();
    return;
  }

  assistant.open();
  assistant.setInteractionState(state);
  syncMockAmplitude();
  updateLabels();
}

document
  .querySelectorAll<HTMLButtonElement>('[data-action]')
  .forEach((button) => {
    button.addEventListener('click', () => {
      if (!assistant && button.dataset.action !== 'reinitialize') {
        return;
      }

      switch (button.dataset.action) {
        case 'open':
          assistant?.open();
          syncMockAmplitude();
          break;
        case 'close':
          assistant?.close();
          syncMockAmplitude();
          break;
        case 'stop':
          assistant?.stop();
          syncMockAmplitude();
          break;
        case 'mute':
          assistant?.setMicrophoneMuted(true);
          syncMockAmplitude();
          break;
        case 'unmute':
          assistant?.setMicrophoneMuted(false);
          syncMockAmplitude();
          break;
        case 'destroy':
          destroyAssistant();
          break;
        case 'reinitialize':
          if (assistant) {
            destroyAssistant();
          }
          initializeAssistant();
          break;
      }
      updateLabels();
    });
  });

document
  .querySelectorAll<HTMLButtonElement>('[data-state]')
  .forEach((button) => {
    button.addEventListener('click', () => {
      const state = button.dataset.state as
        AssistantInteractionState | undefined;
      if (state) {
        openAndSetState(state);
      }
    });
  });

document
  .querySelector<HTMLButtonElement>('#compare-button')
  ?.addEventListener('click', () => {
    if (compareResult && productType) {
      compareResult.textContent = `${productType.options[productType.selectedIndex]?.text ?? 'Product'} comparison is a local demo placeholder. No offers or terms are loaded.`;
    }
  });

document
  .querySelector<HTMLButtonElement>('#extract-screen-context')
  ?.addEventListener('click', () => {
    if (screenContextOutput) {
      screenContextOutput.textContent = assistant
        ? JSON.stringify(assistant.getScreenContext(), null, 2)
        : JSON.stringify(
            { error: 'Reinitialize the assistant before extracting context.' },
            null,
            2,
          );
    }
  });

window.addEventListener('beforeunload', destroyAssistant, { once: true });

initializeAssistant();
