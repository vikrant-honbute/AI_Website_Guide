import { afterEach, describe, expect, it, vi } from 'vitest';
import { AIJourney } from '../src';
import type { JourneySDK } from '../src/core/JourneySDK';
import type { ActionRequest } from '../src/types/actions';
import type {
  ScreenContext,
  ScreenContextElement,
} from '../src/types/screenContext';

const instances: JourneySDK[] = [];

interface RectState {
  left: number;
  top: number;
  width: number;
  height: number;
}

const rectStates = new WeakMap<Element, RectState>();

function makeRect(state: RectState): DOMRect {
  return {
    x: state.left,
    y: state.top,
    left: state.left,
    top: state.top,
    right: state.left + state.width,
    bottom: state.top + state.height,
    width: state.width,
    height: state.height,
    toJSON: () => ({}),
  };
}

function mountRect(element: Element, state: RectState): void {
  rectStates.set(element, state);
  vi.spyOn(element, 'getBoundingClientRect').mockImplementation(() =>
    makeRect(
      rectStates.get(element) ?? { left: 0, top: 0, width: 0, height: 0 },
    ),
  );
  vi.spyOn(element, 'getClientRects').mockImplementation(() => {
    const rect = makeRect(
      rectStates.get(element) ?? { left: 0, top: 0, width: 0, height: 0 },
    );
    return {
      0: rect,
      length: 1,
      item: (index: number) => (index === 0 ? rect : null),
      [Symbol.iterator]: () => [rect][Symbol.iterator](),
    } as unknown as DOMRectList;
  });
}

function setScrollIntoView(
  element: Element,
  implementation?: () => void,
): ReturnType<typeof vi.fn> {
  const spy = vi.fn(implementation);
  Object.defineProperty(element, 'scrollIntoView', {
    configurable: true,
    writable: true,
    value: spy,
  });
  return spy;
}

function mountFixture(): void {
  document.body.innerHTML = `
    <main data-ai-journey-scope="public">
      <button id="view-details" data-ai-journey-actions="activate" data-ai-journey-click-effect="read-only">View details</button>
      <button id="faq-toggle" aria-expanded="false" aria-controls="faq-answer" data-ai-journey-actions="activate" data-ai-journey-click-effect="accordion">Expand FAQ</button>
      <div id="faq-answer" hidden>Synthetic answer</div>
      <button id="pay-now" data-ai-journey-actions="activate" data-ai-journey-click-effect="read-only">Pay now</button>
      <button id="mystery" data-ai-journey-actions="activate">Mystery action</button>
      <button id="no-permission">No permission</button>
      <button id="disabled-action" disabled data-ai-journey-actions="activate" data-ai-journey-click-effect="read-only">Disabled action</button>
      <a id="safe-link" href="/products" data-ai-journey-actions="activate" data-ai-journey-click-effect="navigation">Public products</a>
      <a id="unsafe-link" href="javascript:alert(1)" data-ai-journey-actions="activate" data-ai-journey-click-effect="navigation">Unsafe link</a>
      <button id="scroll-target" data-ai-journey-actions="activate" data-ai-journey-click-effect="read-only">Scroll target</button>
      <button id="sensitive-button" data-ai-journey-sensitive data-ai-journey-actions="activate" data-ai-journey-click-effect="read-only">Account details</button>
      <section data-ai-journey-private>
        <button id="private-button" data-ai-journey-actions="activate" data-ai-journey-click-effect="read-only">Private action</button>
      </section>
    </main>`;

  for (const element of document.querySelectorAll(
    '#view-details, #faq-toggle, #pay-now, #mystery, #no-permission, #disabled-action, #safe-link, #unsafe-link, #scroll-target, #sensitive-button, #private-button',
  )) {
    mountRect(
      element,
      element.id === 'scroll-target'
        ? { left: 40, top: 5000, width: 100, height: 40 }
        : { left: 40, top: 50, width: 100, height: 40 },
    );
  }
}

function initialize(): JourneySDK {
  const instance = AIJourney.init({ clientId: 'action-tests' });
  instances.push(instance);
  return instance;
}

function targetByLabel(
  context: ScreenContext,
  label: string,
): ScreenContextElement {
  const target = context.elements.find((element) => element.label === label);
  if (!target) {
    throw new Error(`Missing fixture target "${label}".`);
  }
  return target;
}

