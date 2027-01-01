import { afterEach, describe, expect, it, vi } from 'vitest';
import { AIJourney } from '../src';
import type { JourneySDK } from '../src/core/JourneySDK';

const instances: JourneySDK[] = [];

function initialize(): JourneySDK {
  const instance = AIJourney.init({ clientId: 'highlighting-tests' });
  instances.push(instance);
  return instance;
}

function setLayout(element: Element, left = 40): void {
  const rect: DOMRect = {
    x: left,
    y: 50,
    left,
    top: 50,
    right: left + 100,
    bottom: 90,
    width: 100,
    height: 40,
    toJSON: () => ({}),
  };
  const rectList: DOMRectList = {
    0: rect,
    length: 1,
    item: (index) => (index === 0 ? rect : null),
    [Symbol.iterator]: () => [rect][Symbol.iterator](),
  };
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(rect);
  vi.spyOn(element, 'getClientRects').mockReturnValue(rectList);
}

function mountApprovedTargets(): void {
  document.body.innerHTML = `
    <main data-ai-journey-scope="public">
      <section id="product-card" aria-label="Product card" data-ai-journey-actions="activate">
        <button id="compare" data-ai-journey-actions="activate">Compare</button>
        <label for="product-type">Product type</label>
        <select id="product-type" name="product-type" data-ai-journey-field-classification="PUBLIC" data-ai-journey-actions="select">
          <option>Loan</option>
        </select>
      </section>
      <button id="unapproved-action">Unapproved action</button>
    </main>`;

  for (const element of document.querySelectorAll(
    '#product-card, #compare, #product-type, #unapproved-action',
  )) {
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

describe('highlighting engine', () => {
  it('resolves approved IDs and positions an isolated overlay without changing the target', () => {
    mountApprovedTargets();
    const target = document.querySelector('#product-card');
    if (!target) {
      throw new Error('Highlight fixture did not mount.');
    }
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => target,
    });

    const assistant = initialize();
    const context = assistant.getScreenContext();
    const targetContext = context.elements.find(
      (element) => element.label === 'Product card',
    );
    const targetMarkup = target.outerHTML;
    expect(targetContext).toBeDefined();

    const result = assistant.highlight(targetContext?.id ?? '', {
      screenRev: context.screenRev,
      color: '#6633CC',
      padding: 6,
      borderRadius: 18,
    });

    expect(result).toEqual({
      success: true,
      elementId: targetContext?.id,
    });
    const host = document.querySelector<HTMLElement>(
      '[data-ai-journey-highlight-host]',
    );
    expect(host).toMatchObject({
      style: expect.objectContaining({
        left: '34px',
        top: '44px',
        width: '112px',
        height: '52px',
        pointerEvents: 'none',
      }),
    });
    expect(host?.getAttribute('data-ai-journey-exclude')).toBe('');
    expect(
      host?.shadowRoot?.querySelector<HTMLDivElement>('.highlight-frame')?.style
        .cssText,
    ).toContain('--aj-highlight-color: #6633CC');
    expect(target.outerHTML).toBe(targetMarkup);
  });

  it('rejects missing permissions, stale revisions, and unavailable IDs', () => {
    mountApprovedTargets();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const unapproved = context.elements.find(
      (element) => element.label === 'Unapproved action',
    );
    const approved = context.elements.find(
      (element) => element.label === 'Product card',
    );

    expect(assistant.highlight(unapproved?.id ?? '')).toEqual({
      success: false,
      reason: 'not_permitted',
    });
    expect(
      assistant.highlight(approved?.id ?? '', {
        screenRev: context.screenRev + 1,
      }),
    ).toEqual({ success: false, reason: 'stale_screen_revision' });
    expect(assistant.highlight('unknown-element-id')).toEqual({
      success: false,
      reason: 'unavailable',
    });
    expect(
      assistant.highlight(approved?.id ?? '', {
        color: 'red;position:fixed',
      }),
    ).toEqual({ success: false, reason: 'invalid_options' });
  });

  it('rejects hidden, off-screen, and obstructed targets', () => {
    mountApprovedTargets();
    const target = document.querySelector<HTMLElement>('#compare');
    const obstructer = document.createElement('div');
    document.body.append(obstructer);
    if (!target) {
      throw new Error('Highlight target did not mount.');
    }

    const assistant = initialize();
    const context = assistant.getScreenContext();
    const id = context.elements.find(
      (element) => element.label === 'Compare',
    )?.id;

    target.hidden = true;
    expect(assistant.highlight(id ?? '')).toEqual({
      success: false,
      reason: 'hidden',
    });

    target.hidden = false;
    const getBoundingClientRect = vi
      .spyOn(target, 'getBoundingClientRect')
      .mockReturnValue({
        x: 1200,
        y: 50,
        left: 1200,
        top: 50,
        right: 1300,
        bottom: 90,
        width: 100,
        height: 40,
        toJSON: () => ({}),
      });
    expect(assistant.highlight(id ?? '')).toEqual({
      success: false,
      reason: 'offscreen',
    });

    getBoundingClientRect.mockReturnValue({
      x: 40,
      y: 50,
      left: 40,
      top: 50,
      right: 140,
      bottom: 90,
      width: 100,
      height: 40,
      toJSON: () => ({}),
    });
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => obstructer,
    });
    expect(assistant.highlight(id ?? '')).toEqual({
      success: false,
      reason: 'obstructed',
    });
  });

  it('rejects stale IDs after replacement and allows highlighting the replacement', () => {
    mountApprovedTargets();
    const original = document.querySelector<HTMLButtonElement>('#compare');
    if (!original) {
      throw new Error('Replacement fixture did not mount.');
    }
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => original,
    });

    const assistant = initialize();
    const originalContext = assistant
      .getScreenContext()
      .elements.find((element) => element.label === 'Compare');
    const replacement = original.cloneNode(true) as HTMLButtonElement;
    original.replaceWith(replacement);
    setLayout(replacement);

    expect(assistant.highlight(originalContext?.id ?? '')).toEqual({
      success: false,
      reason: 'unavailable',
    });

    const replacementContext = assistant
      .getScreenContext()
      .elements.find((element) => element.label === 'Compare');
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => replacement,
    });
    expect(assistant.highlight(replacementContext?.id ?? '').success).toBe(
      true,
    );
  });

  it('clears on explicit request, stop, close, and destroy', () => {
    mountApprovedTargets();
    const target = document.querySelector('#product-card');
    if (!target) {
      throw new Error('Lifecycle fixture did not mount.');
    }
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => target,
    });

    const assistant = initialize();
    const id = assistant
      .getScreenContext()
      .elements.find((element) => element.label === 'Product card')?.id;

    expect(assistant.highlight(id ?? '').success).toBe(true);
    assistant.clearHighlight();
    expect(
      document.querySelector('[data-ai-journey-highlight-host]'),
    ).toBeNull();

    expect(assistant.highlight(id ?? '').success).toBe(true);
    assistant.stop();
    expect(
      document.querySelector('[data-ai-journey-highlight-host]'),
    ).toBeNull();

    expect(assistant.highlight(id ?? '').success).toBe(true);
    assistant.close();
    expect(
      document.querySelector('[data-ai-journey-highlight-host]'),
    ).toBeNull();

    assistant.open();
    expect(assistant.highlight(id ?? '').success).toBe(true);
    assistant.destroy();
    expect(
      document.querySelector('[data-ai-journey-highlight-host]'),
    ).toBeNull();
  });
});
