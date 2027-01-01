import { afterEach, describe, expect, it, vi } from 'vitest';
import { AIJourney } from '../src';
import type { JourneySDK } from '../src/core/JourneySDK';
import type { FormProposalRequest } from '../src/types/forms';
import type {
  ScreenContext,
  ScreenContextElement,
} from '../src/types/screenContext';

const instances: JourneySDK[] = [];

function initialize(): JourneySDK {
  const instance = AIJourney.init({ clientId: 'form-tests' });
  instances.push(instance);
  return instance;
}

function setLayout(element: Element): void {
  const rect: DOMRect = {
    x: 20,
    y: 20,
    left: 20,
    top: 20,
    right: 180,
    bottom: 50,
    width: 160,
    height: 30,
    toJSON: () => ({}),
  };
  const rectList: DOMRectList = {
    0: rect,
    length: 1,
    item: (index: number) => (index === 0 ? rect : null),
    [Symbol.iterator]: () => [rect][Symbol.iterator](),
  };
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(rect);
  vi.spyOn(element, 'getClientRects').mockReturnValue(rectList);
}

function layoutFields(): void {
  for (const element of document.querySelectorAll(
    'input,select,textarea,button',
  )) {
    setLayout(element);
  }
}

function mountFixture(): void {
  document.body.innerHTML = `
    <main data-ai-journey-scope="public">
      <label for="category">Product category</label>
      <select id="category" name="category" data-ai-journey-field-classification="PUBLIC" data-ai-journey-actions="fill">
        <option value="">Choose category</option>
        <option value="LOAN">Loan</option>
        <option value="ACCOUNT">Account</option>
        <option value="CARD">Card</option>
      </select>

      <label for="variant">Product variant</label>
      <select id="variant" name="variant" data-ai-journey-field-classification="PUBLIC" data-ai-journey-actions="select" disabled>
        <option value="">Choose variant</option>
      </select>

      <label for="language">Preferred language</label>
      <input id="language" name="language" data-ai-journey-field-classification="PUBLIC" data-ai-journey-actions="fill" value="">

      <label for="paperless">Paperless statements</label>
      <input id="paperless" name="paperless" type="checkbox" data-ai-journey-field-classification="PUBLIC" data-ai-journey-actions="toggle">

      <label for="newsletter">Newsletter opt-in</label>
      <input id="newsletter" name="newsletter" type="checkbox" data-ai-journey-field-classification="PUBLIC" data-ai-journey-actions="toggle" checked>

      <label for="customer-name">Customer name</label>
      <input id="customer-name" name="customerName" data-ai-journey-field-classification="CONSENT_REQUIRED" data-ai-journey-actions="fill" value="">

      <label for="address">Residential address</label>
      <textarea id="address" name="address" data-ai-journey-field-classification="CONSENT_REQUIRED" data-ai-journey-actions="fill"></textarea>

      <label for="no-permission">Unavailable preference</label>
      <input id="no-permission" name="no-permission" data-ai-journey-field-classification="PUBLIC" value="">

      <label for="readonly-note">Reference note</label>
      <input id="readonly-note" name="reference-note" data-ai-journey-field-classification="PUBLIC" data-ai-journey-actions="fill" readonly value="">
    </main>`;

  const category = document.querySelector<HTMLSelectElement>('#category');
  const variant = document.querySelector<HTMLSelectElement>('#variant');
  if (!category || !variant) {
    throw new Error('Form fixture did not mount.');
  }
  category.addEventListener('change', () => {
    if (category.value === 'LOAN') {
      variant.innerHTML = `
        <option value="">Choose variant</option>
        <option value="STANDARD">Standard loan</option>
        <option value="FLEX">Flexible loan</option>`;
      variant.disabled = false;
    } else if (category.value === 'CARD') {
      variant.innerHTML = `
        <option value="">Choose variant</option>
        <option value="CLASSIC">Classic card</option>`;
      variant.disabled = false;
    } else {
      variant.innerHTML = '<option value="">Choose variant</option>';
      variant.disabled = true;
    }
  });

  layoutFields();
}