afterEach(() => {
  for (const instance of instances) {
    instance.destroy();
  }
  instances.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  document.head.replaceChildren();
  Reflect.deleteProperty(document, 'elementFromPoint');
  vi.restoreAllMocks();
});

describe('action executor · permitted operations', () => {
  it('highlights and clears through the action API', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const target = targetByLabel(context, 'View details');

    const highlighted = await assistant.executeAction({
      actionId: 'a1',
      op: 'highlight',
      targetId: target.id,
      screenRev: context.screenRev,
    });
    expect(highlighted).toEqual({
      actionId: 'a1',
      operation: 'highlight',
      targetId: target.id,
      status: 'verified',
      code: 'OK',
    });
    expect(
      document.querySelector('[data-ai-journey-highlight-host]'),
    ).not.toBeNull();

    const cleared = await assistant.executeAction({
      actionId: 'a2',
      op: 'clearHighlight',
    });
    expect(cleared).toEqual({
      actionId: 'a2',
      operation: 'clearHighlight',
      targetId: undefined,
      status: 'verified',
      code: 'OK',
    });
    expect(
      document.querySelector('[data-ai-journey-highlight-host]'),
    ).toBeNull();
  });

  it('clicks approved read-only controls and reports executed without verification', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const target = targetByLabel(context, 'View details');
    const clicks = vi.fn();
    document.querySelector('#view-details')?.addEventListener('click', clicks);

    const result = await assistant.executeAction({
      actionId: 'a1',
      op: 'click',
      targetId: target.id,
      screenRev: context.screenRev,
    });
    expect(result).toEqual({
      actionId: 'a1',
      operation: 'click',
      targetId: target.id,
      status: 'executed',
      code: 'OK',
    });
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  it('verifies observable accordion state after clicking', async () => {
    mountFixture();
    const toggle = document.querySelector<HTMLButtonElement>('#faq-toggle');
    toggle?.addEventListener('click', () => {
      const expanded = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!expanded));
    });

    const assistant = initialize();
    const context = assistant.getScreenContext();
    const target = targetByLabel(context, 'Expand FAQ');

    const result = await assistant.executeAction({
      actionId: 'a1',
      op: 'click',
      targetId: target.id,
      screenRev: context.screenRev,
    });
    expect(result).toEqual({
      actionId: 'a1',
      operation: 'click',
      targetId: target.id,
      status: 'verified',
      code: 'OK',
    });
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
  });

  it('scrolls to approved off-screen targets and verifies visibility', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const target = targetByLabel(context, 'Scroll target');
    const element = document.querySelector<HTMLButtonElement>('#scroll-target');
    const state = element ? rectStates.get(element) : undefined;
    if (!element || !state) {
      throw new Error('Scroll fixture did not mount.');
    }
    const scrollIntoView = setScrollIntoView(element, () => {
      state.top = 300;
    });

    const result = await assistant.executeAction({
      actionId: 'a1',
      op: 'scroll',
      targetId: target.id,
      screenRev: context.screenRev,
    });
    expect(scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'center',
      inline: 'nearest',
    });
    expect(result).toEqual({
      actionId: 'a1',
      operation: 'scroll',
      targetId: target.id,
      status: 'verified',
      code: 'OK',
    });
  });

  it('uses instant scrolling when reduced motion is requested', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('reduce'),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const target = targetByLabel(context, 'Scroll target');
    const element = document.querySelector<HTMLButtonElement>('#scroll-target');
    const state = element ? rectStates.get(element) : undefined;
    if (!element || !state) {
      throw new Error('Scroll fixture did not mount.');
    }
    const scrollIntoView = setScrollIntoView(element, () => {
      state.top = 300;
    });

    const result = await assistant.executeAction({
      actionId: 'a1',
      op: 'scroll',
      targetId: target.id,
      screenRev: context.screenRev,
    });
    expect(scrollIntoView).toHaveBeenCalledWith({
      behavior: 'auto',
      block: 'center',
      inline: 'nearest',
    });
    expect(result.status).toBe('verified');
  });

  it('allows approved safe navigation but blocks unsafe URLs', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const safeLink = targetByLabel(context, 'Public products');
    const unsafeLink = targetByLabel(context, 'Unsafe link');
    const safeClicks = vi.fn((event: Event) => event.preventDefault());
    const unsafeClicks = vi.fn((event: Event) => event.preventDefault());
    document.querySelector('#safe-link')?.addEventListener('click', safeClicks);
    document
      .querySelector('#unsafe-link')
      ?.addEventListener('click', unsafeClicks);

    const safeResult = await assistant.executeAction({
      actionId: 'a1',
      op: 'click',
      targetId: safeLink.id,
      screenRev: context.screenRev,
    });
    expect(safeResult).toEqual({
      actionId: 'a1',
      operation: 'click',
      targetId: safeLink.id,
      status: 'executed',
      code: 'OK',
    });
    expect(safeClicks).toHaveBeenCalledTimes(1);

    const unsafeResult = await assistant.executeAction({
      actionId: 'a2',
      op: 'click',
      targetId: unsafeLink.id,
      screenRev: context.screenRev,
    });
    expect(unsafeResult).toEqual({
      actionId: 'a2',
      operation: 'click',
      targetId: unsafeLink.id,
      status: 'rejected',
      code: 'UNSAFE_NAVIGATION',
    });
    expect(unsafeClicks).not.toHaveBeenCalled();
  });
});

