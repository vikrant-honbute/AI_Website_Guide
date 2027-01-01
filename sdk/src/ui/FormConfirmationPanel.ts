import type {
  FormExecutionResult,
  FormFieldOperation,
  FormUndoResult,
} from '../types/forms';
import type { FieldClassification } from '../types/privacy';

export type FormPanelFieldKind = 'text' | 'select' | 'toggle';

export interface FormPanelSelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled: boolean;
}

export interface FormPanelFieldView {
  readonly targetId: string;
  readonly label: string;
  readonly operation: FormFieldOperation;
  readonly classification: FieldClassification | undefined;
  readonly requiresConsent: boolean;
  readonly dependsOn: readonly string[];
  readonly kind: FormPanelFieldKind;
  readonly value?: string;
  readonly checked?: boolean;
  readonly options?: readonly FormPanelSelectOption[];
}

export interface FormPanelValidation {
  readonly fieldErrors: ReadonlyMap<string, string>;
  readonly requiresConsent: boolean;
  readonly consentChecked: boolean;
  readonly canConfirm: boolean;
}

export interface FormConfirmationPanelCallbacks {
  onValueChange: (targetId: string, value: string) => void;
  onToggleChange: (targetId: string, checked: boolean) => void;
  onRemove: (targetId: string) => void;
  onConsentChange: (checked: boolean) => void;
  onConfirm: () => void;
  onCancel: () => void;
  onUndo: () => void;
  onClose: () => void;
}

interface FieldElements {
  readonly error: HTMLElement;
}

export class FormConfirmationPanel {
  readonly #document: Document;
  readonly #host: HTMLElement;
  readonly #callbacks: FormConfirmationPanelCallbacks;
  #panel: HTMLElement | undefined;
  #fieldsContainer: HTMLElement | undefined;
  #fieldElements = new Map<string, FieldElements>();
  #consentRow: HTMLElement | undefined;
  #consentInput: HTMLInputElement | undefined;
  #actions: HTMLElement | undefined;
  #confirmButton: HTMLButtonElement | undefined;
  #cancelButton: HTMLButtonElement | undefined;
  #status: HTMLElement | undefined;
  #results: HTMLElement | undefined;
  #resultActions: HTMLElement | undefined;
  #undoButton: HTMLButtonElement | undefined;
  #closeButton: HTMLButtonElement | undefined;
  #title: HTMLElement | undefined;
  #note: HTMLElement | undefined;
  #labels = new Map<string, string>();
  #destroyed = false;

  constructor(host: HTMLElement, callbacks: FormConfirmationPanelCallbacks) {
    this.#document = host.ownerDocument;
    this.#host = host;
    this.#callbacks = callbacks;
  }

  show(
    proposalId: string,
    fields: readonly FormPanelFieldView[],
    validation: FormPanelValidation,
  ): void {
    if (this.#destroyed) {
      return;
    }

    this.clear();
    this.#labels = new Map(
      fields.map((field) => [field.targetId, field.label]),
    );
    const panel = this.#document.createElement('section');
    panel.className = 'form-proposal-panel';
    panel.dataset.proposalId = proposalId;
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Review form changes');