function targetByLabel(
  context: ScreenContext,
  label: string,
): ScreenContextElement {
  const target = context.elements.find((element) => element.label === label);
  if (!target) {
    throw new Error(`Missing fixture field "${label}".`);
  }
  return target;
}

function fieldByLabel(context: ScreenContext, label: string): string {
  return targetByLabel(context, label).id;
}

function panelRoot(): ShadowRoot {
  const host = document.querySelector<HTMLElement>('[data-ai-journey-host]');
  const root = host?.shadowRoot;
  if (!root) {
    throw new Error('Widget Shadow DOM did not mount.');
  }
  return root;
}

function panelElement(): HTMLElement | null {
  return panelRoot().querySelector<HTMLElement>('.form-proposal-panel');
}

function panelFieldInput(targetId: string): HTMLInputElement {
  const input = panelRoot().querySelector<HTMLInputElement>(
    `.form-proposal-field[data-target-id="${targetId}"] .form-proposal-input`,
  );
  if (!input) {
    throw new Error(`Missing panel input for "${targetId}".`);
  }
  return input;
}

function createProposal(
  assistant: JourneySDK,
  context: ScreenContext,
  changes: FormProposalRequest['changes'],
  proposalId = 'p1',
): ReturnType<JourneySDK['proposeFormChanges']> {
  return assistant.proposeFormChanges({
    proposalId,
    screenRev: context.screenRev,
    changes,
  });
}

afterEach(() => {
  for (const instance of instances) {
    instance.destroy();
  }
  instances.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.head.replaceChildren();
  document.body.replaceChildren();
  document.body.removeAttribute('data-ai-journey-scope');
  Reflect.deleteProperty(document, 'elementFromPoint');
  vi.restoreAllMocks();
});