describe('action executor · restricted and stale actions', () => {
  it('rejects invalid requests, unknown operations and arbitrary selectors', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const target = targetByLabel(context, 'View details');

    expect(
      await assistant.executeAction({
        actionId: 'x1',
        op: 'click',
        targetId: '#view-details',
        screenRev: context.screenRev,
      }),
    ).toEqual({
      actionId: 'x1',
      operation: 'click',
      targetId: '#view-details',
      status: 'rejected',
      code: 'TARGET_MISSING',
    });

    expect(
      await assistant.executeAction({
        actionId: 'x2',
        op: 'click',
        targetId: target.id,
        screenRev: context.screenRev,
        selector: '#view-details',
      } as unknown as ActionRequest),
    ).toEqual({
      actionId: 'x2',
      operation: 'click',
      targetId: target.id,
      status: 'rejected',
      code: 'INVALID_REQUEST',
    });

    expect(
      await assistant.executeAction({
        actionId: 'x3',
        op: 'eval',
        targetId: target.id,
        screenRev: context.screenRev,
      } as unknown as ActionRequest),
    ).toEqual({
      actionId: 'x3',
      operation: 'unknown',
      targetId: undefined,
      status: 'rejected',
      code: 'UNSUPPORTED_ACTION',
    });
  });

  it('rejects missing permissions, disabled targets, restricted labels, unknown effects and unsafe links', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const cases: Array<[string, string]> = [
      ['No permission', 'NOT_PERMITTED'],
      ['Disabled action', 'DISABLED'],
      ['Pay now', 'RESTRICTED_EFFECT'],
      ['Mystery action', 'UNKNOWN_EFFECT'],
      ['Unsafe link', 'UNSAFE_NAVIGATION'],
    ];

    for (const [label, code] of cases) {
      const target = targetByLabel(context, label);
      const result = await assistant.executeAction({
        actionId: `reject-${label}`,
        op: 'click',
        targetId: target.id,
        screenRev: context.screenRev,
      });
      expect(result.status).toBe('rejected');
      expect(result.code).toBe(code);
    }

    const noPermission = targetByLabel(context, 'No permission');
    const scrollResult = await assistant.executeAction({
      actionId: 'reject-scroll',
      op: 'scroll',
      targetId: noPermission.id,
      screenRev: context.screenRev,
    });
    expect(scrollResult).toEqual({
      actionId: 'reject-scroll',
      operation: 'scroll',
      targetId: noPermission.id,
      status: 'rejected',
      code: 'NOT_PERMITTED',
    });
  });

  it('rejects stale revisions, removed, hidden and obstructed targets', async () => {
    mountFixture();
    const assistant = initialize();
    const initialContext = assistant.getScreenContext();
    const view = targetByLabel(initialContext, 'View details');

    document
      .querySelector('#faq-toggle')
      ?.setAttribute('aria-expanded', 'true');
    expect(
      await assistant.executeAction({
        actionId: 'stale',
        op: 'click',
        targetId: view.id,
        screenRev: initialContext.screenRev,
      }),
    ).toEqual({
      actionId: 'stale',
      operation: 'click',
      targetId: view.id,
      status: 'rejected',
      code: 'STALE_SCREEN',
    });

    const beforeRemoval = assistant.getScreenContext();
    document.querySelector('#view-details')?.remove();
    const afterRemoval = assistant.getScreenContext();
    expect(afterRemoval.screenRev).not.toBe(beforeRemoval.screenRev);
    expect(
      await assistant.executeAction({
        actionId: 'removed',
        op: 'click',
        targetId: view.id,
        screenRev: afterRemoval.screenRev,
      }),
    ).toEqual({
      actionId: 'removed',
      operation: 'click',
      targetId: view.id,
      status: 'rejected',
      code: 'TARGET_MISSING',
    });

    document
      .querySelector('main')
      ?.insertAdjacentHTML(
        'beforeend',
        '<button id="hidden-target" hidden data-ai-journey-label="Hidden target" data-ai-journey-actions="activate" data-ai-journey-click-effect="read-only">Hidden target</button>',
      );
    const hidden = document.querySelector<HTMLButtonElement>('#hidden-target');
    if (!hidden) {
      throw new Error('Hidden fixture did not mount.');
    }
    mountRect(hidden, { left: 40, top: 50, width: 100, height: 40 });
    const hiddenContext = assistant.getScreenContext();
    const hiddenTarget = targetByLabel(hiddenContext, 'Hidden target');
    expect(
      await assistant.executeAction({
        actionId: 'hidden',
        op: 'click',
        targetId: hiddenTarget.id,
        screenRev: hiddenContext.screenRev,
      }),
    ).toEqual({
      actionId: 'hidden',
      operation: 'click',
      targetId: hiddenTarget.id,
      status: 'rejected',
      code: 'HIDDEN',
    });

    const obstructer = document.createElement('div');
    document.body.append(obstructer);
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => obstructer,
    });
    const obstructedView = assistant.getScreenContext();
    const obstructedTarget = targetByLabel(obstructedView, 'Mystery action');
    expect(
      await assistant.executeAction({
        actionId: 'obstructed',
        op: 'click',
        targetId: obstructedTarget.id,
        screenRev: obstructedView.screenRev,
      }),
    ).toEqual({
      actionId: 'obstructed',
      operation: 'click',
      targetId: obstructedTarget.id,
      status: 'rejected',
      code: 'OBSTRUCTED',
    });
  });

  it('excludes sensitive and private controls from context and rejects stale privacy IDs', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();

    expect(context.elements.some((e) => e.label === 'Account details')).toBe(
      false,
    );
    expect(context.elements.some((e) => e.label === 'Private action')).toBe(
      false,
    );

    const view = targetByLabel(context, 'View details');
    document
      .querySelector('#view-details')
      ?.setAttribute('data-ai-journey-sensitive', '');
    const afterSensitive = assistant.getScreenContext();
    expect(
      afterSensitive.elements.some((e) => e.label === 'View details'),
    ).toBe(false);
    expect(
      await assistant.executeAction({
        actionId: 'privacy',
        op: 'click',
        targetId: view.id,
        screenRev: afterSensitive.screenRev,
      }),
    ).toEqual({
      actionId: 'privacy',
      operation: 'click',
      targetId: view.id,
      status: 'rejected',
      code: 'TARGET_MISSING',
    });
  });
});

