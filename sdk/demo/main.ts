import { AIJourney } from '../src';
import type { JourneySDK } from '../src/core/JourneySDK';
import type { ActionRequest, ActionResult } from '../src/types/actions';
import type { FormFieldChange } from '../src/types/forms';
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
const actionTarget =
  document.querySelector<HTMLSelectElement>('#action-target');
const actionStatus = document.querySelector<HTMLElement>('#action-status');
const actionResultOutput = document.querySelector<HTMLElement>(
  '#action-result-output',
);
const viewDetailsResult = document.querySelector<HTMLElement>(
  '#view-details-result',
);
const faqToggle = document.querySelector<HTMLButtonElement>('#faq-toggle');
const faqAnswer = document.querySelector<HTMLElement>('#faq-answer');
const formDemoStatus = document.querySelector<HTMLElement>('#form-demo-status');
const preferenceCategory = document.querySelector<HTMLSelectElement>(
  '#preference-category',
);
const preferenceVariant = document.querySelector<HTMLSelectElement>(
  '#preference-variant',
);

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

function populateTargetSelect(
  select: HTMLSelectElement | null,
  elements: ScreenContext['elements'],
): void {
  if (!select) {
    return;
  }

  const previousValue = select.value;
  select.replaceChildren(
    ...elements.map((element) => {
      const option = document.createElement('option');
      option.value = element.id;
      const label = element.label ?? element.text ?? element.role;
      option.textContent = `${label.slice(0, 64)} (${element.role})`;
      return option;
    }),
  );
  if (elements.some((element) => element.id === previousValue)) {
    select.value = previousValue;
  }
}