describe('form proposal validation and privacy', () => {
  it('validates targets, permissions, values, dependencies and screen revisions before previewing', () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const categoryId = fieldByLabel(context, 'Product category');
    const languageId = fieldByLabel(context, 'Preferred language');
    const variantId = fieldByLabel(context, 'Product variant');
    const restrictedId = 'missing-restricted';

    expect(
      assistant.proposeFormChanges({
        proposalId: 'stale',
        screenRev: context.screenRev + 1,
        changes: [{ targetId: languageId, operation: 'fill', value: 'EN' }],
      }),
    ).toMatchObject({
      proposalId: 'stale',
      status: 'rejected',
      code: 'STALE_SCREEN',
    });

    expect(createProposal(assistant, context, [], 'empty')).toMatchObject({
      status: 'rejected',
      code: 'INVALID_REQUEST',
    });

    expect(
      createProposal(
        assistant,
        context,
        [
          { targetId: languageId, operation: 'fill', value: 'EN' },
          { targetId: languageId, operation: 'fill', value: 'FR' },
        ],
        'duplicate',
      ),
    ).toMatchObject({ status: 'rejected', code: 'DUPLICATE_TARGET' });

    expect(
      createProposal(
        assistant,
        context,
        [{ targetId: restrictedId, operation: 'fill', value: 'X' }],
        'missing',
      ),
    ).toMatchObject({ status: 'rejected', code: 'TARGET_MISSING' });

    expect(
      createProposal(
        assistant,
        context,
        [{ targetId: languageId, operation: 'fill', value: '   ' }],
        'whitespace',
      ),
    ).toMatchObject({ status: 'rejected', code: 'INVALID_VALUE' });

    expect(
      createProposal(
        assistant,
        context,
        [{ targetId: languageId, operation: 'fill', value: '' }],
        'empty-value',
      ),
    ).toMatchObject({ status: 'rejected', code: 'INVALID_VALUE' });

    expect(
      createProposal(
        assistant,
        context,
        [
          {
            targetId: fieldByLabel(context, 'Unavailable preference'),
            operation: 'fill',
            value: 'EN',
          },
        ],
        'no-permission',
      ),
    ).toMatchObject({ status: 'rejected', code: 'NOT_PERMITTED' });

    expect(
      createProposal(
        assistant,
        context,
        [
          {
            targetId: fieldByLabel(context, 'Paperless statements'),
            operation: 'fill',
            value: 'yes',
          },
        ],
        'wrong-operation',
      ),
    ).toMatchObject({ status: 'rejected', code: 'NOT_FILLABLE' });

    expect(
      createProposal(
        assistant,
        context,
        [
          {
            targetId: variantId,
            operation: 'select',
            value: 'STANDARD',
            dependsOn: ['unknown-target'],
          },
        ],
        'unknown-dependency',
      ),
    ).toMatchObject({ status: 'rejected', code: 'UNKNOWN_DEPENDENCY' });

    expect(
      createProposal(
        assistant,
        context,
        [
          {
            targetId: categoryId,
            operation: 'select',
            value: 'LOAN',
            dependsOn: [variantId],
          },
          {
            targetId: variantId,
            operation: 'select',
            value: 'STANDARD',
            dependsOn: [categoryId],
          },
        ],
        'cycle',
      ),
    ).toMatchObject({ status: 'rejected', code: 'DEPENDENCY_CYCLE' });

    expect(panelElement()).toBeNull();
  });

  it('returns ready sanitized metadata, requires confirmation and consent, and keeps values local', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const categoryId = fieldByLabel(context, 'Product category');
    const variantId = fieldByLabel(context, 'Product variant');
    const languageId = fieldByLabel(context, 'Preferred language');
    const paperlessId = fieldByLabel(context, 'Paperless statements');
    const nameId = fieldByLabel(context, 'Customer name');
    const addressId = fieldByLabel(context, 'Residential address');

    const result = createProposal(assistant, context, [
      { targetId: categoryId, operation: 'select', value: 'LOAN' },
      {
        targetId: variantId,
        operation: 'select',
        value: 'STANDARD',
        dependsOn: [categoryId],
      },
      { targetId: languageId, operation: 'fill', value: 'LANGUAGE_MARKER' },
      { targetId: paperlessId, operation: 'check' },
      { targetId: nameId, operation: 'fill', value: 'NAME_MARKER' },
      { targetId: addressId, operation: 'fill', value: 'ADDRESS_MARKER' },
    ]);

    expect(result).toMatchObject({
      proposalId: 'p1',
      status: 'ready',
      code: 'OK',
    });
    expect(result.fields).toHaveLength(6);
    expect(
      result.fields.find((field) => field.targetId === nameId),
    ).toMatchObject({
      classification: 'CONSENT_REQUIRED',
      requiresConsent: true,
      status: 'ready',
    });
    expect(
      result.fields.find((field) => field.targetId === addressId),
    ).toMatchObject({
      classification: 'CONSENT_REQUIRED',
      requiresConsent: true,
      status: 'ready',
    });
    expect(
      result.fields.find((field) => field.targetId === variantId),
    ).toMatchObject({ dependsOn: [categoryId], status: 'ready' });

    const serialized = JSON.stringify(result);
    const contextSerialized = JSON.stringify(assistant.getScreenContext());
    for (const marker of ['LANGUAGE_MARKER', 'NAME_MARKER', 'ADDRESS_MARKER']) {
      expect(serialized).not.toContain(marker);
      expect(contextSerialized).not.toContain(marker);
    }
    expect(panelElement()).not.toBeNull();
    expect(
      panelRoot().querySelector('.form-proposal-consent'),
    ).not.toHaveProperty('hidden', true);
    const confirmButton = panelRoot().querySelector<HTMLButtonElement>(
      '.form-proposal-confirm',
    );
    expect(confirmButton?.disabled).toBe(true);

    const unconfirmed = assistant.confirmFormProposal({
      proposalId: 'p1',
      userConfirmed: false,
    } as unknown as Parameters<JourneySDK['confirmFormProposal']>[0]);
    return expect(unconfirmed)
      .resolves.toMatchObject({
        status: 'failed',
        code: 'USER_CONFIRMATION_REQUIRED',
      })
      .then(async () => {
        const noConsent = await assistant.confirmFormProposal({
          proposalId: 'p1',
          userConfirmed: true,
        });
        expect(noConsent).toMatchObject({
          proposalId: 'p1',
          status: 'failed',
          code: 'CONSENT_REQUIRED',
        });
        expect(
          document.querySelector<HTMLInputElement>('#language')?.value,
        ).toBe('');
        expect(
          document.querySelector<HTMLInputElement>('#customer-name')?.value,
        ).toBe('');
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(setItemSpy).not.toHaveBeenCalled();
      });
  });
});