describe('action executor · duplicate prevention', () => {
  it('deduplicates completed and concurrent requests and rejects conflicting payloads', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const view = targetByLabel(context, 'View details');
    const clicks = vi.fn();
    document.querySelector('#view-details')?.addEventListener('click', clicks);

    const request: ActionRequest = {
      actionId: 'dup-1',
      op: 'click',
      targetId: view.id,
      screenRev: context.screenRev,
    };
    const first = await assistant.executeAction(request);
    const second = await assistant.executeAction(request);
    expect(first).toEqual(second);
    expect(clicks).toHaveBeenCalledTimes(1);

    const scrollTarget = targetByLabel(context, 'Scroll target');
    const conflict = await assistant.executeAction({
      actionId: 'dup-1',
      op: 'click',
      targetId: scrollTarget.id,
      screenRev: context.screenRev,
    });
    expect(conflict).toEqual({
      actionId: 'dup-1',
      operation: 'click',
      targetId: scrollTarget.id,
      status: 'rejected',
      code: 'ACTION_ID_CONFLICT',
    });
    expect(clicks).toHaveBeenCalledTimes(1);

    const element = document.querySelector<HTMLButtonElement>('#scroll-target');
    const state = element ? rectStates.get(element) : undefined;
    if (!element || !state) {
      throw new Error('Scroll fixture did not mount.');
    }
    const scrollIntoView = setScrollIntoView(element);
    const current = assistant.getScreenContext();
    const scrollRequest: ActionRequest = {
      actionId: 'dup-2',
      op: 'scroll',
      targetId: scrollTarget.id,
      screenRev: current.screenRev,
    };
    vi.useFakeTimers();
    const pendingFirst = assistant.executeAction(scrollRequest);
    const pendingSecond = assistant.executeAction({
      ...scrollRequest,
    });
    await Promise.resolve();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    state.top = 300;
    await vi.advanceTimersByTimeAsync(60);
    const [resultA, resultB] = await Promise.all([pendingFirst, pendingSecond]);
    expect(resultA.status).toBe('verified');
    expect(resultB).toEqual(resultA);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});

describe('action executor · result verification and cleanup', () => {
  it('reports uncertain when accordion state does not change in time', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const target = targetByLabel(context, 'Expand FAQ');
    vi.useFakeTimers();

    const pending = assistant.executeAction({
      actionId: 'accordion-timeout',
      op: 'click',
      targetId: target.id,
      screenRev: context.screenRev,
    });
    await vi.advanceTimersByTimeAsync(250);
    const result = await pending;
    expect(result).toEqual({
      actionId: 'accordion-timeout',
      operation: 'click',
      targetId: target.id,
      status: 'uncertain',
      code: 'UNVERIFIED',
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports uncertain when scroll verification times out', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const target = targetByLabel(context, 'Scroll target');
    const element = document.querySelector<HTMLButtonElement>('#scroll-target');
    if (!element) {
      throw new Error('Scroll fixture did not mount.');
    }
    const scrollIntoView = setScrollIntoView(element);
    vi.useFakeTimers();

    const pending = assistant.executeAction({
      actionId: 'scroll-timeout',
      op: 'scroll',
      targetId: target.id,
      screenRev: context.screenRev,
    });
    await vi.advanceTimersByTimeAsync(1100);
    const result = await pending;
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      actionId: 'scroll-timeout',
      operation: 'scroll',
      targetId: target.id,
      status: 'uncertain',
      code: 'UNVERIFIED',
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels pending work on stop, close and destroy without leaking timers', async () => {
    mountFixture();
    const assistant = initialize();
    const context = assistant.getScreenContext();
    const target = targetByLabel(context, 'Scroll target');
    const element = document.querySelector<HTMLButtonElement>('#scroll-target');
    if (!element) {
      throw new Error('Scroll fixture did not mount.');
    }
    const scrollIntoView = setScrollIntoView(element);
    vi.useFakeTimers();

    const stopped = assistant.executeAction({
      actionId: 'cancel-stop',
      op: 'scroll',
      targetId: target.id,
      screenRev: context.screenRev,
    });
    assistant.stop();
    expect(await stopped).toEqual({
      actionId: 'cancel-stop',
      operation: 'scroll',
      targetId: target.id,
      status: 'rejected',
      code: 'CANCELLED',
    });

    const closed = assistant.executeAction({
      actionId: 'cancel-close',
      op: 'scroll',
      targetId: target.id,
      screenRev: context.screenRev,
    });
    assistant.close();
    expect(await closed).toEqual({
      actionId: 'cancel-close',
      operation: 'scroll',
      targetId: target.id,
      status: 'rejected',
      code: 'CANCELLED',
    });

    assistant.open();
    const destroyed = assistant.executeAction({
      actionId: 'cancel-destroy',
      op: 'scroll',
      targetId: target.id,
      screenRev: context.screenRev,
    });
    assistant.destroy();
    expect(await destroyed).toEqual({
      actionId: 'cancel-destroy',
      operation: 'scroll',
      targetId: target.id,
      status: 'rejected',
      code: 'CANCELLED',
    });

    expect(scrollIntoView).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
    expect(
      document.querySelector('[data-ai-journey-highlight-host]'),
    ).toBeNull();
  });
});
