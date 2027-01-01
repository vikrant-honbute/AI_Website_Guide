import { afterEach, describe, expect, it, vi } from 'vitest';
import { AIJourney } from '../src';
import { ElementRegistry } from '../src/context/ElementRegistry';
import type { JourneySDK } from '../src/core/JourneySDK';

const instances: JourneySDK[] = [];
const CANDIDATE_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'form',
  'dialog',
  '[role]',
  '[aria-controls]',
].join(',');

function initialize(screenContext?: {
  maxElements?: number;
  maxTextLength?: number;
  maxOptionsPerElement?: number;
}): JourneySDK {
  const instance = AIJourney.init({
    clientId: 'screen-context-tests',
    ...(screenContext ? { screenContext } : {}),
  });
  instances.push(instance);
  return instance;
}

function setLayout(
  element: Element,
  left = 20,
  top = 20,
  width = 100,
  height = 30,
): void {
  const rect: DOMRect = {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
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

function setLayoutForCandidates(): void {
  for (const element of document.querySelectorAll(CANDIDATE_SELECTOR)) {
    setLayout(element);
  }
}

afterEach(() => {
  for (const instance of instances) {
    instance.destroy();
  }
  instances.length = 0;
  document.head.replaceChildren();
  document.body.replaceChildren();
  document.body.removeAttribute('data-ai-journey-scope');
  Reflect.deleteProperty(document, 'elementFromPoint');
  vi.restoreAllMocks();
});

describe('screen context extraction', () => {
  it('resolves approved labels, roles, options, metadata, and opaque stable IDs', () => {
    document.head.innerHTML =
      '<meta name="ai-journey-page-title" content="Compare product options">';
    document.body.innerHTML = `
      <main data-ai-journey-scope="public">
        <h1>Compare options</h1>
        <form aria-label="Product comparison">
        <a href="#compare">Product information</a>
          <label for="product-type">Product type</label>
          <select id="product-type" name="product-type" data-ai-journey-field-classification="PUBLIC" required>
            <option value="INTERNAL_LOAN_CODE">Loan</option>
            <option value="INTERNAL_ACCOUNT_CODE">Account</option>
          </select>
          <button data-ai-journey-actions="activate unknown">Compare options</button>
          <span id="compare-help">Read the available choices</span>
          <button aria-labelledby="compare-help"></button>
          <input id="filter" name="product-filter" data-ai-journey-field-classification="PUBLIC" value="FORM_VALUE_MARKER">
          <label for="filter">Product filter</label>
          <input id="alerts" name="alerts" type="checkbox" data-ai-journey-field-classification="PUBLIC">
          <label for="alerts">Optional alerts</label>
          <input id="monthly" name="repayment-choice" type="radio" data-ai-journey-field-classification="PUBLIC">
          <label for="monthly">Monthly repayment</label>
          <textarea name="product-note" placeholder="Optional note" data-ai-journey-field-classification="PUBLIC" readonly></textarea>
          <div role="combobox" aria-label="Journey type" aria-controls="journey-list" data-ai-journey-field-classification="PUBLIC"></div>
          <ul id="journey-list" role="listbox">
            <li role="option">Guided journey</li>
            <li role="option">Self service</li>
          </ul>
          <dialog open aria-label="Product details"></dialog>
        </form>
      </main>`;
    setLayoutForCandidates();
    const assistant = initialize();

    const first = assistant.getScreenContext();
    const second = assistant.getScreenContext();
    const select = first.elements.find(
      (element) => element.role === 'combobox',
    );
    const action = first.elements.find(
      (element) =>
        element.role === 'button' && element.label === 'Compare options',
    );
    const ariaCombo = first.elements.find(
      (element) => element.label === 'Journey type',
    );
    const checkbox = first.elements.find(
      (element) => element.label === 'Optional alerts',
    );
    const radio = first.elements.find(
      (element) => element.label === 'Monthly repayment',
    );

    expect(first.page.title).toBe('Compare product options');
    expect(
      first.elements.find((element) => element.role === 'heading')?.text,
    ).toBe('Compare options');
    expect(select?.label).toBe('Product type');
    expect(select?.options).toEqual(['Loan', 'Account']);
    expect(select?.required).toBe(true);
    expect(select?.id).not.toBe('product-type');
    expect(action?.permittedActions).toEqual(['activate']);
    expect(
      first.elements.find(
        (element) => element.label === 'Read the available choices',
      ),
    ).toBeDefined();
    expect(checkbox?.role).toBe('checkbox');
    expect(radio?.role).toBe('radio');
    expect(
      first.elements.find((element) => element.role === 'form')?.label,
    ).toBe('Product comparison');
    expect(
      first.elements.find((element) => element.role === 'link')?.label,
    ).toBe('Product information');
    expect(
      first.elements.find((element) => element.label === 'Optional note'),
    ).toMatchObject({ readOnly: true });
    expect(ariaCombo?.options).toEqual(['Guided journey', 'Self service']);
    expect(
      first.elements.find((element) => element.role === 'dialog')?.label,
    ).toBe('Product details');
    expect(second.elements.map((element) => element.id)).toEqual(
      first.elements.map((element) => element.id),
    );
    expect(JSON.stringify(first)).not.toContain('INTERNAL_LOAN_CODE');
    expect(JSON.stringify(first)).not.toContain('FORM_VALUE_MARKER');

    const actionElement = document.querySelector('button');
    const oldId = action?.id;
    actionElement?.replaceWith(actionElement.cloneNode(true));
    const replaced = assistant
      .getScreenContext()
      .elements.find(
        (element) =>
          element.role === 'button' && element.label === 'Compare options',
      );
    expect(replaced?.id).not.toBe(oldId);
  });

  it('reports hidden, off-screen, obstructed, and disabled elements', () => {
    document.body.innerHTML = `
      <main data-ai-journey-scope="public">
        <button id="hidden" aria-label="Hidden target" hidden>Hidden target</button>
        <button id="offscreen">Offscreen target</button>
        <button id="obstructed">Covered target</button>
        <button id="disabled" disabled>Disabled target</button>
      </main>
      <div id="overlay"></div>`;
    const hidden = document.querySelector('#hidden');
    const offscreen = document.querySelector('#offscreen');
    const obstructed = document.querySelector('#obstructed');
    const disabled = document.querySelector('#disabled');
    const overlay = document.querySelector('#overlay');
    if (!hidden || !offscreen || !obstructed || !disabled || !overlay) {
      throw new Error('Visibility fixture did not mount.');
    }

    setLayout(hidden);
    setLayout(offscreen, 1200, 20);
    setLayout(obstructed, 80, 20);
    setLayout(disabled);
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: (x: number) => (x >= 100 ? overlay : null),
    });
    const context = initialize().getScreenContext();

    expect(
      context.elements.find((element) => element.label === 'Hidden target')
        ?.visibility,
    ).toBe('hidden');
    expect(
      context.elements.find((element) => element.label === 'Offscreen target'),
    ).toMatchObject({ visibility: 'offscreen', inViewport: false });
    expect(
      context.elements.find((element) => element.label === 'Covered target')
        ?.visibility,
    ).toBe('obstructed');
    expect(
      context.elements.find((element) => element.label === 'Disabled target'),
    ).toMatchObject({ visibility: 'visible', enabled: false });
  });

  it('excludes private and sensitive content, SDK UI, and current form values', () => {
    document.title = 'URL_PRIVATE_PAGE_TITLE_MARKER';
    document.body.setAttribute('data-ai-journey-scope', 'public');
    document.body.innerHTML += `
      <main>
        <button>Approved action</button>
        <section data-ai-journey-scope="private">
          <h2>PRIVATE_SCOPE_MARKER</h2>
          <button>Private action</button>
        </section>
        <section data-ai-journey-private>
          <h2>PRIVATE_ATTRIBUTE_MARKER</h2>
        </section>
        <section data-ai-journey-exclude>
          <button>DEVELOPER_PANEL_MARKER</button>
        </section>
        <label for="email">Email address</label>
        <input id="email" name="contact-email" type="email" value="EMAIL_VALUE_MARKER">
        <label for="account">Account number</label>
        <input id="account" name="accountNumber" value="ACCOUNT_VALUE_MARKER">
        <label for="filter">Product filter</label>
        <input id="filter" name="product-filter" value="CURRENT_VALUE_MARKER">
      </main>`;
    setLayoutForCandidates();
    const assistant = initialize();
    const bodyBefore = document.body.innerHTML;
    const context = assistant.getScreenContext();
    const serialized = JSON.stringify(context);

    expect(serialized).not.toContain('PRIVATE_SCOPE_MARKER');
    expect(serialized).not.toContain('PRIVATE_ATTRIBUTE_MARKER');
    expect(serialized).not.toContain('DEVELOPER_PANEL_MARKER');
    expect(serialized).not.toContain('EMAIL_VALUE_MARKER');
    expect(serialized).not.toContain('ACCOUNT_VALUE_MARKER');
    expect(serialized).not.toContain('CURRENT_VALUE_MARKER');
    expect(serialized).not.toContain('URL_PRIVATE_PAGE_TITLE_MARKER');
    expect(
      context.elements.some((element) => element.label === 'Email address'),
    ).toBe(false);
    expect(
      context.elements.some((element) => element.label === 'Account number'),
    ).toBe(false);
    expect(
      document
        .querySelector('[data-ai-journey-host]')
        ?.getAttribute('data-ai-journey-exclude'),
    ).toBe('');
    expect(document.body.innerHTML).toBe(bodyBefore);

    assistant.destroy();
    expect(() => assistant.getScreenContext()).toThrow(
      'Cannot extract screen context from a destroyed AIJourney SDK instance.',
    );
  });

  it('marks snapshots truncated at configured text and option limits', () => {
    document.head.innerHTML =
      '<meta name="ai-journey-page-title" content="Long page title">';
    document.body.innerHTML = `
      <main data-ai-journey-scope="public">
        <h1>Long heading text</h1>
        <select aria-label="Product type" data-ai-journey-field-classification="PUBLIC">
          <option>Loan</option>
          <option>Account</option>
        </select>
        <button>Additional</button>
      </main>`;
    setLayoutForCandidates();
    const context = initialize({
      maxElements: 2,
      maxTextLength: 5,
      maxOptionsPerElement: 1,
    }).getScreenContext();

    expect(context.page.title).toBe('Long');
    expect(
      context.elements.find((element) => element.label === 'Long')?.text,
    ).toBe('Long');
    expect(
      context.elements.find((element) => element.role === 'combobox')?.options,
    ).toEqual(['Loan']);
    expect(context.truncated).toBe(true);
    expect(JSON.parse(JSON.stringify(context))).toEqual(context);
  });
});