describe('form confirmation panel', () => {
  it('allows local edits without re-rendering, revalidates input, removes fields and cancels', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const categoryId = fieldByLabel(context, 'Product category');
    const languageId = fieldByLabel(context, 'Preferred language');
    const paperlessId = fieldByLabel(context, 'Paperless statements');

    createProposal(assistant, context, [
      { targetId: categoryId, operation: 'select', value: 'LOAN' },
      { targetId: languageId, operation: 'fill', value: 'EN' },
      { targetId: paperlessId, operation: 'check' },
    ]);

    const panel = panelElement();
    const input = panelFieldInput(languageId);
    expect(input.value).toBe('EN');
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    expect(panelElement()).toBe(panel);
    expect(panelFieldInput(languageId)).toBe(input);
    expect(input.value).toBe('');
    expect(
      panelRoot().querySelector<HTMLButtonElement>('.form-proposal-confirm')
        ?.disabled,
    ).toBe(true);
    expect(
      panelRoot().querySelector(
        `.form-proposal-field[data-target-id="${languageId}"] .form-proposal-field-error`,
      )?.textContent,
    ).toContain('Enter a valid value');

    input.value = 'FR';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(panelFieldInput(languageId)).toBe(input);
    expect(
      panelRoot().querySelector<HTMLButtonElement>('.form-proposal-confirm')
        ?.disabled,
    ).toBe(false);

    const removeButton = panelRoot().querySelector<HTMLButtonElement>(
      `.form-proposal-field[data-target-id="${paperlessId}"] .form-proposal-remove`,
    );
    removeButton?.click();
    expect(
      panelRoot().querySelector(
        `.form-proposal-field[data-target-id="${paperlessId}"]`,
      ),
    ).toBeNull();

    const cancel = panelRoot().querySelector<HTMLButtonElement>(
      '.form-proposal-cancel',
    );
    cancel?.click();
    expect(panelElement()).toBeNull();
    await expect(
      assistant.confirmFormProposal({
        proposalId: 'p1',
        userConfirmed: true,
      }),
    ).resolves.toMatchObject({ status: 'failed', code: 'PROPOSAL_NOT_FOUND' });
    expect(document.querySelector<HTMLSelectElement>('#category')?.value).toBe(
      '',
    );
    expect(document.querySelector<HTMLInputElement>('#language')?.value).toBe(
      '',
    );
    expect(
      document.querySelector<HTMLInputElement>('#paperless')?.checked,
    ).toBe(false);
  });

  it('applies the edited value from the confirmation button', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const languageId = fieldByLabel(context, 'Preferred language');

    createProposal(assistant, context, [
      { targetId: languageId, operation: 'fill', value: 'EN' },
    ]);
    const input = panelFieldInput(languageId);
    input.value = 'FR';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    panelRoot()
      .querySelector<HTMLButtonElement>('.form-proposal-confirm')
      ?.click();

    await vi.waitFor(() => {
      expect(document.querySelector<HTMLInputElement>('#language')?.value).toBe(
        'FR',
      );
      expect(panelRoot().querySelector('.form-proposal-fields')).toHaveProperty(
        'hidden',
        true,
      );
    });
    expect(
      panelElement()?.querySelector('.form-proposal-results'),
    ).not.toBeNull();
  });
});

