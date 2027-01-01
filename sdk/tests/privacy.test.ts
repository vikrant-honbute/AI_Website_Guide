import { afterEach, describe, expect, it, vi } from 'vitest';
import { AIJourney } from '../src';
import type { JourneySDK } from '../src/core/JourneySDK';
import type { FieldFillConfirmRequest } from '../src/types/privacy';
import type {
  ScreenContext,
  ScreenContextElement,
} from '../src/types/screenContext';

const instances: JourneySDK[] = [];

function initialize(): JourneySDK {
  const instance = AIJourney.init({ clientId: 'privacy-tests' });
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

function confirmWithoutConsent(
  assistant: JourneySDK,
  previewId: string,
): ReturnType<JourneySDK['confirmFieldFill']> {
  return assistant.confirmFieldFill({
    previewId,
    userConfirmed: true,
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

describe('field classification', () => {
  it('classifies public and consent-required fields while keeping restricted fields and values out of context', () => {
    document.body.innerHTML = `
      <main data-ai-journey-scope="public">
        <label for="public-filter">Product filter</label>
        <input id="public-filter" name="product-filter" data-ai-journey-field-classification="PUBLIC" data-ai-journey-actions="fill" value="PUBLIC_VALUE_MARKER">

        <label for="public-branch">Preferred branch</label>
        <input id="public-branch" name="branch" data-ai-journey-field-classification="PUBLIC" data-ai-journey-actions="fill" value="PUBLIC_BRANCH_MARKER">

        <label for="customer-name">Customer name</label>
        <input id="customer-name" name="customerName" data-ai-journey-actions="fill" value="NAME_VALUE_MARKER">

        <label for="address">Residential address</label>
        <textarea id="address" name="address" data-ai-journey-actions="fill">ADDRESS_VALUE_MARKER</textarea>

        <label for="city">City</label>
        <input id="city" name="city" data-ai-journey-actions="fill" value="CITY_VALUE_MARKER">

        <label for="pin-code">PIN code</label>
        <input id="pin-code" name="postalCode" data-ai-journey-actions="fill" value="PIN_CODE_VALUE_MARKER">

        <label for="income">Monthly income</label>
        <input id="income" name="income" type="number" data-ai-journey-actions="fill" value="987654">

        <label for="amount">Loan amount</label>
        <input id="amount" name="amount" type="number" data-ai-journey-actions="fill" value="123456">

        <label for="currency">Currency</label>
        <select id="currency" name="currency" data-ai-journey-actions="fill">
          <option value="SELECTED_CURRENCY_MARKER">INR</option>
          <option value="USD">USD</option>
        </select>

        <label for="frequency">Repayment frequency</label>
        <select id="frequency" name="frequency" data-ai-journey-actions="fill">
          <option value="SELECTED_FREQUENCY_MARKER">Monthly</option>
          <option value="QUARTERLY">Quarterly</option>
        </select>

        <section data-ai-journey-field-classification="CONSENT_REQUIRED">
          <label for="group-field">Delivery instructions</label>
          <input id="group-field" name="delivery-preferences" data-ai-journey-actions="fill" value="GROUP_VALUE_MARKER">
        </section>

        <label for="downgrade-name">Full name</label>
        <input id="downgrade-name" name="fullName" data-ai-journey-field-classification="PUBLIC" data-ai-journey-actions="fill" value="DOWNGRADE_NAME_MARKER">

        <label for="elevated-field">Branch code note</label>
        <input id="elevated-field" name="branch-code-note" data-ai-journey-field-classification="RESTRICTED" data-ai-journey-actions="fill" value="ELEVATED_VALUE_MARKER">

        <label for="unknown-field">Favourite colour</label>
        <input id="unknown-field" name="favourite-colour" data-ai-journey-actions="fill" value="UNKNOWN_VALUE_MARKER">

        <label for="invalid-field">Loyalty tier note</label>
        <input id="invalid-field" name="loyalty-note" data-ai-journey-field-classification="MAYBE" data-ai-journey-actions="fill" value="INVALID_VALUE_MARKER">

        <label for="pan">PAN number</label>
        <input id="pan" name="pan" data-ai-journey-field-classification="PUBLIC" data-ai-journey-actions="fill" value="PAN_VALUE_MARKER">

        <label for="aadhaar">Aadhaar number</label>
        <input id="aadhaar" name="aadhaar" data-ai-journey-actions="fill" value="AADHAAR_VALUE_MARKER">

        <label for="account">Bank account number</label>
        <input id="account" name="accountNumber" data-ai-journey-actions="fill" value="ACCOUNT_VALUE_MARKER">

        <label for="card">Card number</label>
        <input id="card" name="cardNumber" data-ai-journey-actions="fill" value="CARD_VALUE_MARKER">

        <label for="otp">OTP</label>
        <input id="otp" name="otp" data-ai-journey-actions="fill" value="OTP_VALUE_MARKER">

        <label for="password">Password</label>
        <input id="password" name="password" type="password" data-ai-journey-actions="fill" value="PASSWORD_VALUE_MARKER">

        <label for="cvv">CVV</label>
        <input id="cvv" name="cvv" data-ai-journey-actions="fill" value="CVV_VALUE_MARKER">

        <label for="login">Login ID</label>
        <input id="login" name="login" data-ai-journey-actions="fill" value="LOGIN_VALUE_MARKER">

        <label for="auth">Authentication code</label>
        <input id="auth" name="authCode" data-ai-journey-actions="fill" value="AUTH_VALUE_MARKER">

        <label for="consent">I accept the terms and consent to the legal agreement</label>
        <input id="consent" name="legalConsent" type="checkbox" data-ai-journey-actions="fill">

        <label for="email">Email address</label>
        <input id="email" name="contact-email" value="EMAIL_VALUE_MARKER">
      </main>`;
    layoutFields();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const serialized = JSON.stringify(context);

    for (const label of [
      'Product filter',
      'Preferred branch',
      'Customer name',
      'Residential address',
      'City',
      'PIN code',
      'Monthly income',
      'Loan amount',
      'Currency',
      'Repayment frequency',
      'Delivery instructions',
      'Full name',
    ]) {
      expect(targetByLabel(context, label)).toBeDefined();
    }

    expect(targetByLabel(context, 'Product filter').fieldClassification).toBe(
      'PUBLIC',
    );
    expect(targetByLabel(context, 'Preferred branch').fieldClassification).toBe(
      'PUBLIC',
    );
    for (const label of [
      'Customer name',
      'Residential address',
      'City',
      'PIN code',
      'Monthly income',
      'Loan amount',
      'Currency',
      'Repayment frequency',
      'Delivery instructions',
      'Full name',
    ]) {
      expect(targetByLabel(context, label).fieldClassification).toBe(
        'CONSENT_REQUIRED',
      );
    }

    for (const label of [
      'Branch code note',
      'Favourite colour',
      'Loyalty tier note',
      'PAN number',
      'Aadhaar number',
      'Bank account number',
      'Card number',
      'OTP',
      'Password',
      'CVV',
      'Login ID',
      'Authentication code',
      'I accept the terms and consent to the legal agreement',
      'Email address',
    ]) {
      expect(context.elements.some((element) => element.label === label)).toBe(
        false,
      );
    }

    for (const marker of [
      'PUBLIC_VALUE_MARKER',
      'PUBLIC_BRANCH_MARKER',
      'NAME_VALUE_MARKER',
      'ADDRESS_VALUE_MARKER',
      'CITY_VALUE_MARKER',
      'PIN_CODE_VALUE_MARKER',
      '987654',
      '123456',
      'SELECTED_CURRENCY_MARKER',
      'SELECTED_FREQUENCY_MARKER',
      'GROUP_VALUE_MARKER',
      'DOWNGRADE_NAME_MARKER',
      'ELEVATED_VALUE_MARKER',
      'UNKNOWN_VALUE_MARKER',
      'INVALID_VALUE_MARKER',
      'PAN_VALUE_MARKER',
      'AADHAAR_VALUE_MARKER',
      'ACCOUNT_VALUE_MARKER',
      'CARD_VALUE_MARKER',
      'OTP_VALUE_MARKER',
      'PASSWORD_VALUE_MARKER',
      'CVV_VALUE_MARKER',
      'LOGIN_VALUE_MARKER',
      'AUTH_VALUE_MARKER',
      'EMAIL_VALUE_MARKER',
    ]) {
      expect(serialized).not.toContain(marker);
    }
    for (const element of context.elements) {
      expect('value' in element).toBe(false);
    }
  });

  it('observes host classification changes and removes newly restricted fields', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <main data-ai-journey-scope="public">
        <label for="branch">Branch preference</label>
        <input id="branch" name="branch" data-ai-journey-field-classification="PUBLIC" data-ai-journey-actions="fill">
      </main>`;
    layoutFields();
    const assistant = initialize();
    const branch = document.querySelector<HTMLInputElement>('#branch');
    const main = document.querySelector('main');
    if (!branch || !main) {
      throw new Error('Classification fixture did not mount.');
    }

    const target = targetByLabel(
      assistant.getScreenContext(),
      'Branch preference',
    );
    const events: ScreenContext[] = [];
    assistant.on('screen:changed', (event) => events.push(event.context));
    assistant.startObserving();

    branch.setAttribute('data-ai-journey-field-classification', 'RESTRICTED');
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect(events).toHaveLength(1);
    expect(
      events[0]?.elements.some(
        (element) => element.label === 'Branch preference',
      ),
    ).toBe(false);
    expect(
      events[0]?.elements.some((element) => element.id === target.id),
    ).toBe(false);
    expect(
      assistant.previewFieldFill({
        targetId: target.id,
        screenRev: events[0]?.screenRev ?? 0,
        value: 'Explicit value',
      }).code,
    ).toBe('TARGET_MISSING');
  });
});

describe('consent-gated local field fill', () => {
  function mountFillFixture(): {
    assistant: JourneySDK;
    context: ScreenContext;
    publicField: ScreenContextElement;
    consentField: ScreenContextElement;
    noPermissionField: ScreenContextElement;
  } {
    document.body.innerHTML = `
      <main data-ai-journey-scope="public">
        <label for="branch">Branch preference</label>
        <input id="branch" name="branch" data-ai-journey-field-classification="PUBLIC" data-ai-journey-actions="fill" value="OLD_PUBLIC_VALUE">

        <label for="no-permission">Delivery preference</label>
        <input id="no-permission" name="delivery-preference" data-ai-journey-field-classification="PUBLIC" value="OLD_UNPERMITTED_VALUE">

        <label for="customer-name">Customer name</label>
        <input id="customer-name" name="customerName" data-ai-journey-actions="fill" value="OLD_NAME_VALUE">

        <label for="pan">PAN number</label>
        <input id="pan" name="pan" data-ai-journey-actions="fill" value="OLD_PAN_VALUE">
      </main>`;
    layoutFields();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    return {
      assistant,
      context,
      publicField: targetByLabel(context, 'Branch preference'),
      consentField: targetByLabel(context, 'Customer name'),
      noPermissionField: targetByLabel(context, 'Delivery preference'),
    };
  }

  it('requires explicit user confirmation for public fills and never exposes values or stores or transmits them', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const consoleSpy = vi.spyOn(console, 'info');
    const { assistant, context, publicField, noPermissionField } =
      mountFillFixture();
    const branch = document.querySelector<HTMLInputElement>('#branch');
    if (!branch) {
      throw new Error('Fill fixture did not mount.');
    }

    expect(
      assistant.previewFieldFill({
        targetId: publicField.id,
        screenRev: context.screenRev,
        value: '',
      }),
    ).toMatchObject({ status: 'rejected', code: 'INVALID_REQUEST' });
    expect(branch.value).toBe('OLD_PUBLIC_VALUE');

    expect(
      assistant.previewFieldFill({
        targetId: noPermissionField.id,
        screenRev: context.screenRev,
        value: 'Explicit branch',
      }),
    ).toMatchObject({ status: 'rejected', code: 'NOT_PERMITTED' });
    expect(
      assistant.previewFieldFill({
        targetId: 'missing-target',
        screenRev: context.screenRev,
        value: 'Explicit branch',
      }),
    ).toMatchObject({ status: 'rejected', code: 'TARGET_MISSING' });

    const firstPreview = assistant.previewFieldFill({
      targetId: publicField.id,
      screenRev: context.screenRev,
      value: 'NEW_PUBLIC_VALUE',
    });
    expect(firstPreview).toMatchObject({
      status: 'ready',
      code: 'OK',
      classification: 'PUBLIC',
      requiresConsent: false,
      targetId: publicField.id,
    });
    expect(JSON.stringify(firstPreview)).not.toContain('NEW_PUBLIC_VALUE');

    const unconfirmed = assistant.confirmFieldFill({
      previewId: firstPreview.previewId,
      userConfirmed: false,
    } as unknown as FieldFillConfirmRequest);
    expect(unconfirmed).toMatchObject({
      status: 'rejected',
      code: 'USER_CONFIRMATION_REQUIRED',
    });
    expect(branch.value).toBe('OLD_PUBLIC_VALUE');
    expect(
      assistant.confirmFieldFill({
        previewId: firstPreview.previewId,
        userConfirmed: true,
      }),
    ).toMatchObject({ status: 'rejected', code: 'PREVIEW_NOT_FOUND' });

    const secondPreview = assistant.previewFieldFill({
      targetId: publicField.id,
      screenRev: context.screenRev,
      value: 'NEW_PUBLIC_VALUE',
    });
    const result = assistant.confirmFieldFill({
      previewId: secondPreview.previewId,
      userConfirmed: true,
    });
    expect(result).toEqual({
      previewId: secondPreview.previewId,
      targetId: publicField.id,
      classification: 'PUBLIC',
      status: 'verified',
      code: 'OK',
    });
    expect(branch.value).toBe('NEW_PUBLIC_VALUE');
    expect(JSON.stringify(result)).not.toContain('NEW_PUBLIC_VALUE');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(consoleSpy).not.toHaveBeenCalled();
  });

  it('fills consent-required fields only with confirmation and explicit consent', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { assistant, context, consentField } = mountFillFixture();
    const name = document.querySelector<HTMLInputElement>('#customer-name');
    const branch = document.querySelector<HTMLInputElement>('#branch');
    if (!name || !branch) {
      throw new Error('Fill fixture did not mount.');
    }

    const firstPreview = assistant.previewFieldFill({
      targetId: consentField.id,
      screenRev: context.screenRev,
      value: 'Asha Rao',
    });
    expect(firstPreview).toMatchObject({
      status: 'ready',
      code: 'OK',
      classification: 'CONSENT_REQUIRED',
      requiresConsent: true,
    });
    expect(JSON.stringify(firstPreview)).not.toContain('Asha Rao');

    const withoutConsent = confirmWithoutConsent(
      assistant,
      firstPreview.previewId,
    );
    expect(withoutConsent).toMatchObject({
      status: 'rejected',
      code: 'CONSENT_REQUIRED',
    });
    expect(name.value).toBe('OLD_NAME_VALUE');
    expect(branch.value).toBe('OLD_PUBLIC_VALUE');

    const secondPreview = assistant.previewFieldFill({
      targetId: consentField.id,
      screenRev: context.screenRev,
      value: 'Asha Rao',
    });
    const declined = assistant.confirmFieldFill({
      previewId: secondPreview.previewId,
      userConfirmed: true,
      consentGranted: false,
    } as unknown as FieldFillConfirmRequest);
    expect(declined).toMatchObject({
      status: 'rejected',
      code: 'CONSENT_REQUIRED',
    });
    expect(name.value).toBe('OLD_NAME_VALUE');

    const thirdPreview = assistant.previewFieldFill({
      targetId: consentField.id,
      screenRev: context.screenRev,
      value: 'Asha Rao',
    });
    const result = assistant.confirmFieldFill({
      previewId: thirdPreview.previewId,
      userConfirmed: true,
      consentGranted: true,
    });
    expect(result).toEqual({
      previewId: thirdPreview.previewId,
      targetId: consentField.id,
      classification: 'CONSENT_REQUIRED',
      status: 'verified',
      code: 'OK',
    });
    expect(name.value).toBe('Asha Rao');
    expect(branch.value).toBe('OLD_PUBLIC_VALUE');
    expect(JSON.stringify(result)).not.toContain('Asha Rao');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects user edits, stale revisions, missing values, and cancelled previews', () => {
    const { assistant, context, consentField } = mountFillFixture();
    const name = document.querySelector<HTMLInputElement>('#customer-name');
    const main = document.querySelector('main');
    if (!name || !main) {
      throw new Error('Fill fixture did not mount.');
    }

    const editedPreview = assistant.previewFieldFill({
      targetId: consentField.id,
      screenRev: context.screenRev,
      value: 'Previewed Name',
    });
    name.value = 'USER_TYPED_NAME';
    expect(
      assistant.confirmFieldFill({
        previewId: editedPreview.previewId,
        userConfirmed: true,
        consentGranted: true,
      }),
    ).toMatchObject({ status: 'rejected', code: 'FIELD_CHANGED' });
    expect(name.value).toBe('USER_TYPED_NAME');

    const staleContext = assistant.getScreenContext();
    const stalePreview = assistant.previewFieldFill({
      targetId: consentField.id,
      screenRev: staleContext.screenRev,
      value: 'Stale Name',
    });
    const button = document.createElement('button');
    button.textContent = 'New action';
    main.append(button);
    expect(
      assistant.confirmFieldFill({
        previewId: stalePreview.previewId,
        userConfirmed: true,
        consentGranted: true,
      }),
    ).toMatchObject({ status: 'rejected', code: 'STALE_SCREEN' });
    expect(name.value).toBe('USER_TYPED_NAME');

    const cancelledContext = assistant.getScreenContext();
    const cancelledPreview = assistant.previewFieldFill({
      targetId: consentField.id,
      screenRev: cancelledContext.screenRev,
      value: 'Cancelled Name',
    });
    assistant.stop();
    expect(
      assistant.confirmFieldFill({
        previewId: cancelledPreview.previewId,
        userConfirmed: true,
        consentGranted: true,
      }),
    ).toMatchObject({ status: 'rejected', code: 'PREVIEW_NOT_FOUND' });
    expect(name.value).toBe('USER_TYPED_NAME');
    expect(
      assistant.confirmFieldFill({
        previewId: '',
        userConfirmed: true,
      }),
    ).toMatchObject({ status: 'rejected', code: 'INVALID_REQUEST' });
  });
});
