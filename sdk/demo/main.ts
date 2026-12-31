import { AIJourney } from '../src';
import type { JourneySDK } from '../src/core/JourneySDK';
import type { ScreenContext } from '../src/types/screenContext';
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
const comparisonCard = document.querySelector<HTMLElement>('.comparison-card');
const observationState =
  document.querySelector<HTMLElement>('#observation-state');
const screenRevision = document.querySelector<HTMLElement>('#screen-revision');
const screenContextOutput = document.querySelector<HTMLElement>(
  '#screen-context-output',
);
const highlightTarget =
  document.querySelector<HTMLSelectElement>('#highlight-target');
const highlightStatus =
  document.querySelector<HTMLElement>('#highlight-status');

let assistant: JourneySDK | undefined;
let mockAmplitude: MockAmplitudeSource | undefined;
let interactionState: AssistantInteractionState = 'idle';
let removeInteractionSubscription: (() => void) | undefined;
let removeMuteSubscription: (() => void) | undefined;
let removeLifecycleSubscription: (() => void) | undefined;
let removeScreenSubscription: (() => void) | undefined;
let isObserving = false;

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
  if (observationState) {
    observationState.textContent = isObserving ? 'Observing' : 'Stopped';
  }
}

function displayScreenContext(context: ScreenContext): void {
  if (highlightTarget) {
    const previousValue = highlightTarget.value;
    const options = context.elements.filter(
      (element) => element.permittedActions.length > 0,
    );
    highlightTarget.replaceChildren(
      ...options.map((element) => {
        const option = document.createElement('option');
        option.value = element.id;
        const label = element.label ?? element.text ?? element.role;
        option.textContent = `${label.slice(0, 64)} (${element.role})`;
        return option;
      }),
    );
    if (options.some((element) => element.id === previousValue)) {
      highlightTarget.value = previousValue;
    }
  }

  if (screenContextOutput) {
    screenContextOutput.textContent = JSON.stringify(context, null, 2);
  }
  if (screenRevision) {
    screenRevision.textContent = String(context.screenRev);
  }
}

function addObservationSample(): void {
  if (!comparisonCard || comparisonCard.querySelector('#observation-sample')) {
    return;
  }

  const sample = document.createElement('button');
  sample.id = 'observation-sample';
  sample.className = 'observation-sample';
  sample.type = 'button';
  sample.textContent = 'Local observation sample';
  sample.setAttribute('data-ai-journey-label', 'Local observation sample');
  sample.setAttribute('data-ai-journey-actions', 'activate');
  comparisonCard.append(sample);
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
  removeScreenSubscription?.();
  isObserving = false;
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
  removeScreenSubscription = assistant.on('screen:changed', (event) => {
    displayScreenContext(event.context);
  });
  displayScreenContext(assistant.getScreenContext());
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
  .querySelectorAll<HTMLButtonElement>('[data-observation-action]')
  .forEach((button) => {
    button.addEventListener('click', () => {
      if (!assistant) {
        return;
      }

      switch (button.dataset.observationAction) {
        case 'start':
          assistant.startObserving();
          isObserving = true;
          displayScreenContext(assistant.getScreenContext());
          break;
        case 'stop':
          assistant.stopObserving();
          isObserving = false;
          break;
        case 'refresh':
          displayScreenContext(assistant.refreshContext());
          break;
      }
      updateLabels();
    });
  });

document
  .querySelectorAll<HTMLButtonElement>('[data-sample-action]')
  .forEach((button) => {
    button.addEventListener('click', () => {
      if (!comparisonCard) {
        return;
      }

      const sample = comparisonCard.querySelector<HTMLButtonElement>(
        '#observation-sample',
      );
      switch (button.dataset.sampleAction) {
        case 'add':
          addObservationSample();
          break;
        case 'remove':
          sample?.remove();
          break;
        case 'toggle-disabled':
          if (sample) {
            sample.disabled = !sample.disabled;
          }
          break;
      }
      if (assistant) {
        displayScreenContext(assistant.refreshContext());
      }
    });
  });

document
  .querySelectorAll<HTMLButtonElement>('[data-highlight-action]')
  .forEach((button) => {
    button.addEventListener('click', () => {
      if (!assistant) {
        return;
      }

      if (button.dataset.highlightAction === 'clear') {
        assistant.clearHighlight();
        if (highlightStatus) {
          highlightStatus.textContent = 'Highlight cleared.';
        }
        return;
      }

      const context = assistant.refreshContext();
      displayScreenContext(context);
      const result = assistant.highlight(highlightTarget?.value ?? '', {
        screenRev: context.screenRev,
      });
      if (highlightStatus) {
        highlightStatus.textContent = result.success
          ? 'Target highlighted. Scroll to move it off-screen or remove a sample to see automatic clearing.'
          : `Highlight unavailable: ${result.reason}.`;
      }
    });
  });

window.addEventListener('beforeunload', destroyAssistant, { once: true });

initializeAssistant();