describe('form execution', () => {
  it('confirms all operations sequentially with consent, sanitized results and cleared panel values', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const consoleSpy = vi.spyOn(console, 'info');
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const categoryId = fieldByLabel(context, 'Product category');
    const languageId = fieldByLabel(context, 'Preferred language');
    const paperlessId = fieldByLabel(context, 'Paperless statements');
    const newsletterId = fieldByLabel(context, 'Newsletter opt-in');
    const nameId = fieldByLabel(context, 'Customer name');
    const addressId = fieldByLabel(context, 'Residential address');
    const category = document.querySelector<HTMLSelectElement>('#category');
    const language = document.querySelector<HTMLInputElement>('#language');
    const paperless = document.querySelector<HTMLInputElement>('#paperless');
    const newsletter = document.querySelector<HTMLInputElement>('#newsletter');
    const name = document.querySelector<HTMLInputElement>('#customer-name');
    const address = document.querySelector<HTMLTextAreaElement>('#address');
    if (
      !category ||
      !language ||
      !paperless ||
      !newsletter ||
      !name ||
      !address
    ) {
      throw new Error('Form fixture did not mount.');
    }
    const changes = vi.fn();
    category.addEventListener('change', changes);
    language.addEventListener('change', changes);
    paperless.addEventListener('change', changes);
    newsletter.addEventListener('change', changes);
    name.addEventListener('change', changes);
    address.addEventListener('change', changes);

    createProposal(assistant, context, [
      { targetId: categoryId, operation: 'select', value: 'CARD' },
      { targetId: languageId, operation: 'fill', value: 'LANGUAGE_MARKER' },
      { targetId: paperlessId, operation: 'check' },
      { targetId: newsletterId, operation: 'uncheck' },
      { targetId: nameId, operation: 'fill', value: 'NAME_MARKER' },
      { targetId: addressId, operation: 'fill', value: 'ADDRESS_MARKER' },
    ]);

    const consent = panelRoot().querySelector<HTMLInputElement>(
      '.form-proposal-consent-input',
    );
    expect(
      panelRoot().querySelector<HTMLButtonElement>('.form-proposal-confirm')
        ?.disabled,
    ).toBe(true);
    if (consent) {
      consent.checked = true;
      consent.dispatchEvent(new Event('change', { bubbles: true }));
    }
    expect(
      panelRoot().querySelector<HTMLButtonElement>('.form-proposal-confirm')
        ?.disabled,
    ).toBe(false);

    const result = await assistant.confirmFormProposal({
      proposalId: 'p1',
      userConfirmed: true,
      consentGranted: true,
    });
    expect(result).toMatchObject({
      proposalId: 'p1',
      status: 'completed',
      code: 'OK',
      undoAvailable: true,
    });
    expect(result.fields).toHaveLength(6);
    expect(result.fields.every((field) => field.status === 'completed')).toBe(
      true,
    );
    expect(category.value).toBe('CARD');
    expect(language.value).toBe('LANGUAGE_MARKER');
    expect(paperless.checked).toBe(true);
    expect(newsletter.checked).toBe(false);
    expect(name.value).toBe('NAME_MARKER');
    expect(address.value).toBe('ADDRESS_MARKER');
    expect(changes).toHaveBeenCalled();

    const serialized = JSON.stringify(result);
    for (const marker of ['LANGUAGE_MARKER', 'NAME_MARKER', 'ADDRESS_MARKER']) {
      expect(serialized).not.toContain(marker);
      expect(JSON.stringify(assistant.getScreenContext())).not.toContain(
        marker,
      );
      expect(panelRoot().innerHTML).not.toContain(marker);
      expect(document.body.innerHTML).not.toContain(marker);
    }
    expect(panelRoot().querySelector('.form-proposal-fields')).toHaveProperty(
      'hidden',
      true,
    );
    expect(
      panelRoot().querySelector('.form-proposal-fields')?.childElementCount,
    ).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(consoleSpy).not.toHaveBeenCalled();
  });

  it('preserves a newer manual host edit and rejects stale select options without overwriting', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const languageId = fieldByLabel(context, 'Preferred language');
    const categoryId = fieldByLabel(context, 'Product category');
    const language = document.querySelector<HTMLInputElement>('#language');
    const category = document.querySelector<HTMLSelectElement>('#category');
    if (!language || !category) {
      throw new Error('Form fixture did not mount.');
    }

    createProposal(assistant, context, [
      { targetId: languageId, operation: 'fill', value: 'EN' },
      { targetId: categoryId, operation: 'select', value: 'LOAN' },
    ]);
    language.value = 'USER_EDIT';
    const edited = await assistant.confirmFormProposal({
      proposalId: 'p1',
      userConfirmed: true,
    });
    expect(edited).toMatchObject({ status: 'failed', code: 'USER_EDITED' });
    expect(language.value).toBe('USER_EDIT');
    expect(category.value).toBe('');

    const freshContext = assistant.refreshContext();
    createProposal(
      assistant,
      freshContext,
      [{ targetId: categoryId, operation: 'select', value: 'CARD' }],
      'p2',
    );
    const option = document.createElement('option');
    option.value = 'NEW';
    option.textContent = 'New option';
    category.append(option);
    const staleOptions = await assistant.confirmFormProposal({
      proposalId: 'p2',
      userConfirmed: true,
    });
    expect(staleOptions).toMatchObject({
      status: 'failed',
      code: 'APPROVAL_STALE',
    });
    expect(category.value).toBe('');
  });

  it('waits for dependent options and executes the child after its parent', async () => {
    vi.useFakeTimers();
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const categoryId = fieldByLabel(context, 'Product category');
    const variantId = fieldByLabel(context, 'Product variant');
    const category = document.querySelector<HTMLSelectElement>('#category');
    const variant = document.querySelector<HTMLSelectElement>('#variant');
    if (!category || !variant) {
      throw new Error('Form fixture did not mount.');
    }

    createProposal(assistant, context, [
      { targetId: categoryId, operation: 'select', value: 'LOAN' },
      {
        targetId: variantId,
        operation: 'select',
        value: 'STANDARD',
        dependsOn: [categoryId],
      },
    ]);

    const pending = assistant.confirmFormProposal({
      proposalId: 'p1',
      userConfirmed: true,
    });
    await vi.advanceTimersByTimeAsync(200);
    const result = await pending;

    expect(result).toMatchObject({
      status: 'completed',
      code: 'OK',
      undoAvailable: true,
    });
    expect(result.fields.map((field) => field.status)).toEqual([
      'completed',
      'completed',
    ]);
    expect(category.value).toBe('LOAN');
    expect(variant.value).toBe('STANDARD');
    expect(variant.disabled).toBe(false);
  });

  it('reports partial success when an independent field succeeds and a dependent field times out', async () => {
    vi.useFakeTimers();
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const categoryId = fieldByLabel(context, 'Product category');
    const variantId = fieldByLabel(context, 'Product variant');
    const languageId = fieldByLabel(context, 'Preferred language');
    const category = document.querySelector<HTMLSelectElement>('#category');
    const variant = document.querySelector<HTMLSelectElement>('#variant');
    const language = document.querySelector<HTMLInputElement>('#language');
    if (!category || !variant || !language) {
      throw new Error('Form fixture did not mount.');
    }

    createProposal(assistant, context, [
      { targetId: categoryId, operation: 'select', value: 'ACCOUNT' },
      {
        targetId: variantId,
        operation: 'select',
        value: 'STANDARD',
        dependsOn: [categoryId],
      },
      { targetId: languageId, operation: 'fill', value: 'EN' },
    ]);

    const pending = assistant.confirmFormProposal({
      proposalId: 'p1',
      userConfirmed: true,
    });
    await vi.advanceTimersByTimeAsync(1200);
    const result = await pending;

    expect(result).toMatchObject({
      status: 'partial',
      code: 'PARTIAL',
      undoAvailable: true,
    });
    const byTarget = new Map(
      result.fields.map((field) => [field.targetId, field]),
    );
    expect(byTarget.get(categoryId)).toMatchObject({
      status: 'completed',
      code: 'OK',
    });
    expect(byTarget.get(variantId)).toMatchObject({
      status: 'failed',
      code: 'WAIT_TIMEOUT',
    });
    expect(byTarget.get(languageId)).toMatchObject({
      status: 'completed',
      code: 'OK',
    });
    expect(category.value).toBe('ACCOUNT');
    expect(variant.disabled).toBe(true);
    expect(language.value).toBe('EN');
  });
});