    const header = this.#document.createElement('div');
    header.className = 'form-proposal-header';
    const heading = this.#document.createElement('div');
    const eyebrow = this.#document.createElement('p');
    eyebrow.className = 'form-proposal-eyebrow';
    eyebrow.textContent = 'CONFIRM CHANGES';
    this.#title = this.#document.createElement('h2');
    this.#title.className = 'form-proposal-title';
    this.#title.textContent = 'Review form changes';
    heading.append(eyebrow, this.#title);
    const count = this.#document.createElement('span');
    count.className = 'form-proposal-count';
    count.textContent = `${fields.length} ${fields.length === 1 ? 'field' : 'fields'}`;
    header.append(heading, count);

    this.#note = this.#document.createElement('p');
    this.#note.className = 'form-proposal-note';
    this.#note.textContent =
      'Review or edit each value. Nothing changes until you confirm.';

    this.#fieldsContainer = this.#document.createElement('div');
    this.#fieldsContainer.className = 'form-proposal-fields';
    this.#fieldElements = new Map();

    for (const field of fields) {
      const fieldElement = this.#createField(field);
      this.#fieldsContainer.append(fieldElement);
    }

    this.#consentRow = this.#document.createElement('label');
    this.#consentRow.className = 'form-proposal-consent';
    this.#consentInput = this.#document.createElement('input');
    this.#consentInput.type = 'checkbox';
    this.#consentInput.className = 'form-proposal-consent-input';
    const consentText = this.#document.createElement('span');
    consentText.textContent =
      'I consent to local processing of the personal fields marked Consent required.';
    this.#consentRow.append(this.#consentInput, consentText);
    this.#consentRow.hidden = !validation.requiresConsent;
    this.#consentInput.addEventListener('change', () => {
      this.#callbacks.onConsentChange(this.#consentInput?.checked === true);
    });

    this.#actions = this.#document.createElement('div');
    this.#actions.className = 'form-proposal-actions';
    this.#cancelButton = this.#document.createElement('button');
    this.#cancelButton.type = 'button';
    this.#cancelButton.className = 'form-proposal-cancel';
    this.#cancelButton.textContent = 'Cancel';
    this.#cancelButton.addEventListener('click', () => {
      this.#callbacks.onCancel();
    });
    this.#confirmButton = this.#document.createElement('button');
    this.#confirmButton.type = 'button';
    this.#confirmButton.className = 'form-proposal-confirm';
    this.#confirmButton.textContent = 'Apply changes';
    this.#confirmButton.addEventListener('click', () => {
      this.#callbacks.onConfirm();
    });
    this.#actions.append(this.#cancelButton, this.#confirmButton);

    this.#status = this.#document.createElement('p');
    this.#status.className = 'form-proposal-status';
    this.#status.setAttribute('role', 'status');
    this.#status.setAttribute('aria-live', 'polite');
    this.#status.hidden = true;

    this.#results = this.#document.createElement('div');
    this.#results.className = 'form-proposal-results';
    this.#results.hidden = true;

    this.#resultActions = this.#document.createElement('div');
    this.#resultActions.className = 'form-proposal-result-actions';
    this.#resultActions.hidden = true;
    this.#undoButton = this.#document.createElement('button');
    this.#undoButton.type = 'button';
    this.#undoButton.className = 'form-proposal-undo';
    this.#undoButton.textContent = 'Undo changes';
    this.#undoButton.addEventListener('click', () => {
      this.#callbacks.onUndo();
    });
    this.#closeButton = this.#document.createElement('button');
    this.#closeButton.type = 'button';
    this.#closeButton.className = 'form-proposal-close';
    this.#closeButton.textContent = 'Close';
    this.#closeButton.addEventListener('click', () => {
      this.#callbacks.onClose();
    });
    this.#resultActions.append(this.#undoButton, this.#closeButton);
    this.#resultActions.hidden = true;

    panel.append(
      header,
      this.#note,
      this.#fieldsContainer,
      this.#consentRow,
      this.#actions,
      this.#status,
      this.#results,
      this.#resultActions,
    );
    this.#panel = panel;
    this.#host.append(panel);
    this.updateValidation(validation);
  }

  updateValidation(validation: FormPanelValidation): void {
    if (!this.#panel) {
      return;
    }

    for (const [targetId, elements] of this.#fieldElements) {
      const error = validation.fieldErrors.get(targetId);
      elements.error.textContent = error ?? '';
      elements.error.hidden = error === undefined;
    }

    if (this.#consentRow && this.#consentInput) {
      this.#consentRow.hidden = !validation.requiresConsent;
      this.#consentInput.checked =
        validation.requiresConsent && validation.consentChecked;
      this.#consentInput.disabled = !validation.requiresConsent;
    }
    if (this.#confirmButton) {
      this.#confirmButton.disabled = !validation.canConfirm;
    }
  }

  setExecuting(): void {
    if (!this.#panel) {
      return;
    }

    this.#setEditingDisabled(true);
    if (this.#confirmButton) {
      this.#confirmButton.disabled = true;
      this.#confirmButton.textContent = 'Applying...';
    }
    if (this.#status) {
      this.#status.textContent = 'Applying changes...';
      this.#status.hidden = false;
    }
    if (this.#results) {
      this.#results.hidden = true;
    }
    if (this.#resultActions) {
      this.#resultActions.hidden = true;
    }
  }

  setResult(
    result: FormExecutionResult | FormUndoResult,
    kind: 'execution' | 'undo',
  ): void {
    if (!this.#panel) {
      return;
    }

    this.#setEditingDisabled(true);
    if (this.#fieldsContainer) {
      this.#fieldsContainer.hidden = true;
      this.#fieldsContainer.replaceChildren();
    }
    if (this.#consentRow) {
      this.#consentRow.hidden = true;
    }
    if (this.#actions) {
      this.#actions.hidden = true;
    }
    if (this.#note) {
      this.#note.hidden = true;
    }
    if (this.#title) {
      this.#title.textContent =
        kind === 'undo' ? 'Undo result' : 'Form changes result';
    }
    if (this.#status) {
      this.#status.textContent = summarizeResult(result.status, kind);
      this.#status.hidden = false;
    }
    if (this.#results) {
      this.#results.replaceChildren(...this.#createResultRows(result));
      this.#results.hidden = false;
    }
    if (this.#resultActions) {
      this.#resultActions.hidden = false;
    }
    if (this.#undoButton) {
      this.#undoButton.hidden = !(
        kind === 'execution' &&
        'undoAvailable' in result &&
        result.undoAvailable
      );
    }
  }

  clear(): void {
    this.#panel?.remove();
    this.#panel = undefined;
    this.#fieldsContainer = undefined;
    this.#fieldElements.clear();
    this.#consentRow = undefined;
    this.#consentInput = undefined;
    this.#actions = undefined;
    this.#confirmButton = undefined;
    this.#cancelButton = undefined;
    this.#status = undefined;
    this.#results = undefined;
    this.#resultActions = undefined;
    this.#undoButton = undefined;
    this.#closeButton = undefined;
    this.#title = undefined;
    this.#note = undefined;
    this.#labels.clear();
  }

  destroy(): void {
    if (this.#destroyed) {
      return;
    }

    this.clear();
    this.#destroyed = true;
  }

  #createField(field: FormPanelFieldView): HTMLElement {
    const wrapper = this.#document.createElement('div');
    wrapper.className = 'form-proposal-field';
    wrapper.dataset.targetId = field.targetId;

    const header = this.#document.createElement('div');
    header.className = 'form-proposal-field-head';
    const label = this.#document.createElement('span');
    label.className = 'form-proposal-field-label';
    label.textContent = field.label || field.targetId;
    const badge = this.#document.createElement('span');
    badge.className = 'form-proposal-badge';
    badge.textContent = field.requiresConsent ? 'Consent required' : 'Public';
    if (field.requiresConsent) {
      badge.dataset.consent = 'true';
    }
    const remove = this.#document.createElement('button');
    remove.type = 'button';
    remove.className = 'form-proposal-remove';
    remove.textContent = 'Remove';
    remove.setAttribute(
      'aria-label',
      `Remove ${field.label || field.targetId}`,
    );
    remove.addEventListener('click', () => {
      this.#callbacks.onRemove(field.targetId);
    });
    header.append(label, badge, remove);

    wrapper.append(header);

    let control: HTMLElement;
    if (field.kind === 'toggle') {
      const toggle = this.#document.createElement('label');
      toggle.className = 'form-proposal-toggle';
      const checkbox = this.#document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'form-proposal-toggle-input';
      checkbox.checked = field.checked === true;
      const text = this.#document.createElement('span');
      text.textContent = checkbox.checked ? 'Checked' : 'Unchecked';
      checkbox.addEventListener('change', () => {
        text.textContent = checkbox.checked ? 'Checked' : 'Unchecked';
        this.#callbacks.onToggleChange(field.targetId, checkbox.checked);
      });
      toggle.append(checkbox, text);
      control = toggle;
    } else if (
      field.kind === 'select' &&
      field.options &&
      field.options.length > 0
    ) {
      const select = this.#document.createElement('select');
      select.className = 'form-proposal-input';
      for (const optionView of field.options) {
        const option = this.#document.createElement('option');
        option.value = optionView.value;
        option.textContent = optionView.label;
        option.disabled = optionView.disabled;
        select.append(option);
      }
      const selectedValue = field.value ?? '';
      if (
        selectedValue.length > 0 &&
        !Array.from(select.options).some(
          (option) => option.value === selectedValue,
        )
      ) {
        const fallback = this.#document.createElement('option');
        fallback.value = selectedValue;
        fallback.textContent = selectedValue;
        select.append(fallback);
      }
      select.value = selectedValue;
      select.addEventListener('change', () => {
        this.#callbacks.onValueChange(field.targetId, select.value);
      });
      control = select;
    } else {
      const input = this.#document.createElement('input');
      input.type = 'text';
      input.className = 'form-proposal-input';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.value = field.value ?? '';
      input.placeholder =
        field.operation === 'select' ? 'Enter option label' : 'Enter value';
      input.addEventListener('input', () => {
        this.#callbacks.onValueChange(field.targetId, input.value);
      });
      control = input;
    }

    wrapper.append(control);

    if (field.dependsOn.length > 0) {
      const dependency = this.#document.createElement('p');
      dependency.className = 'form-proposal-dependency';
      const names = field.dependsOn.map(
        (targetId) => this.#labels.get(targetId) ?? targetId,
      );
      dependency.textContent = `Applied after ${names.join(', ')}.`;
      wrapper.append(dependency);
    }

    const error = this.#document.createElement('p');
    error.className = 'form-proposal-field-error';
    error.setAttribute('role', 'alert');
    error.hidden = true;
    wrapper.append(error);
    this.#fieldElements.set(field.targetId, { error });

    return wrapper;
  }

  #createResultRows(
    result: FormExecutionResult | FormUndoResult,
  ): HTMLElement[] {
    return result.fields.map((field) => {
      const row = this.#document.createElement('div');
      row.className = 'form-proposal-result-row';
      row.dataset.status = field.status;
      const label = this.#document.createElement('span');
      label.className = 'form-proposal-result-label';
      label.textContent = this.#labels.get(field.targetId) ?? field.targetId;
      const outcome = this.#document.createElement('span');
      outcome.className = 'form-proposal-result-outcome';
      outcome.textContent = `${field.status} (${field.code})`;
      row.append(label, outcome);
      return row;
    });
  }

  #setEditingDisabled(disabled: boolean): void {
    const controls = this.#panel?.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLButtonElement
    >(
      '.form-proposal-input, .form-proposal-toggle-input, .form-proposal-consent-input, .form-proposal-remove, .form-proposal-confirm',
    );
    controls?.forEach((control) => {
      control.disabled = disabled;
    });
    if (this.#cancelButton) {
      this.#cancelButton.disabled = false;
    }
  }
}

function summarizeResult(
  status: FormExecutionResult['status'],
  kind: 'execution' | 'undo',
): string {
  const verb = kind === 'undo' ? 'Undo' : 'Applying changes';
  switch (status) {
    case 'completed':
      return kind === 'undo' ? 'Undo completed.' : 'All changes applied.';
    case 'partial':
      return `${verb} finished partially. Review the field results below.`;
    case 'failed':
      return kind === 'undo'
        ? 'Undo could not be applied. Review the field results below.'
        : 'No changes were applied. Review the field results below.';
    case 'cancelled':
      return `${verb} was cancelled. Review the field results below.`;
  }
}