describe('element registry', () => {
  const isApproved = (element: Element): boolean =>
    element.ownerDocument === document &&
    element.isConnected &&
    element.closest('[data-ai-journey-scope="public"]') !== null &&
    element.closest(
      '[data-ai-journey-scope="private"],[data-ai-journey-private],[data-ai-journey-sensitive],[data-ai-journey-exclude]',
    ) === null;

  it('keeps IDs stable, resolves both directions, and never reuses replaced IDs', () => {
    document.body.innerHTML = `
      <main data-ai-journey-scope="public">
        <button id="host-id">Original</button>
      </main>`;
    const original = document.querySelector<HTMLButtonElement>('button');
    if (!original) {
      throw new Error('Registry fixture did not mount.');
    }

    const registry = new ElementRegistry(document, isApproved);
    const originalId = registry.register(original);

    expect(originalId).toBeDefined();
    expect(registry.register(original)).toBe(originalId);
    expect(registry.getId(original)).toBe(originalId);
    expect(registry.resolve(originalId ?? '')).toBe(original);
    expect(original.hasAttribute('data-ai-journey-id')).toBe(false);

    const replacement = document.createElement('button');
    replacement.textContent = 'Replacement';
    original.replaceWith(replacement);
    registry.reconcile([replacement]);

    const replacementId = registry.getId(replacement);
    expect(replacementId).toBeDefined();
    expect(replacementId).not.toBe(originalId);
    expect(registry.getId(original)).toBeUndefined();
    expect(registry.resolve(originalId ?? '')).toBeUndefined();

    registry.unregister(replacementId ?? '');
    const laterId = registry.register(replacement);
    expect(laterId).toBeDefined();
    expect(laterId).not.toBe(originalId);
    expect(laterId).not.toBe(replacementId);
  });

  it('rejects private, out-of-scope, disconnected, and newly unauthorized elements', () => {
    document.body.innerHTML = `
      <main data-ai-journey-scope="public">
        <button id="allowed">Allowed</button>
        <section data-ai-journey-scope="private">
          <button id="private">Private</button>
        </section>
      </main>
      <button id="outside">Outside</button>`;
    const allowed = document.querySelector<HTMLButtonElement>('#allowed');
    const privateElement =
      document.querySelector<HTMLButtonElement>('#private');
    const outside = document.querySelector<HTMLButtonElement>('#outside');
    const publicScope = document.querySelector('main');
    if (!allowed || !privateElement || !outside || !publicScope) {
      throw new Error('Registry authorization fixture did not mount.');
    }

    const registry = new ElementRegistry(document, isApproved);
    const allowedId = registry.register(allowed);

    expect(registry.register(privateElement)).toBeUndefined();
    expect(registry.register(outside)).toBeUndefined();
    const disconnected = document.createElement('button');
    expect(registry.register(disconnected)).toBeUndefined();

    publicScope.setAttribute('data-ai-journey-scope', 'private');
    expect(registry.resolve(allowedId ?? '')).toBeUndefined();
    expect(registry.getId(allowed)).toBeUndefined();
  });

  it('reconciliation and clear remove retained DOM references', () => {
    document.body.innerHTML = `
      <main data-ai-journey-scope="public">
        <button id="stale">Stale</button>
        <button id="current">Current</button>
      </main>`;
    const stale = document.querySelector<HTMLButtonElement>('#stale');
    const current = document.querySelector<HTMLButtonElement>('#current');
    if (!stale || !current) {
      throw new Error('Registry cleanup fixture did not mount.');
    }

    const registry = new ElementRegistry(document, isApproved);
    const staleId = registry.register(stale);
    const currentId = registry.register(current);

    registry.reconcile([current]);
    expect(registry.resolve(staleId ?? '')).toBeUndefined();
    expect(registry.resolve(currentId ?? '')).toBe(current);

    registry.clear();
    expect(registry.resolve(currentId ?? '')).toBeUndefined();
    expect(registry.getId(current)).toBeUndefined();
    const afterClearId = registry.register(current);
    expect(afterClearId).not.toBe(currentId);
  });
});