describe('form cancellation and lifecycle cleanup', () => {
  it('cancels pending proposals on stop and close and clears the panel', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const languageId = fieldByLabel(context, 'Preferred language');
    const language = document.querySelector<HTMLInputElement>('#language');
    if (!language) {
      throw new Error('Form fixture did not mount.');
    }

    createProposal(assistant, context, [
      { targetId: languageId, operation: 'fill', value: 'EN' },
    ]);
    expect(panelElement()).not.toBeNull();
    assistant.stop();
    expect(panelElement()).toBeNull();
    await expect(
      assistant.confirmFormProposal({
        proposalId: 'p1',
        userConfirmed: true,
      }),
    ).resolves.toMatchObject({ status: 'failed', code: 'PROPOSAL_NOT_FOUND' });
    expect(language.value).toBe('');

    createProposal(
      assistant,
      assistant.refreshContext(),
      [{ targetId: languageId, operation: 'fill', value: 'FR' }],
      'p2',
    );
    expect(panelElement()).not.toBeNull();
    assistant.close();
    expect(panelElement()).toBeNull();
    expect(language.value).toBe('');
  });

  it('cancels an in-flight dependent wait on stop and clears panel state on destroy', async () => {
    vi.useFakeTimers();
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const categoryId = fieldByLabel(context, 'Product category');
    const variantId = fieldByLabel(context, 'Product variant');
    const category = document.querySelector<HTMLSelectElement>('#category');
    const variant = document.querySelector<HTMLSelectElement>('#variant');
    if (!category || !variant) {
      throw new Error('Form fixture did not mount.');
    }

    createProposal(assistant, context, [
      { targetId: categoryId, operation: 'select', value: 'ACCOUNT' },
      {
        targetId: variantId,
        operation: 'select',
        value: 'STANDARD',
        dependsOn: [categoryId],
      },
    ]);
    const pending = assistant.confirmFormProposal({
      proposalId: 'p1',
      userConfirmed: true,
    });
    await vi.advanceTimersByTimeAsync(25);
    assistant.stop();
    await vi.advanceTimersByTimeAsync(25);
    const cancelled = await pending;
    expect(cancelled).toMatchObject({
      status: 'cancelled',
      code: 'CANCELLED',
    });
    expect(variant.value).toBe('');
    expect(variant.disabled).toBe(true);
    expect(panelElement()).toBeNull();

    const freshContext = assistant.refreshContext();
    createProposal(
      assistant,
      freshContext,
      [{ targetId: categoryId, operation: 'select', value: 'LOAN' }],
      'p2',
    );
    expect(panelElement()).not.toBeNull();
    assistant.destroy();
    instances.length = 0;
    expect(document.querySelector('[data-ai-journey-host]')).toBeNull();
  });
});