function displayScreenContext(context: ScreenContext): void {
  const approvedElements = context.elements.filter(
    (element) => element.permittedActions.length > 0,
  );
  populateTargetSelect(highlightTarget, approvedElements);
  populateTargetSelect(actionTarget, approvedElements);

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

let actionSequence = 0;

function nextActionId(): string {
  actionSequence += 1;
  return `a${actionSequence}`;
}

function showActionResult(result: ActionResult): void {
  if (actionResultOutput) {
    actionResultOutput.textContent = JSON.stringify(result, null, 2);
  }
  if (actionStatus) {
    actionStatus.textContent =
      result.status === 'verified' || result.status === 'executed'
        ? `Action ${result.operation} ${result.status} (${result.code}).`
        : `Action ${result.operation} ${result.status}: ${result.code}.`;
  }
}

async function runAction(request: ActionRequest): Promise<void> {
  if (!assistant) {
    return;
  }

  const result = await assistant.executeAction(request);
  showActionResult(result);
}

function findApprovedElement(
  context: ScreenContext,
  label: string,
): ScreenContext['elements'][number] | undefined {
  return context.elements.find(
    (element) => element.label === label && element.permittedActions.length > 0,
  );
}

async function runNamedClick(label: string): Promise<void> {
  if (!assistant) {
    return;
  }

  const context = assistant.refreshContext();
  displayScreenContext(context);
  const target = findApprovedElement(context, label);
  if (!target) {
    if (actionStatus) {
      actionStatus.textContent = `Target unavailable: ${label}.`;
    }
    return;
  }

  await runAction({
    actionId: nextActionId(),
    op: 'click',
    targetId: target.id,
    screenRev: context.screenRev,
  });
}

async function runSelectedAction(
  op: 'highlight' | 'scroll' | 'click',
): Promise<void> {
  if (!assistant) {
    return;
  }

  const context = assistant.refreshContext();
  displayScreenContext(context);
  const targetId = actionTarget?.value;
  if (!targetId) {
    if (actionStatus) {
      actionStatus.textContent = 'Choose an approved target.';
    }
    return;
  }

  const actionId = nextActionId();
  if (op === 'highlight') {
    await runAction({
      actionId,
      op: 'highlight',
      targetId,
      screenRev: context.screenRev,
    });
  } else if (op === 'scroll') {
    await runAction({
      actionId,
      op: 'scroll',
      targetId,
      screenRev: context.screenRev,
    });
  } else {
    await runAction({
      actionId,
      op: 'click',
      targetId,
      screenRev: context.screenRev,
    });
  }
}

async function runActionControl(kind: string): Promise<void> {
  switch (kind) {
    case 'highlight':
    case 'scroll':
    case 'click':
      await runSelectedAction(kind);
      break;
    case 'clear-highlight':
      await runAction({ actionId: nextActionId(), op: 'clearHighlight' });
      break;
    case 'view-details':
      await runNamedClick('View details');
      break;
    case 'expand-faq':
      await runNamedClick('Expand FAQ');
      break;
    case 'restricted':
      await runNamedClick('Submit application');
      break;
  }
}

document
  .querySelectorAll<HTMLButtonElement>('[data-action-exec]')
  .forEach((button) => {
    button.addEventListener('click', () => {
      void runActionControl(button.dataset.actionExec ?? '');
    });
  });

const variantOptions: Readonly<
  Record<string, readonly { readonly value: string; readonly label: string }[]>
> = {
  LOAN: [
    { value: 'STANDARD', label: 'Standard loan' },
    { value: 'FLEX', label: 'Flexible loan' },
  ],
  ACCOUNT: [
    { value: 'BASIC', label: 'Basic account' },
    { value: 'PLUS', label: 'Plus account' },
  ],
  CARD: [
    { value: 'CLASSIC', label: 'Classic card' },
    { value: 'REWARDS', label: 'Rewards card' },
  ],
};

function syncVariantOptions(): void {
  if (!preferenceCategory || !preferenceVariant) {
    return;
  }

  const options = variantOptions[preferenceCategory.value] ?? [];
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent =
    options.length === 0 ? 'Choose category first' : 'Choose variant';
  preferenceVariant.replaceChildren(
    placeholder,
    ...options.map((optionView) => {
      const option = document.createElement('option');
      option.value = optionView.value;
      option.textContent = optionView.label;
      return option;
    }),
  );
  preferenceVariant.disabled = options.length === 0;
  preferenceVariant.value = '';
}

preferenceCategory?.addEventListener('change', syncVariantOptions);
syncVariantOptions();

let formProposalSequence = 0;

function getDemoFieldIds():
  | {
      readonly categoryId: string;
      readonly variantId: string;
      readonly languageId: string;
      readonly paperlessId: string;
      readonly nameId: string;
      readonly addressId: string;
      readonly incomeId: string;
    }
  | undefined {
  const context = assistant?.refreshContext();
  if (!context) {
    return undefined;
  }
  displayScreenContext(context);
  const findId = (label: string): string | undefined =>
    context.elements.find((element) => element.label === label)?.id;
  const categoryId = findId('Product category');
  const variantId = findId('Product variant');
  const languageId = findId('Preferred language');
  const paperlessId = findId('Paperless statements');
  const nameId = findId('Customer name');
  const addressId = findId('Residential address');
  const incomeId = findId('Monthly income');
  if (
    !categoryId ||
    !variantId ||
    !languageId ||
    !paperlessId ||
    !nameId ||
    !addressId ||
    !incomeId
  ) {
    return undefined;
  }
  return {
    categoryId,
    variantId,
    languageId,
    paperlessId,
    nameId,
    addressId,
    incomeId,
  };
}

function proposeDemoForm(kind: 'valid' | 'partial'): void {
  if (!assistant) {
    return;
  }
  const ids = getDemoFieldIds();
  const context = assistant.refreshContext();
  if (!ids) {
    if (formDemoStatus) {
      formDemoStatus.textContent =
        'Required synthetic form fields are unavailable.';
    }
    return;
  }

  formProposalSequence += 1;
  const proposalId = `demo-form-${formProposalSequence}`;
  const valid = kind === 'valid';
  const changes: FormFieldChange[] = [
    {
      targetId: ids.categoryId,
      operation: 'select',
      value: valid ? 'CARD' : 'ACCOUNT',
    },
    {
      targetId: ids.variantId,
      operation: 'select',
      value: valid ? 'CLASSIC' : 'STANDARD',
      dependsOn: [ids.categoryId],
    },
    {
      targetId: ids.languageId,
      operation: 'fill',
      value: 'EN',
    },
    {
      targetId: ids.paperlessId,
      operation: 'check',
    },
    {
      targetId: ids.nameId,
      operation: 'fill',
      value: 'Asha Rao',
    },
    {
      targetId: ids.addressId,
      operation: 'fill',
      value: '1 Example Road',
    },
    {
      targetId: ids.incomeId,
      operation: 'fill',
      value: '50000',
    },
  ];
  const result = assistant.proposeFormChanges({
    proposalId,
    screenRev: context.screenRev,
    changes,
  });
  if (formDemoStatus) {
    formDemoStatus.textContent =
      result.status === 'ready'
        ? 'Review or edit the local preview in the assistant panel, then confirm. '
        : `Form proposal ${result.status}: ${result.code}.`;
  }
}

document
  .querySelectorAll<HTMLButtonElement>('[data-form-action]')
  .forEach((button) => {
    button.addEventListener('click', () => {
      switch (button.dataset.formAction) {
        case 'propose-valid':
          proposeDemoForm('valid');
          break;
        case 'propose-partial':
          proposeDemoForm('partial');
          break;
        case 'cancel':
          assistant?.cancelFormProposal();
          if (formDemoStatus) {
            formDemoStatus.textContent = 'Pending form proposal cancelled.';
          }
          break;
      }
    });
  });

document
  .querySelector<HTMLButtonElement>('#view-details')
  ?.addEventListener('click', () => {
    if (viewDetailsResult) {
      viewDetailsResult.textContent =
        'Synthetic read-only details: published terms are placeholders in this demo.';
    }
  });

document
  .querySelector<HTMLButtonElement>('#submit-application')
  ?.addEventListener('click', () => {
    if (viewDetailsResult) {
      viewDetailsResult.textContent =
        'Submit application stays manual in this demo.';
    }
  });

faqToggle?.addEventListener('click', () => {
  const expanded = faqToggle.getAttribute('aria-expanded') === 'true';
  const next = !expanded;
  faqToggle.setAttribute('aria-expanded', String(next));
  if (faqAnswer) {
    faqAnswer.hidden = !next;
  }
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
