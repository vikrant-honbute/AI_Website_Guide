import { afterEach, describe, expect, it, vi } from 'vitest';
import { AIJourney } from '../src';
import type { JourneySDK } from '../src/core/JourneySDK';
import type { ScreenChangedEvent } from '../src/types/screenContext';

const instances: JourneySDK[] = [];

function initialize(): JourneySDK {
  const instance = AIJourney.init({ clientId: 'screen-observer-tests' });
  instances.push(instance);
  return instance;
}

async function flushMutationObserver(): Promise<void> {
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(0);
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
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('screen observation', () => {
  it('debounces mutations and emits at the bounded maximum wait', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <main data-ai-journey-scope="public">
        <button>Initial</button>
      </main>`;
    const assistant = initialize();
    const events: ScreenChangedEvent[] = [];
    assistant.on('screen:changed', (event) => events.push(event));
    assistant.startObserving();
    const button = document.querySelector('button');
    if (!button) {
      throw new Error('Debounce fixture did not mount.');
    }

    button.textContent = 'Debounced';
    await flushMutationObserver();
    await vi.advanceTimersByTimeAsync(199);
    expect(events).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(events).toHaveLength(1);
    expect(events[0]?.screenRev).toBe(1);
    expect(events[0]?.context.elements[0]?.label).toBe('Debounced');

    for (let index = 0; index < 7; index += 1) {
      button.textContent = `Continuous ${index}`;
      await flushMutationObserver();
      await vi.advanceTimersByTimeAsync(150);
    }

    expect(events).toHaveLength(2);
    expect(events[1]?.screenRev).toBe(2);
    expect(events[1]?.context.elements[0]?.label).toBe('Continuous 6');
  });

  it('filters non-context mutations and tracks dropdown state changes', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <main data-ai-journey-scope="public">
        <button id="action">Continue</button>
        <select aria-label="Product type" data-ai-journey-field-classification="PUBLIC">
          <option>Loan</option>
          <option>Account</option>
        </select>
        <div role="combobox" aria-label="Journey type" aria-expanded="false" data-ai-journey-field-classification="PUBLIC"></div>
      </main>
      <section id="developer-panel" data-ai-journey-exclude>
        <span>Developer output</span>
      </section>`;
    const assistant = initialize();
    const events: ScreenChangedEvent[] = [];
    assistant.on('screen:changed', (event) => events.push(event));
    assistant.startObserving();

    const button = document.querySelector('#action');
    const option = document.querySelector('option');
    const combo = document.querySelector('[role="combobox"]');
    const devPanel = document.querySelector('#developer-panel');
    if (!button || !option || !combo || !devPanel) {
      throw new Error('Filtering fixture did not mount.');
    }

    button.classList.add('host-style-only');
    devPanel.textContent = 'Changed developer output';
    await flushMutationObserver();
    await vi.advanceTimersByTimeAsync(250);
    expect(events).toHaveLength(0);

    option.setAttribute('disabled', '');
    combo.setAttribute('aria-expanded', 'true');
    await flushMutationObserver();
    await vi.advanceTimersByTimeAsync(200);
    expect(events).toHaveLength(1);
    expect(
      events[0]?.context.elements.find(
        (element) => element.role === 'combobox',
      ),
    ).toMatchObject({ disabledOptions: ['Loan'] });
    expect(
      events[0]?.context.elements.find(
        (element) => element.label === 'Journey type',
      )?.expanded,
    ).toBe(true);

    button.setAttribute('aria-label', 'Continue journey');
    await flushMutationObserver();
    expect(events).toHaveLength(2);
    expect(events[1]?.screenRev).toBe(2);
  });

  it('applies private scope changes immediately and excludes private values', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <main data-ai-journey-scope="public">
        <button>Public action</button>
        <section>
          <input id="private-field" name="product-filter" value="PRIVATE_VALUE_MARKER">
        </section>
      </main>`;
    const assistant = initialize();
    const events: ScreenChangedEvent[] = [];
    assistant.on('screen:changed', (event) => events.push(event));
    assistant.startObserving();

    const main = document.querySelector('main');
    if (!main) {
      throw new Error('Privacy fixture did not mount.');
    }
    main.setAttribute('data-ai-journey-scope', 'private');
    await flushMutationObserver();

    expect(events).toHaveLength(1);
    expect(events[0]?.screenRev).toBe(1);
    expect(events[0]?.context.elements).toHaveLength(0);
    expect(JSON.stringify(events[0]?.context)).not.toContain(
      'PRIVATE_VALUE_MARKER',
    );
  });

  it('reconciles replacement elements and supports explicit router refresh', async () => {
    vi.useFakeTimers();
    document.head.innerHTML =
      '<meta name="ai-journey-page-title" content="First screen">';
    document.body.innerHTML = `
      <main data-ai-journey-scope="public">
        <button>Continue</button>
      </main>`;
    const assistant = initialize();
    const events: ScreenChangedEvent[] = [];
    assistant.on('screen:changed', (event) => events.push(event));
    const initialId = assistant.getScreenContext().elements[0]?.id;
    assistant.startObserving();

    const original = document.querySelector('button');
    if (!original) {
      throw new Error('Replacement fixture did not mount.');
    }
    const replacement = document.createElement('button');
    replacement.textContent = 'Continue';
    original.replaceWith(replacement);
    await flushMutationObserver();
    await vi.advanceTimersByTimeAsync(200);

    expect(events).toHaveLength(1);
    expect(events[0]?.context.elements[0]?.id).not.toBe(initialId);

    document
      .querySelector<HTMLMetaElement>('meta[name="ai-journey-page-title"]')
      ?.setAttribute('content', 'Router destination');
    const refreshed = assistant.refreshContext();
    expect(refreshed.page.title).toBe('Router destination');
    expect(events).toHaveLength(2);
    expect(events[1]?.screenRev).toBe(2);
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(events).toHaveLength(2);
  });

  it('refreshes visibility after scroll and resize events', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <main data-ai-journey-scope="public">
        <button>Viewport target</button>
      </main>`;
    const button = document.querySelector('button');
    if (!button) {
      throw new Error('Viewport fixture did not mount.');
    }

    let left = 20;
    const getRect = (): DOMRect => ({
      x: left,
      y: 20,
      left,
      top: 20,
      right: left + 80,
      bottom: 50,
      width: 80,
      height: 30,
      toJSON: () => ({}),
    });
    const rectList: DOMRectList = {
      get 0() {
        return getRect();
      },
      get length() {
        return 1;
      },
      item: (index) => (index === 0 ? getRect() : null),
      [Symbol.iterator]: () => [getRect()][Symbol.iterator](),
    };
    vi.spyOn(button, 'getBoundingClientRect').mockImplementation(getRect);
    vi.spyOn(button, 'getClientRects').mockReturnValue(rectList);
    Object.defineProperty(button, 'checkVisibility', {
      configurable: true,
      value: () => true,
    });
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => button,
    });

    const assistant = initialize();
    const events: ScreenChangedEvent[] = [];
    assistant.on('screen:changed', (event) => events.push(event));
    assistant.startObserving();

    left = 2000;
    window.dispatchEvent(new Event('scroll'));
    await vi.advanceTimersByTimeAsync(200);
    expect(events[0]?.context.elements[0]).toMatchObject({
      visibility: 'offscreen',
      inViewport: false,
    });

    left = 20;
    window.dispatchEvent(new Event('resize'));
    await vi.advanceTimersByTimeAsync(200);
    expect(events[1]?.context.elements[0]).toMatchObject({
      visibility: 'visible',
      inViewport: true,
    });
  });

  it('ignores widget and developer UI changes and disposes observers on stop/destroy', async () => {
    vi.useFakeTimers();
    document.body.setAttribute('data-ai-journey-scope', 'public');
    document.body.innerHTML = `
      <button id="public-action">Public action</button>
      <section id="developer-panel" data-ai-journey-exclude>
        <span>Developer output</span>
      </section>`;
    const assistant = initialize();
    const listener = vi.fn();
    const unsubscribe = assistant.on('screen:changed', listener);
    assistant.startObserving();

    const panel = document.querySelector('#developer-panel');
    const widgetStatus = document
      .querySelector('[data-ai-journey-host]')
      ?.shadowRoot?.querySelector('.assistant-status');
    if (!panel || !widgetStatus) {
      throw new Error('Excluded UI fixture did not mount.');
    }

    panel.textContent = 'Changed developer output';
    widgetStatus.textContent = 'Changed widget output';
    await flushMutationObserver();
    await vi.advanceTimersByTimeAsync(250);
    expect(listener).not.toHaveBeenCalled();

    const publicAction = document.querySelector('#public-action');
    if (!publicAction) {
      throw new Error('Public action fixture did not mount.');
    }
    publicAction.textContent = 'Pending update';
    await flushMutationObserver();
    assistant.stopObserving();
    assistant.stopObserving();
    await vi.advanceTimersByTimeAsync(1000);
    expect(listener).not.toHaveBeenCalled();

    assistant.startObserving();
    expect(listener).toHaveBeenCalledTimes(1);
    listener.mockClear();
    publicAction.textContent = 'Destroy with pending update';
    await flushMutationObserver();
    assistant.destroy();
    unsubscribe();
    await vi.advanceTimersByTimeAsync(1000);
    expect(listener).not.toHaveBeenCalled();
    expect(() => assistant.startObserving()).toThrow(
      'Cannot start observing on a destroyed AIJourney SDK instance.',
    );
  });
});