describe('safe undo', () => {
  it('reverts assistant changes only when the fields are still unchanged', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const categoryId = fieldByLabel(context, 'Product category');
    const languageId = fieldByLabel(context, 'Preferred language');
    const paperlessId = fieldByLabel(context, 'Paperless statements');
    const nameId = fieldByLabel(context, 'Customer name');
    const category = document.querySelector<HTMLSelectElement>('#category');
    const language = document.querySelector<HTMLInputElement>('#language');
    const paperless = document.querySelector<HTMLInputElement>('#paperless');
    const name = document.querySelector<HTMLInputElement>('#customer-name');
    if (!category || !language || !paperless || !name) {
      throw new Error('Form fixture did not mount.');
    }

    createProposal(assistant, context, [
      { targetId: categoryId, operation: 'select', value: 'LOAN' },
      { targetId: languageId, operation: 'fill', value: 'EN' },
      { targetId: paperlessId, operation: 'check' },
      { targetId: nameId, operation: 'fill', value: 'Asha' },
    ]);
    const executed = await assistant.confirmFormProposal({
      proposalId: 'p1',
      userConfirmed: true,
      consentGranted: true,
    });
    expect(executed).toMatchObject({
      status: 'completed',
      undoAvailable: true,
    });
    expect(category.value).toBe('LOAN');
    expect(language.value).toBe('EN');
    expect(paperless.checked).toBe(true);
    expect(name.value).toBe('Asha');

    const undone = await assistant.undoFormProposal({ proposalId: 'p1' });
    expect(undone).toMatchObject({ status: 'completed', code: 'OK' });
    expect(category.value).toBe('');
    expect(language.value).toBe('');
    expect(paperless.checked).toBe(false);
    expect(name.value).toBe('');
    expect(
      panelRoot().querySelector('.form-proposal-status')?.textContent,
    ).toBe('Undo completed.');

    await expect(
      assistant.undoFormProposal({ proposalId: 'p1' }),
    ).resolves.toMatchObject({ status: 'failed', code: 'UNDO_NOT_SAFE' });
  });

  it('leaves manually edited fields untouched during undo and skips non-empty baselines', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const categoryId = fieldByLabel(context, 'Product category');
    const languageId = fieldByLabel(context, 'Preferred language');
    const category = document.querySelector<HTMLSelectElement>('#category');
    const language = document.querySelector<HTMLInputElement>('#language');
    if (!category || !language) {
      throw new Error('Form fixture did not mount.');
    }

    createProposal(assistant, context, [
      { targetId: categoryId, operation: 'select', value: 'LOAN' },
      { targetId: languageId, operation: 'fill', value: 'EN' },
    ]);
    await assistant.confirmFormProposal({
      proposalId: 'p1',
      userConfirmed: true,
    });
    language.value = 'USER_EDIT';

    const partiallyUndone = await assistant.undoFormProposal({
      proposalId: 'p1',
    });
    expect(partiallyUndone).toMatchObject({
      status: 'partial',
      code: 'PARTIAL',
    });
    expect(category.value).toBe('');
    expect(language.value).toBe('USER_EDIT');
    const languageResult = partiallyUndone.fields.find(
      (field) => field.targetId === languageId,
    );
    expect(languageResult?.status).toBe('failed');
    expect(languageResult?.code).toBe('USER_EDITED');

    language.value = 'EXISTING';
    const freshContext = assistant.refreshContext();
    createProposal(
      assistant,
      freshContext,
      [{ targetId: languageId, operation: 'fill', value: 'NEW' }],
      'p2',
    );
    const executed = await assistant.confirmFormProposal({
      proposalId: 'p2',
      userConfirmed: true,
    });
    expect(executed).toMatchObject({
      status: 'completed',
      undoAvailable: false,
    });
    expect(language.value).toBe('NEW');
    await expect(
      assistant.undoFormProposal({ proposalId: 'p2' }),
    ).resolves.toMatchObject({ status: 'failed', code: 'UNDO_NOT_SAFE' });
    expect(language.value).toBe('NEW');
  });
});
